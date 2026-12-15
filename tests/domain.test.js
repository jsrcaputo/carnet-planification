import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildCatalog, competencesFor, trackedSubjects, profileSubjectIds, selectableEntries,
  entryOf, isPrescolaire, isBulletinEvaluable, bulletinCompetenceId,
} from '../js/catalog.js';
import { defaultDoc, defaultYear, validateYear, setYearTermCount, normalizeDoc, cloneForNewYear, normalizeLesson, saveDoc, EVAL_TAG } from '../js/storage.js';
import {
  shiftFrom, shiftDay, moveLesson, swapLessons, duplicateWeek, applyTemplate, createRoutine, updateRoutineSeries,
  setSpan, ideaToLesson, isBlankLesson, clearBlankLessons, createFollowUpLesson, lessonToIdea, markDayDone,
  nextPlannableCell, lastLessonBefore, suggestedTemplate,
} from '../js/moves.js';
import {
  notionStatuses, evaluations, targetNotionSet, targetEvalSet, termSummary, lessonsForNotion,
  lessonsForCompetenceEval, groupCoverageCounts, termCapacity, themesFor, notionTermIndices,
  notionVisitCounts, notionMasteryInScope, setNotionMastery,
} from '../js/coverage.js';
import {
  termWeekInfo, addDays, lessonAt, monthGridStart, quebecHolidays, holidayRanges,
  schoolDayCount, isSchoolDay, weekParity, templateCellForDate, templateRecurrenceBadge,
  cellBlocked, weekday, quebecSchoolYear, firstWeekdayOnOrAfter,
} from '../js/calendar.js';
import { projectSubstitution, substitutionHtml, substitutionText, multiSubstitutionHtml } from '../js/print.js';
import { createStore } from '../js/store.js';
import { buildDemoDoc } from '../js/demo.js';
import { search } from '../js/search.js';

const pda = JSON.parse(readFileSync(new URL('../pda.json', import.meta.url), 'utf8'));
const cat = buildCatalog(pda);
const MON = '2026-11-30';

function baseDoc() {
  const doc = defaultDoc(cat, '2026-12-01');
  doc.groups[0].niveauIds = ['3'];
  doc.profile.niveauIds = ['3'];
  return doc;
}
const L = (date, slotId, extra = {}) => normalizeLesson({ id: extra.id || `${date}-${slotId}`, date, slotId, ...extra });
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m }; };

test('demo uses the 2026-2027 sample calendar without blocking conditional storm days', () => {
  const demo = buildDemoDoc(cat, '2026-12-04');
  assert.equal(demo.year.libelle, '2026-2027');
  for (const date of ['2026-09-07', '2026-10-12', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25',
    '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-03-01', '2027-03-02', '2027-03-03',
    '2027-03-04', '2027-03-05', '2027-03-26', '2027-03-29', '2027-05-24']) {
    assert.equal(demo.calendarExceptions.find((e) => e.date === date)?.type, 'conge', date);
  }
  for (const date of ['2026-09-25', '2026-10-05', '2026-11-04', '2026-11-20', '2026-12-04', '2027-01-04', '2027-01-21', '2027-02-05', '2027-02-26', '2027-04-22', '2027-05-11']) {
    assert.equal(demo.calendarExceptions.find((e) => e.date === date)?.type, 'pedago', date);
  }
  for (const date of ['2026-08-27', '2026-08-28', '2027-05-21', '2027-06-14']) assert.equal(isSchoolDay(demo, date), true, date);
  assert.ok(demo.lessons.every((lesson) => isSchoolDay(demo, lesson.date)));
  assert.equal(buildDemoDoc(cat, '2029-01-01').year.libelle, '2026-2027');
});

test('catalog normalizes string notions to an empty list', () => {
  const c = buildCatalog({ meta: {}, roles: [], niveaux: [], blocsHorsMatieres: [], matieres: [{ id: 'x', nom: 'X', niveaux: ['1'], competences: [{ id: 'c', nom: 'C', notions: '' }] }] });
  assert.deepEqual(c.competenceById.get('c').notions, []);
  assert.ok(competencesFor(cat, 'francais', ['3']).every((comp) => comp.notions.every((n) => n.niveaux.includes('3'))));
});

test('shift cascades, skips locked lessons, breaks and non-school days', () => {
  const doc = baseDoc();
  doc.calendarExceptions.push({ date: '2026-12-01', type: 'pedago', titre: 'Pédago' });
  doc.lessons = [L(MON, 'p4', { id: 'a' }), L(MON, 'p5', { id: 'b', locked: true }), L('2026-12-02', 'p1', { id: 'c' })];
  const r = shiftFrom(doc, MON, 'p4');
  assert.ok(r.ok, r.error);
  const by = Object.fromEntries(doc.lessons.map((l) => [l.id, `${l.date}|${l.slotId}`]));
  assert.equal(by.a, '2026-12-02|p1');
  assert.equal(by.b, `${MON}|p5`);
  assert.equal(by.c, '2026-12-02|p2');
});

test('shift is refused globally beyond the end of the year', () => {
  const doc = baseDoc();
  const last = doc.year.fin;
  doc.lessons = ['p1', 'p2', 'p3', 'p4', 'p5'].map((p) => L(last, p, { id: p }));
  const before = JSON.stringify(doc.lessons);
  const r = shiftFrom(doc, last, 'p1');
  assert.equal(r.ok, false);
  assert.equal(JSON.stringify(doc.lessons), before);
});

test('shiftDay handles storm/holiday atomically (shift, cancel, and rollback)', () => {
  const doc = baseDoc();
  doc.lessons = [
    L(MON, 'p1', { id: 'a', titre: 'Lecture' }),
    L(MON, 'p2', { id: 'b', titre: 'Math' }),
    L(MON, 'p3', { id: 'lk', titre: 'Spécialiste', locked: true }),
    L('2026-12-01', 'p1', { id: 'c', titre: 'Science' }),
  ];
  const r = shiftDay(doc, MON, { type: 'conge', titre: 'Tempête de neige', action: 'shift' });
  assert.ok(r.ok, r.error);
  assert.equal(doc.calendarExceptions.find((e) => e.date === MON)?.titre, 'Tempête de neige');
  const by = Object.fromEntries(doc.lessons.map((l) => [l.id, `${l.date}|${l.slotId}`]));
  assert.equal(by.a, '2026-12-01|p1');
  assert.equal(by.b, '2026-12-01|p2');
  assert.equal(by.c, '2026-12-01|p3');
  assert.equal(by.lk, `${MON}|p3`);

  // Cancel mode leaves other days untouched
  const doc2 = baseDoc();
  doc2.lessons = [L(MON, 'p1', { id: 'a' }), L('2026-12-01', 'p1', { id: 'c' })];
  const rc = shiftDay(doc2, MON, { type: 'pedago', titre: 'Pédago', action: 'cancel' });
  assert.ok(rc.ok);
  assert.equal(rc.cancelled, 1);
  assert.equal(doc2.lessons.find((l) => l.id === 'a').statut, 'annulee');
  assert.equal(doc2.lessons.find((l) => l.id === 'c').date, '2026-12-01');

  // Rollback when shifting past end of year
  const doc3 = baseDoc();
  const last = doc3.year.fin;
  doc3.lessons = [L(last, 'p1', { id: 'z', titre: 'Dernière séance' })];
  const before = JSON.stringify({ lessons: doc3.lessons, ex: doc3.calendarExceptions });
  const fail = shiftDay(doc3, last, { type: 'conge', titre: 'Tempête', action: 'shift' });
  assert.equal(fail.ok, false);
  assert.equal(JSON.stringify({ lessons: doc3.lessons, ex: doc3.calendarExceptions }), before);
});

test('double blocks need adjacent periods (respecting morning & afternoon recesses) and move as a unit', () => {
  const doc = baseDoc();
  doc.lessons = [L(MON, 'p2', { id: 'd' })];
  assert.equal(setSpan(doc, 'd', 2).ok, false);
  doc.lessons = [L(MON, 'p4', { id: 'd' })];
  assert.equal(setSpan(doc, 'd', 2).ok, false); // afternoon recess r2 sits between p4 and p5
  doc.lessons = [L(MON, 'p1', { id: 'd' })];
  assert.ok(setSpan(doc, 'd', 2).ok);
  assert.equal(lessonAt(doc, MON, 'p2').id, 'd');
  doc.lessons.push(L(MON, 'p3', { id: 'x' }));
  assert.equal(moveLesson(doc, 'x', MON, 'p2').ok, false);
  const s = shiftFrom(doc, MON, 'p1');
  assert.ok(s.ok);
  assert.equal(doc.lessons.find((l) => l.id === 'd').date, '2026-12-01');
  assert.equal(doc.lessons.find((l) => l.id === 'd').slotId, 'p1');
});

