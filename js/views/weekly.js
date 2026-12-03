import { esc } from '../util.js';
import { entryOf } from '../catalog.js';
import {
  mondayOf, weekDates, formatDate, isSchoolDay, exceptionOn, inYear, templateCell, weekday,
  lessonAt, cellBlocked, todayISO, lessonCells,
} from '../calendar.js';
import { moveLesson, ideaToLesson, newLesson } from '../moves.js';
import { cardHtml } from '../ui/render.js';
import { lessonMenu, duplicateWeekDialog, applyTemplateDialog } from '../ui/actions.js';
import { openLessonDialog } from '../ui/lesson-dialog.js';
import { projectWeek, weekHtml, printHtml } from '../print.js';

export function renderWeek(ctx, el) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const monday = mondayOf(ctx.ui.date);
  const days = weekDates(monday);
  const rows = doc.timetable.periods;
  const today = todayISO();
  const n = rows.length;
  const rowTemplate = ['auto', ...rows.map((p) => (p.type === 'periode' ? 'minmax(var(--row-h), auto)' : 'auto'))].join(' ');
  let pIndex = 0;
  const cells = [];
  rows.forEach((p, r) => {
    const row = r + 2;
    if (p.type !== 'periode') {
      cells.push(`<div class="time pause-time" style="grid-row:${row};grid-column:1">${p.debut}</div>
        <div class="pause-row" style="grid-row:${row};grid-column:2 / 7">${p.type === 'diner' ? 'Dîner' : 'Récréation'} · ${p.debut}–${p.fin}${p.locked ? ' 🔒' : ''}</div>`);
      return;
    }
    pIndex++;
    cells.push(`<div class="time" style="grid-row:${row};grid-column:1"><strong>P${pIndex}</strong><span>${p.debut}</span><span>${p.fin}</span></div>`);
    days.forEach((date, c) => {
      const col = c + 2;
      if (!isSchoolDay(doc, date)) return;
      const lesson = lessonAt(doc, date, p.id);
      if (lesson && lesson.slotId !== p.id) return;
      if (lesson) {
        const span = lessonCells(doc, lesson).length;
        const other = ctx.ui.groupId && lesson.groupId && lesson.groupId !== ctx.ui.groupId;
        cells.push(`<div class="cell has-card ${other ? 'is-other' : ''}" style="grid-row:${row} / span ${span};grid-column:${col}" data-date="${date}" data-slot="${p.id}">${cardHtml(cat, doc, lesson)}</div>`);
        return;
      }
      const t = templateCell(doc, weekday(date), p.id);
      if (t && t.locked) {
        const e = t.catalogId ? entryOf(cat, doc, t.catalogId) : null;
        cells.push(`<div class="cell fixed" style="grid-row:${row};grid-column:${col};--c:${esc(e?.couleur || '#94a3b8')}" title="Bloc fixe de l'horaire">🔒 ${esc(e?.nom || 'Verrouillé')}</div>`);
        return;
      }
      const ghost = t?.catalogId ? entryOf(cat, doc, t.catalogId) : null;
      cells.push(`<div class="cell" style="grid-row:${row};grid-column:${col}" data-date="${date}" data-slot="${p.id}">
        <button type="button" class="cell-empty" data-new aria-label="Ajouter une séance ${esc(formatDate(date, { weekday: 'long' }))} période ${pIndex}" ${ghost ? `style="--c:${esc(ghost.couleur)}"` : ''}>
          ${ghost ? `<span class="ghost">${esc(ghost.nom)}</span>` : ''}<span class="plus">+</span></button></div>`);
    });
  });
  days.forEach((date, c) => {
    if (isSchoolDay(doc, date)) return;
    const ex = exceptionOn(doc, date);
    const label = ex ? ex.titre || (ex.type === 'conge' ? 'Congé' : 'Journée pédagogique') : inYear(doc, date) ? '' : "Hors de l'année scolaire";
    cells.push(`<div class="day-off ${ex ? `off-${ex.type}` : ''}" style="grid-row:2 / ${n + 2};grid-column:${c + 2}"><span>${esc(label)}</span></div>`);
  });

  el.innerHTML = `<div class="view-toolbar">
      <h2>Semaine du ${esc(formatDate(monday, { day: 'numeric', month: 'long' }))}</h2>
      <div class="toolbar-actions">
        <button type="button" class="btn btn-ghost" data-act="duplicate">⧉ Dupliquer la semaine</button>
        <button type="button" class="btn btn-ghost" data-act="template">▦ Appliquer l'horaire-type à l'année</button>
        <button type="button" class="btn btn-ghost" data-act="print">🖨 Imprimer</button>
      </div></div>
    <p class="hint grid-hint">Glissez une séance pour la déplacer (Ctrl/Alt pour copier). Menu ⋯ : Reporter, Décaler, Déplacer, Copier, Bloc double.</p>
    <div class="grid-scroll"><div class="week-grid" style="grid-template-rows:${rowTemplate}">
      <div class="corner" style="grid-row:1;grid-column:1"></div>
      ${days.map((d, c) => `<div class="day-head ${d === today ? 'is-today' : ''}" style="grid-row:1;grid-column:${c + 2}">
        <button type="button" class="link-btn" data-day="${d}">${esc(formatDate(d, { weekday: 'short' }))} <strong>${esc(formatDate(d, { day: 'numeric', month: 'short' }))}</strong></button></div>`).join('')}
      ${cells.join('')}
    </div></div>`;

  el.querySelector('[data-act=duplicate]').onclick = () => duplicateWeekDialog(ctx, monday);
  el.querySelector('[data-act=template]').onclick = () => applyTemplateDialog(ctx);
  el.querySelector('[data-act=print]').onclick = () => printHtml('week', weekHtml(doc, cat, projectWeek(doc, cat, monday, ctx.ui.groupId), `Semaine du ${formatDate(monday, { day: 'numeric', month: 'long', year: 'numeric' })}`));
  bindGrid(ctx, el);
}

