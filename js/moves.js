// Placement commands. Each mutates the given draft document and returns { ok, error?, ... }.
import {
  addDays, inYear, weekday, exceptionOn, cellBlocked, nextAdjacentPeriodId, lessonAt,
  lessonCells, teachingPeriods, schoolDays, compareCells,
} from './calendar.js';
import { normalizeLesson, routineModel } from './storage.js';
import { uid } from './util.js';

export function placementError(doc, lesson, date, slotId, ignoreIds = new Set()) {
  if (!inYear(doc, date)) return "Cette date est hors de l'année scolaire.";
  if (weekday(date) > 5) return 'Choisissez un jour de semaine (lundi à vendredi).';
  if (exceptionOn(doc, date)) return 'Journée non scolaire (pédagogique ou congé).';
  if (cellBlocked(doc, date, slotId)) return 'Cette période est verrouillée ou réservée.';
  const cells = [slotId];
  if (lesson.span === 2) {
    const next = nextAdjacentPeriodId(doc, slotId);
    if (!next || cellBlocked(doc, date, next)) return 'Un bloc double exige deux périodes consécutives libres, sans pause ni verrou entre elles.';
    cells.push(next);
  }
  for (const c of cells) {
    const other = lessonAt(doc, date, c);
    if (other && !ignoreIds.has(other.id)) return 'Cette période est déjà occupée.';
  }
  return null;
}

export function moveLesson(doc, id, date, slotId, { copy = false } = {}) {
  const lesson = doc.lessons.find((l) => l.id === id);
  if (!lesson) return { ok: false, error: 'Séance introuvable.' };
  if (!copy && lesson.locked) return { ok: false, error: 'Cette séance est verrouillée.' };
  const error = placementError(doc, lesson, date, slotId, copy ? new Set() : new Set([id]));
  if (error) return { ok: false, error };
  if (copy) {
    const c = { ...structuredClone(lesson), id: uid('s'), date, slotId, statut: 'planifiee', routineId: '', locked: false };
    doc.lessons.push(c);
    return { ok: true, lesson: c };
  }
  lesson.date = date;
  lesson.slotId = slotId;
  return { ok: true, lesson };
}

/** Teaching cells (school days × teaching periods) in chronological order, starting at a cell. */
export function teachingCellsFrom(doc, date, slotId) {
  const ids = teachingPeriods(doc).map((p) => p.id);
  const out = [];
  for (const d of schoolDays(doc, date)) {
    for (const pid of ids) {
      if (d === date && compareCells(doc, { date, slotId: pid }, { date, slotId }) < 0) continue;
      out.push({ date: d, slotId: pid });
    }
  }
  return out;
}

export function nextFreeCell(doc, lesson, date = lesson.date, slotId = lesson.slotId) {
  const ignore = new Set([lesson.id]);
  for (const c of teachingCellsFrom(doc, date, slotId)) {
    if (c.date === lesson.date && c.slotId === lesson.slotId) continue;
    if (!placementError(doc, lesson, c.date, c.slotId, ignore)) return c;
  }
  return null;
}

/**
 * Décaler: pushes the lesson at (date, slotId) to the next available cell and cascades
 * through following lessons until a free cell absorbs the shift. Locked lessons,
 * locked blocks and non-school days are skipped. All-or-nothing.
 */
export function shiftFrom(doc, date, slotId) {
  const start = lessonAt(doc, date, slotId);
  if (!start) return { ok: false, error: 'Aucune séance à décaler dans cette case.' };
  if (start.locked) return { ok: false, error: 'Cette séance est verrouillée.' };
  const cells = teachingCellsFrom(doc, start.date, start.slotId);
  const key = (c) => `${c.date}|${c.slotId}`;
  const occ = new Map();
  for (const l of doc.lessons) for (const c of lessonCells(doc, l)) occ.set(`${l.date}|${c}`, l);
  const blocked = (c) => cellBlocked(doc, c.date, c.slotId) || occ.get(key(c))?.locked;
  const fits = (k, span) => {
    if (k >= cells.length || blocked(cells[k])) return false;
    if (span === 1) return true;
    const n = cells[k + 1];
    return !!n && n.date === cells[k].date && nextAdjacentPeriodId(doc, cells[k].slotId) === n.slotId && !blocked(n);
  };
  const release = (l) => {
    for (const c of lessonCells(doc, l)) if (occ.get(`${l.date}|${c}`) === l) occ.delete(`${l.date}|${c}`);
  };
  const plan = new Map();
  const queue = [start];
  release(start);
  let pos = 1;
  while (queue.length) {
    const l = queue.shift();
    const span = l.span === 2 ? 2 : 1;
    let k = pos;
    while (k < cells.length && !fits(k, span)) k++;
    if (k >= cells.length) {
      return { ok: false, error: "Le décalage dépasserait la fin de l'année scolaire. Aucune séance n'a été déplacée." };
    }
    const target = cells.slice(k, k + span);
    const displaced = [];
    for (const c of target) {
      const other = occ.get(key(c));
      if (other && other !== l && !displaced.includes(other)) displaced.push(other);
    }
    displaced.forEach(release);
    queue.push(...displaced);
    const from = { date: l.date, slotId: l.slotId };
    plan.set(l.id, { lesson: l, from, to: target[0] });
    const placed = { ...l, date: target[0].date, slotId: target[0].slotId };
    for (const c of lessonCells(doc, placed)) occ.set(`${placed.date}|${c}`, l);
    pos = k + span;
  }
  // Apply after the full plan succeeded, using placed positions.
  for (const { lesson, to } of plan.values()) {
    lesson.date = to.date;
    lesson.slotId = to.slotId;
  }
  return { ok: true, moves: [...plan.values()].map(({ lesson, from, to }) => ({ id: lesson.id, titre: lesson.titre, from, to })) };
}