test('move/copy respect locks, occupancy and inherit target template groupId on copy', () => {
  const doc = baseDoc();
  doc.groups.push({ id: 'g2', nom: '302', niveauIds: ['3'] });
  doc.timetable.template['3-p3'] = { catalogId: 'surveillance', locked: true, groupId: '' };
  doc.timetable.template['4-p1'] = { catalogId: 'francais', locked: false, groupId: 'g2' };
  doc.lessons = [L(MON, 'p1', { id: 'a', statut: 'faite', groupId: 'g1' }), L(MON, 'p2', { id: 'b' })];
  assert.equal(moveLesson(doc, 'a', MON, 'p2').ok, false);
  assert.equal(moveLesson(doc, 'a', '2026-12-02', 'p3').ok, false);
  const c = moveLesson(doc, 'a', '2026-12-03', 'p1', { copy: true });
  assert.ok(c.ok);
  assert.equal(c.lesson.statut, 'planifiee');
  assert.equal(c.lesson.groupId, 'g2');
  assert.equal(doc.lessons.length, 3);
});

test('template, duplicate week, routines and blank cleanup work safely', () => {
  const doc = baseDoc();
  doc.timetable.template['1-p1'] = { catalogId: 'francais', locked: false, groupId: '' };
  doc.lessons = [L(MON, 'p1', { id: 'keep', titre: 'Garder' })];
  const r = applyTemplate(doc);
  assert.ok(r.created > 30);
  assert.equal(doc.lessons.filter((l) => l.date === MON).length, 1);
  assert.equal(doc.lessons.find((l) => l.id === 'keep').titre, 'Garder');
  const dup = duplicateWeek(doc, MON, '2026-12-07');
  assert.equal(dup.created, 0);
  assert.equal(dup.skipped, 1);

  assert.equal(isBlankLesson(doc.lessons.find((l) => l.id === 'keep')), false);
  const cleaned = clearBlankLessons(doc);
  assert.ok(cleaned.removed > 30);
  assert.equal(doc.lessons.length, 1);
  assert.equal(doc.lessons[0].id, 'keep');

  const d2 = baseDoc();
  d2.lessons = [L(MON, 'p3', { id: 'r', titre: 'Causerie' }), L('2026-12-14', 'p3', { id: 'busy' })];
  const rt = createRoutine(d2, 'r');
  assert.ok(rt.created > 10 && rt.skipped >= 1);
  assert.equal(d2.lessons.find((l) => l.id === 'busy').routineId, '');
  const self = d2.lessons.find((l) => l.id === 'r');
  self.titre = 'Causerie du lundi';
  updateRoutineSeries(d2, rt.routine.id, self, MON);
  assert.ok(d2.lessons.filter((l) => l.routineId === rt.routine.id).every((l) => l.titre === 'Causerie du lundi'));
});

test('coverage decouples objectives from real status, avoids eval double-count and excludes non-school days', () => {
  const doc = baseDoc();
  const fraComp = competencesFor(cat, 'francais', ['3'])[0];
  const fra = fraComp.notions[0];
  const mat = competencesFor(cat, 'mathematique', ['3'])[0].notions[0];
  const sciComp = competencesFor(cat, 'science', ['3'])[0];
  const sci = sciComp.notions[0];
  doc.calendarExceptions.push({ date: '2026-12-01', type: 'conge', titre: 'Tempête' });
  doc.annualTargets.push({ id: 't', termId: 'e2', groupId: 'g1', niveauId: '3', notionIds: [sci.id], evalCompetenceIds: [sciComp.id] });
  doc.lessons = [
    L(MON, 'p1', { catalogId: 'francais', linkedCatalogIds: ['mathematique'], notionIds: [fra.id, mat.id], statut: 'faite', coverageAction: 'reinvesti', tagIds: ['evaluation'], groupId: 'g1' }),
    L(MON, 'p2', { notionIds: [sci.id], statut: 'annulee', groupId: 'g1' }),
    L('2026-12-01', 'p1', { catalogId: 'science', notionIds: [sci.id], statut: 'faite', coverageAction: 'vu', groupId: 'g1' }),
  ];
  const scope = { groupId: 'g1', niveauId: '3', termId: 'e2', from: doc.year.terms[1].debut, to: doc.year.terms[1].fin };
  const map = notionStatuses(doc, scope);
  assert.equal(map.get(fra.id), 'reinvesti');
  assert.equal(map.get(mat.id), 'reinvesti');
  // Target-only + cancelled + non-school-day lessons must NOT fake 'planifie' or 'vu'
  assert.equal(map.get(sci.id), undefined);
  assert.equal(targetNotionSet(doc, scope).has(sci.id), true);
  assert.equal(targetEvalSet(doc, scope).has(sciComp.id), true);
  assert.equal(notionStatuses(doc, { groupId: 'g1', niveauId: '4' }).get(fra.id), undefined);
  assert.equal(lessonsForNotion(doc, fra.id, scope).length, 1);

  const evalMap = evaluations(doc, cat, scope);
  assert.equal(evalMap.get(fra.competenceId).done, 1);
  // evalCompetenceIds must NOT inflate planned evaluation count
  assert.equal(evalMap.get(sciComp.id), undefined);

  const sum = termSummary(doc, cat, trackedSubjects(cat, doc), doc.year.terms[1], { groupId: 'g1', niveauId: '3', statuses: map, evalMap });
  assert.equal(sum.basedOnTargets, true);
  assert.equal(sum.targetCount, 1);
  assert.equal(sum.notions.a_voir, 1);
  assert.equal(sum.missingEvalTargets, 1);
  assert.equal(sum.lessons.faite, 1);
});

test('term indicator, monthGridStart and quebecHolidays compute accurate dates', () => {
  const doc = baseDoc();
  const info = termWeekInfo(doc, '2026-12-02');
  assert.equal(info.termIndex, 2);
  assert.equal(info.week, 4);
  assert.ok(info.total >= 14);
  // 2026-11-01 is Sunday -> starts Monday Nov 2; 2026-08-01 is Saturday -> starts Monday Aug 3
  assert.equal(monthGridStart('2026-11-01'), '2026-11-02');
  assert.equal(monthGridStart('2026-08-01'), '2026-08-03');
  assert.equal(monthGridStart('2026-12-01'), '2026-11-30');
  const holidays = quebecHolidays('2026-08-27', '2027-06-22');
  assert.equal(holidays.length, 5);
  assert.ok(holidays.some((h) => h.date === '2026-09-07' && h.titre.includes('Travail')));
  assert.ok(holidays.some((h) => h.date === '2027-05-24' && h.titre.includes('patriotes')));
});

test('import validation rejects bad terms, collisions, restores EVAL_TAG and purges orphan prepDone', () => {
  const doc = baseDoc();
  doc.year.terms[1].debut = doc.year.terms[0].debut;
  doc.lessons = [L(MON, 'p1', { id: 'a', notionIds: ['inconnue'] }), L(MON, 'p1', { id: 'b' })];
  const r = normalizeDoc(JSON.parse(JSON.stringify(doc)), cat);
  assert.ok(r.errors.some((e) => e.includes('chevauche')));
  assert.ok(r.errors.some((e) => e.includes('Collision')));
  assert.ok(r.warnings.some((w) => w.includes('inconnue')));

  const clean = baseDoc();
  clean.tagDefs = [{ id: 'custom', label: 'Perso', couleur: '#2563eb' }];
  clean.lessons = [L(MON, 'p1', { id: 'live', materiel: ['Cahier'] })];
  clean.prepDone = ['live|Cahier', 'deleted-id|Vieux'];
  clean.dayNotes[MON] = 'Photo scolaire';
  clean.weekMemos[MON] = 'Mémo semaine';
  clean.prepCustom[MON] = [{ id: 'pc1', text: 'Photocopies', done: false }];
  clean.timetable.template['1-p2'] = { catalogId: 'musique', locked: true, groupId: 'g1', note: 'Local 108' };
  const nr = normalizeDoc(JSON.parse(JSON.stringify(clean)), cat);
  assert.deepEqual(nr.errors, []);
  assert.ok(nr.doc.tagDefs.some((t) => t.id === EVAL_TAG));
  assert.deepEqual(nr.doc.prepDone, ['live|Cahier']);
  assert.equal(nr.doc.dayNotes[MON], 'Photo scolaire');
  assert.equal(nr.doc.weekMemos[MON], 'Mémo semaine');
  assert.equal(nr.doc.prepCustom[MON].length, 1);
  assert.equal(nr.doc.timetable.template['1-p2'].note, 'Local 108');
});