export function bindGrid(ctx, el) {
  el.onclick = (e) => {
    const day = e.target.closest('[data-day]');
    if (day) { ctx.setUI({ view: 'day', date: day.dataset.day }); return; }
    const menu = e.target.closest('[data-menu]');
    const card = e.target.closest('[data-lesson]');
    if (menu && card) { lessonMenu(ctx, menu, card.dataset.lesson); return; }
    if (card) { openLessonDialog(ctx, card.dataset.lesson); return; }
    const add = e.target.closest('[data-new]');
    if (add) {
      const cell = add.closest('[data-date]');
      openLessonDialog(ctx, null, newLesson(ctx.doc(), cell.dataset.date, cell.dataset.slot, { groupId: ctx.ui.groupId }));
    }
  };
  el.onkeydown = (e) => {
    const card = e.target.closest?.('[data-lesson]');
    if (!card || e.target !== card) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openLessonDialog(ctx, card.dataset.lesson); }
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); lessonMenu(ctx, card.querySelector('[data-menu]'), card.dataset.lesson); }
  };
  el.ondragstart = (e) => {
    const card = e.target.closest('[data-lesson]');
    if (!card) return;
    e.dataTransfer.setData('text/plain', `lesson:${card.dataset.lesson}`);
    e.dataTransfer.effectAllowed = 'copyMove';
    requestAnimationFrame(() => card.classList.add('dragging'));
  };
  el.ondragend = (e) => e.target.closest?.('[data-lesson]')?.classList.remove('dragging');
  el.ondragover = (e) => {
    const cell = e.target.closest('.cell[data-date]');
    if (!cell || cellBlocked(ctx.doc(), cell.dataset.date, cell.dataset.slot)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = e.ctrlKey || e.altKey ? 'copy' : 'move';
    el.querySelectorAll('.drop-over').forEach((c) => c !== cell && c.classList.remove('drop-over'));
    cell.classList.add('drop-over');
  };
  el.ondragleave = (e) => {
    const cell = e.target.closest('.cell');
    if (cell && !cell.contains(e.relatedTarget)) cell.classList.remove('drop-over');
  };
  el.ondrop = (e) => {
    const cell = e.target.closest('.cell[data-date]');
    if (!cell) return;
    e.preventDefault();
    cell.classList.remove('drop-over');
    const data = e.dataTransfer.getData('text/plain');
    const { date, slot } = cell.dataset;
    if (data.startsWith('lesson:')) {
      const id = data.slice(7);
      const copy = e.ctrlKey || e.altKey;
      const l = ctx.doc().lessons.find((x) => x.id === id);
      if (!l || (!copy && l.date === date && l.slotId === slot)) return;
      ctx.run((d) => moveLesson(d, id, date, slot, { copy }), { undoLabel: copy ? 'copie' : 'glisser-déposer', success: copy ? 'Séance copiée.' : 'Séance déplacée.', undoToast: true });
    } else if (data.startsWith('idea:')) {
      ctx.run((d) => ideaToLesson(d, data.slice(5), date, slot, ctx.ui.groupId), { undoLabel: 'idée planifiée', success: 'Idée ajoutée à la grille.', undoToast: true });
    }
  };
}
