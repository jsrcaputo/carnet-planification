import { esc } from '../util.js';
import { entryOf } from '../catalog.js';
import {
  mondayOf, weekDates, formatDate, isSchoolDay, exceptionOn, inYear, templateCellForDate,
  hasBiweeklyTemplate, weekParity, lessonIndex, lessonAt, cellBlocked, todayISO, lessonCells, lessonsOn,
} from '../calendar.js';
import { moveLesson, ideaToLesson, newLesson, isBlankLesson, markDayDone, shiftFrom } from '../moves.js';
import { cardHtml, lessonTitle } from '../ui/render.js';
import { lessonMenu, toggleDone, followUpLesson, duplicateWeekDialog, applyTemplateDialog, dayExceptionDialog, moveDialog } from '../ui/actions.js';
import { openLessonDialog } from '../ui/lesson-dialog.js';
import { formDialog, openMenu } from '../ui/dom.js';
import { projectWeek, weekHtml, printHtml } from '../print.js';
import { icon } from '../ui/icons.js';

function pastPendingLessons(doc, groupId, today) {
  return doc.lessons
    .filter((l) => l.date < today && l.statut === 'planifiee' && !isBlankLesson(l) && isSchoolDay(doc, l.date) && (!groupId || !l.groupId || l.groupId === groupId))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.slotId.localeCompare(b.slotId)));
}

async function openPendingLessonsDialog(ctx, list) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const ids = list.map((l) => l.id);
  let jumpLesson = null;
  let reportLessonId = null;

  const res = await formDialog({
    title: `Séances passées non cochées (${list.length})`,
    wide: true,
    body: `<p class="hint" style="margin:0">Cochez ce qui a été fait, créez une suite ou reportez ce qui reste à voir. Rien n’est modifié automatiquement.</p>
      <ul class="edit-list" style="max-height:48vh;overflow:auto">
        ${list.map((l) => {
          const e = entryOf(cat, doc, l.catalogId);
          return `<li class="lesson-row-item" style="--c:${esc(e?.couleur || '#64748b')}">
            <span class="lesson-row-date num">${esc(formatDate(l.date, { weekday: 'short', day: 'numeric', month: 'short' }))}</span>
            <strong class="lesson-row-title">${esc(lessonTitle(cat, doc, l))}</strong>
            <button type="button" class="btn btn-sm btn-ghost" data-p-done="${esc(l.id)}">${icon('check', 'ico ico-xs')}Faite</button>
            <button type="button" class="btn btn-sm btn-ghost" data-p-followup="${esc(l.id)}" title="Marquer faite et planifier la suite à la prochaine période libre">${icon('arrowRight', 'ico ico-xs')}Suite…</button>
            <button type="button" class="btn btn-sm btn-ghost" data-p-report="${esc(l.id)}" ${l.locked ? 'disabled' : ''}>${icon('forward', 'ico ico-xs')}Reporter</button>
            <button type="button" class="btn btn-sm btn-ghost" data-p-open="${esc(l.id)}">Ouvrir</button>
          </li>`;
        }).join('')}
      </ul>`,
    actions: [
      { label: 'Tout marquer fait', value: 'all_done', left: true, icon: icon('checkAll', 'ico ico-sm') },
      { label: 'Fermer', value: 'cancel', primary: true },
    ],
    onMount(form, dlg) {
      form.addEventListener('click', (e) => {
        const dBtn = e.target.closest('[data-p-done]');
        if (dBtn) {
          toggleDone(ctx, dBtn.dataset.pDone);
          dBtn.closest('li')?.remove();
          if (!form.querySelector('li')) dlg.close('cancel');
          return;
        }
        const fBtn = e.target.closest('[data-p-followup]');
        if (fBtn) {
          followUpLesson(ctx, fBtn.dataset.pFollowup);
          fBtn.closest('li')?.remove();
          if (!form.querySelector('li')) dlg.close('cancel');
          return;
        }
        const rBtn = e.target.closest('[data-p-report]');
        if (rBtn) {
          reportLessonId = rBtn.dataset.pReport;
          dlg.close('report');
          return;
        }
        const oBtn = e.target.closest('[data-p-open]');
        if (oBtn) {
          jumpLesson = list.find((x) => x.id === oBtn.dataset.pOpen) || null;
          dlg.close('open');
        }
      });
    },
    onSubmit(action) {
      if (action === 'all_done') {
        const idSet = new Set(ids);
        ctx.run((d) => {
          for (const l of d.lessons) if (idSet.has(l.id) && l.statut === 'planifiee') l.statut = 'faite';
        }, { undoLabel: 'séances passées marquées faites', success: `${ids.length} séance(s) marquée(s) faite(s).`, undoToast: true });
      }
      return true;
    },
  });

  if (reportLessonId) moveDialog(ctx, reportLessonId, 'move');
  else if (jumpLesson) {
    ctx.setUI({ date: jumpLesson.date, view: 'week' });
    openLessonDialog(ctx, jumpLesson.id);
  }
  return res;
}

