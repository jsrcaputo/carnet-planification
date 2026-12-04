import { esc } from '../util.js';
import { entryOf } from '../catalog.js';
import { formatDate, isSchoolDay, exceptionOn, inYear, templateCell, weekday, lessonIndex, lessonCells, periodById, schoolDays } from '../calendar.js';
import { SUBSTITUTION_TEMPLATE } from '../storage.js';
import { cardHtml } from '../ui/render.js';
import { toggleDone, moveDialog, dayExceptionDialog } from '../ui/actions.js';
import { bindGrid } from './weekly.js';
import { formDialog } from '../ui/dom.js';
import { projectSubstitution, substitutionHtml, substitutionText, multiSubstitutionHtml, printHtml } from '../print.js';
import { icon } from '../ui/icons.js';

export function renderDay(ctx, el) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const date = ctx.ui.date;
  const ex = exceptionOn(doc, date);
  const school = isSchoolDay(doc, date);
  const { byCell } = lessonIndex(doc);
  let pIndex = 0;

  const rows = doc.timetable.periods.map((p) => {
    if (p.type !== 'periode') {
      return `<li class="day-row pause"><span class="time num">${p.debut}–${p.fin}</span><span>${p.type === 'diner' ? 'Dîner' : 'Récréation'}</span></li>`;
    }
    pIndex++;
    const head = `<span class="time num"><strong>P${pIndex}</strong><span>${p.debut}–${p.fin}</span></span>`;
    const l = byCell.get(`${date}|${p.id}`);
    if (l && l.slotId !== p.id) return '';
    if (l) {
      const e = entryOf(cat, doc, l.catalogId);
      const end = periodById(doc, lessonCells(doc, l).at(-1));
      const other = ctx.ui.groupId && l.groupId && l.groupId !== ctx.ui.groupId;
      return `<li class="day-row has-lesson ${l.statut === 'faite' ? 'is-done' : ''} ${other ? 'is-other' : ''}" style="--c:${esc(e?.couleur || '#64748b')}">
        ${l.span === 2 ? `<span class="time num"><strong>P${pIndex}–${pIndex + 1}</strong><span>${p.debut}–${end.fin}</span></span>` : head}
        <div class="cell has-card" data-date="${date}" data-slot="${p.id}">${cardHtml(cat, doc, l, { draggable: true, showDetails: true, showQuickDone: false })}</div>
        <div class="day-actions">
          <button type="button" class="btn btn-sm ${l.statut === 'faite' ? 'btn-success' : 'btn-ghost'}" data-done="${esc(l.id)}" aria-pressed="${l.statut === 'faite'}">${icon('check', 'ico ico-sm')}${l.statut === 'faite' ? 'Faite' : 'Marquer faite'}</button>
          <button type="button" class="btn btn-sm btn-ghost" data-report="${esc(l.id)}" ${l.locked ? 'disabled' : ''}>${icon('forward', 'ico ico-sm')}Reporter</button>
          <label class="day-sub-switch">
            <span>Suppléance</span>
            <span class="sp-switch"><input type="checkbox" role="switch" data-sub="${esc(l.id)}" ${l.includeSubstitution ? 'checked' : ''}><span class="sp-switch-track" aria-hidden="true"></span></span>
          </label>
        </div></li>`;
    }
    const t = templateCell(doc, weekday(date), p.id);
    if (t && t.locked) {
      return `<li class="day-row">${head}<span class="fixed-inline">${icon('lock', 'ico ico-sm')}<strong>${esc(entryOf(cat, doc, t.catalogId)?.nom || 'Verrouillé')}</strong>${t.note ? `<small>${esc(t.note)}</small>` : ''}</span></li>`;
    }
    return `<li class="day-row">${head}<div class="cell" data-date="${date}" data-slot="${p.id}"><button type="button" class="cell-empty" data-new>${icon('plus', 'ico ico-sm')}<span>Ajouter une séance${t?.catalogId ? ` (${esc(entryOf(cat, doc, t.catalogId)?.nom)})` : ''}</span></button></div></li>`;
  }).filter(Boolean);

  el.innerHTML = `<div class="view-toolbar">
      ${ctx.viewHeaderNavHtml(formatDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}
      <div class="toolbar-actions">
        <button type="button" class="btn btn-primary btn-sm" data-act="print" ${school ? '' : 'disabled'}>${icon('print', 'ico ico-sm')}Feuille de suppléance</button>
        <details class="actions-disclosure"><summary class="btn btn-ghost btn-sm">Plus d’actions ${icon('chevronDown', 'ico ico-xs')}</summary><div class="actions-list">
        ${inYear(doc, date) && weekday(date) <= 5 ? `<button type="button" class="btn btn-ghost btn-sm" data-act="dayex">${icon('flag', 'ico ico-sm')}${ex ? 'Modifier congé/pédago' : 'Tempête / Congé'}</button>` : ''}
        <button type="button" class="btn btn-ghost btn-sm" data-act="subblock">${icon('edit', 'ico ico-sm')}Bloc fixe</button>
        <button type="button" class="btn btn-ghost btn-sm" data-act="copysub" ${school ? '' : 'disabled'} title="Copier le texte de suppléance prêt pour courriel">${icon('mail', 'ico ico-sm')}Copier courriel</button>
        <button type="button" class="btn btn-ghost btn-sm" data-act="submulti" title="Imprimer une feuille de suppléance sur plusieurs jours">${icon('calendar', 'ico ico-sm')}Multi-jours…</button>
        </div></details>
      </div>
    </div>
    ${ctx.ui.groupId ? '<p class="group-filter-hint">Les autres groupes restent visibles en atténué. La feuille de suppléance utilise le groupe sélectionné et les séances sans groupe.</p>' : ''}
    ${!school
      ? `<div class="notice">${ex ? `${ex.type === 'conge' ? 'Congé' : 'Journée pédagogique'}${ex.titre ? ` : ${esc(ex.titre)}` : ''}` : inYear(doc, date) ? 'Fin de semaine — aucune classe.' : "Cette date est hors de l'année scolaire."}</div>`
      : `<div class="day-note-box">
          <label for="dayNoteIn">${icon('edit', 'ico ico-xs')}Note du jour</label>
          <input id="dayNoteIn" type="text" data-day-note value="${esc(doc.dayNotes?.[date] || '')}" placeholder="Sortie, photo scolaire, surveillance, rappel pour la suppléance…" autocomplete="off">
        </div>
        <ol class="day-list">${rows.join('')}</ol>`}`;

  ctx.bindViewHeaderNav(el);

  const noteIn = el.querySelector('[data-day-note]');
  if (noteIn) {
    noteIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') noteIn.blur(); });
    noteIn.addEventListener('blur', () => {
      const val = noteIn.value.trim();
      if (val === (ctx.doc().dayNotes?.[date] || '')) return;
      ctx.run((d) => {
        if (!d.dayNotes) d.dayNotes = {};
        if (val) d.dayNotes[date] = val;
        else delete d.dayNotes[date];
      }, { scope: 'chrome' });
    });
  }

  bindGrid(ctx, el);
  const gridClick = el.onclick;
  el.onclick = async (e) => {
    const done = e.target.closest('[data-done]');
    if (done) { toggleDone(ctx, done.dataset.done); return; }
    const rep = e.target.closest('[data-report]');
    if (rep) { moveDialog(ctx, rep.dataset.report, 'move'); return; }
    if (e.target.closest('[data-act=dayex]')) { dayExceptionDialog(ctx, date); return; }
    if (e.target.closest('[data-act=print]')) {
      printHtml('sub', substitutionHtml(projectSubstitution(ctx.doc(), cat, date, { groupId: ctx.ui.groupId })));
      return;
    }
    if (e.target.closest('[data-act=copysub]')) {
      const txt = substitutionText(projectSubstitution(ctx.doc(), cat, date, { groupId: ctx.ui.groupId }));
      try {
        await navigator.clipboard.writeText(txt);
        ctx.toast('Feuille de suppléance copiée (prête à coller dans un courriel).');
      } catch {
        ctx.toast('Copie impossible dans ce navigateur.', { kind: 'error' });
      }
      return;
    }
    if (e.target.closest('[data-act=submulti]')) { openMultiSubDialog(ctx, date); return; }
    if (e.target.closest('[data-act=subblock]')) { editSubstitutionBlock(ctx); return; }
    if (e.target.closest('.day-sub-switch')) return;
    gridClick(e);
  };
  el.onchange = (e) => {
    const sub = e.target.closest('[data-sub]');
    if (sub) ctx.run((d) => { d.lessons.find((x) => x.id === sub.dataset.sub).includeSubstitution = sub.checked; });
  };
}

