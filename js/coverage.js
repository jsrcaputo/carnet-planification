// Coverage is always derived from lessons and annual targets; it is never stored.
import { EVAL_TAG } from './storage.js';
import { isSchoolDay } from './calendar.js';

const RANK = { a_voir: 0, planifie: 1, vu: 2, reinvesti: 3 };

export function lessonNiveaux(doc, lesson) {
  if (lesson.niveauIds.length) return lesson.niveauIds;
  const g = doc.groups.find((x) => x.id === lesson.groupId);
  if (g && g.niveauIds.length) return g.niveauIds;
  return doc.profile.niveauIds;
}

export function lessonMatches(doc, lesson, { groupId = '', niveauId = '', from = '', to = '' } = {}) {
  if (lesson.statut === 'annulee') return false;
  if (!isSchoolDay(doc, lesson.date)) return false;
  if (from && lesson.date < from) return false;
  if (to && lesson.date > to) return false;
  if (groupId && lesson.groupId && lesson.groupId !== groupId) return false;
  if (niveauId) {
    const nv = lessonNiveaux(doc, lesson);
    if (nv.length && !nv.includes(niveauId)) return false;
  }
  return true;
}

export function targetsFor(doc, { groupId = '', niveauId = '', termId = '' } = {}) {
  return doc.annualTargets.filter(
    (t) => (!termId || t.termId === termId) && (!groupId || !t.groupId || t.groupId === groupId) && (!niveauId || !t.niveauId || t.niveauId === niveauId),
  );
}

/** Set of notion IDs marked as term objectives in scope. */
export function targetNotionSet(doc, ctx = {}) {
  const out = new Set();
  for (const t of targetsFor(doc, ctx)) for (const n of t.notionIds) out.add(n);
  return out;
}

/** Set of competence IDs marked as evaluated on the report card (★) in scope. */
export function targetEvalSet(doc, ctx = {}) {
  const out = new Set();
  for (const t of targetsFor(doc, ctx)) for (const c of t.evalCompetenceIds) out.add(c);
  return out;
}

/** Map notionId → a_voir | planifie | vu | reinvesti derived strictly from actual lessons (decoupled from ◉ objectives). */
export function notionStatuses(doc, ctx = {}) {
  const map = new Map();
  const bump = (id, s) => {
    if ((RANK[s] ?? 0) > (RANK[map.get(id)] ?? 0)) map.set(id, s);
  };
  for (const l of doc.lessons) {
    if (!lessonMatches(doc, l, ctx)) continue;
    const s = l.statut === 'faite' ? l.coverageAction : 'planifie';
    for (const n of l.notionIds) bump(n, s);
  }
  return map;
}

export function statusOf(map, notionId) {
  return map.get(notionId) || 'a_voir';
}

export function lessonsForNotion(doc, notionId, ctx = {}) {
  return doc.lessons
    .filter((l) => l.notionIds.includes(notionId) && lessonMatches(doc, l, ctx))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

function lessonCompetences(cat, l) {
  const ids = new Set(l.competenceIds);
  for (const n of l.notionIds) {
    const notion = cat.notionById.get(n);
    if (notion) ids.add(notion.competenceId);
  }
  return ids;
}

/** Map competenceId → { done, planned } strictly from actual evaluation lessons (decoupled from ★ report-card flag). */
export function evaluations(doc, cat, ctx = {}) {
  const map = new Map();
  const get = (id) => map.get(id) || map.set(id, { done: 0, planned: 0 }).get(id);
  for (const l of doc.lessons) {
    if (!l.tagIds.includes(EVAL_TAG) || !lessonMatches(doc, l, ctx)) continue;
    for (const c of lessonCompetences(cat, l)) {
      if (l.statut === 'faite') get(c).done++;
      else get(c).planned++;
    }
  }
  return map;
}

/** Notions of tracked subjects visible at a level. */
export function scopeNotions(subjects, niveauId) {
  return subjects.flatMap((s) => s.competences.flatMap((c) => c.notions.filter((n) => !niveauId || n.niveaux.includes(niveauId))));
}

export function termSummary(doc, cat, subjects, term, { groupId = '', niveauId = '', statuses = null, evalMap = null } = {}) {
  const ctx = { groupId, niveauId, from: term.debut, to: term.fin, termId: term.id };
  const stMap = statuses || notionStatuses(doc, ctx);
  const targets = targetNotionSet(doc, ctx);
  const allNotions = scopeNotions(subjects, niveauId);
  const targetedNotions = allNotions.filter((n) => targets.has(n.id));
  const basis = targetedNotions.length ? targetedNotions : allNotions;
  const notions = { a_voir: 0, planifie: 0, vu: 0, reinvesti: 0 };
  for (const n of basis) notions[statusOf(stMap, n.id)]++;
  const lessons = { planifiee: 0, faite: 0, annulee: 0 };
  for (const l of doc.lessons) {
    if (l.date < term.debut || l.date > term.fin) continue;
    if (!isSchoolDay(doc, l.date)) continue;
    if (groupId && l.groupId && l.groupId !== groupId) continue;
    lessons[l.statut]++;
  }
  const eMap = evalMap || evaluations(doc, cat, ctx);
  let evalDone = 0;
  let evalPlanned = 0;
  for (const v of eMap.values()) {
    evalDone += v.done;
    evalPlanned += v.planned;
  }
  const evalTargets = targetEvalSet(doc, ctx);
  let missingEvalTargets = 0;
  for (const cid of evalTargets) {
    const v = eMap.get(cid);
    if (!v || v.done + v.planned === 0) missingEvalTargets++;
  }
  return {
    notions,
    basedOnTargets: targetedNotions.length > 0,
    targetCount: targetedNotions.length,
    lessons,
    evalDone,
    evalPlanned,
    missingEvalTargets,
  };
}
