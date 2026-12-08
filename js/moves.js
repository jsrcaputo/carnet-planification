// Placement commands. Each mutates the given draft document and returns { ok, error?, ... }.
import {
  addDays, inYear, weekday, exceptionOn, cellBlocked, nextAdjacentPeriodId, lessonAt,
  lessonCells, teachingPeriods, schoolDays, compareCells, templateCellForDate, lessonIndex, periodMinutes,
} from './calendar.js';
import { cycleOfNiveau, roleOf, profileSubjectIds } from './catalog.js';
import { normalizeLesson, routineModel } from './storage.js';
import { uid } from './util.js';

export function isBlankLesson(l) {
  return Boolean(
    l && l.statut === 'planifiee' && !l.locked && !l.routineId
    && !l.titre.trim() && !l.notes.trim() && !l.privateNotes.trim()
    && !l.notionIds.length && !l.competenceIds.length
    && !l.materiel.length && !l.liens.length && !l.tagIds.length,
  );
}

export function clearBlankLessons(doc) {
  const before = doc.lessons.length;
  doc.lessons = doc.lessons.filter((l) => !isBlankLesson(l));
  return { ok: true, removed: before - doc.lessons.length };
}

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

/** Exchanges two unlocked lessons atomically (1P↔1P, 2P↔2P, or 1P↔2P when both fit cleanly). */
export function swapLessons(doc, idA, idB) {
  const a = doc.lessons.find((l) => l.id === idA);
  const b = doc.lessons.find((l) => l.id === idB);
  if (!a || !b || a.id === b.id) return { ok: false, error: 'Séances introuvables.' };
  if (a.locked || b.locked) return { ok: false, error: 'Impossible d’échanger une séance verrouillée.' };

  let destA = { date: b.date, slotId: b.slotId };
  let destB = { date: a.date, slotId: a.slotId };

  // Adjacent same-day 1P ↔ 2P: flip cleanly inside their combined 3-period span ([1P][2P] ↔ [2P][1P]).
  if (a.date === b.date && a.span !== b.span) {
    const single = a.span === 1 ? a : b;
    const dbl = a.span === 2 ? a : b;
    const dblSecond = nextAdjacentPeriodId(doc, dbl.slotId);
    if (dblSecond) {
      let nextSingleSlot = null;
      let nextDblSlot = null;
      if (nextAdjacentPeriodId(doc, single.slotId) === dbl.slotId) {
        nextDblSlot = single.slotId;
        nextSingleSlot = dblSecond;
      } else if (nextAdjacentPeriodId(doc, dblSecond) === single.slotId) {
        nextSingleSlot = dbl.slotId;
        nextDblSlot = dblSecond;
      }
      if (nextSingleSlot && nextDblSlot) {
        destA = { date: a.date, slotId: a === single ? nextSingleSlot : nextDblSlot };
        destB = { date: b.date, slotId: b === single ? nextSingleSlot : nextDblSlot };
      }
    }
  }

  const ignore = new Set([a.id, b.id]);
  const errA = placementError(doc, a, destA.date, destA.slotId, ignore);
  if (errA) return { ok: false, error: `Échange impossible : ${errA}` };
  const errB = placementError(doc, b, destB.date, destB.slotId, ignore);
  if (errB) return { ok: false, error: `Échange impossible : ${errB}` };

  const cellsOf = (l, dest) => (l.span === 2 ? [dest.slotId, nextAdjacentPeriodId(doc, dest.slotId)] : [dest.slotId]);
  if (destA.date === destB.date) {
    const setA = new Set(cellsOf(a, destA));
    if (cellsOf(b, destB).some((c) => setA.has(c))) {
      return { ok: false, error: 'Échange impossible : les deux séances se chevaucheraient.' };
    }
  }

  a.date = destA.date;
  a.slotId = destA.slotId;
  b.date = destB.date;
  b.slotId = destB.slotId;
  return { ok: true, swapped: true, lesson: a, other: b };
}