async function openMultiSubDialog(ctx, date) {
  const doc = ctx.doc();
  const { cat } = ctx;
  let range = null;
  const res = await formDialog({
    title: 'Feuille de suppléance (multi-jours)',
    body: `<p class="hint" style="margin:0">Imprime une feuille par jour de classe dans la plage choisie. Les notes privées et les séances exclues ne sont jamais imprimées.</p>
      <div class="form-grid">
        <label class="field">Du <input type="date" name="from" value="${esc(date)}" min="${esc(doc.year.debut)}" max="${esc(doc.year.fin)}"></label>
        <label class="field">Au <input type="date" name="to" value="${esc(date)}" min="${esc(doc.year.debut)}" max="${esc(doc.year.fin)}"></label>
      </div>
      <p class="hint" data-sub-info></p>`,
    actions: [{ label: 'Annuler', value: 'cancel' }, { label: 'Imprimer', value: 'ok', primary: true, icon: icon('print', 'ico ico-sm') }],
    onMount(form) {
      const update = () => {
        const from = form.from.value;
        const to = form.to.value;
        const info = form.querySelector('[data-sub-info]');
        if (!from || !to || from > to) { info.textContent = 'Choisissez une plage valide.'; return; }
        const days = schoolDays(doc, from, to);
        info.textContent = `${days.length} jour(s) de classe inclus (une page par jour).`;
      };
      form.from.addEventListener('input', update);
      form.to.addEventListener('input', update);
      update();
    },
    onSubmit(_, form) {
      const from = form.from.value;
      const to = form.to.value;
      if (!from || !to || from > to) return 'Choisissez une plage de dates valide.';
      range = { from, to };
      return true;
    },
  });
  if (res?.action === 'ok' && range) {
    printHtml('sub', multiSubstitutionHtml(ctx.doc(), cat, range.from, range.to, { groupId: ctx.ui.groupId }));
  }
}