function weekDayMenu(ctx, anchor, date) {
  const doc = ctx.doc();
  const school = isSchoolDay(doc, date);
  const plannedCount = school
    ? lessonsOn(doc, date).filter((l) => l.statut === 'planifiee' && !isBlankLesson(l) && (!ctx.ui.groupId || !l.groupId || l.groupId === ctx.ui.groupId)).length
    : 0;
  const ex = exceptionOn(doc, date);
  openMenu(anchor, [
    { label: 'Voir la journée', icon: icon('calendar', 'ico ico-sm'), run: () => ctx.setUI({ view: 'day', date }) },
    {
      label: plannedCount ? `Journée faite (${plannedCount})` : 'Journée faite',
      icon: icon('checkAll', 'ico ico-sm'),
      disabled: !plannedCount,
      run: () => {
        const r = ctx.run((d) => markDayDone(d, date, ctx.ui.groupId), { undoLabel: 'journée marquée faite', silent: true });
        if (r.ok && r.count) ctx.toast(`${r.count} séance(s) marquée(s) faite(s).`, { undo: true });
      },
    },
    '-',
    { label: ex ? 'Modifier congé / pédago…' : 'Tempête / Congé / Pédago…', icon: icon('flag', 'ico ico-sm'), run: () => dayExceptionDialog(ctx, date) },
  ]);
}

