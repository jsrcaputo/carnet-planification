// Coverage is always derived from lessons and annual targets; it is never stored.
import { EVAL_TAG } from './storage.js';
import { isSchoolDay, schoolDays, termWeekInfo } from './calendar.js';
import { bulletinCompetenceId, resolveCompetenceId } from './catalog.js';

export const TERM_PERIODS = ['Sept–Oct', 'Nov–Déc', 'Jan–Fév', 'Mar–Avr', 'Mai–Juin'];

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

/** Themes / projects / SAÉ matching scope (niveauId === '' matches all levels for multiniveau sharing). */
export function themesFor(doc, { termId = '', groupId = '', niveauId = '' } = {}) {
  const list = (doc.annualThemes || []).filter(
    (th) => (!termId || th.termId === termId)
      && (!groupId || !th.groupId || th.groupId === groupId)
      && (!niveauId || !th.niveauId || th.niveauId === niveauId),
  );
  const rank = (p) => {
    const i = TERM_PERIODS.indexOf(p);
    return i >= 0 ? i : 99;
  };
  return [...list].sort((a, b) => rank(a.periode) - rank(b.periode));
}

/** Returns 0-based term indices where a notion is targeted in scope (powers spiral badges like É1·É3). */
export function notionTermIndices(doc, notionId, { groupId = '', niveauId = '' } = {}) {
  const out = [];
  doc.year.terms.forEach((term, idx) => {
    if (targetNotionSet(doc, { groupId, niveauId, termId: term.id }).has(notionId)) out.push(idx);
  });
  return out;
}

/** Teaching capacity (school days, weeks) and automatic calendar milestones (Fêtes, Relâche, Épreuves MEQ) for a term. */
export function termCapacity(doc, term, niveauId = '') {
  if (!term?.debut || !term?.fin) return { days: 0, weeks: 0, milestones: [] };
  const days = schoolDays(doc, term.debut, term.fin).length;
  const weeks = termWeekInfo(doc, term.debut)?.total || 0;
  const milestones = [];
  const exInTerm = (doc.calendarExceptions || []).filter((e) => e.date >= term.debut && e.date <= term.fin);
  const hasFetes = exInTerm.some((e) => /des\s+f[eê]tes|no[eë]l/i.test(e.titre || '') || (e.date.slice(5) >= '12-20' || e.date.slice(5) <= '01-05'));
  const hasRelache = exInTerm.some((e) => /rel[aâ]che/i.test(e.titre || '') || (e.date.slice(5) >= '02-26' && e.date.slice(5) <= '03-14'));
  if (hasFetes) milestones.push('Fêtes');
  if (hasRelache) milestones.push('Relâche');
  if (term.id === doc.year.terms.at(-1)?.id && (niveauId === '4' || niveauId === '6')) milestones.push('Épreuves MEQ');
  return { days, weeks, milestones };
}

/** Set of notion IDs marked as term objectives in scope. */
export function targetNotionSet(doc, ctx = {}) {
  const out = new Set();
  for (const t of targetsFor(doc, ctx)) for (const n of t.notionIds) out.add(n);
  return out;
}

/** Set of competence IDs marked as evaluated on the report card in scope. */
export function targetEvalSet(doc, ctx = {}, cat = null) {
  const out = new Set();
  for (const t of targetsFor(doc, ctx)) {
    for (const c of t.evalCompetenceIds) out.add(cat ? bulletinCompetenceId(cat, c) : c);
  }
  return out;
}

/** Map notionId → a_voir | planifie | vu | reinvesti derived strictly from actual lessons (decoupled from objectives). */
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

export function notionVisitCounts(doc, scope) {
  const counts = new Map();
  const withinYear = { ...scope, from: doc.year.debut, to: doc.year.fin };
  for (const lesson of doc.lessons) {
    if (lesson.statut !== 'faite' || !lessonMatches(doc, lesson, withinYear)) continue;
    for (const id of new Set(lesson.notionIds)) counts.set(id, (counts.get(id) || 0) + 1);
  }
  return counts;
}

export function notionMasteryInScope(doc, { groupId = '', niveauId = '' } = {}) {
  const groups = niveauId
    ? doc.groups.filter((g) => (!groupId || g.id === groupId) && (!g.niveauIds.length || g.niveauIds.includes(niveauId)))
    : [];
  const ids = new Set(groups.map((g) => g.id));
  const counts = new Map();
  for (const mark of doc.notionMastery) {
    if (mark.niveauId !== niveauId || !ids.has(mark.groupId)) continue;
    counts.set(mark.notionId, (counts.get(mark.notionId) || 0) + 1);
  }
  return { groupId: groups.length === 1 ? groups[0].id : '', total: groups.length, counts };
}

export function setNotionMastery(doc, { groupId, niveauId, notionId }, acquired) {
  doc.notionMastery = doc.notionMastery.filter((m) => m.groupId !== groupId || m.niveauId !== niveauId || m.notionId !== notionId);
  if (acquired) doc.notionMastery.push({ groupId, niveauId, notionId });
}

export function lessonsForNotion(doc, notionId, ctx = {}) {
  return doc.lessons
    .filter((l) => l.notionIds.includes(notionId) && lessonMatches(doc, l, ctx))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Resolves all report-card competence IDs touched by a lesson (resolving aliases & rattachBulletinId such as fra_langue → fra_ecrire). */
export function lessonCompetences(cat, l) {
  const ids = new Set();
  for (const c of l.competenceIds) ids.add(bulletinCompetenceId(cat, c));
  for (const n of l.notionIds) {
    const notion = cat.notionById.get(n);
    if (notion) ids.add(bulletinCompetenceId(cat, notion.competenceId));
  }
  return ids;
}

/** Map competenceId → { done, planned } strictly from actual evaluation lessons (decoupled from report-card flag). */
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

/** Evaluation lessons covering a given report-card competence in scope. */
export function lessonsForCompetenceEval(doc, cat, compId, ctx = {}) {
  const want = bulletinCompetenceId(cat, compId);
  return doc.lessons
    .filter((l) => l.tagIds.includes(EVAL_TAG) && lessonMatches(doc, l, ctx) && lessonCompetences(cat, l).has(want))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/**
 * For multi-group specialists viewing "Tous les groupes", counts how many groups of `niveauId`
 * have seen (`vu` or `reinvesti`) a given notion in the date scope.
 */
export function groupCoverageCounts(doc, notionId, { niveauId = '', from = '', to = '' } = {}) {
  const groups = doc.groups.filter((g) => !niveauId || !g.niveauIds.length || g.niveauIds.includes(niveauId));
  if (groups.length <= 1) return null;
  let seen = 0;
  for (const g of groups) {
    const covered = doc.lessons.some(
      (l) => l.statut === 'faite'
        && l.notionIds.includes(notionId)
        && lessonMatches(doc, l, { groupId: g.id, niveauId, from, to }),
    );
    if (covered) seen++;
  }
  return { seen, total: groups.length };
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
  const evalTargets = targetEvalSet(doc, ctx, cat);
  let missingEvalTargets = 0;
  for (const cid of evalTargets) {
    const resolved = resolveCompetenceId(cat, cid);
    const v = eMap.get(resolved);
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
