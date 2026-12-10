// Dates are ISO strings (YYYY-MM-DD) handled in UTC to stay immune to DST changes.
const pad = (n) => String(n).padStart(2, '0');

export function parseISO(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
export function toISO(date) {
  return date.toISOString().slice(0, 10);
}
export function isValidISO(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && toISO(parseISO(s)) === s;
}
export function addDays(iso, n) {
  const d = parseISO(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return toISO(d);
}
export function addMonths(iso, n) {
  const d = parseISO(iso);
  return toISO(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)));
}
export function addYears(iso, n) {
  if (!isValidISO(iso)) return iso;
  const d = parseISO(iso);
  return toISO(new Date(Date.UTC(d.getUTCFullYear() + n, d.getUTCMonth(), d.getUTCDate())));
}
export function diffDays(a, b) {
  return Math.round((parseISO(b) - parseISO(a)) / 86400000);
}
/** 1 = lundi … 7 = dimanche */
export function weekday(iso) {
  const w = parseISO(iso).getUTCDay();
  return w === 0 ? 7 : w;
}
export function mondayOf(iso) {
  return addDays(iso, 1 - weekday(iso));
}
/** First Monday whose Mon–Fri week contains at least one weekday of the month. */
export function monthGridStart(firstOfMonth) {
  const w = weekday(firstOfMonth);
  if (w === 6) return addDays(firstOfMonth, 2);
  if (w === 7) return addDays(firstOfMonth, 1);
  return mondayOf(firstOfMonth);
}
export function todayISO(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
export function isValidTime(t) {
  return typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
}
export function periodMinutes(p) {
  const [h1, m1] = (p?.debut || '00:00').split(':').map(Number);
  const [h2, m2] = (p?.fin || '00:00').split(':').map(Number);
  const diff = h2 * 60 + m2 - (h1 * 60 + m1);
  return diff > 0 ? diff : 0;
}
export function formatHours(mins) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

/** Statutory Quebec school holidays falling within [debut, fin] (Mon–Fri). */
export function quebecHolidays(debut, fin) {
  if (!isValidISO(debut) || !isValidISO(fin)) return [];
  const yStart = Number(debut.slice(0, 4));
  const yEnd = Number(fin.slice(0, 4));
  const nthWeekday = (year, month, dow, n) => {
    const first = new Date(Date.UTC(year, month - 1, 1));
    const offset = (dow - first.getUTCDay() + 7) % 7;
    return toISO(new Date(Date.UTC(year, month - 1, 1 + offset + (n - 1) * 7)));
  };
  const easter = (year) => {
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return toISO(new Date(Date.UTC(year, month - 1, day)));
  };
  const patriotes = (year) => {
    const may25 = new Date(Date.UTC(year, 4, 25));
    const back = (may25.getUTCDay() + 6) % 7 || 7;
    return toISO(new Date(Date.UTC(year, 4, 25 - back)));
  };
  const list = [
    { date: nthWeekday(yStart, 9, 1, 1), titre: 'Fête du Travail' },
    { date: nthWeekday(yStart, 10, 1, 2), titre: 'Action de grâce' },
    { date: addDays(easter(yEnd), -2), titre: 'Vendredi saint' },
    { date: addDays(easter(yEnd), 1), titre: 'Lundi de Pâques' },
    { date: patriotes(yEnd), titre: 'Journée nationale des patriotes' },
  ];
  return list.filter((x) => x.date >= debut && x.date <= fin && weekday(x.date) <= 5);
}

/** Indicative Quebec school break ranges (Winter holiday & March break) inside [debut, fin]. */
export function holidayRanges(debut, fin) {
  if (!isValidISO(debut) || !isValidISO(fin)) return { fetes: null, relache: null };
  const yStart = Number(debut.slice(0, 4));
  const yEnd = Number(fin.slice(0, 4));
  const fetesStart = mondayOf(`${yStart}-12-22`);
  const fetesEnd = addDays(mondayOf(`${yEnd}-01-01`), 4);
  const fetes = fetesStart >= debut && fetesEnd <= fin
    ? { from: fetesStart, to: fetesEnd, titre: 'Congé des Fêtes' }
    : null;
  const mar1 = `${yEnd}-03-01`;
  const w = weekday(mar1);
  const relacheStart = w === 1 ? mar1 : addDays(mar1, 8 - w);
  const relacheEnd = addDays(relacheStart, 4);
  const relache = relacheStart >= debut && relacheEnd <= fin
    ? { from: relacheStart, to: relacheEnd, titre: 'Semaine de relâche' }
    : null;
  return { fetes, relache };
}

export function splitLastTerm(terms) {
  const last = terms.at(-1);
  if (!last || !isValidISO(last.debut) || !isValidISO(last.fin) || last.debut >= last.fin) return null;
  const midpoint = addDays(last.debut, Math.ceil(diffDays(last.debut, last.fin) / 2));
  const monday = mondayOf(addDays(midpoint, 3));
  const debut = monday > last.debut && monday <= last.fin ? monday : midpoint;
  const usedIds = new Set(terms.map((t) => t.id));
  let nextId = terms.length + 1;
  while (usedIds.has(`e${nextId}`)) nextId++;
  return [
    ...terms.slice(0, -1),
    { ...last, fin: addDays(debut, weekday(debut) === 1 && diffDays(last.debut, debut) >= 3 ? -3 : -1) },
    { id: `e${nextId}`, debut, fin: last.fin },
  ];
}

/** Realistic Quebec primary school year defaults (~180 school days, Mon–Fri bounds, contiguous terms). */
export function quebecSchoolYear(startYear) {
  const y = Number(startYear) || 2026;
  const endY = y + 1;
  // Last Thursday of August (typically Aug 25–31, always before Labor Day)
  let debut = `${y}-08-31`;
  while (weekday(debut) !== 4) debut = addDays(debut, -1);
  // Last school weekday on or before June 23 (never Fête nationale / weekend)
  let fin = `${endY}-06-23`;
  while (weekday(fin) > 5) fin = addDays(fin, -1);
  // Term 1 ends on the Friday nearest Nov 6 (always Fri Nov 3–9)
  const nov6 = `${y}-11-06`;
  const offsetFri = ((5 - weekday(nov6)) % 7 + 7) % 7;
  const e1Fin = offsetFri <= 3 ? addDays(nov6, offsetFri) : addDays(nov6, offsetFri - 7);
  const e2Debut = addDays(e1Fin, 3);
  // Term 2 runs right up to March break; Term 3 opens on March break Monday (zero orphan days)
  const mar1 = `${endY}-03-01`;
  const wMar = weekday(mar1);
  const relacheStart = wMar === 1 ? mar1 : addDays(mar1, 8 - wMar);
  const e2Fin = addDays(relacheStart, -3);
  return {
    id: `annee_${y}`,
    libelle: `${y}-${endY}`,
    debut,
    fin,
    terms: [
      { id: 'e1', debut, fin: e1Fin },
      { id: 'e2', debut: e2Debut, fin: e2Fin },
      { id: 'e3', debut: relacheStart, fin },
    ],
  };
}

const fmtCache = new Map();
export function formatDate(iso, options = { weekday: 'long', day: 'numeric', month: 'long' }) {
  if (!isValidISO(iso)) return '';
  const key = JSON.stringify(options);
  if (!fmtCache.has(key)) fmtCache.set(key, new Intl.DateTimeFormat('fr-CA', { ...options, timeZone: 'UTC' }));
  return fmtCache.get(key).format(parseISO(iso));
}

export const DAY_NAMES = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi'];

export function inYear(doc, iso) {
  return iso >= doc.year.debut && iso <= doc.year.fin;
}
export function exceptionOn(doc, iso) {
  return doc.calendarExceptions.find((e) => e.date === iso) || null;
}
export function isSchoolDay(doc, iso) {
  return weekday(iso) <= 5 && inYear(doc, iso) && !exceptionOn(doc, iso);
}
export function schoolDays(doc, from = doc.year.debut, to = doc.year.fin) {
  const out = [];
  let d = from < doc.year.debut ? doc.year.debut : from;
  const end = to > doc.year.fin ? doc.year.fin : to;
  while (d <= end) {
    if (isSchoolDay(doc, d)) out.push(d);
    d = addDays(d, 1);
  }
  return out;
}
export function schoolDayCount(doc) {
  return schoolDays(doc).length;
}

export function termOf(doc, iso) {
  return doc.year.terms.find((t) => t.debut && t.fin && iso >= t.debut && iso <= t.fin) || null;
}
export function termWeekInfo(doc, iso) {
  const term = termOf(doc, iso);
  if (!term) return null;
  const m0 = mondayOf(term.debut);
  return {
    term,
    termIndex: doc.year.terms.indexOf(term) + 1,
    week: Math.floor(diffDays(m0, mondayOf(iso)) / 7) + 1,
    total: Math.floor(diffDays(m0, mondayOf(term.fin)) / 7) + 1,
  };
}

export function periods(doc) {
  return doc.timetable.periods;
}
export function teachingPeriods(doc) {
  return doc.timetable.periods.filter((p) => p.type === 'periode');
}
export function periodById(doc, id) {
  return doc.timetable.periods.find((p) => p.id === id) || null;
}
export function templateCell(doc, jour, periodId) {
  return doc.timetable.template[`${jour}-${periodId}`] || null;
}
/** Alternates 'A' / 'B' weeks relative to the school-year start Monday. */
export function weekParity(doc, iso) {
  const startMon = mondayOf(doc?.year?.debut || iso);
  const w = Math.floor(diffDays(startMon, mondayOf(iso)) / 7);
  return ((w % 2) + 2) % 2 === 0 ? 'A' : 'B';
}
export function hasBiweeklyTemplate(doc) {
  return Object.values(doc?.timetable?.template || {}).some((t) => t && (t.freq === 'biweekly_a' || t.freq === 'biweekly_b'));
}
export function firstWeekdayOnOrAfter(iso, jour) {
  if (!isValidISO(iso) || !(jour >= 1 && jour <= 7)) return iso;
  const offset = (jour - weekday(iso) + 7) % 7;
  return addDays(iso, offset);
}
export function templateCellActiveOn(doc, t, iso) {
  if (!t) return false;
  if (t.toDate && isValidISO(t.toDate) && iso > t.toDate) return false;
  if (t.fromDate && isValidISO(t.fromDate) && iso < t.fromDate) return false;
  if (t.freq === 'biweekly_a') return weekParity(doc, iso) === 'A';
  if (t.freq === 'biweekly_b') return weekParity(doc, iso) === 'B';
  if (t.freq === 'biweekly') {
    const anchor = isValidISO(t.anchorDate) ? t.anchorDate : (doc?.year?.debut || iso);
    const weeksDiff = Math.floor(diffDays(mondayOf(anchor), mondayOf(iso)) / 7);
    if (weeksDiff < 0) {
      if (t.beforeAnchor === 'none') return false;
      if (t.beforeAnchor === 'weekly') return true;
    }
    return ((weeksDiff % 2) + 2) % 2 === 0;
  }
  return true;
}
export function templateCellForDate(doc, iso, periodId) {
  const t = templateCell(doc, weekday(iso), periodId);
  return templateCellActiveOn(doc, t, iso) ? t : null;
}
export function templateRecurrenceBadge(doc, t, iso) {
  if (!t) return '';
  if (t.freq === 'biweekly') {
    if (t.beforeAnchor === 'weekly' && isValidISO(t.anchorDate) && mondayOf(iso) < mondayOf(t.anchorDate)) return '';
    return '1 sem. sur 2';
  }
  if (t.freq === 'biweekly_a' || t.freq === 'biweekly_b') {
    return `1/2 sem. (${t.freq === 'biweekly_a' ? 'A' : 'B'})`;
  }
  return '';
}
/** Next period only if it is directly adjacent (no break in between). */
export function nextAdjacentPeriodId(doc, periodId) {
  const list = doc.timetable.periods;
  const i = list.findIndex((p) => p.id === periodId);
  const next = list[i + 1];
  return i >= 0 && next && next.type === 'periode' ? next.id : null;
}
/** A cell nobody can plan in: non-school day, break, or locked template block. */
export function cellBlocked(doc, iso, periodId) {
  if (!isSchoolDay(doc, iso)) return true;
  const p = periodById(doc, periodId);
  if (!p || p.type !== 'periode') return true;
  const t = templateCellForDate(doc, iso, periodId);
  return Boolean(t && t.locked);
}
export function lessonCells(doc, lesson) {
  const cells = [lesson.slotId];
  if (lesson.span === 2) {
    const next = nextAdjacentPeriodId(doc, lesson.slotId);
    if (next) cells.push(next);
  }
  return cells;
}
export function lessonAt(doc, iso, periodId) {
  return doc.lessons.find((l) => l.date === iso && lessonCells(doc, l).includes(periodId)) || null;
}
export function lessonsOn(doc, iso) {
  const order = new Map(doc.timetable.periods.map((p, i) => [p.id, i]));
  return doc.lessons
    .filter((l) => l.date === iso)
    .sort((a, b) => (order.get(a.slotId) ?? 99) - (order.get(b.slotId) ?? 99));
}
/** O(N) lookup maps for rendering grids and batch operations without quadratic scans. */
export function lessonIndex(doc) {
  const order = new Map(doc.timetable.periods.map((p, i) => [p.id, i]));
  const byCell = new Map();
  const byDate = new Map();
  for (const l of doc.lessons) {
    for (const c of lessonCells(doc, l)) byCell.set(`${l.date}|${c}`, l);
    if (!byDate.has(l.date)) byDate.set(l.date, []);
    byDate.get(l.date).push(l);
  }
  for (const list of byDate.values()) {
    list.sort((a, b) => (order.get(a.slotId) ?? 99) - (order.get(b.slotId) ?? 99));
  }
  return { byCell, byDate };
}
export function weekDates(monday) {
  return [0, 1, 2, 3, 4].map((i) => addDays(monday, i));
}
export function compareCells(doc, a, b) {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const order = doc.timetable.periods.map((p) => p.id);
  return order.indexOf(a.slotId) - order.indexOf(b.slotId);
}