test('clone keeps structure but drops sessions, coverage, memos, notes and dated exceptions', () => {
  const doc = buildDemoDoc(cat, '2026-12-02');
  const c = cloneForNewYear(doc);
  assert.equal(c.lessons.length + c.annualTargets.length + c.calendarExceptions.length, 0);
  assert.deepEqual(c.dayNotes, {});
  assert.deepEqual(c.weekMemos, {});
  assert.deepEqual(c.prepCustom, {});
  assert.equal(c.year.libelle, '2027-2028');
  assert.deepEqual(c.timetable, doc.timetable);
  assert.deepEqual(normalizeDoc(c, cat).errors, []);
});

test('substitution HTML and plain-text email never leak private notes or excluded lessons', () => {
  const doc = baseDoc();
  doc.groups[0].nom = 'Classe 301';
  doc.dayNotes[MON] = 'Sortie biblio à 10 h 20';
  doc.timetable.template['1-p3'] = { catalogId: 'biblio_info', locked: true, groupId: 'g1', note: 'Remettre les livres' };
  doc.lessons = [
    L(MON, 'p1', { titre: 'Lecture', notes: 'public', privateNotes: 'SECRET-123' }),
    L(MON, 'p2', { titre: 'Exclue', includeSubstitution: false }),
  ];
  const proj = projectSubstitution(doc, cat, MON);
  const html = substitutionHtml(proj);
  const txt = substitutionText(proj);
  for (const out of [html, txt]) {
    assert.ok(out.includes('Classe 301'));
    assert.ok(out.includes('Sortie biblio à 10 h 20'));
    assert.ok(out.includes('Remettre les livres'));
    assert.ok(out.includes('Lecture'));
    assert.ok(!out.includes('SECRET-123'));
    assert.ok(!out.includes('Exclue'));
  }
  const complete = projectSubstitution(doc, cat, MON, { includeAll: true });
  assert.ok(substitutionHtml(complete).includes('Exclue'));
  assert.equal(complete.excluded.length, 0);
});

test('store: undo, quota errors keep last state, demo never persisted', () => {
  const storage = memStorage();
  const errors = [];
  const store = createStore(baseDoc(), storage, { onError: (e) => errors.push(e) });
  store.update((d) => { d.lessons.push(L(MON, 'p1', { id: 'a' })); }, { undoLabel: 'ajout' });
  assert.equal(store.get().lessons.length, 1);
  assert.equal(store.undo(), 'ajout');
  assert.equal(JSON.parse(storage.m.get('maplanif.v1')).lessons.length, 0);
  storage.setItem = () => { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; };
  assert.equal(store.update((d) => { d.lessons.push(L(MON, 'p2')); }).ok, false);
  assert.equal(store.get().lessons.length, 0);
  assert.match(errors[0], /plein/);
  let writes = 0;
  storage.setItem = () => { writes++; };
  store.enterDemo(buildDemoDoc(cat, '2026-12-02'));
  store.update((d) => { d.ideas = []; });
  assert.equal(writes, 0);
  store.exitDemo();
  assert.equal(store.get().lessons.length, 0);
});

test('ideaToLesson supports keepIdea option; search returns grouped lessons, ideas and notions', () => {
  const doc = baseDoc();
  doc.timetable.template['1-p2'] = { catalogId: 'mathematique', locked: false, groupId: 'g1' };
  doc.ideas = [
    { id: 'i', titre: 'Rallye', catalogId: 'francais', notes: '' },
    { id: 'i2', titre: 'Jeu sans matière', catalogId: '', notes: '' },
  ];
  assert.ok(ideaToLesson(doc, 'i', MON, 'p1', '', { keepIdea: true }).ok);
  assert.equal(doc.ideas.length, 2);
  const inherited = ideaToLesson(doc, 'i2', MON, 'p2');
  assert.ok(inherited.ok);
  assert.equal(inherited.lesson.catalogId, 'mathematique');
  assert.equal(doc.ideas.length, 1);
  const res = search(doc, cat, 'ralLYE');
  assert.equal(res[0].kind, 'lesson');
  assert.ok(res.some((r) => r.kind === 'idea'));
  assert.ok(search(doc, cat, 'decodage').some((r) => r.kind === 'notion'));
  assert.equal(addDays(MON, 7), '2026-12-07');
  saveDoc(memStorage(), doc);
});

test('search prioritizes titles and the active level, and indexes linked notions and group names', () => {
  const doc = baseDoc();
  doc.profile.niveauIds = ['3', '6'];
  doc.groups[0].nom = 'Groupe Soleil';
  doc.lessons = [
    L('2026-09-01', 'p1', { id: 'title', titre: 'Les fractions', groupId: doc.groups[0].id }),
    L('2026-12-01', 'p1', { id: 'notes', titre: 'Atelier', notes: 'fractions' }),
    L('2026-12-01', 'p2', { id: 'linked', titre: 'Lecture', notionIds: ['fra_l_2'] }),
  ];
  assert.equal(search(doc, cat, 'fractions', 25, '2026-12-01')[0].id, 'title');
  assert.ok(search(doc, cat, 'groupe soleil').some((r) => r.id === 'title'));
  assert.ok(search(doc, cat, 'expression', 25, '2026-12-01', { niveauId: '3', expanded: true }).some((r) => r.id === 'linked'));
  assert.ok(search(doc, cat, 'expression', 25, '2026-12-01', { niveauId: '3', expanded: true }).some((r) => r.id === 'fra_l_2'));
  assert.ok(search(doc, cat, "d'histoires", 25, '2026-12-01', { expanded: true }).some((r) => r.id === 'pre_lan_6'));
  const pronouns = search(doc, cat, 'pronom', 25, '2026-12-01', { niveauId: '3', expanded: true });
  assert.ok(pronouns.findIndex((r) => r.id === 'fra_g_1') < pronouns.findIndex((r) => r.id === 'fra_l_7'));
  assert.equal(search(doc, cat, 'orthographe', 25, '2026-12-01', { niveauId: '3' }).find((r) => r.kind === 'notion').id, 'fra_g_10');
});

test('search can expose results beyond the initial group limits', () => {
  const doc = baseDoc();
  doc.lessons = Array.from({ length: 10 }, (_, i) => L(MON, 'p1', { id: `lesson-${i}`, titre: 'Décodage' }));
  doc.ideas = Array.from({ length: 5 }, (_, i) => ({ id: `idea-${i}`, titre: 'Décodage', notes: '', catalogId: '' }));
  const initial = search(doc, cat, 'décodage');
  const expanded = search(doc, cat, 'décodage', 25, MON, { expanded: true });
  assert.equal(initial.filter((r) => r.kind === 'lesson').length, 9);
  assert.equal(initial.filter((r) => r.kind === 'idea').length, 4);
  assert.equal(expanded.filter((r) => r.kind === 'lesson').length, 10);
  assert.equal(expanded.filter((r) => r.kind === 'idea').length, 5);
  assert.ok(expanded.length > initial.length);
});

test('tracked subjects follow the selected group without losing subjects used in its lessons', () => {
  const doc = baseDoc();
  const first = doc.groups[0];
  first.subjectIds = ['francais'];
  first.subjectIdsConfigured = true;
  doc.groups.push({ id: 'g2', nom: 'Autre', niveauIds: ['3'], subjectIds: ['mathematique'], subjectIdsConfigured: true });
  doc.lessons = [
    L(MON, 'p1', { catalogId: 'science', groupId: first.id }),
    L(MON, 'p2', { catalogId: 'arts_plastiques', groupId: 'g2' }),
  ];
  const subjects = trackedSubjects(cat, doc, '', first.id).map((s) => s.id);
  assert.ok(subjects.includes('francais'));
  assert.ok(!subjects.includes('mathematique'));
  assert.ok(subjects.includes('science'));
  assert.ok(!subjects.includes('arts_plastiques'));
});