export function moveLesson(doc, id, date, slotId, { copy = false, swap = false } = {}) {
  const lesson = doc.lessons.find((l) => l.id === id);
  if (!lesson) return { ok: false, error: 'Séance introuvable.' };
  if (!copy && lesson.locked) return { ok: false, error: 'Cette séance est verrouillée.' };
  if (!copy && swap) {
    const other = lessonAt(doc, date, slotId);
    if (other && other.id !== id) {
      return swapLessons(doc, id, other.id);
    }
  }
  const error = placementError(doc, lesson, date, slotId, copy ? new Set() : new Set([id]));
  if (error) return { ok: false, error };
  if (copy) {
    const tpl = templateCellForDate(doc, date, slotId);
    const targetGroup = tpl?.groupId && doc.groups.some((g) => g.id === tpl.groupId) ? tpl.groupId : lesson.groupId;
    const c = { ...structuredClone(lesson), id: uid('s'), date, slotId, groupId: targetGroup, statut: 'planifiee', routineId: '', locked: false };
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

export function nextFreeCell(doc, lesson, date = lesson.date, slotId = lesson.slotId, { preferSameSubject = true } = {}) {
  const ignore = new Set([lesson.id]);
  const cells = teachingCellsFrom(doc, date, slotId);
  let fallback = null;
  for (const c of cells) {
    if (c.date === lesson.date && c.slotId === lesson.slotId) continue;
    if (placementError(doc, lesson, c.date, c.slotId, ignore)) continue;
    if (!fallback) fallback = c;
    if (preferSameSubject && lesson.catalogId) {
      const tpl = templateCellForDate(doc, c.date, c.slotId);
      if (tpl && !tpl.locked && tpl.catalogId === lesson.catalogId && (!lesson.groupId || !tpl.groupId || tpl.groupId === lesson.groupId)) {
        return c;
      }
    } else {
      return c;
    }
  }
  return fallback;
}

/** Finds the next empty or untouched blank cell after (date, slotId) for rapid burst planning. */
export function nextPlannableCell(doc, date, slotId, { maxDate = '' } = {}) {
  const { byCell } = lessonIndex(doc);
  const cells = teachingCellsFrom(doc, date, slotId);
  for (const c of cells) {
    if (c.date === date && c.slotId === slotId) continue;
    if (maxDate && c.date > maxDate) break;
    if (cellBlocked(doc, c.date, c.slotId)) continue;
    const occ = byCell.get(`${c.date}|${c.slotId}`);
    if (!occ) return { date: c.date, slotId: c.slotId, existingId: null };
    if (occ.slotId === c.slotId && isBlankLesson(occ)) return { date: c.date, slotId: c.slotId, existingId: occ.id };
  }
  return null;
}

/** Finds the most recent non-cancelled, non-blank lesson of the same subject before (date, slotId). */
export function lastLessonBefore(doc, date, slotId, catalogId, groupId = '') {
  if (!catalogId) return null;
  const ref = { date, slotId };
  let best = null;
  for (const l of doc.lessons) {
    if (l.statut === 'annulee' || isBlankLesson(l)) continue;
    if (l.catalogId !== catalogId) continue;
    if (groupId && l.groupId && l.groupId !== groupId) continue;
    if (compareCells(doc, l, ref) >= 0) continue;
    if (!best || compareCells(doc, l, best) > 0) best = l;
  }
  return best;
}

/** Marks a lesson done and creates a follow-up ("Suite — …") in the next free slot of the same subject. */
export function createFollowUpLesson(doc, lessonId, { markDone = true } = {}) {
  const l = doc.lessons.find((x) => x.id === lessonId);
  if (!l) return { ok: false, error: 'Séance introuvable.' };
  const baseTitle = l.titre.trim();
  const nextTitle = baseTitle ? (/^suite\b/i.test(baseTitle) ? baseTitle : `Suite — ${baseTitle}`) : '';
  const follow = normalizeLesson({
    ...structuredClone(l),
    id: uid('s'),
    titre: nextTitle,
    statut: 'planifiee',
    coverageAction: 'reinvesti',
    routineId: '',
    locked: false,
    span: 1,
  });
  const target = nextFreeCell(doc, follow, l.date, l.slotId, { preferSameSubject: true });
  if (!target) return { ok: false, error: "Aucune période libre disponible avant la fin de l'année scolaire." };
  follow.date = target.date;
  follow.slotId = target.slotId;
  if (markDone) l.statut = 'faite';
  doc.lessons.push(follow);
  return { ok: true, lesson: follow, cell: target };
}

/** Moves (or copies) a planned lesson into the Bac à idées. */
export function lessonToIdea(doc, lessonId, { keepLesson = false } = {}) {
  const l = doc.lessons.find((x) => x.id === lessonId);
  if (!l) return { ok: false, error: 'Séance introuvable.' };
  if (!keepLesson && l.locked) return { ok: false, error: 'Déverrouillez cette séance avant de la déplacer dans le bac à idées.' };
  const idea = {
    id: uid('idee'),
    titre: l.titre.trim(),
    catalogId: l.catalogId || '',
    notes: l.notes || '',
  };
  doc.ideas.unshift(idea);
  if (!keepLesson) doc.lessons = doc.lessons.filter((x) => x.id !== lessonId);
  return { ok: true, idea };
}

/** Marks all non-blank planned lessons of a given school day as done in one undoable step. */
export function markDayDone(doc, date, groupId = '') {
  let count = 0;
  for (const l of doc.lessons) {
    if (l.date !== date || l.statut !== 'planifiee' || isBlankLesson(l)) continue;
    if (groupId && l.groupId && l.groupId !== groupId) continue;
    l.statut = 'faite';
    count++;
  }
  return { ok: true, count };
}

/**
 * Décaler: pushes the lesson at (date, slotId) to the next available cell and cascades
 * through following lessons until a free cell absorbs the shift. Locked lessons,
 * locked blocks and non-school days are skipped. All-or-nothing.
 */
export function shiftFrom(doc, date, slotId, { sameSubject = false } = {}) {
  const start = lessonAt(doc, date, slotId);
  if (!start) return { ok: false, error: 'Aucune séance à décaler dans cette case.' };
  if (start.locked) return { ok: false, error: 'Cette séance est verrouillée.' };
  const filterSubj = sameSubject && Boolean(start.catalogId);
  const cells = teachingCellsFrom(doc, start.date, start.slotId);
  const key = (c) => `${c.date}|${c.slotId}`;
  const occ = new Map();
  for (const l of doc.lessons) for (const c of lessonCells(doc, l)) occ.set(`${l.date}|${c}`, l);

  const sameLane = (other) => !filterSubj || (other.catalogId === start.catalogId && (!start.groupId || !other.groupId || other.groupId === start.groupId));
  const hasTemplateForSubject = filterSubj && Object.values(doc.timetable.template).some(
    (t) => t && !t.locked && t.catalogId === start.catalogId && (!start.groupId || !t.groupId || t.groupId === start.groupId),
  );
  const cellAcceptable = (c) => {
    if (cellBlocked(doc, c.date, c.slotId)) return false;
    const other = occ.get(key(c));
    if (other?.locked) return false;
    if (!filterSubj) return true;
    if (other) return sameLane(other);
    if (!hasTemplateForSubject) return true;
    const tpl = templateCellForDate(doc, c.date, c.slotId);
    return Boolean(tpl && !tpl.locked && tpl.catalogId === start.catalogId && (!start.groupId || !tpl.groupId || tpl.groupId === start.groupId));
  };
  const fits = (k, span) => {
    if (k >= cells.length || !cellAcceptable(cells[k])) return false;
    if (span === 1) return true;
    const n = cells[k + 1];
    return !!n && n.date === cells[k].date && nextAdjacentPeriodId(doc, cells[k].slotId) === n.slotId && cellAcceptable(n);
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
  for (const { lesson, to } of plan.values()) {
    lesson.date = to.date;
    lesson.slotId = to.slotId;
  }
  return { ok: true, moves: [...plan.values()].map(({ lesson, from, to }) => ({ id: lesson.id, titre: lesson.titre, from, to })) };
}

/**
 * Atomic storm/holiday/pedago day action (single undo step).
 * Marks `date` as an exception and either shifts non-cancelled lessons of that day
 * forward onto subsequent school days (absorbing untouched blank template placeholders)
 * or marks them cancelled. Optionally includes locked lessons when `includeLocked: true`.
 */
export function shiftDay(doc, date, { type = 'conge', titre = '', action = 'shift', includeLocked = false, absorbBlanks = true } = {}) {
  if (!inYear(doc, date)) return { ok: false, error: "Cette date est hors de l'année scolaire." };
  if (weekday(date) > 5) return { ok: false, error: 'Choisissez un jour de semaine (lundi à vendredi).' };
  const periodOrder = new Map(doc.timetable.periods.map((p, i) => [p.id, i]));
  const allActive = doc.lessons
    .filter((l) => l.date === date && l.statut !== 'annulee')
    .sort((a, b) => (periodOrder.get(a.slotId) ?? 99) - (periodOrder.get(b.slotId) ?? 99));
  const lockedKept = includeLocked ? 0 : allActive.filter((l) => l.locked).length;
  const eligible = allActive.filter((l) => includeLocked || !l.locked);
  const blanksOnDay = absorbBlanks ? eligible.filter(isBlankLesson) : [];
  const dayLessons = absorbBlanks ? eligible.filter((l) => !isBlankLesson(l)) : eligible;

  const nextEx = { date, type: type === 'pedago' ? 'pedago' : 'conge', titre: titre || (type === 'pedago' ? 'Journée pédagogique' : 'Congé') };
  const prevExceptions = doc.calendarExceptions;

  if (action === 'cancel' || !dayLessons.length) {
    doc.calendarExceptions = doc.calendarExceptions.filter((x) => x.date !== date);
    doc.calendarExceptions.push(nextEx);
    const blankIds = new Set(blanksOnDay.map((b) => b.id));
    if (action === 'cancel') {
      for (const l of eligible) {
        if (includeLocked && l.locked) l.locked = false;
        l.statut = 'annulee';
      }
      return { ok: true, action, moves: [], cancelled: eligible.length, absorbedBlanks: 0, lockedKept };
    }
    if (blankIds.size) doc.lessons = doc.lessons.filter((l) => !blankIds.has(l.id));
    return { ok: true, action, moves: [], cancelled: 0, absorbedBlanks: blankIds.size, lockedKept };
  }

  doc.calendarExceptions = [...prevExceptions.filter((x) => x.date !== date), nextEx];
  const futureDays = schoolDays(doc, addDays(date, 1));
  const ids = teachingPeriods(doc).map((p) => p.id);
  const cells = [];
  for (const d of futureDays) for (const pid of ids) cells.push({ date: d, slotId: pid });

  const key = (c) => `${c.date}|${c.slotId}`;
  const occ = new Map();
  const absorbedIds = new Set(blanksOnDay.map((b) => b.id));
  for (const l of doc.lessons) {
    if (absorbedIds.has(l.id)) continue;
    for (const c of lessonCells(doc, l)) occ.set(`${l.date}|${c}`, l);
  }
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
  const queue = [...dayLessons];
  dayLessons.forEach(release);
  let pos = 0;
  while (queue.length) {
    const l = queue.shift();
    const span = l.span === 2 ? 2 : 1;
    let k = pos;
    while (k < cells.length && !fits(k, span)) k++;
    if (k >= cells.length) {
      doc.calendarExceptions = prevExceptions;
      return { ok: false, error: "Le décalage de cette journée dépasserait la fin de l'année scolaire. Aucune séance n'a été déplacée." };
    }
    const target = cells.slice(k, k + span);
    const displaced = [];
    for (const c of target) {
      const other = occ.get(key(c));
      if (other && other !== l && !displaced.includes(other)) displaced.push(other);
    }
    displaced.forEach(release);
    for (const other of displaced) {
      if (absorbBlanks && isBlankLesson(other)) absorbedIds.add(other.id);
      else queue.push(other);
    }
    const from = { date: l.date, slotId: l.slotId };
    plan.set(l.id, { lesson: l, from, to: target[0] });
    const placed = { ...l, date: target[0].date, slotId: target[0].slotId };
    for (const c of lessonCells(doc, placed)) occ.set(`${placed.date}|${c}`, l);
    pos = k + span;
  }

  for (const { lesson, to } of plan.values()) {
    if (includeLocked && lesson.locked) lesson.locked = false;
    lesson.date = to.date;
    lesson.slotId = to.slotId;
  }
  if (absorbedIds.size) doc.lessons = doc.lessons.filter((l) => !absorbedIds.has(l.id));
  return {
    ok: true,
    action: 'shift',
    moves: [...plan.values()].map(({ lesson, from, to }) => ({ id: lesson.id, titre: lesson.titre, from, to })),
    cancelled: 0,
    absorbedBlanks: absorbedIds.size,
    lockedKept,
  };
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

/** Materializes the timetable template over [fromDate, toDate] in O(N), never overwriting existing lessons. */
export function applyTemplate(doc, fromDate = doc.year.debut, toDate = doc.year.fin) {
  let created = 0;
  const { byCell } = lessonIndex(doc);
  const tPeriods = teachingPeriods(doc);
  for (const date of schoolDays(doc, fromDate, toDate)) {
    for (const p of tPeriods) {
      const t = templateCellForDate(doc, date, p.id);
      if (!t || !t.catalogId || t.locked) continue;
      const k = `${date}|${p.id}`;
      if (byCell.has(k)) continue;
      const l = normalizeLesson({ id: uid('s'), date, slotId: p.id, catalogId: t.catalogId, groupId: defaultGroupId(doc, t.groupId) });
      doc.lessons.push(l);
      byCell.set(k, l);
      created++;
    }
  }
  return { ok: true, created };
}

/**
 * Smart non-destructive timetable completion: preserves all already-placed and locked cells
 * (including locked empty cells & specialists) and fills empty Mon–Fri slots using the
 * teacher's checked subjects, MEQ cycle proportions, and morning/afternoon ergonomics.
 */
export function suggestedTemplate(cat, doc, { preserveExisting = true } = {}) {
  const role = roleOf(cat, doc);
  const allPeriods = doc.timetable?.periods || [];
  const periods = teachingPeriods(doc);
  const tpl = preserveExisting ? structuredClone(doc.timetable?.template || {}) : {};
  if (!periods.length) return tpl;

  const gId = doc.groups.length === 1 ? doc.groups[0].id : '';
  const nv = doc.profile.niveauIds[0] || '';
  const cyc = cycleOfNiveau(nv);
  const dinerIdx = allPeriods.findIndex((p) => p.type === 'diner');
  const morningIds = new Set((dinerIdx >= 0 ? allPeriods.slice(0, dinerIdx) : []).filter((p) => p.type === 'periode').map((p) => p.id));

  const existingMins = {};
  const dayCounts = { 1: {}, 2: {}, 3: {}, 4: {}, 5: {} };
  const emptySlots = [];
  let totalTeachableMins = 0;

  for (let j = 1; j <= 5; j++) {
    periods.forEach((p, idx) => {
      const key = `${j}-${p.id}`;
      const cell = tpl[key];
      const mins = periodMinutes(p) || 60;
      const morning = dinerIdx >= 0 ? morningIds.has(p.id) : idx < Math.ceil(periods.length / 2);

      if (cell?.locked || cell?.catalogId) {
        if (cell.catalogId) {
          dayCounts[j][cell.catalogId] = (dayCounts[j][cell.catalogId] || 0) + 1;
          if (!cell.locked) {
            const isHalf = cell.freq === 'biweekly_a' || cell.freq === 'biweekly_b' || (cell.freq === 'biweekly' && cell.beforeAnchor !== 'weekly');
            const effMins = mins * (isHalf ? 0.5 : 1);
            existingMins[cell.catalogId] = (existingMins[cell.catalogId] || 0) + effMins;
            totalTeachableMins += effMins;
          }
        }
        return;
      }
      totalTeachableMins += mins;
      emptySlots.push({ key, j, p, idx, mins, morning });
    });
  }

  if (!emptySlots.length) return tpl;

  const taught = profileSubjectIds(cat, doc);

  if (role?.id === 'prescolaire' || cyc === 'presco') {
    const domains = taught.length ? taught : ['presco_langagier', 'presco_cognitif', 'presco_physique', 'presco_affectif', 'presco_social'];
    const domCounts = Object.fromEntries(domains.map((id) => [id, existingMins[id] ? 1 : 0]));
    for (const slot of emptySlots) {
      let sid;
      if (slot.idx === 0 && !dayCounts[slot.j].routine) {
        sid = 'routine';
      } else {
        const candidates = domains.filter((id) => !dayCounts[slot.j][id]);
        if (candidates.length) {
          candidates.sort((a, b) => (domCounts[a] || 0) - (domCounts[b] || 0));
          sid = candidates[0];
        } else {
          sid = !slot.morning && !dayCounts[slot.j].detente_pre ? 'detente_pre' : 'jeu_libre';
        }
      }
      tpl[slot.key] = { catalogId: sid, locked: false, groupId: gId };
      dayCounts[slot.j][sid] = (dayCounts[slot.j][sid] || 0) + 1;
      if (sid in domCounts) domCounts[sid]++;
    }
    return tpl;
  }

  if (role?.id?.startsWith('specialiste')) {
    const pool = taught.length ? taught : (role.matieresParDefaut?.length ? role.matieresParDefaut : ['als']);
    const counts = Object.fromEntries(pool.map((id) => [id, existingMins[id] || 0]));
    for (const slot of emptySlots) {
      const sid = [...pool].sort((a, b) => counts[a] - counts[b])[0];
      tpl[slot.key] = { catalogId: sid, locked: false, groupId: gId };
      counts[sid] += slot.mins;
    }
    return tpl;
  }

  const subjects = taught.length ? taught : ['francais', 'mathematique'];
  const grid = cat.grilleMatieresIndicative?.[cyc || 'c2'] || {};
  const weights = {};
  let sumWeights = 0;
  for (const sid of subjects) {
    const wVal = Number(grid[sid]) || 1;
    weights[sid] = wVal;
    sumWeights += wVal;
  }

  const targetMins = {};
  const remainingMins = {};
  const placedMins = {};
  for (const sid of subjects) {
    targetMins[sid] = sumWeights > 0 ? totalTeachableMins * (weights[sid] / sumWeights) : 0;
    const used = existingMins[sid] || 0;
    placedMins[sid] = used;
    remainingMins[sid] = Math.max(0, targetMins[sid] - used);
  }

  const CORE = new Set(['francais', 'mathematique']);
  emptySlots.sort((a, b) => {
    if (a.morning !== b.morning) return a.morning ? -1 : 1;
    if (a.idx !== b.idx) return a.idx - b.idx;
    return a.j - b.j;
  });

  for (const slot of emptySlots) {
    const prevId = slot.idx > 0 ? tpl[`${slot.j}-${periods[slot.idx - 1].id}`]?.catalogId : '';
    const nextId = slot.idx < periods.length - 1 ? tpl[`${slot.j}-${periods[slot.idx + 1].id}`]?.catalogId : '';
    const anyDeficit = subjects.some((sid) => remainingMins[sid] > 0.5);

    let bestSid = subjects[0];
    let bestScore = -Infinity;

    for (const sid of subjects) {
      let score = anyDeficit
        ? remainingMins[sid] / slot.mins
        : weights[sid] / (((placedMins[sid] || 0) + slot.mins) / 60);

      if (slot.morning && CORE.has(sid)) {
        score += 1.2;
        if (sid === 'francais' && ((slot.j + slot.idx) % 2 === 1)) score += 0.15;
        if (sid === 'mathematique' && ((slot.j + slot.idx) % 2 === 0)) score += 0.15;
      } else if (!slot.morning && !CORE.has(sid)) {
        score += 1.1;
      }

      const dayCnt = dayCounts[slot.j][sid] || 0;
      if (dayCnt >= 1) score -= CORE.has(sid) ? 0.9 * dayCnt : 3.0 * dayCnt;
      if (sid === prevId || sid === nextId) score -= 0.6;

      if (score > bestScore) {
        bestScore = score;
        bestSid = sid;
      }
    }

    tpl[slot.key] = { catalogId: bestSid, locked: false, groupId: gId };
    remainingMins[bestSid] = Math.max(0, remainingMins[bestSid] - slot.mins);
    placedMins[bestSid] = (placedMins[bestSid] || 0) + slot.mins;
    dayCounts[slot.j][bestSid] = (dayCounts[slot.j][bestSid] || 0) + 1;
  }

  return tpl;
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

export function ideaToLesson(doc, ideaId, date, slotId, groupId, { keepIdea = false, replace = false } = {}) {
  const idea = doc.ideas.find((i) => i.id === ideaId);
  if (!idea) return { ok: false, error: 'Idée introuvable.' };
  const existing = lessonAt(doc, date, slotId);
  let replaced = null;
  let ignoreIds = new Set();
  let inheritedCatalog = '';
  let inheritedGroup = '';
  if (existing) {
    if (isBlankLesson(existing)) {
      inheritedCatalog = existing.catalogId || '';
      inheritedGroup = existing.groupId || '';
      ignoreIds = new Set([existing.id]);
    } else if (replace) {
      if (existing.locked) return { ok: false, error: 'Cette séance est verrouillée.' };
      ignoreIds = new Set([existing.id]);
      replaced = existing;
    } else {
      return { ok: false, error: 'Cette période est déjà occupée.' };
    }
  }
  const tpl = templateCellForDate(doc, date, slotId);
  const catalogId = idea.catalogId || inheritedCatalog || (!tpl?.locked ? tpl?.catalogId : '') || '';
  const lesson = normalizeLesson({
    id: uid('s'),
    date,
    slotId,
    titre: idea.titre,
    catalogId,
    notes: idea.notes,
    groupId: defaultGroupId(doc, groupId || inheritedGroup || tpl?.groupId),
  });
  const error = placementError(doc, lesson, date, slotId, ignoreIds);
  if (error) return { ok: false, error };
  if (ignoreIds.size) {
    doc.lessons = doc.lessons.filter((x) => !ignoreIds.has(x.id));
  }
  if (replaced && (replaced.titre.trim() || replaced.notes.trim() || replaced.materiel.length || replaced.notionIds.length)) {
    doc.ideas.push({
      id: uid('idee'),
      titre: replaced.titre.trim(),
      catalogId: replaced.catalogId || '',
      notes: replaced.notes || '',
    });
  }
  doc.lessons.push(lesson);
  if (!keepIdea) doc.ideas = doc.ideas.filter((i) => i.id !== ideaId);
  return { ok: true, lesson, replaced };
}

export function newLesson(doc, date, slotId, fields = {}) {
  const t = templateCellForDate(doc, date, slotId);
  return normalizeLesson({
    id: uid('s'),
    date,
    slotId,
    catalogId: t?.catalogId || '',
    ...fields,
    groupId: defaultGroupId(doc, fields.groupId || t?.groupId),
  });
}