export function renderWeek(ctx, el) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const monday = mondayOf(ctx.ui.date);
  const days = weekDates(monday);
  const rows = doc.timetable.periods;
  const today = todayISO();
  const n = rows.length;
  const { byCell } = lessonIndex(doc);
  const rowTemplate = ['auto', ...rows.map((p) => (p.type === 'periode' ? 'minmax(var(--row-h), auto)' : 'auto'))].join(' ');
  let pIndex = 0;
  const cells = [];

  rows.forEach((p, r) => {
    const row = r + 2;
    if (p.type !== 'periode') {
      cells.push(`<div class="time pause-time" style="grid-row:${row};grid-column:1">${p.debut}</div>
        <div class="pause-row" style="grid-row:${row};grid-column:2 / 7">${p.type === 'diner' ? 'Dîner' : 'Récréation'} · ${p.debut}–${p.fin}</div>`);
      return;
    }
    pIndex++;
    cells.push(`<div class="time" style="grid-row:${row};grid-column:1"><strong>P${pIndex}</strong><span>${p.debut}</span><span>${p.fin}</span></div>`);
    days.forEach((date, c) => {
      const col = c + 2;
      if (!isSchoolDay(doc, date)) return;
      const isTodayCol = date === today ? 'is-today-col' : '';
      const lesson = byCell.get(`${date}|${p.id}`);
      if (lesson && lesson.slotId !== p.id) return;
      if (lesson) {
        const span = lessonCells(doc, lesson).length;
        const other = ctx.ui.groupId && lesson.groupId && lesson.groupId !== ctx.ui.groupId;
        cells.push(`<div class="cell has-card ${other ? 'is-other' : ''} ${isTodayCol}" style="grid-row:${row} / span ${span};grid-column:${col}" data-date="${date}" data-slot="${p.id}">${cardHtml(cat, doc, lesson)}</div>`);
        return;
      }
      const t = templateCellForDate(doc, date, p.id);
      if (t && t.locked) {
        const e = t.catalogId ? entryOf(cat, doc, t.catalogId) : null;
        const bwTag = t.freq === 'biweekly_a' || t.freq === 'biweekly_b' ? `1/2 sem. (${t.freq === 'biweekly_a' ? 'A' : 'B'})` : '';
        cells.push(`<div class="cell fixed ${isTodayCol}" style="grid-row:${row};grid-column:${col};--c:${esc(e?.couleur || '#64748b')}" title="Bloc fixe de l'horaire">${icon('lock', 'ico ico-xs')}<span>${esc(e?.nom || 'Verrouillé')}</span>${t.note ? `<small>${esc(t.note)}</small>` : ''}${bwTag ? `<small class="tt-biweekly-tag">${bwTag}</small>` : ''}</div>`);
        return;
      }
      const ghost = t?.catalogId ? entryOf(cat, doc, t.catalogId) : null;
      cells.push(`<div class="cell ${isTodayCol}" style="grid-row:${row};grid-column:${col}" data-date="${date}" data-slot="${p.id}">
        <button type="button" class="cell-empty ${ghost ? 'has-ghost' : ''}" data-new aria-label="Ajouter une séance ${esc(formatDate(date, { weekday: 'long' }))} période ${pIndex}" ${ghost ? `style="--c:${esc(ghost.couleur)}"` : ''}>
          ${ghost ? `<span class="ghost">${esc(ghost.nom)}</span>` : ''}<span class="plus">${icon('plus', 'ico')}</span></button></div>`);
    });
  });

  days.forEach((date, c) => {
    if (isSchoolDay(doc, date)) return;
    const ex = exceptionOn(doc, date);
    const exColor = ex ? entryOf(cat, doc, ex.type)?.couleur : '';
    const label = ex ? ex.titre || (ex.type === 'conge' ? 'Congé' : 'Journée pédagogique') : inYear(doc, date) ? '' : "Hors de l'année scolaire";
    cells.push(`<div class="day-off ${ex ? `off-${ex.type}` : ''}" style="grid-row:2 / ${n + 2};grid-column:${c + 2}${exColor ? `;--ex-c:${esc(exColor)}` : ''}"><span>${esc(label)}</span></div>`);
  });

  const pending = pastPendingLessons(doc, ctx.ui.groupId, today);
  const mobileDate = days.includes(ctx.ui.date) ? ctx.ui.date : days[0];

  const parityTag = hasBiweeklyTemplate(doc) ? ` · Sem. ${weekParity(doc, monday)}` : '';

  el.innerHTML = `<div class="view-toolbar">
      ${ctx.viewHeaderNavHtml(`Semaine du ${formatDate(monday, { day: 'numeric', month: 'long' })}${parityTag}`)}
      <div class="toolbar-actions">
        <button type="button" class="btn btn-ghost btn-sm" data-act="template">${icon('grid', 'ico ico-sm')}Remplir semaine</button>
        <details class="actions-disclosure"><summary class="btn btn-ghost btn-sm">Plus d’actions ${icon('chevronDown', 'ico ico-xs')}</summary><div class="actions-list">
          <button type="button" class="btn btn-ghost btn-sm" data-act="duplicate">${icon('copy', 'ico ico-sm')}Dupliquer</button>
          <button type="button" class="btn btn-ghost btn-sm" data-act="print">${icon('print', 'ico ico-sm')}Imprimer</button>
        </div></details>
      </div>
    </div>
    ${ctx.ui.groupId ? '<p class="group-filter-hint">Autres groupes atténués ; impression du groupe actif et des séances sans groupe.</p>' : ''}
    ${pending.length ? `<div class="week-pending-strip">${icon('clock', 'ico ico-xs')}<span><strong>${pending.length}</strong> séance${pending.length > 1 ? 's' : ''} passée${pending.length > 1 ? 's' : ''} non cochée${pending.length > 1 ? 's' : ''}</span><button type="button" class="link-btn" data-act="pending">Vérifier…</button></div>` : ''}
    <div class="week-mobile">
      <div class="week-mobile-days" role="group" aria-label="Jour de la semaine">
        ${days.map((date) => {
          const active = date === mobileDate;
          const off = !isSchoolDay(doc, date);
          return `<button type="button" class="btn btn-sm ${active ? 'btn-primary' : 'btn-ghost'} ${date === today ? 'is-today' : ''} ${off ? 'is-off' : ''}" data-mobile-week-day="${date}" aria-pressed="${active}">${esc(formatDate(date, { weekday: 'short', day: 'numeric' }))}</button>`;
        }).join('')}
      </div>
      <div class="week-mobile-bar">
        <strong>${esc(formatDate(mobileDate, { weekday: 'long', day: 'numeric', month: 'long' }))}</strong>
        <div class="toolbar-actions">
          <button type="button" class="btn btn-ghost btn-sm" data-day="${mobileDate}">${icon('calendar', 'ico ico-xs')}Vue jour</button>
          ${inYear(doc, mobileDate) ? `<button type="button" class="btn btn-ghost btn-sm" data-day-ex="${mobileDate}">${icon('flag', 'ico ico-xs')}Congé / Imprévu</button>` : ''}
        </div>
      </div>
      ${mobileDayHtml(ctx, mobileDate, byCell)}
    </div>
    <div class="grid-scroll week-desktop"><div class="week-grid" style="grid-template-rows:${rowTemplate}">
      <div class="corner" style="grid-row:1;grid-column:1"></div>
      ${days.map((d, c) => {
        const note = doc.dayNotes?.[d];
        return `<div class="day-head ${d === today ? 'is-today' : ''}" style="grid-row:1;grid-column:${c + 2}">
          <button type="button" class="link-btn" data-day="${d}">${esc(formatDate(d, { weekday: 'short' }))} <strong>${esc(formatDate(d, { day: 'numeric', month: 'short' }))}</strong></button>
          ${note ? `<button type="button" class="day-head-note" data-day="${d}" title="${esc(note)}" aria-label="Note du jour : ${esc(note)}">${icon('note', 'ico ico-xs')}</button>` : ''}
          ${inYear(doc, d) ? `<button type="button" class="icon-btn btn-sm day-head-menu" data-day-menu="${d}" aria-label="Actions du ${esc(formatDate(d))}" title="Actions de la journée">${icon('more', 'ico ico-xs')}</button>` : ''}
        </div>`;
      }).join('')}
      ${cells.join('')}
    </div></div>`;

  ctx.bindViewHeaderNav(el);
  el.querySelector('[data-act=template]').onclick = () => applyTemplateDialog(ctx, monday);
  el.querySelector('[data-act=duplicate]').onclick = () => duplicateWeekDialog(ctx, monday);
  el.querySelector('[data-act=print]').onclick = () => printHtml('week', weekHtml(doc, cat, projectWeek(doc, cat, monday, ctx.ui.groupId), `Semaine du ${formatDate(monday, { day: 'numeric', month: 'long', year: 'numeric' })}`, doc.weekMemos?.[monday] || '', { groupId: ctx.ui.groupId }));
  const pendingBtn = el.querySelector('[data-act=pending]');
  if (pendingBtn) pendingBtn.onclick = () => openPendingLessonsDialog(ctx, pending);
  bindGrid(ctx, el);
}