test('shiftFrom with sameSubject respects both subject and groupId in multi-group setup', () => {
  const doc = baseDoc();
  doc.groups.push({ id: 'g2', nom: '302', niveauIds: ['3'] });
  doc.timetable.template['1-p1'] = { catalogId: 'mathematique', locked: false, groupId: 'g1' };
  doc.timetable.template['1-p2'] = { catalogId: 'mathematique', locked: false, groupId: 'g2' };
  doc.timetable.template['2-p1'] = { catalogId: 'mathematique', locked: false, groupId: 'g1' };
  doc.timetable.template['3-p1'] = { catalogId: 'mathematique', locked: false, groupId: 'g1' };
  doc.lessons = [
    L(MON, 'p1', { id: 'm1', catalogId: 'mathematique', groupId: 'g1' }),
    L(MON, 'p2', { id: 'g2m', catalogId: 'mathematique', groupId: 'g2' }),
    L('2026-12-01', 'p1', { id: 'm2', catalogId: 'mathematique', groupId: 'g1' }),
  ];
  const r = shiftFrom(doc, MON, 'p1', { sameSubject: true });
  assert.ok(r.ok, r.error);
  const by = Object.fromEntries(doc.lessons.map((l) => [l.id, `${l.date}|${l.slotId}`]));
  assert.equal(by.g2m, `${MON}|p2`);
  assert.equal(by.m1, '2026-12-01|p1');
  assert.equal(by.m2, '2026-12-02|p1');
});

test('multiSubstitutionHtml outputs one section per school day without private notes', () => {
  const doc = baseDoc();
  doc.lessons = [
    L(MON, 'p1', { titre: 'Jour 1', privateNotes: 'PRIVE1' }),
    L('2026-12-01', 'p1', { titre: 'Jour 2', privateNotes: 'PRIVE2' }),
  ];
  const html = multiSubstitutionHtml(doc, cat, MON, '2026-12-01');
  assert.ok(html.includes('Jour 1') && html.includes('Jour 2'));
  assert.ok(!html.includes('PRIVE1') && !html.includes('PRIVE2'));
  assert.equal((html.match(/class="print-sub"/g) || []).length, 2);
});

test('catalog preserves bulletin roll-ups, Math C2 aliases and stable CCQ references', () => {

  // fra_langue is a knowledge wing rolling up to fra_ecrire on report card
  const fraLangue = cat.competenceById.get('fra_langue');
  assert.equal(isBulletinEvaluable(cat, fraLangue, '4'), false);
  assert.equal(bulletinCompetenceId(cat, 'fra_langue'), 'fra_ecrire');

  // Legacy Math C2 split aliases normalize cleanly to mat_c2 without warnings
  const legacy = baseDoc();
  legacy.lessons = [L(MON, 'p1', { catalogId: 'mathematique', competenceIds: ['mat_c2_arith'], tagIds: [EVAL_TAG] })];
  legacy.annualTargets = [{ id: 't1', termId: 'e1', groupId: 'g1', niveauId: '3', notionIds: [], evalCompetenceIds: ['mat_c2_geo'] }];
  const norm = normalizeDoc(JSON.parse(JSON.stringify(legacy)), cat);
  assert.deepEqual(norm.errors, []);
  assert.deepEqual(norm.warnings, []);
  assert.deepEqual(norm.doc.lessons[0].competenceIds, ['mat_c2']);
  assert.deepEqual(norm.doc.annualTargets[0].evalCompetenceIds, ['mat_c2']);

  // Evaluation tagged on a fra_langue notion counts under fra_ecrire
  const doc = baseDoc();
  const langNotion = fraLangue.notions.find((n) => n.niveaux.includes('3'));
  doc.lessons = [L(MON, 'p1', { catalogId: 'francais', notionIds: [langNotion.id], tagIds: [EVAL_TAG], statut: 'faite' })];
  const ev = evaluations(doc, cat, { niveauId: '3' });
  assert.equal(ev.get('fra_ecrire')?.done, 1);
  assert.equal(lessonsForCompetenceEval(doc, cat, 'fra_ecrire', { niveauId: '3' }).length, 1);

  // CCQ 2024 cycle-specific competence names and preserved notion references
  const ccq1 = competencesFor(cat, 'ccq', ['1']);
  const ccq5 = competencesFor(cat, 'ccq', ['5']);
  assert.notEqual(ccq1[0].nom, ccq5[0].nom);
  assert.ok(ccq1.flatMap((c) => c.notions).some((n) => n.id === 'ccq_es_1'));
  assert.ok(ccq5.flatMap((c) => c.notions).some((n) => n.id === 'ccq_es_5'));

  // Préscolaire detection
  const pre = defaultDoc(cat, '2026-12-01');
  pre.profile.roleId = 'prescolaire';
  pre.profile.niveauIds = ['presco5'];
  assert.equal(isPrescolaire(cat, pre), true);
});

test('curriculum profiles expose traceable preschool, physical education and ILSS content', () => {
  const accueil = defaultDoc(cat, MON, 'accueil_primaire');
  assert.deepEqual(profileSubjectIds(cat, accueil), ['ilss_primaire', 'mathematique']);
  accueil.groups[0].subjectIds = ['mathematique'];
  accueil.groups[0].subjectIdsConfigured = true;
  assert.deepEqual(profileSubjectIds(cat, accueil), ['mathematique']);
  accueil.groups[0].subjectIds = [];
  assert.deepEqual(profileSubjectIds(cat, accueil), []);
  for (const subject of cat.subjects) {
    assert.ok(subject.references?.length && subject.references.every((id) => cat.references[id]?.url.startsWith('https://')), subject.id);
    assert.ok(subject.competences.some((c) => c.criteres?.length), subject.id);
    for (const c of subject.competences) {
      for (const n of c.notions) {
        if (n.reference) assert.ok(cat.references[n.reference.id]?.url && n.reference.repere, n.id);
      }
    }
  }
  const presco = defaultDoc(cat, MON, 'prescolaire');
  const domains = trackedSubjects(cat, presco);
  assert.equal(domains.length, 5);
  for (const subject of domains) {
    const notions = subject.competences.flatMap((c) => c.notions);
    assert.ok(notions.length);
    assert.ok(notions.every((n) => n.portee?.presco4 && n.portee?.presco5 && n.portee.presco4 !== n.portee.presco5), subject.id);
  }
  for (const [role, subjectId, firstLevel] of [
    ['specialiste_eps', 'eps', '1'],
    ['accueil_primaire', 'ilss_primaire', '1'],
  ]) {
    const doc = defaultDoc(cat, MON, role);
    assert.deepEqual(doc.profile.niveauIds, [firstLevel]);
    assert.deepEqual(profileSubjectIds(cat, doc), role === 'accueil_primaire' ? ['ilss_primaire', 'mathematique'] : [subjectId]);
    const subject = cat.subjectById.get(subjectId);
    assert.ok(competencesFor(cat, subjectId, [firstLevel]).some((c) => c.notions.length));
    assert.ok(subject.references.length && subject.references.every((id) => cat.references[id]?.url.startsWith('https://')));
    assert.ok(subject.competences.some((c) => c.criteres?.length));
    if (role.startsWith('accueil')) assert.ok(subject.paliers?.length);
  }
  assert.ok(!selectableEntries(cat, baseDoc()).flatMap((g) => g.items).some((s) => s.id.startsWith('ilss_')));
});

test('default group subjects follow levels until a teacher makes an explicit choice', () => {
  const doc = defaultDoc(cat, MON);
  assert.ok(!profileSubjectIds(cat, doc).includes('univers_social'));
  doc.profile.niveauIds = ['3'];
  doc.groups[0].niveauIds = ['3'];
  const roundTrip = normalizeDoc(normalizeDoc(doc, cat).doc, cat).doc;
  assert.ok(profileSubjectIds(cat, roundTrip).includes('univers_social'));
  roundTrip.groups[0].subjectIds = [];
  roundTrip.groups[0].subjectIdsConfigured = true;
  const saved = normalizeDoc(roundTrip, cat).doc;
  assert.deepEqual(profileSubjectIds(cat, saved), []);
  saved.groups.push({ id: 'g2', nom: 'Autre', niveauIds: ['3'] });
  assert.ok(profileSubjectIds(cat, saved).includes('univers_social'));
});

test('store supports redo stack and clears redo after a new commit', () => {
  const store = createStore(baseDoc(), memStorage());
  store.update((d) => { d.lessons.push(L(MON, 'p1', { id: 'a', titre: 'A' })); }, { undoLabel: 'ajout A' });
  assert.equal(store.canUndo(), true);
  assert.equal(store.canRedo(), false);
  assert.equal(store.undo(), 'ajout A');
  assert.equal(store.get().lessons.length, 0);
  assert.equal(store.canRedo(), true);
  assert.equal(store.redo(), 'ajout A');
  assert.equal(store.get().lessons.length, 1);
  assert.equal(store.canRedo(), false);
  // Undo then commit new edit clears future
  store.undo();
  store.update((d) => { d.lessons.push(L(MON, 'p2', { id: 'b', titre: 'B' })); }, { undoLabel: 'ajout B' });
  assert.equal(store.canRedo(), false);
});