export function setSpan(doc, id, span) {
  const l = doc.lessons.find((x) => x.id === id);
  if (!l) return { ok: false, error: 'Séance introuvable.' };
  if (span === 2) {
    const err = placementError(doc, { ...l, span: 2 }, l.date, l.slotId, new Set([id]));
    if (err) return { ok: false, error: err };
  }
  l.span = span === 2 ? 2 : 1;
  return { ok: true };
}

export function duplicateWeek(doc, fromMonday, toMonday) {
  const source = doc.lessons.filter((l) => l.date >= fromMonday && l.date <= addDays(fromMonday, 4) && l.statut !== 'annulee');
  let created = 0;
  let skipped = 0;
  for (const l of source) {
    const date = addDays(toMonday, weekday(l.date) - 1);
    if (placementError(doc, l, date, l.slotId)) { skipped++; continue; }
    doc.lessons.push({ ...structuredClone(l), id: uid('s'), date, statut: 'planifiee', routineId: '', locked: false });
    created++;
  }
  return { ok: true, created, skipped };
}

function defaultGroupId(doc, preferred) {
  if (preferred && doc.groups.some((g) => g.id === preferred)) return preferred;
  return doc.groups.length === 1 ? doc.groups[0].id : '';
}

/** Materializes the timetable template on every school day, never overwriting existing lessons. */
export function applyTemplate(doc, fromDate = doc.year.debut) {
  let created = 0;
  for (const date of schoolDays(doc, fromDate)) {
    for (const p of teachingPeriods(doc)) {
      const t = doc.timetable.template[`${weekday(date)}-${p.id}`];
      if (!t || !t.catalogId || t.locked) continue;
      if (lessonAt(doc, date, p.id)) continue;
      doc.lessons.push(normalizeLesson({ id: uid('s'), date, slotId: p.id, catalogId: t.catalogId, groupId: defaultGroupId(doc, t.groupId) }));
      created++;
    }
  }
  return { ok: true, created };
}

/** Weekly routine built from an existing lesson; generates occurrences on free cells. */
export function createRoutine(doc, lessonId) {
  const l = doc.lessons.find((x) => x.id === lessonId);
  if (!l) return { ok: false, error: 'Séance introuvable.' };
  const routine = { id: uid('rt'), jour: weekday(l.date), slotId: l.slotId, debut: l.date, model: routineModel(l) };
  doc.routines.push(routine);
  l.routineId = routine.id;
  return { ok: true, routine, ...generateRoutine(doc, routine) };
}

export function generateRoutine(doc, routine) {
  let created = 0;
  let skipped = 0;
  for (const date of schoolDays(doc, routine.debut)) {
    if (weekday(date) !== routine.jour) continue;
    if (doc.lessons.some((l) => l.routineId === routine.id && l.date === date)) continue;
    const lesson = normalizeLesson({ ...routine.model, id: uid('s'), date, slotId: routine.slotId, routineId: routine.id });
    if (placementError(doc, lesson, date, routine.slotId)) { skipped++; continue; }
    doc.lessons.push(lesson);
    created++;
  }
  return { created, skipped };
}

/** Updates the routine model and its planned occurrences from a date onward. */
export function updateRoutineSeries(doc, routineId, lesson, fromDate) {
  const routine = doc.routines.find((r) => r.id === routineId);
  if (!routine) return { ok: false, error: 'Routine introuvable.' };
  routine.model = routineModel(lesson);
  let updated = 0;
  for (const l of doc.lessons) {
    if (l.routineId !== routineId || l.date < fromDate || l.statut !== 'planifiee' || l.id === lesson.id) continue;
    const keep = { id: l.id, date: l.date, slotId: l.slotId, statut: l.statut, routineId, span: l.span };
    Object.assign(l, structuredClone(routine.model), keep);
    if (l.span === 2 && placementError(doc, l, l.date, l.slotId, new Set([l.id]))) l.span = 1;
    updated++;
  }
  return { ok: true, updated };
}

/** Stops a routine: removes its planned future occurrences, keeps done ones. */
export function stopRoutine(doc, routineId, fromDate) {
  const before = doc.lessons.length;
  doc.lessons = doc.lessons.filter((l) => !(l.routineId === routineId && l.date >= fromDate && l.statut === 'planifiee'));
  for (const l of doc.lessons) if (l.routineId === routineId) l.routineId = '';
  doc.routines = doc.routines.filter((r) => r.id !== routineId);
  return { ok: true, removed: before - doc.lessons.length };
}

export function ideaToLesson(doc, ideaId, date, slotId, groupId) {
  const idea = doc.ideas.find((i) => i.id === ideaId);
  if (!idea) return { ok: false, error: 'Idée introuvable.' };
  const lesson = normalizeLesson({ id: uid('s'), date, slotId, titre: idea.titre, catalogId: idea.catalogId, notes: idea.notes, groupId: defaultGroupId(doc, groupId) });
  const error = placementError(doc, lesson, date, slotId);
  if (error) return { ok: false, error };
  doc.lessons.push(lesson);
  doc.ideas = doc.ideas.filter((i) => i.id !== ideaId);
  return { ok: true, lesson };
}

export function newLesson(doc, date, slotId, fields = {}) {
  const t = doc.timetable.template[`${weekday(date)}-${slotId}`];
  return normalizeLesson({
    id: uid('s'),
    date,
    slotId,
    catalogId: t?.catalogId || '',
    ...fields,
    groupId: defaultGroupId(doc, fields.groupId || t?.groupId),
  });
}
