import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildCatalog, competencesFor, trackedSubjects } from '../js/catalog.js';
import { defaultDoc, normalizeDoc, cloneForNewYear, normalizeLesson, saveDoc, EVAL_TAG } from '../js/storage.js';
import {
  shiftFrom, shiftDay, moveLesson, duplicateWeek, applyTemplate, createRoutine, updateRoutineSeries,
  setSpan, ideaToLesson, isBlankLesson, clearBlankLessons,
} from '../js/moves.js';
import { notionStatuses, evaluations, targetNotionSet, targetEvalSet, termSummary, lessonsForNotion } from '../js/coverage.js';
import { termWeekInfo, addDays, lessonAt, monthGridStart, quebecHolidays, isSchoolDay } from '../js/calendar.js';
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

test('demo uses the 2026-2027 Orée-du-Parc calendar without blocking conditional storm days', () => {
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
  doc3.lessons = [L(last, 'p1', { id: 'z' })];
  const before = JSON.stringify({ lessons: doc3.lessons, ex: doc3.calendarExceptions });
  const fail = shiftDay(doc3, last, { type: 'conge', titre: 'Tempête', action: 'shift' });
  assert.equal(fail.ok, false);
  assert.equal(JSON.stringify({ lessons: doc3.lessons, ex: doc3.calendarExceptions }), before);
});

test('double blocks need adjacent periods and move as a unit', () => {
  const doc = baseDoc();
  doc.lessons = [L(MON, 'p2', { id: 'd' })];
  assert.equal(setSpan(doc, 'd', 2).ok, false);
  doc.lessons = [L(MON, 'p4', { id: 'd' })];
  assert.ok(setSpan(doc, 'd', 2).ok);
  assert.equal(lessonAt(doc, MON, 'p5').id, 'd');
  doc.lessons.push(L(MON, 'p1', { id: 'x' }));
  assert.equal(moveLesson(doc, 'x', MON, 'p5').ok, false);
  const s = shiftFrom(doc, MON, 'p4');
  assert.ok(s.ok);
  assert.equal(doc.lessons.find((l) => l.id === 'd').date, '2026-12-01');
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