test('swapLessons, shiftDay blank absorption & includeLocked, follow-up, lessonToIdea, markDayDone', () => {
  const doc = baseDoc();
  doc.lessons = [
    L(MON, 'p1', { id: 'a', titre: 'Français', catalogId: 'francais', materiel: ['Livre'] }),
    L(MON, 'p2', { id: 'b', titre: 'Math', catalogId: 'mathematique' }),
    L(MON, 'p3', { id: 'lk', titre: 'Fixe', locked: true }),
  ];
  const sw = moveLesson(doc, 'a', MON, 'p2', { swap: true });
  assert.ok(sw.ok && sw.swapped);
  assert.equal(doc.lessons.find((x) => x.id === 'a').slotId, 'p2');
  assert.equal(doc.lessons.find((x) => x.id === 'b').slotId, 'p1');
  assert.equal(swapLessons(doc, 'a', 'lk').ok, false);

  // 2P ↔ 2P double-block swap across two days, plus 1P ↔ 2P cross-day & adjacent same-day flip
  const dSwap = baseDoc();
  dSwap.lessons = [
    L(MON, 'p1', { id: 'dbl1', titre: 'Atelier 1', span: 2 }),
    L('2026-12-01', 'p1', { id: 'dbl2', titre: 'Atelier 2', span: 2 }),
  ];
  const sw2 = moveLesson(dSwap, 'dbl1', '2026-12-01', 'p1', { swap: true });
  assert.ok(sw2.ok && sw2.swapped);
  assert.equal(dSwap.lessons.find((x) => x.id === 'dbl1').date, '2026-12-01');
  assert.equal(dSwap.lessons.find((x) => x.id === 'dbl2').date, MON);

  // 1P ↔ 2P across days (succeeds when 2P target slot has free adjacent period, refused before recess)
  const dMixed = baseDoc();
  dMixed.lessons = [
    L(MON, 'p1', { id: 'm2p', span: 2 }),
    L('2026-12-01', 'p1', { id: 'm1p', span: 1 }),
    L('2026-12-01', 'p4', { id: 'mBlock', span: 1 }),
  ];
  const swCross = moveLesson(dMixed, 'm2p', '2026-12-01', 'p1', { swap: true });
  assert.ok(swCross.ok && swCross.swapped);
  assert.equal(dMixed.lessons.find((x) => x.id === 'm2p').date, '2026-12-01');
  assert.equal(dMixed.lessons.find((x) => x.id === 'm1p').date, MON);
  assert.equal(moveLesson(dMixed, 'm2p', '2026-12-01', 'p4', { swap: true }).ok, false); // recess blocks p4+p5

  // Adjacent same-day 1P ↔ 2P flips cleanly inside combined 3-period footprint without overlap
  const dAdj = baseDoc();
  dAdj.timetable.periods = [
    { id: 'p1', type: 'periode', debut: '08:00', fin: '09:00' },
    { id: 'p2', type: 'periode', debut: '09:00', fin: '10:00' },
    { id: 'p3', type: 'periode', debut: '10:00', fin: '11:00' },
  ];
  dAdj.lessons = [
    L(MON, 'p1', { id: 's1', span: 1 }),
    L(MON, 'p2', { id: 's2', span: 2 }),
  ];
  const swAdj = moveLesson(dAdj, 's1', MON, 'p2', { swap: true });
  assert.ok(swAdj.ok && swAdj.swapped);
  assert.equal(dAdj.lessons.find((x) => x.id === 's2').slotId, 'p1');
  assert.equal(dAdj.lessons.find((x) => x.id === 's1').slotId, 'p3');
  const swAdjBack = moveLesson(dAdj, 's2', MON, 'p3', { swap: true });
  assert.ok(swAdjBack.ok && swAdjBack.swapped);
  assert.equal(dAdj.lessons.find((x) => x.id === 's1').slotId, 'p1');
  assert.equal(dAdj.lessons.find((x) => x.id === 's2').slotId, 'p2');

  // Follow-up marks original done & schedules "Suite — …"
  const fu = createFollowUpLesson(doc, 'a', { markDone: true });
  assert.ok(fu.ok);
  assert.equal(doc.lessons.find((x) => x.id === 'a').statut, 'faite');
  assert.equal(fu.lesson.titre, 'Suite — Français');
  assert.equal(fu.lesson.coverageAction, 'reinvesti');

  // markDayDone marks remaining planned non-blank lessons done (b, lk, and follow-up placed on MON)
  const md = markDayDone(doc, MON);
  assert.equal(md.count, 3);

  // lessonToIdea refuses locked, moves unlocked to ideas
  assert.equal(lessonToIdea(doc, 'lk').ok, false);
  assert.ok(lessonToIdea(doc, 'b').ok);
  assert.equal(doc.ideas[0].titre, 'Math');

  // shiftDay absorbs untouched blank placeholders and supports includeLocked
  const d2 = baseDoc();
  d2.lessons = [
    L(MON, 'p1', { id: 'prep', titre: 'Atelier' }),
    L(MON, 'p2', { id: 'blank1', catalogId: 'francais' }),
    L(MON, 'p3', { id: 'locked1', titre: 'Spécialiste', locked: true }),
    L('2026-12-01', 'p1', { id: 'blank2', catalogId: 'mathematique' }),
  ];
  const r = shiftDay(d2, MON, { type: 'conge', titre: 'Tempête', action: 'shift', includeLocked: true, absorbBlanks: true });
  assert.ok(r.ok);
  assert.equal(r.absorbedBlanks, 2);
  assert.equal(d2.lessons.some((x) => x.id === 'blank1' || x.id === 'blank2'), false);
  assert.equal(d2.lessons.find((x) => x.id === 'prep').date, '2026-12-01');
  assert.equal(d2.lessons.find((x) => x.id === 'locked1').locked, false);

  // Rapid burst helpers & starter template
  assert.ok(nextPlannableCell(d2, MON, 'p1'));
  assert.equal(lastLessonBefore(d2, '2026-12-02', 'p1', 'francais'), null);
  const tpl = suggestedTemplate(cat, baseDoc());
  assert.ok(Object.keys(tpl).length >= 20);
  assert.ok(Object.values(tpl).some((c) => c.catalogId === 'eps'));
});

test('holidayRanges, schoolDayCount, groupCoverageCounts, omniscient search & enriched substitution', () => {
  const doc = baseDoc();
  doc.groups.push({ id: 'g2', nom: '302', niveauIds: ['3'] });
  const { fetes, relache } = holidayRanges(doc.year.debut, doc.year.fin);
  assert.ok(fetes && relache);
  assert.ok(schoolDayCount(doc) > 180);

  const fraN = competencesFor(cat, 'francais', ['3'])[0].notions[0];
  doc.weekMemos[MON] = 'Mots de dictée semaine 12';
  doc.weekMemoInSub[MON] = true;
  doc.dayNotes[MON] = 'Répétition chorale 13 h';
  doc.lessons = [
    L(MON, 'p1', {
      titre: 'Projet historique',
      catalogId: 'francais',
      linkedCatalogIds: ['univers_social'],
      notionIds: [fraN.id],
      materiel: ['Cahier bleu', 'Cartes'],
      tagIds: [EVAL_TAG],
      statut: 'faite',
      groupId: 'g1',
      privateNotes: 'NE-PAS-MONTRER',
    }),
    L(MON, 'p2', { titre: 'Test secret', includeSubstitution: false, groupId: 'g1' }),
  ];

  // Multi-group coverage counts
  const gc = groupCoverageCounts(doc, fraN.id, { niveauId: '3' });
  assert.deepEqual(gc, { seen: 1, total: 2 });

  // Omniscient search finds memos, dayNotes, linked subjects (both positional & options-object signatures)
  assert.ok(search(doc, cat, 'dictee').some((r) => r.kind === 'memo'));
  assert.ok(search(doc, cat, 'chorale').some((r) => r.kind === 'dayNote'));
  assert.ok(search(doc, cat, 'univers social').some((r) => r.kind === 'lesson'));
  assert.ok(search(doc, cat, 'decodage', { groupId: 'g1', niveauId: '3' }).some((r) => r.kind === 'notion'));

  // Enriched substitution includes linked subject, tags, material summary, weekMemo & Plan B without leaking private notes or excluded title
  const proj = projectSubstitution(doc, cat, MON, { groupId: 'g1' });
  const html = substitutionHtml(proj);
  const txt = substitutionText(proj);
  for (const out of [html, txt]) {
    assert.ok(out.includes('Univers social'));
    assert.ok(out.includes('Mots de dictée semaine 12'));
    assert.ok(out.includes('Cahier bleu'));
    assert.ok(out.includes('Évaluation'));
    assert.ok(out.includes('Plan B'));
    assert.ok(!out.includes('NE-PAS-MONTRER'));
    assert.ok(!out.includes('Test secret'));
  }
  assert.ok(html.includes('Retour de la personne suppléante'));
});