export async function editSubstitutionBlock(ctx) {
  await formDialog({
    title: 'Bloc fixe de suppléance',
    body: `<p class="hint" style="margin:0">Texte imprimé en tête de chaque feuille de suppléance (routines, consignes, contacts de l’école). N’y inscrivez aucune donnée nominative d’élève.</p>
      <label class="field">Texte <textarea name="txt" rows="9">${esc(ctx.doc().substitutionBlock)}</textarea></label>
      <div><button type="button" class="btn btn-ghost btn-sm" data-insert-tpl>${icon('sparkles', 'ico ico-sm')}Insérer un canevas type</button></div>`,
    actions: [{ label: 'Annuler', value: 'cancel' }, { label: 'Enregistrer', value: 'ok', primary: true, icon: icon('check', 'ico ico-sm') }],
    onMount(form) {
      form.querySelector('[data-insert-tpl]')?.addEventListener('click', () => {
        const cur = form.txt.value.trim();
        form.txt.value = cur ? `${cur}\n\n${SUBSTITUTION_TEMPLATE}` : SUBSTITUTION_TEMPLATE;
        form.txt.focus();
      });
    },
    onSubmit(_, form) {
      const r = ctx.run((d) => { d.substitutionBlock = form.txt.value; }, { success: 'Bloc de suppléance enregistré.' });
      return r.ok || r.error;
    },
  });
}