function mobileDayHtml(ctx, date, byCell) {
  const doc = ctx.doc();
  if (!isSchoolDay(doc, date)) {
    const ex = exceptionOn(doc, date);
    return `<p class="notice">${esc(ex?.titre || (ex?.type === 'pedago' ? 'Journée pédagogique' : ex ? 'Congé' : "Hors de l’année scolaire"))}</p>`;
  }
  let number = 0;
  const rows = doc.timetable.periods.map((p) => {
    if (p.type !== 'periode') return `<li class="day-row pause"><span class="time num">${esc(p.debut)}–${esc(p.fin)}</span><span>${p.type === 'diner' ? 'Dîner' : 'Récréation'}</span></li>`;
    number++;
    const lesson = byCell.get(`${date}|${p.id}`);
    if (lesson && lesson.slotId !== p.id) return '';
    const lastPeriod = lesson?.span === 2 ? doc.timetable.periods.find((period) => period.id === lessonCells(doc, lesson).at(-1)) : p;
    const time = `<span class="time num"><strong>P${number}${lesson?.span === 2 ? `–${number + 1}` : ''}</strong><span>${esc(p.debut)}–${esc(lastPeriod?.fin || p.fin)}</span></span>`;
    if (lesson) {
      const e = entryOf(ctx.cat, doc, lesson.catalogId);
      const other = ctx.ui.groupId && lesson.groupId && lesson.groupId !== ctx.ui.groupId;
      return `<li class="day-row has-lesson ${lesson.statut === 'faite' ? 'is-done' : ''} ${other ? 'is-other' : ''}" style="--c:${esc(e?.couleur || '#64748b')}">${time}<div class="cell has-card" data-date="${date}" data-slot="${esc(p.id)}">${cardHtml(ctx.cat, doc, lesson, { showDetails: true })}</div></li>`;
    }
    const template = templateCellForDate(doc, date, p.id);
    const entry = template?.catalogId ? entryOf(ctx.cat, doc, template.catalogId) : null;
    if (template?.locked) {
      const bw = template.freq === 'biweekly_a' || template.freq === 'biweekly_b' ? ` · 1/2 sem. (${template.freq === 'biweekly_a' ? 'A' : 'B'})` : '';
      return `<li class="day-row">${time}<span class="fixed-inline">${icon('lock', 'ico ico-sm')}<strong>${esc(entry?.nom || 'Verrouillé')}</strong>${template.note || bw ? `<small>${esc([template.note, bw.replace(/^ · /, '')].filter(Boolean).join(' · '))}</small>` : ''}</span></li>`;
    }
    return `<li class="day-row">${time}<div class="cell" data-date="${date}" data-slot="${esc(p.id)}"><button type="button" class="cell-empty" data-new>${icon('plus', 'ico ico-sm')}<span>Ajouter une séance${entry ? ` (${esc(entry.nom)})` : ''}</span></button></div></li>`;
  }).join('');
  return `<ol class="day-list">${rows}</ol>`;
}