test('annual planner: annualThemes normalization, multiniveau sharing, termCapacity, spiral and keepAnnualTargets clone', () => {
  const demo = buildDemoDoc(cat, '2026-12-04');
  assert.equal(demo.annualTargets.length, 3);
  assert.ok(demo.annualThemes.length >= 4);

  // termCapacity calculates real school days and automatic calendar milestones
  const cap1 = termCapacity(demo, demo.year.terms[0], '4');
  const cap2 = termCapacity(demo, demo.year.terms[1], '4');
  const cap3 = termCapacity(demo, demo.year.terms[2], '4');
  assert.ok(cap1.days > 35 && cap1.days < 55);
  assert.ok(!cap1.milestones.includes('Fêtes')); // Fête du Travail in Sept must not trigger winter Fêtes
  assert.ok(cap2.milestones.includes('Fêtes'));
  assert.ok(cap3.milestones.includes('Relâche'));
  assert.ok(cap3.milestones.includes('Épreuves MEQ'));
  assert.ok(!termCapacity(demo, demo.year.terms[2], '3').milestones.includes('Épreuves MEQ'));

  // Multiniveau shared theme (niveauId === '') appears for both levels & sorts chronologically
  const doc = baseDoc();
  doc.profile.niveauIds = ['3', '4'];
  doc.annualThemes = [
    { id: 't2', termId: 'e1', groupId: 'g1', niveauId: '', titre: 'Projet novembre', periode: 'Nov–Déc', note: 'Album', couleur: '#2563eb', notionIds: [] },
    { id: 't1', termId: 'e1', groupId: 'g1', niveauId: '', titre: 'Rentrée classe', periode: 'Sept–Oct', note: '', couleur: '#4338ca', notionIds: [] },
  ];
  const norm = normalizeDoc(JSON.parse(JSON.stringify(doc)), cat);
  assert.deepEqual(norm.errors, []);
  const th3 = themesFor(norm.doc, { termId: 'e1', groupId: 'g1', niveauId: '3' });
  const th4 = themesFor(norm.doc, { termId: 'e1', groupId: 'g1', niveauId: '4' });
  assert.equal(th3.length, 2);
  assert.equal(th4.length, 2);
  assert.equal(th3[0].titre, 'Rentrée classe');

  // Spiral notionTermIndices
  const fraN = competencesFor(cat, 'francais', ['3'])[0].notions[0];
  doc.annualTargets = [
    { id: 'o1', termId: 'e1', groupId: 'g1', niveauId: '3', notionIds: [fraN.id], evalCompetenceIds: [] },
    { id: 'o3', termId: 'e3', groupId: 'g1', niveauId: '3', notionIds: [fraN.id], evalCompetenceIds: [] },
  ];
  assert.deepEqual(notionTermIndices(doc, fraN.id, { groupId: 'g1', niveauId: '3' }), [0, 2]);

  // cloneForNewYear({ keepAnnualTargets: true }) preserves annualTargets & annualThemes
  const kept = cloneForNewYear(demo, { keepAnnualTargets: true });
  assert.equal(kept.annualTargets.length, demo.annualTargets.length);
  assert.equal(kept.annualThemes.length, demo.annualThemes.length);
  assert.equal(kept.lessons.length, 0);
  assert.deepEqual(normalizeDoc(kept, cat).errors, []);
});

test('all applicable subjects remain tracked despite legacy choices, alongside custom specialists', () => {
  const doc = baseDoc();
  doc.year.debut = '2026-08-31'; // Monday (Week A)
  doc.year.fin = '2027-06-22';
  doc.year.terms[0].debut = '2026-08-31';
  doc.year.terms[2].fin = '2027-06-22';

  // An old export cannot hide applicable subjects from the annual plan.
  doc.profile.subjectIds = ['francais', 'mathematique', 'inconnu'];
  doc.customBlocks = [
    { id: 'spec_eps', nom: 'Éducation physique', couleur: '#ea580c', verrouillable: true, specialist: true },
    { id: 'perso_1', nom: 'Club lecture', couleur: '#0d9488', verrouillable: false, specialist: false },
  ];
  doc.timetable.template = {
    '1-p1': { catalogId: 'spec_eps', locked: true, groupId: 'g1', freq: 'biweekly_a', note: 'Gymnase' },
    '1-p2': { catalogId: 'francais', locked: false, groupId: 'g1', freq: 'biweekly_b' },
    '2-p1': { catalogId: 'mathematique', locked: false, groupId: 'g1', freq: 'invalid_freq' },
  };

  const { doc: norm, errors } = normalizeDoc(JSON.parse(JSON.stringify(doc)), cat);
  assert.deepEqual(errors, []);
  const required = ['als', 'art_dramatique', 'arts_plastiques', 'ccq', 'danse', 'eps', 'francais', 'mathematique', 'musique', 'science', 'univers_social'];
  assert.deepEqual(profileSubjectIds(cat, norm).sort(), required);
  assert.deepEqual(trackedSubjects(cat, norm).map((s) => s.id).sort(), required);
  assert.deepEqual(profileSubjectIds(cat, defaultDoc(cat, MON, 'specialiste_als')), ['als']);
  assert.equal(norm.timetable.template['1-p1'].freq, 'biweekly_a');
  assert.equal(norm.timetable.template['2-p1'].freq, undefined);

  const specEntry = entryOf(cat, norm, 'spec_eps');
  assert.equal(specEntry.specialist, true);
  assert.equal(specEntry.couleur, '#ea580c');

  const groups = selectableEntries(cat, norm);
  assert.deepEqual(groups.find((g) => g.label === 'Matières du profil')?.items.map((x) => x.id).sort(), required);
  assert.deepEqual(groups.find((g) => g.label === 'Spécialistes (hors tâche)')?.items.map((x) => x.id), ['spec_eps']);
  assert.deepEqual(groups.find((g) => g.label === 'Blocs perso')?.items.map((x) => x.id), ['perso_1']);

  // Week A (2026-08-31) vs Week B (2026-09-07, next Monday; note 2026-09-08 is Tuesday, check Monday 2026-09-14 = Week A)
  const monA = '2026-08-31';
  const monB = '2026-09-07';
  const monA2 = '2026-09-14';
  assert.equal(weekParity(norm, monA), 'A');
  assert.equal(weekParity(norm, monB), 'B');
  assert.equal(weekParity(norm, monA2), 'A');

  assert.equal(templateCellForDate(norm, monA, 'p1')?.catalogId, 'spec_eps');
  assert.equal(templateCellForDate(norm, monB, 'p1'), null);
  assert.equal(cellBlocked(norm, monA, 'p1'), true);
  assert.equal(cellBlocked(norm, monB, 'p1'), false);

  assert.equal(templateCellForDate(norm, monA, 'p2'), null);
  assert.equal(templateCellForDate(norm, monB, 'p2')?.catalogId, 'francais');

  const res = applyTemplate(norm, monA, addDays(monA2, 0));
  assert.ok(res.ok);
  // biweekly_b p2 on monB only (monB is a school day since no exceptions in baseDoc)
  const p2MonA = lessonAt(norm, monA, 'p2');
  const p2MonB = lessonAt(norm, monB, 'p2');
  assert.equal(p2MonA, null);
  assert.equal(p2MonB?.catalogId, 'francais');
  // locked specialist never gets materialized as an editable lesson
  assert.equal(lessonAt(norm, monA, 'p1'), null);

  // Substitution sheet includes locked specialist on Week A only, never on Week B
  const subA = projectSubstitution(norm, cat, monA, { groupId: 'g1' });
  const subB = projectSubstitution(norm, cat, monB, { groupId: 'g1' });
  assert.equal(subA.fixes.length, 1);
  assert.equal(subA.fixes[0].matiere, 'Éducation physique');
  assert.equal(subB.fixes.length, 0);
});

