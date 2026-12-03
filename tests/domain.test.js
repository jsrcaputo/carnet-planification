import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildCatalog, competencesFor } from '../js/catalog.js';
import { defaultDoc, normalizeDoc, cloneForNewYear, normalizeLesson, saveDoc } from '../js/storage.js';
import { shiftFrom, moveLesson, duplicateWeek, applyTemplate, createRoutine, updateRoutineSeries, setSpan, ideaToLesson } from '../js/moves.js';
import { notionStatuses, evaluations } from '../js/coverage.js';
import { termWeekInfo, addDays, lessonAt } from '../js/calendar.js';
import { projectSubstitution, substitutionHtml } from '../js/print.js';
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

test('catalog normalizes string notions to an empty list', () => {
  const c = buildCatalog({ meta: {}, roles: [], niveaux: [], blocsHorsMatieres: [], matieres: [{ id: 'x', nom: 'X', niveaux: ['1'], competences: [{ id: 'c', nom: 'C', notions: '' }] }] });
  assert.deepEqual(c.competenceById.get('c').notions, []);
  assert.ok(competencesFor(cat, 'francais', ['3']).every((comp) => comp.notions.every((n) => n.niveaux.includes('3'))));
});

test('shift cascades, skips locked lessons, breaks and non-school days', () => {
  const doc = baseDoc();
  doc.calendarExceptions.push({ date: '2026-12-01', type: 'pedago', titre: 'Pédago' });
  doc.lessons = [L(MON, 'p4', { id: 'a' }), L(MON, 'p5', { id: 'b', locked: true }), L('2026-12-02', 'p1', { id: 'c' })];
  // Fill the rest of Monday p5 is locked → a goes to Wednesday p1 (Tuesday is pedago), c is pushed to p2.
  const r = shiftFrom(doc, MON, 'p4');
  assert.ok(r.ok, r.error);
  const by = Object.fromEntries(doc.lessons.map((l) => [l.id, `${l.date}|${l.slotId}`]));
  assert.equal(by.a, '2026-12-02|p1');
  assert.equal(by.b, `${MON}|p5`);
  assert.equal(by.c, '2026-12-02|p2');
});

test('shift is refused globally beyond the end of the year', () => {
  const doc = baseDoc();
  const last = doc.year.fin; // 2027-06-22 (Tuesday)
  doc.lessons = ['p1', 'p2', 'p3', 'p4', 'p5'].map((p) => L(last, p, { id: p }));
  const before = JSON.stringify(doc.lessons);
  const r = shiftFrom(doc, last, 'p1');
  assert.equal(r.ok, false);
  assert.equal(JSON.stringify(doc.lessons), before);
});

test('double blocks need adjacent periods and move as a unit', () => {
  const doc = baseDoc();
  doc.lessons = [L(MON, 'p2', { id: 'd' })];
  assert.equal(setSpan(doc, 'd', 2).ok, false); // p2 is followed by recess
  doc.lessons = [L(MON, 'p4', { id: 'd' })];
  assert.ok(setSpan(doc, 'd', 2).ok);
  assert.equal(lessonAt(doc, MON, 'p5').id, 'd');
  doc.lessons.push(L(MON, 'p1', { id: 'x' }));
  assert.equal(moveLesson(doc, 'x', MON, 'p5').ok, false);
  const s = shiftFrom(doc, MON, 'p4');
  assert.ok(s.ok);
  assert.equal(doc.lessons.find((l) => l.id === 'd').date, '2026-12-01');
});

test('move/copy respect locks and occupancy', () => {
  const doc = baseDoc();
  doc.timetable.template['3-p3'] = { catalogId: 'surveillance', locked: true, groupId: '' };
  doc.lessons = [L(MON, 'p1', { id: 'a', statut: 'faite' }), L(MON, 'p2', { id: 'b' })];
  assert.equal(moveLesson(doc, 'a', MON, 'p2').ok, false);
  assert.equal(moveLesson(doc, 'a', '2026-12-02', 'p3').ok, false);
  const c = moveLesson(doc, 'a', '2026-12-03', 'p1', { copy: true });
  assert.ok(c.ok);
  assert.equal(c.lesson.statut, 'planifiee');
  assert.equal(doc.lessons.length, 3);
});

