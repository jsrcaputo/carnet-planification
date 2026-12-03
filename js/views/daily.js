import { esc } from '../util.js';
import { entryOf } from '../catalog.js';
import { formatDate, isSchoolDay, exceptionOn, inYear, templateCell, weekday, lessonAt, lessonCells, periodById } from '../calendar.js';
import { cardHtml } from '../ui/render.js';
import { toggleDone, moveDialog } from '../ui/actions.js';
import { bindGrid } from './weekly.js';
import { formDialog } from '../ui/dom.js';
import { projectSubstitution, substitutionHtml, printHtml } from '../print.js';

export function renderDay(ctx, el) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const date = ctx.ui.date;
  const ex = exceptionOn(doc, date);
  const school = isSchoolDay(doc, date);
  let pIndex = 0;
  const rows = doc.timetable.periods.map((p) => {
    if (p.type !== 'periode') return `<li class="day-row pause"><span class="time">${p.debut}–${p.fin}</span><span>${p.type === 'diner' ? 'Dîner' : 'Récréation'}</span></li>`;
    pIndex++;
    const head = `<span class="time"><strong>P${pIndex}</strong> ${p.debut}–${p.fin}</span>`;
    const l = lessonAt(doc, date, p.id);
    if (l && l.slotId !== p.id) return `<li class="day-row continued">${head}<span class="hint">↳ suite du bloc double</span></li>`;
    if (l) {
      const end = periodById(doc, lessonCells(doc, l).at(-1));
      return `<li class="day-row">${l.span === 2 ? `<span class="time"><strong>P${pIndex}–${pIndex + 1}</strong> ${p.debut}–${end.fin}</span>` : head}
        <div class="cell has-card" data-date="${date}" data-slot="${p.id}">${cardHtml(cat, doc, l, { draggable: false })}</div>
        <div class="day-actions">
          <button type="button" class="btn ${l.statut === 'faite' ? 'btn-success' : 'btn-ghost'}" data-done="${esc(l.id)}" aria-pressed="${l.statut === 'faite'}">✓ ${l.statut === 'faite' ? 'Faite' : 'Fait'}</button>
          <button type="button" class="btn btn-ghost" data-report="${esc(l.id)}" ${l.locked ? 'disabled' : ''}>↪ Reporter</button>
          <label class="check"><input type="checkbox" data-sub="${esc(l.id)}" ${l.includeSubstitution ? 'checked' : ''}> Suppléance</label>
        </div></li>`;
    }
    const t = templateCell(doc, weekday(date), p.id);
    if (t && t.locked) return `<li class="day-row">${head}<span class="fixed-inline">🔒 ${esc(entryOf(cat, doc, t.catalogId)?.nom || 'Verrouillé')}</span></li>`;
    return `<li class="day-row">${head}<div class="cell" data-date="${date}" data-slot="${p.id}"><button type="button" class="cell-empty" data-new>+ Ajouter une séance${t?.catalogId ? ` (${esc(entryOf(cat, doc, t.catalogId)?.nom)})` : ''}</button></div></li>`;
  });

  el.innerHTML = `<div class="view-toolbar">
      <h2>${esc(formatDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</h2>
      <div class="toolbar-actions">
        <button type="button" class="btn btn-ghost" data-act="subblock">✎ Bloc fixe de suppléance</button>
        <button type="button" class="btn btn-primary" data-act="print" ${school ? '' : 'disabled'}>🖨 Feuille de suppléance</button>
      </div></div>
    ${!school ? `<div class="notice">${ex ? `${ex.type === 'conge' ? 'Congé' : 'Journée pédagogique'}${ex.titre ? ` : ${esc(ex.titre)}` : ''}` : inYear(doc, date) ? 'Fin de semaine — aucune classe.' : "Cette date est hors de l'année scolaire."}</div>` : `<ol class="day-list">${rows.join('')}</ol>`}`;

  bindGrid(ctx, el);
  const gridClick = el.onclick;
  el.onclick = (e) => {
    const done = e.target.closest('[data-done]');
    if (done) { toggleDone(ctx, done.dataset.done); return; }
    const rep = e.target.closest('[data-report]');
    if (rep) { moveDialog(ctx, rep.dataset.report, 'report'); return; }
    if (e.target.closest('[data-act=print]')) { printHtml('sub', substitutionHtml(projectSubstitution(doc, cat, date))); return; }
    if (e.target.closest('[data-act=subblock]')) { editSubstitutionBlock(ctx); return; }
    if (e.target.matches('[data-sub]')) return;
    gridClick(e);
  };
  el.onchange = (e) => {
    const sub = e.target.closest('[data-sub]');
    if (sub) ctx.run((d) => { d.lessons.find((x) => x.id === sub.dataset.sub).includeSubstitution = sub.checked; });
  };
}

export async function editSubstitutionBlock(ctx) {
  await formDialog({
    title: 'Bloc fixe de suppléance',
    body: `<p class="hint">Texte imprimé en tête de chaque feuille de suppléance (routines, consignes, contacts de l'école). N'y inscrivez aucune donnée nominative d'élève.</p>
      <label class="field">Texte <textarea name="txt" rows="8">${esc(ctx.doc().substitutionBlock)}</textarea></label>`,
    actions: [{ label: 'Annuler', value: 'cancel' }, { label: 'Enregistrer', value: 'ok', primary: true }],
    onSubmit(_, form) {
      const r = ctx.run((d) => { d.substitutionBlock = form.txt.value; }, { success: 'Bloc de suppléance enregistré.' });
      return r.ok || r.error;
    },
  });
}