test('four-term setting preserves annual data, round-trips and protects the last term on reduction', () => {
  const doc = baseDoc();
  const initial = structuredClone(doc.year.terms);
  assert.equal(initial.length, 3);
  assert.equal(setYearTermCount(doc, 4), '');
  const e4 = doc.year.terms.at(-1);
  assert.deepEqual(doc.year.terms.slice(0, 2), initial.slice(0, 2));
  assert.equal(doc.year.terms[2].debut, initial[2].debut);
  assert.equal(addDays(doc.year.terms[2].fin, 3), e4.debut);
  assert.equal(e4.fin, initial[2].fin);
  assert.equal(termWeekInfo(doc, e4.debut).termIndex, 4);
  assert.ok(termCapacity(doc, e4, '4').milestones.includes('Épreuves MEQ'));
  assert.ok(!termCapacity(doc, doc.year.terms[2], '4').milestones.includes('Épreuves MEQ'));

  const target = { id: 'obj4', termId: e4.id, groupId: 'g1', niveauId: '3', notionIds: ['ccq_es_3'], evalCompetenceIds: [] };
  doc.annualTargets.push(target);
  const imported = normalizeDoc(JSON.parse(JSON.stringify(doc)), cat);
  assert.deepEqual(imported.errors, []);
  assert.deepEqual(imported.doc.year.terms, doc.year.terms);
  const cloned = cloneForNewYear(imported.doc, { keepAnnualTargets: true });
  assert.equal(cloned.year.terms.at(-1).id, cloned.annualTargets[0].termId);
  assert.deepEqual(validateYear(cloned.year), []);
  assert.notEqual(setYearTermCount(doc, 3), '');
  assert.equal(doc.year.terms.length, 4);
  assert.deepEqual(target.notionIds, ['ccq_es_3']);

  target.notionIds = [];
  doc.annualThemes.push({ id: 'theme4', termId: e4.id, titre: 'Projet' });
  assert.notEqual(setYearTermCount(doc, 3), '');
  doc.annualThemes = [];
  assert.equal(setYearTermCount(doc, 3), '');
  assert.deepEqual(doc.year.terms, initial);
  assert.deepEqual(doc.annualTargets, []);
});

test('visit counts and manual mastery stay independent and scoped to group, level and school year', () => {
  const doc = baseDoc();
  const notionId = 'ccq_es_3';
  doc.groups.push({ id: 'g2', nom: 'Deuxième groupe', niveauIds: ['3', '4'] });
  doc.calendarExceptions.push({ date: '2026-12-02', type: 'pedago', titre: 'Pédago' });
  doc.lessons = [
    L(MON, 'p1', { groupId: 'g1', notionIds: [notionId, notionId], statut: 'faite' }),
    L(MON, 'p2', { groupId: 'g2', niveauIds: ['3'], notionIds: [notionId], statut: 'faite', coverageAction: 'reinvesti' }),
    L(MON, 'p3', { groupId: 'g2', niveauIds: ['4'], notionIds: [notionId], statut: 'faite' }),
    L('2026-12-01', 'p1', { groupId: 'g1', notionIds: [notionId], statut: 'annulee' }),
    L('2026-12-01', 'p2', { groupId: 'g1', notionIds: [notionId] }),
    L('2026-12-02', 'p1', { groupId: 'g1', notionIds: [notionId], statut: 'faite' }),
    L('2027-06-28', 'p1', { groupId: 'g1', notionIds: [notionId], statut: 'faite' }),
  ];
  const scope = { groupId: 'g1', niveauId: '3' };
  assert.equal(notionVisitCounts(doc, scope).get(notionId), 1);
  assert.equal(notionVisitCounts(doc, { niveauId: '3' }).get(notionId), 2);
  assert.equal(notionMasteryInScope(doc, scope).counts.has(notionId), false);

  setNotionMastery(doc, { ...scope, notionId }, true);
  doc.notionMastery.push({ ...scope, notionId });
  doc.preferences.view = 'dashboard';
  doc.notionMastery.push({ ...scope, notionId, groupId: 'no-such-group' });
  const restored = normalizeDoc(JSON.parse(JSON.stringify(doc)), cat);
  assert.deepEqual(restored.errors, []);
  assert.equal(restored.doc.preferences.view, 'dashboard');
  assert.match(restored.warnings.join(' '), /1 statut\(s\) « Acquis » ignoré/);
  assert.deepEqual(restored.doc.notionMastery, [{ ...scope, notionId }]);
  const aggregate = notionMasteryInScope(restored.doc, { niveauId: '3' });
  assert.equal(aggregate.groupId, '');
  assert.equal(aggregate.total, 2);
  assert.equal(aggregate.counts.get(notionId), 1);
  assert.equal(notionMasteryInScope(restored.doc, { niveauId: '4' }).counts.has(notionId), false);
  assert.equal(notionVisitCounts(restored.doc, scope).get(notionId), 1);
  assert.deepEqual(cloneForNewYear(restored.doc, { keepAnnualTargets: true }).notionMastery, []);

  setNotionMastery(restored.doc, { ...scope, notionId }, false);
  assert.equal(notionMasteryInScope(restored.doc, scope).counts.has(notionId), false);
});

test('annual planner assigns one notion to the selected term without a bulk option', async () => {
  const { renderAnnual, annualPrintPayload } = await (async () => {
    globalThis.document = { addEventListener() {} };
    try {
      return await import('../js/views/annual.js');
    } finally {
      delete globalThis.document;
    }
  })();
  const doc = baseDoc();
  const ctx = {
    cat,
    doc: () => doc,
    niveaux: () => ['3'],
    ui: { groupId: 'g1', niveauId: '3', annualSubject: 'ccq', annualPickerOpen: true, annualPickerFilter: 'all', annualPickerTarget: 3 },
    run: (update) => update(doc),
  };
  const el = { querySelector: () => null };
  const tabs = () => [...el.innerHTML.matchAll(/data-picker-target="(\d+)"/g)].map(([, i]) => Number(i));
  renderAnnual(ctx, el);
  assert.deepEqual(tabs(), [0, 1, 2]);
  assert.doesNotMatch(el.innerHTML, /data-picker-target="-1"|data-bulk-cat=/);
  assert.match(el.innerHTML, /<h3>Étape 3 <small>\(60 %\)/);

  setYearTermCount(doc, 4);
  renderAnnual(ctx, el);
  assert.deepEqual(tabs(), [0, 1, 2, 3]);
  assert.match(el.innerHTML, /data-picker-target="3" aria-selected="true"/);
  assert.match(el.innerHTML, /data-plan-toggle="ccq_es_3" data-term="3" aria-pressed="false"/);
  assert.doesNotMatch(el.innerHTML, /is-es|data-bulk-cat=|data-act="seed-evals"|\(60 %\)/);
  el.onclick({ target: { closest: (selector) => selector === '[data-plan-toggle]' ? { dataset: { planToggle: 'ccq_es_3', term: '3' } } : null } });
  assert.deepEqual([...targetNotionSet(doc, { termId: 'e4' })], ['ccq_es_3']);
  assert.equal(targetNotionSet(doc, { termId: 'e3' }).size, 0);
  assert.match(annualPrintPayload(ctx).html, /<col span="4" style="width:21%">/);
  doc.lessons.push(L(doc.year.terms[3].debut, 'p1', { groupId: 'g1', notionIds: ['ccq_es_3'], statut: 'faite' }));
  renderAnnual(ctx, el);
  assert.match(el.innerHTML, /class="plan-row st-vu"[^>]*data-drag-notion="ccq_es_3"/);
  assert.match(el.innerHTML, />1×<\/span>[^]*data-reinvest-notion="ccq_es_3"/);
  assert.doesNotMatch(el.innerHTML, /class="mastery-badge"/);
  setNotionMastery(doc, { groupId: 'g1', niveauId: '3', notionId: 'ccq_es_3' }, true);
  renderAnnual(ctx, el);
  assert.match(el.innerHTML, />1×<\/span>\s*<span class="mastery-badge">Acquis<\/span>/);
});

