import { esc } from '../util.js';
import { entryOf } from '../catalog.js';
import { formatDate, monthGridStart, addDays, addMonths, parseISO, exceptionOn, inYear, lessonIndex, todayISO, weekday } from '../calendar.js';
import { EVAL_TAG } from '../storage.js';
import { openMenu } from '../ui/dom.js';
import { dayExceptionDialog } from '../ui/actions.js';
import { openLessonDialog } from '../ui/lesson-dialog.js';
import { lessonTitle } from '../ui/render.js';
import { icon } from '../ui/icons.js';

export function renderMonth(ctx, el) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const first = `${ctx.ui.date.slice(0, 7)}-01`;
  const month = parseISO(first).getUTCMonth();
  const today = todayISO();
  const last = addDays(addMonths(first, 1), -1);
  const { byDate } = lessonIndex(doc);
  const weeks = [];
  for (let w = monthGridStart(first); w <= last; w = addDays(w, 7)) weeks.push(w);

  const termMarks = new Map();
  doc.year.terms.forEach((t, i) => {
    if (t.debut) termMarks.set(t.debut, { full: `Début ét. ${i + 1}`, short: `É${i + 1}` });
    if (t.fin) termMarks.set(t.fin, { full: `Fin ét. ${i + 1}`, short: `F${i + 1}` });
  });

  const dayCell = (date) => {
    const out = parseISO(date).getUTCMonth() !== month;
    const ex = exceptionOn(doc, date);
    const exColor = ex ? entryOf(cat, doc, ex.type)?.couleur : '';
    const lessons = (byDate.get(date) || []).filter((l) => !ctx.ui.groupId || !l.groupId || l.groupId === ctx.ui.groupId);
    const evals = lessons.filter((l) => l.tagIds.includes(EVAL_TAG) && l.statut !== 'annulee');
    const evalTooltip = evals.map((l) => {
      const e = entryOf(cat, doc, l.catalogId);
      return `${e?.nom ? `${e.nom} : ` : ''}${lessonTitle(cat, doc, l)}`;
    }).join(' · ');
    const evalColors = [...new Set(evals.map((l) => entryOf(cat, doc, l.catalogId)?.couleur).filter(Boolean))].slice(0, 3);
    const dayNote = doc.dayNotes?.[date] || '';
    const tm = termMarks.get(date);
    const isEmptyDay = !lessons.length && !ex && !tm;
    const max = 4;
    return `<div class="month-day ${out ? 'is-out' : ''} ${date === today ? 'is-today' : ''} ${ex ? `off-${ex.type}` : ''} ${inYear(doc, date) ? '' : 'is-outside'} ${isEmptyDay ? 'is-empty-day' : ''}" ${exColor ? `style="--ex-c:${esc(exColor)}"` : ''}>
      <div class="month-day-head">
        <button type="button" class="day-num-btn" data-day="${date}" aria-label="Ouvrir ${esc(formatDate(date))}"><span class="month-grid-date">${parseISO(date).getUTCDate()}</span><span class="month-agenda-date">${esc(formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' }))}</span></button>
        ${dayNote ? `<span class="day-head-note" title="${esc(dayNote)}" aria-label="Note du jour">${icon('note', 'ico ico-xs')}</span>` : ''}
        ${tm ? `<span class="term-mark" title="${esc(tm.full)}"><span class="term-mark-full">${esc(tm.full)}</span><span class="term-mark-short">${esc(tm.short)}</span></span>` : ''}
        <button type="button" class="icon-btn btn-sm" data-daymenu="${date}" aria-label="Options du ${esc(formatDate(date))}">${icon('more', 'ico ico-sm')}</button>
      </div>
      ${ex ? `<div class="exception-chip">${ex.type === 'conge' ? 'Congé' : 'Pédago'}${ex.titre ? ` · ${esc(ex.titre)}` : ''}</div>` : ''}
      ${evals.length ? `<div class="eval-chip" title="${esc(evalTooltip)}">${icon('bulletinFilled', 'ico ico-xs')}<span>${evals.length} éval.</span>${evalColors.length ? `<span class="eval-chip-dots">${evalColors.map((c) => `<i style="--c:${esc(c)}"></i>`).join('')}</span>` : ''}</div>` : ''}
      <ul class="month-items">${lessons.slice(0, max).map((l) => {
        const e = entryOf(cat, doc, l.catalogId);
        const linked = l.linkedCatalogIds.map((id) => entryOf(cat, doc, id)).filter(Boolean);
        const titleTxt = lessonTitle(cat, doc, l);
        const tip = linked.length ? `${titleTxt} (+ ${linked.map((x) => x.nom).join(', ')})` : titleTxt;
        return `<li style="--c:${esc(e?.couleur || '#94a3b8')}" class="${l.statut === 'faite' ? 'is-done' : ''} ${l.statut === 'annulee' ? 'is-cancelled' : ''}"><button type="button" data-lesson="${esc(l.id)}" title="${esc(tip)}">${linked.length ? `<span class="month-linked-dot" style="--c2:${esc(linked[0].couleur)}" aria-hidden="true"></span>` : ''}${esc(titleTxt)}</button></li>`;
      }).join('')}${lessons.length > max ? `<li class="more"><button type="button" data-day="${date}">Voir ${lessons.length - max} autre${lessons.length - max > 1 ? 's' : ''} séance${lessons.length - max > 1 ? 's' : ''}</button></li>` : ''}</ul>
    </div>`;
  };

  el.innerHTML = `<div class="view-toolbar">
      ${ctx.viewHeaderNavHtml(formatDate(first, { month: 'long', year: 'numeric' }))}
    </div>
    ${ctx.ui.groupId ? '<p class="group-filter-hint">Seuls le groupe sélectionné et les séances sans groupe sont affichés.</p>' : ''}
    <div class="month-agenda" aria-label="Agenda du mois">
      ${weeks.flatMap((w) => [0, 1, 2, 3, 4].map((i) => addDays(w, i))).filter((date) => parseISO(date).getUTCMonth() === month).map(dayCell).join('')}
    </div>
    <div class="grid-scroll month-desktop"><div class="month-grid">
      ${['Lun', 'Mar', 'Mer', 'Jeu', 'Ven'].map((d) => `<div class="month-head">${d}</div>`).join('')}
      ${weeks.map((w) => [0, 1, 2, 3, 4].map((i) => dayCell(addDays(w, i))).join('')).join('')}
    </div></div>`;

  ctx.bindViewHeaderNav(el);

  el.onclick = (e) => {
    const day = e.target.closest('[data-day]');
    if (day) { ctx.setUI({ view: 'day', date: day.dataset.day }); return; }
    const lesson = e.target.closest('[data-lesson]');
    if (lesson) { openLessonDialog(ctx, lesson.dataset.lesson); return; }
    const menu = e.target.closest('[data-daymenu]');
    if (menu) dayMenu(ctx, menu, menu.dataset.daymenu);
  };
}

function dayMenu(ctx, anchor, date) {
  const doc = ctx.doc();
  const ex = exceptionOn(doc, date);
  const weekend = weekday(date) > 5;
  const blocked = weekend || !inYear(doc, date);
  openMenu(anchor, [
    { label: 'Voir la journée', icon: icon('calendar', 'ico ico-sm'), run: () => ctx.setUI({ view: 'day', date }) },
    { label: 'Voir la semaine', icon: icon('grid', 'ico ico-sm'), run: () => ctx.setUI({ view: 'week', date }) },
    '-',
    { label: 'Journée pédagogique…', icon: icon('flag', 'ico ico-sm'), disabled: blocked, run: () => dayExceptionDialog(ctx, date, 'pedago') },
    { label: 'Congé / Tempête…', icon: icon('flag', 'ico ico-sm'), disabled: blocked, run: () => dayExceptionDialog(ctx, date, 'conge') },
    ex && { label: 'Retirer pédago / congé', icon: icon('close', 'ico ico-sm'), run: () => ctx.run((d) => { d.calendarExceptions = d.calendarExceptions.filter((x) => x.date !== date); }, { undoLabel: 'retrait pédago/congé', success: 'Exception retirée.', undoToast: true }) },
  ]);
}