test('template, duplicate week and routines never overwrite lessons', () => {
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

test('coverage combines targets, planned/done lessons and linked subjects; cancelled ignored', () => {
  const doc = baseDoc();
  const fra = competencesFor(cat, 'francais', ['3'])[0].notions[0];
  const mat = competencesFor(cat, 'mathematique', ['3'])[0].notions[0];
  const sci = competencesFor(cat, 'science', ['3'])[0]?.notions[0];
  doc.annualTargets.push({ id: 't', termId: 'e2', groupId: 'g1', niveauId: '3', notionIds: [sci.id], evalCompetenceIds: [] });
  doc.lessons = [
    L(MON, 'p1', { catalogId: 'francais', linkedCatalogIds: ['mathematique'], notionIds: [fra.id, mat.id], statut: 'faite', coverageAction: 'reinvesti', tagIds: ['evaluation'], groupId: 'g1' }),
    L(MON, 'p2', { notionIds: [sci.id], statut: 'annulee', groupId: 'g1' }),
  ];
  const map = notionStatuses(doc, { groupId: 'g1', niveauId: '3' });
  assert.equal(map.get(fra.id), 'reinvesti');
  assert.equal(map.get(mat.id), 'reinvesti');
  assert.equal(map.get(sci.id), 'planifie');
  assert.equal(notionStatuses(doc, { groupId: 'g1', niveauId: '4' }).get(fra.id), undefined);
  assert.equal(evaluations(doc, cat, {}).get(fra.competenceId).done, 1);
});

test('term indicator counts weeks within the term', () => {
  const doc = baseDoc();
  const info = termWeekInfo(doc, '2026-12-02');
  assert.equal(info.termIndex, 2);
  assert.equal(info.week, 4);
  assert.ok(info.total >= 14);
});

test('import validation rejects bad terms, collisions and keeps unknown refs as warnings', () => {
  const doc = baseDoc();
  doc.year.terms[1].debut = doc.year.terms[0].debut;
  doc.lessons = [L(MON, 'p1', { id: 'a', notionIds: ['inconnue'] }), L(MON, 'p1', { id: 'b' })];
  const r = normalizeDoc(JSON.parse(JSON.stringify(doc)), cat);
  assert.ok(r.errors.some((e) => e.includes('chevauche')));
  assert.ok(r.errors.some((e) => e.includes('Collision')));
  assert.ok(r.warnings.some((w) => w.includes('inconnue')));
  assert.deepEqual(normalizeDoc(JSON.parse(JSON.stringify(baseDoc())), cat).errors, []);
});

test('clone keeps structure but drops sessions, coverage and dated exceptions', () => {
  const doc = buildDemoDoc(cat, '2026-12-02');
  const c = cloneForNewYear(doc);
  assert.equal(c.lessons.length + c.annualTargets.length + c.calendarExceptions.length, 0);
  assert.equal(c.year.libelle, '2027-2028');
  assert.deepEqual(c.timetable, doc.timetable);
  assert.deepEqual(normalizeDoc(c, cat).errors, []);
});

test('substitution projection never contains private notes or excluded lessons', () => {
  const doc = baseDoc();
  doc.lessons = [
    L(MON, 'p1', { titre: 'Lecture', notes: 'public', privateNotes: 'SECRET-123' }),
    L(MON, 'p2', { titre: 'Exclue', includeSubstitution: false }),
  ];
  const html = substitutionHtml(projectSubstitution(doc, cat, MON));
  assert.ok(html.includes('Lecture'));
  assert.ok(!html.includes('SECRET-123'));
  assert.ok(!html.includes('Exclue'));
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

test('idea dropped in grid becomes a lesson; search finds lessons and notions', () => {
  const doc = baseDoc();
  doc.ideas = [{ id: 'i', titre: 'Rallye', catalogId: 'francais', notes: '' }];
  assert.ok(ideaToLesson(doc, 'i', MON, 'p1').ok);
  assert.equal(doc.ideas.length, 0);
  assert.equal(search(doc, cat, 'ralLYE')[0].kind, 'lesson');
  assert.ok(search(doc, cat, 'decodage').some((r) => r.kind === 'notion'));
  assert.equal(addDays(MON, 7), '2026-12-07');
  saveDoc(memStorage(), doc);
});