test('quebecSchoolYear & defaultYear avoid weekends/orphan days and ideaToLesson handles blanks and replace', () => {
  for (const y of [2025, 2026, 2027, 2028, 2029, 2030]) {
    const yr = quebecSchoolYear(y);
    assert.deepEqual(validateYear(yr), [], `${y}`);
    assert.equal(weekday(yr.debut), 4, `${y} starts Thursday`);
    assert.ok(weekday(yr.fin) <= 5 && yr.fin <= `${y + 1}-06-23`, `${y} ends Mon-Fri <= June 23`);
    assert.equal(weekday(yr.terms[0].fin), 5);
    assert.equal(addDays(yr.terms[0].fin, 3), yr.terms[1].debut);
    assert.equal(weekday(yr.terms[1].fin), 5);
    assert.equal(addDays(yr.terms[1].fin, 3), yr.terms[2].debut);
  }
  assert.equal(defaultYear('2028-09-01').debut, '2028-08-31'); // Aug 27 2028 is Sunday; must pick Thu Aug 31

  const doc = baseDoc();
  doc.ideas = [
    { id: 'id1', titre: 'Atelier poésie', catalogId: '', notes: 'Rimes' },
    { id: 'id2', titre: 'Jeu de fractions', catalogId: 'mathematique', notes: '' },
  ];
  doc.lessons = [
    L(MON, 'p1', { id: 'blank1', catalogId: 'francais' }),
    L(MON, 'p2', { id: 'real1', catalogId: 'francais', titre: 'Dictée du jour', notes: 'Mots 1 à 10' }),
    L(MON, 'p3', { id: 'lock1', catalogId: 'science', titre: 'Verrouillée', locked: true }),
  ];

  // Absorbs blank placeholder automatically (inheriting blank's subject)
  const rBlank = ideaToLesson(doc, 'id1', MON, 'p1', 'g1');
  assert.ok(rBlank.ok, rBlank.error);
  assert.equal(rBlank.lesson.catalogId, 'francais');
  assert.equal(rBlank.lesson.titre, 'Atelier poésie');
  assert.equal(doc.lessons.some((x) => x.id === 'blank1'), false);

  // Refuses real lesson without replace flag; replaces & preserves replaced lesson in ideas when replace: true
  const rBusy = ideaToLesson(doc, 'id2', MON, 'p2', 'g1');
  assert.equal(rBusy.ok, false);
  const rRep = ideaToLesson(doc, 'id2', MON, 'p2', 'g1', { replace: true });
  assert.ok(rRep.ok, rRep.error);
  assert.equal(lessonAt(doc, MON, 'p2')?.titre, 'Jeu de fractions');
  assert.ok(doc.ideas.some((i) => i.titre === 'Dictée du jour'));

  // Refuses replacing locked lesson even with replace: true
  doc.ideas.push({ id: 'id3', titre: 'Autre', catalogId: 'francais', notes: '' });
  assert.equal(ideaToLesson(doc, 'id3', MON, 'p3', 'g1', { replace: true }).ok, false);
});

test('date-anchored biweekly recurrence, mid-year transition, bounds, and cloneForNewYear shift', () => {
  const doc = baseDoc();
  doc.year.debut = '2026-08-27';
  doc.year.fin = '2027-06-22';
  doc.year.terms[0].debut = '2026-08-27';
  doc.year.terms[2].fin = '2027-06-22';
  doc.customBlocks = [
    { id: 'spec_art', nom: 'Arts plastiques', couleur: '#db2777', verrouillable: true, specialist: true },
  ];
  doc.timetable.template = {
    // Weekly until week of Dec 14, then every 2 weeks starting Dec 14 (Mon -> Dec 14, Dec 28, Jan 11...)
    '1-p1': { catalogId: 'spec_art', locked: true, groupId: 'g1', freq: 'biweekly', anchorDate: '2026-12-14', beforeAnchor: 'weekly' },
    // Biweekly starting only on Wed Jan 13 onward through Feb 26
    '3-p2': { catalogId: 'spec_art', locked: true, groupId: 'g1', freq: 'biweekly', anchorDate: '2027-01-13', beforeAnchor: 'none', toDate: '2027-02-26' },
    // Bounded weekly (dates only)
    '5-p1': { catalogId: 'francais', locked: false, groupId: 'g1', fromDate: '2026-12-01', toDate: '2027-01-29' },
  };

  const { doc: norm, errors } = normalizeDoc(JSON.parse(JSON.stringify(doc)), cat);
  assert.deepEqual(errors, []);
  assert.equal(norm.timetable.template['1-p1'].freq, 'biweekly');
  assert.equal(norm.timetable.template['1-p1'].anchorDate, '2026-12-14');
  assert.equal(norm.timetable.template['1-p1'].beforeAnchor, 'weekly');
  assert.equal(norm.timetable.template['3-p2'].beforeAnchor, 'none');
  assert.equal(norm.timetable.template['3-p2'].toDate, '2027-02-26');
  assert.equal(norm.timetable.template['5-p1'].fromDate, '2026-12-01');

  // 1-p1: active every Monday before 2026-12-14, then alternating from 2026-12-14
  assert.equal(templateCellForDate(norm, '2026-11-30', 'p1')?.catalogId, 'spec_art');
  assert.equal(templateCellForDate(norm, '2026-12-07', 'p1')?.catalogId, 'spec_art');
  assert.equal(templateRecurrenceBadge(norm, norm.timetable.template['1-p1'], '2026-12-07'), '');
  assert.equal(templateCellForDate(norm, '2026-12-14', 'p1')?.catalogId, 'spec_art');
  assert.equal(templateRecurrenceBadge(norm, norm.timetable.template['1-p1'], '2026-12-14'), '1 sem. sur 2');
  assert.equal(templateCellForDate(norm, '2026-12-21', 'p1'), null);
  assert.equal(templateCellForDate(norm, '2026-12-28', 'p1')?.catalogId, 'spec_art');

  // 3-p2: inactive before 2027-01-13, active alternating Jan 13 / Jan 27, inactive Jan 20 & after Feb 26
  assert.equal(templateCellForDate(norm, '2027-01-06', 'p2'), null);
  assert.equal(templateCellForDate(norm, '2027-01-13', 'p2')?.catalogId, 'spec_art');
  assert.equal(templateCellForDate(norm, '2027-01-20', 'p2'), null);
  assert.equal(templateCellForDate(norm, '2027-01-27', 'p2')?.catalogId, 'spec_art');
  assert.equal(templateCellForDate(norm, '2027-03-10', 'p2'), null);

  // 5-p1: active only between 2026-12-01 and 2027-01-29
  assert.equal(templateCellForDate(norm, '2026-11-27', 'p1'), null);
  assert.equal(templateCellForDate(norm, '2026-12-04', 'p1')?.catalogId, 'francais');
  assert.equal(templateCellForDate(norm, '2027-02-05', 'p1'), null);

  // Helper check
  assert.equal(firstWeekdayOnOrAfter('2026-12-14', 3), '2026-12-16'); // Wed of Dec 14 week

  // cloneForNewYear shifts anchorDate, fromDate, toDate forward by +1 year
  const cloned = cloneForNewYear(norm);
  assert.equal(cloned.timetable.template['1-p1'].anchorDate, '2027-12-14');
  assert.equal(cloned.timetable.template['3-p2'].anchorDate, '2028-01-13');
  assert.equal(cloned.timetable.template['3-p2'].toDate, '2028-02-26');
  assert.equal(cloned.timetable.template['5-p1'].fromDate, '2027-12-01');
  assert.equal(cloned.timetable.template['5-p1'].toDate, '2028-01-29');
});

test('suggestedTemplate completes only empty slots, preserves locked specialists/placed cells and taught subjects', () => {
  const doc = baseDoc();
  doc.customBlocks = [
    { id: 'spec_eps', nom: 'Éducation physique', couleur: '#ea580c', verrouillable: true, specialist: true },
  ];
  doc.timetable.template = {
    '1-p1': { catalogId: 'spec_eps', locked: true, groupId: 'g1', freq: 'biweekly', anchorDate: '2026-12-14', note: 'Gymnase' },
    '2-p2': { catalogId: 'francais', locked: false, groupId: 'g1', note: '' },
    '3-p4': { catalogId: '', locked: true, groupId: '', note: 'Surveillance' }, // locked empty slot
  };

  const completed = suggestedTemplate(cat, doc);
  // Preserves locked specialist, existing unlocked cell, and locked empty cell untouched
  assert.deepEqual(completed['1-p1'], doc.timetable.template['1-p1']);
  assert.equal(completed['2-p2'].catalogId, 'francais');
  assert.deepEqual(completed['3-p4'], doc.timetable.template['3-p4']);

  // Fills open slots using applicable subjects.
  const values = Object.values(completed);
  assert.ok(values.some((c) => c.catalogId === 'mathematique'));
  assert.ok(values.some((c) => c.catalogId === 'science'));
  assert.ok(values.some((c) => c.catalogId === 'arts_plastiques'));

  // Morning open slots prefer core subjects (Francais / Math)
  assert.ok(['francais', 'mathematique'].includes(completed['2-p1']?.catalogId));
  assert.ok(['francais', 'mathematique'].includes(completed['4-p1']?.catalogId));
});