export function bindGrid(ctx, el) {
  el.onclick = (e) => {
    if (e.target.closest('a.card-meta-link') || e.target.closest('.day-prep-pill')) return;
    const mobileDay = e.target.closest('[data-mobile-week-day]');
    if (mobileDay) { ctx.setUI({ date: mobileDay.dataset.mobileWeekDay }); return; }
    const dayMenuBtn = e.target.closest('[data-day-menu]');
    if (dayMenuBtn) { weekDayMenu(ctx, dayMenuBtn, dayMenuBtn.dataset.dayMenu); return; }
    const dayEx = e.target.closest('[data-day-ex]');
    if (dayEx) { dayExceptionDialog(ctx, dayEx.dataset.dayEx); return; }
    const quickDone = e.target.closest('[data-quick-done]');
    if (quickDone) { toggleDone(ctx, quickDone.dataset.quickDone); return; }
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
  let draggedLessonId = '';
  const clearDropMarks = () => {
    el.querySelectorAll('.drop-over, .drop-swap').forEach((c) => c.classList.remove('drop-over', 'drop-swap'));
  };
  el.ondragstart = (e) => {
    const card = e.target.closest('[data-lesson]');
    if (!card) return;
    draggedLessonId = card.dataset.lesson;
    e.dataTransfer.setData('text/plain', `lesson:${draggedLessonId}`);
    e.dataTransfer.effectAllowed = 'copyMove';
    requestAnimationFrame(() => card.classList.add('dragging'));
  };
  el.ondragend = (e) => {
    draggedLessonId = '';
    e.target.closest?.('[data-lesson]')?.classList.remove('dragging');
    clearDropMarks();
  };
  el.ondragover = (e) => {
    const cell = e.target.closest('.cell[data-date]');
    if (!cell || cellBlocked(ctx.doc(), cell.dataset.date, cell.dataset.slot)) return;
    const hoveredCard = cell.querySelector('[data-lesson]');
    const isSelf = hoveredCard && hoveredCard.dataset.lesson === draggedLessonId;
    const isCopy = e.ctrlKey || e.altKey;
    if (isSelf && !isCopy) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = isCopy ? 'copy' : 'move';
    el.querySelectorAll('.drop-over, .drop-swap').forEach((c) => {
      if (c !== cell) c.classList.remove('drop-over', 'drop-swap');
    });
    cell.classList.add('drop-over');
    const canSwap = Boolean(draggedLessonId && hoveredCard && !isSelf && !isCopy && !hoveredCard.classList.contains('is-locked'));
    cell.classList.toggle('drop-swap', canSwap);
  };
  el.ondragleave = (e) => {
    const cell = e.target.closest('.cell');
    if (cell && !cell.contains(e.relatedTarget)) cell.classList.remove('drop-over', 'drop-swap');
  };
  el.ondrop = async (e) => {
    const cell = e.target.closest('.cell[data-date]');
    if (!cell) return;
    e.preventDefault();
    clearDropMarks();
    draggedLessonId = '';
    const data = e.dataTransfer.getData('text/plain');
    const { date, slot } = cell.dataset;
    if (data.startsWith('lesson:')) {
      const id = data.slice(7);
      const copy = e.ctrlKey || e.altKey;
      const l = ctx.doc().lessons.find((x) => x.id === id);
      if (!l || (!copy && l.date === date && l.slotId === slot)) return;
      const r = ctx.run((d) => moveLesson(d, id, date, slot, { copy, swap: !copy }), { undoLabel: copy ? 'copie' : 'glisser-déposer', silent: true });
      if (!r.ok) ctx.toast(r.error || 'Déplacement impossible.', { kind: 'error' });
      else ctx.toast(copy ? 'Séance copiée.' : r.swapped ? 'Séances échangées.' : 'Séance déplacée.', { undo: true });
    } else if (data.startsWith('idea:')) {
      const ideaId = data.slice(5);
      const keepIdea = e.ctrlKey || e.altKey;
      const doc = ctx.doc();
      const existing = lessonAt(doc, date, slot);
      if (!existing || isBlankLesson(existing)) {
        const r = ctx.run((d) => ideaToLesson(d, ideaId, date, slot, ctx.ui.groupId, { keepIdea }), { undoLabel: 'idée planifiée', silent: true });
        if (!r.ok) ctx.toast(r.error || 'Placement impossible.', { kind: 'error' });
        else ctx.toast(keepIdea ? 'Idée copiée dans la grille.' : 'Idée ajoutée à la grille.', { undo: true });
        return;
      }
      if (existing.locked) {
        ctx.toast('Cette séance est verrouillée : déverrouillez-la avant de la remplacer.', { kind: 'error' });
        return;
      }
      const existingTitle = lessonTitle(ctx.cat, doc, existing);
      const res = await formDialog({
        title: 'Période déjà occupée',
        body: `<p style="margin:0">La période contient déjà « <strong>${esc(existingTitle)}</strong> ». Que voulez-vous faire ?</p>
          <p class="hint" style="margin:0"><strong>Décaler</strong> pousse cette séance et les suivantes d’un cran. <strong>Remplacer</strong> place l’idée ici et renvoie l’ancienne séance dans le bac à idées.</p>`,
        actions: [
          { label: 'Annuler', value: 'cancel' },
          { label: 'Décaler les séances', value: 'shift', icon: icon('forward', 'ico ico-sm') },
          { label: 'Remplacer', value: 'replace', primary: true, icon: icon('check', 'ico ico-sm') },
        ],
      });
      if (!res || res.action === 'cancel') return;
      if (res.action === 'shift') {
        const r = ctx.run((d) => {
          const sr = shiftFrom(d, date, slot, { sameSubject: false });
          if (!sr.ok) return sr;
          return ideaToLesson(d, ideaId, date, slot, ctx.ui.groupId, { keepIdea });
        }, { undoLabel: 'idée avec décalage', silent: true });
        if (!r.ok) ctx.toast(r.error || 'Décalage impossible.', { kind: 'error' });
        else ctx.toast('Séances décalées et idée ajoutée.', { undo: true });
        return;
      }
      const r = ctx.run((d) => ideaToLesson(d, ideaId, date, slot, ctx.ui.groupId, { keepIdea, replace: true }), { undoLabel: 'remplacement par une idée', silent: true });
      if (!r.ok) ctx.toast(r.error || 'Remplacement impossible.', { kind: 'error' });
      else ctx.toast('Période remplacée (ancienne séance conservée dans le bac à idées).', { undo: true });
    }
  };
}
