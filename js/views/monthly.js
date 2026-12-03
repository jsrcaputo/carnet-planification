import { esc } from '../util.js';
import { entryOf } from '../catalog.js';
import { formatDate, mondayOf, addDays, addMonths, parseISO, exceptionOn, inYear, lessonsOn, todayISO, weekday } from '../calendar.js';
import { EVAL_TAG } from '../storage.js';
import { openMenu, confirmDialog } from '../ui/dom.js';
import { openLessonDialog } from '../ui/lesson-dialog.js';
import { lessonTitle } from '../ui/render.js';

export function renderMonth(ctx, el) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const first = `${ctx.ui.date.slice(0, 7)}-01`;
  const month = parseISO(first).getUTCMonth();
  const today = todayISO();
  const last = addDays(addMonths(first, 1), -1);
  const weeks = [];
  for (let w = mondayOf(first); w <= last; w = addDays(w, 7)) weeks.push(w);
  const termMarks = new Map();
  doc.year.terms.forEach((t, i) => {
    if (t.debut) termMarks.set(t.debut, `Début étape ${i + 1}`);
    if (t.fin) termMarks.set(t.fin, `Fin étape ${i + 1}`);
  });
  const dayCell = (date) => {
    const out = parseISO(date).getUTCMonth() !== month;
    const ex = exceptionOn(doc, date);
    const lessons = lessonsOn(doc, date).filter((l) => !ctx.ui.groupId || !l.groupId || l.groupId === ctx.ui.groupId);
    const evals = lessons.filter((l) => l.tagIds.includes(EVAL_TAG));
    const max = 5;
    return `<div class="month-day ${out ? 'is-out' : ''} ${date === today ? 'is-today' : ''} ${ex ? `off-${ex.type}` : ''} ${inYear(doc, date) ? '' : 'is-outside'}">
      <div class="month-day-head">
        <button type="button" class="link-btn" data-day="${date}" aria-label="Ouvrir ${esc(formatDate(date))}">${parseISO(date).getUTCDate()}</button>
        ${termMarks.has(date) ? `<span class="term-mark">${esc(termMarks.get(date))}</span>` : ''}
        <button type="button" class="icon-btn btn-sm" data-daymenu="${date}" aria-label="Options du ${esc(formatDate(date))}">⋯</button>
      </div>
      ${ex ? `<div class="exception-chip">${ex.type === 'conge' ? 'Congé' : 'Pédago'}${ex.titre ? ` · ${esc(ex.titre)}` : ''}</div>` : ''}
      ${evals.length ? `<div class="eval-chip">★ ${evals.length} évaluation${evals.length > 1 ? 's' : ''}</div>` : ''}
      <ul class="month-items">${lessons.slice(0, max).map((l) => {
        const e = entryOf(cat, doc, l.catalogId);
        return `<li style="--c:${esc(e?.couleur || '#94a3b8')}" class="${l.statut === 'faite' ? 'is-done' : ''} ${l.statut === 'annulee' ? 'is-cancelled' : ''}"><button type="button" data-lesson="${esc(l.id)}">${esc(lessonTitle(cat, doc, l))}</button></li>`;
      }).join('')}${lessons.length > max ? `<li class="more"><button type="button" data-day="${date}">+${lessons.length - max} autres</button></li>` : ''}</ul>
    </div>`;
  };
  el.innerHTML = `<div class="view-toolbar"><h2>${esc(formatDate(first, { month: 'long', year: 'numeric' }))}</h2>
      <div class="toolbar-actions"><span class="hint">⋯ sur une journée : pédago / congé</span></div></div>
    <div class="grid-scroll"><div class="month-grid">
      ${['Lun', 'Mar', 'Mer', 'Jeu', 'Ven'].map((d) => `<div class="month-head">${d}</div>`).join('')}
      ${weeks.map((w) => [0, 1, 2, 3, 4].map((i) => dayCell(addDays(w, i))).join('')).join('')}
    </div></div>`;

  el.onclick = async (e) => {
    const day = e.target.closest('[data-day]');
    if (day) { ctx.setUI({ view: 'day', date: day.dataset.day }); return; }
    const lesson = e.target.closest('[data-lesson]');
    if (lesson) {
      openLessonDialog(ctx, lesson.dataset.lesson);
      return;
    }
    const menu = e.target.closest('[data-daymenu]');
    if (menu) dayMenu(ctx, menu, menu.dataset.daymenu);
  };
}

function dayMenu(ctx, anchor, date) {
  const doc = ctx.doc();
  const ex = exceptionOn(doc, date);
  const weekend = weekday(date) > 5;
  const count = lessonsOn(doc, date).length;
  const set = (type) => async () => {
    const titre = type === 'conge' ? 'Congé' : 'Journée pédagogique';
    if (count && !ex) {
      const ok = await confirmDialog(`${count} séance(s) sont prévues ce jour-là. Elles resteront enregistrées mais masquées tant que la journée est non scolaire; utilisez « Décaler » avant si vous voulez les reporter.`, { ok: `Marquer ${titre.toLowerCase()}` });
      if (!ok) return;
    }
    ctx.run((d) => {
      d.calendarExceptions = d.calendarExceptions.filter((x) => x.date !== date);
      d.calendarExceptions.push({ date, type, titre });
    }, { undoLabel: titre.toLowerCase(), undoToast: true, success: `${titre} ajouté(e).` });
  };
  openMenu(anchor, [
    { label: 'Voir la journée', icon: '📅', run: () => ctx.setUI({ view: 'day', date }) },
    { label: 'Voir la semaine', icon: '▦', run: () => ctx.setUI({ view: 'week', date }) },
    '-',
    { label: 'Marquer journée pédagogique', icon: '◆', disabled: weekend || !inYear(doc, date) || ex?.type === 'pedago', run: set('pedago') },
    { label: 'Marquer congé', icon: '◇', disabled: weekend || !inYear(doc, date) || ex?.type === 'conge', run: set('conge') },
    ex && { label: 'Retirer pédago/congé', icon: '✕', run: () => ctx.run((d) => { d.calendarExceptions = d.calendarExceptions.filter((x) => x.date !== date); }, { undoLabel: 'retrait pédago/congé' }) },
  ]);
}
