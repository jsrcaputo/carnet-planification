import { esc } from '../util.js';
import { entryOf } from '../catalog.js';
import {
  formatDate, isSchoolDay, exceptionOn, inYear, templateCellForDate, weekday,
  lessonIndex, lessonCells, periodById, schoolDays, addDays, mondayOf, lessonsOn,
} from '../calendar.js';
import { substitutionTemplateFor, EVAL_TAG } from '../storage.js';
import { markDayDone, isBlankLesson } from '../moves.js';
import { cardHtml } from '../ui/render.js';
import { toggleDone, followUpLesson, moveDialog, dayExceptionDialog } from '../ui/actions.js';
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
  const prepDoneSet = new Set(doc.prepDone || []);
  let pIndex = 0;

  const dayLessons = school
    ? lessonsOn(doc, date).filter((l) => l.statut !== 'annulee' && (!ctx.ui.groupId || !l.groupId || l.groupId === ctx.ui.groupId))
    : [];
  const plannedCount = dayLessons.filter((l) => l.statut === 'planifiee' && !isBlankLesson(l)).length;
  const includedCount = dayLessons.filter((l) => l.includeSubstitution).length;
  const evalIncludedCount = dayLessons.filter((l) => l.includeSubstitution && l.tagIds.includes(EVAL_TAG)).length;
  const hasSubBlock = Boolean(doc.substitutionBlock?.trim());
  const weekMemo = doc.weekMemos?.[mondayOf(date)] || '';
  const nextSchool = !school ? schoolDays(doc, addDays(date, 1))[0] : null;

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
      return `<li class="day-row has-lesson ${l.statut === 'faite' ? 'is-done' : ''} ${other ? 'is-other' : ''} ${!l.includeSubstitution ? 'is-sub-excluded' : ''}" style="--c:${esc(e?.couleur || '#64748b')}">
        ${l.span === 2 ? `<span class="time num"><strong>P${pIndex}–${pIndex + 1}</strong><span>${p.debut}–${end.fin}</span></span>` : head}
        <div class="cell has-card" data-date="${date}" data-slot="${p.id}">${cardHtml(cat, doc, l, { draggable: true, showDetails: true, showQuickDone: false, prepDoneSet })}</div>
        <div class="day-actions">
          <button type="button" class="btn btn-sm ${l.statut === 'faite' ? 'btn-success' : 'btn-ghost'}" data-done="${esc(l.id)}" aria-pressed="${l.statut === 'faite'}">${icon('check', 'ico ico-sm')}${l.statut === 'faite' ? 'Faite' : 'Marquer faite'}</button>
          <button type="button" class="btn btn-sm btn-ghost" data-followup="${esc(l.id)}" ${l.statut === 'annulee' ? 'disabled' : ''} title="Marquer faite et planifier la suite à la prochaine période libre">${icon('arrowRight', 'ico ico-sm')}Suite…</button>
          <button type="button" class="btn btn-sm btn-ghost" data-report="${esc(l.id)}" ${l.locked ? 'disabled' : ''}>${icon('forward', 'ico ico-sm')}Reporter</button>
          <label class="day-sub-switch">
            <span>Suppléance</span>
            <span class="sp-switch"><input type="checkbox" role="switch" data-sub="${esc(l.id)}" ${l.includeSubstitution ? 'checked' : ''}><span class="sp-switch-track" aria-hidden="true"></span></span>
          </label>
        </div></li>`;
    }
    const t = templateCellForDate(doc, date, p.id);
    if (t && t.locked) {
      const bw = t.freq === 'biweekly_a' || t.freq === 'biweekly_b' ? `1/2 sem. (${t.freq === 'biweekly_a' ? 'A' : 'B'})` : '';
      const subTxt = [t.note, bw].filter(Boolean).join(' · ');
      return `<li class="day-row">${head}<span class="fixed-inline">${icon('lock', 'ico ico-sm')}<strong>${esc(entryOf(cat, doc, t.catalogId)?.nom || 'Verrouillé')}</strong>${subTxt ? `<small>${esc(subTxt)}</small>` : ''}</span></li>`;
    }
    return `<li class="day-row">${head}<div class="cell" data-date="${date}" data-slot="${p.id}"><button type="button" class="cell-empty" data-new>${icon('plus', 'ico ico-sm')}<span>Ajouter une séance${t?.catalogId ? ` (${esc(entryOf(cat, doc, t.catalogId)?.nom)})` : ''}</span></button></div></li>`;
  }).filter(Boolean);

  el.innerHTML = `<div class="view-toolbar">
      ${ctx.viewHeaderNavHtml(formatDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}
      <div class="toolbar-actions">
        <button type="button" class="btn btn-primary btn-sm" data-act="print" ${school ? '' : 'disabled'}>${icon('print', 'ico ico-sm')}Feuille de suppléance</button>
        <button type="button" class="btn btn-ghost btn-sm" data-act="copysub" ${school ? '' : 'disabled'} title="Copier le texte de suppléance prêt pour courriel">${icon('mail', 'ico ico-sm')}Copier courriel</button>
        ${school && plannedCount > 0 ? `<button type="button" class="btn btn-ghost btn-sm" data-act="daydone" title="Marquer toutes les séances préparées de cette journée comme faites">${icon('checkAll', 'ico ico-sm')}Journée faite</button>` : ''}
        <details class="actions-disclosure"><summary class="btn btn-ghost btn-sm">Plus d’actions ${icon('chevronDown', 'ico ico-xs')}</summary><div class="actions-list">
          ${inYear(doc, date) && weekday(date) <= 5 ? `<button type="button" class="btn btn-ghost btn-sm" data-act="dayex">${icon('flag', 'ico ico-sm')}${ex ? 'Modifier congé/pédago' : 'Tempête / Congé'}</button>` : ''}
          <button type="button" class="btn btn-ghost btn-sm" data-act="subblock">${icon('edit', 'ico ico-sm')}Bloc fixe</button>
          <button type="button" class="btn btn-ghost btn-sm" data-act="submulti" title="Imprimer une feuille de suppléance sur plusieurs jours">${icon('calendar', 'ico ico-sm')}Multi-jours…</button>
        </div></details>
      </div>
    </div>
    ${ctx.ui.groupId ? '<p class="group-filter-hint">Autres groupes atténués ; suppléance du groupe actif et des séances sans groupe.</p>' : ''}
    ${!school
      ? `<div class="notice" style="display:flex;align-items:center;justify-content:space-between;gap:.6rem;flex-wrap:wrap">
          <span>${ex ? `${ex.type === 'conge' ? 'Congé' : 'Journée pédagogique'}${ex.titre ? ` : ${esc(ex.titre)}` : ''}` : inYear(doc, date) ? 'Fin de semaine — aucune classe.' : "Cette date est hors de l'année scolaire."}</span>
          ${nextSchool ? `<button type="button" class="btn btn-sm btn-primary" data-jump-day="${nextSchool}">Prochain jour de classe (${esc(formatDate(nextSchool, { weekday: 'short', day: 'numeric', month: 'short' }))}) ${icon('arrowRight', 'ico ico-xs')}</button>` : ''}
        </div>`
      : `<div class="day-sub-strip ${!hasSubBlock ? 'is-warn' : ''}">
          ${icon('print', 'ico ico-xs')}
          <span>Suppléance : <strong>${includedCount}/${dayLessons.length}</strong> période${dayLessons.length > 1 ? 's' : ''} incluse${includedCount > 1 ? 's' : ''}</span>
          ${hasSubBlock
            ? `<span>· Bloc fixe prêt</span><button type="button" class="link-btn" data-act="subblock">Modifier</button>`
            : `<span>· Bloc fixe vide</span><button type="button" class="link-btn" data-act="quick-sub-tpl">Insérer le canevas type</button>`}
          ${evalIncludedCount ? `<span class="hint" style="margin:0">· ${evalIncludedCount} éval. incluse${evalIncludedCount > 1 ? 's' : ''}</span>` : ''}
        </div>
        ${weekMemo ? `<div class="day-week-memo">${icon('note', 'ico ico-xs')}<span><strong>Mémo semaine :</strong> ${esc(weekMemo)}</span><button type="button" class="link-btn" data-act="open-memo">Ouvrir</button></div>` : ''}
        <div class="day-note-box">
          <label for="dayNoteIn">${icon('edit', 'ico ico-xs')}Note du jour</label>
          <input id="dayNoteIn" type="text" data-day-note value="${esc(doc.dayNotes?.[date] || '')}" placeholder="Sortie, photo scolaire, surveillance, rappel pour la suppléance…" autocomplete="off">
          <span class="day-note-status" data-day-note-status>${doc.dayNotes?.[date] ? 'Enregistré' : ''}</span>
        </div>
        <ol class="day-list">${rows.join('')}</ol>`}`;

  ctx.bindViewHeaderNav(el);

  const noteIn = el.querySelector('[data-day-note]');
  const noteStatus = el.querySelector('[data-day-note-status]');
  if (noteIn) {
    let noteTimer = null;
    const saveNote = () => {
      clearTimeout(noteTimer);
      noteTimer = null;
      if (!noteIn.isConnected) return;
      const val = noteIn.value.trim();
      if (val === (ctx.doc().dayNotes?.[date] || '')) {
        if (noteStatus) noteStatus.textContent = val ? 'Enregistré' : '';
        return;
      }
      ctx.run((d) => {
        if (!d.dayNotes) d.dayNotes = {};
        if (val) d.dayNotes[date] = val;
        else delete d.dayNotes[date];
      }, { scope: 'chrome', undoLabel: 'note du jour' });
      if (noteStatus) noteStatus.textContent = val ? 'Enregistré' : '';
    };
    noteIn.addEventListener('input', () => {
      if (noteStatus) noteStatus.textContent = 'Enregistrement…';
      clearTimeout(noteTimer);
      noteTimer = setTimeout(saveNote, 400);
    });
    noteIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') noteIn.blur(); });
    noteIn.addEventListener('blur', saveNote);
    ctx.registerFlush?.('dayNote', saveNote);
  } else {
    ctx.registerFlush?.('dayNote', null);
  }

  bindGrid(ctx, el);
  const gridClick = el.onclick;
  el.onclick = async (e) => {
    const jump = e.target.closest('[data-jump-day]');
    if (jump) { ctx.goDate(jump.dataset.jumpDay); return; }
    const done = e.target.closest('[data-done]');
    if (done) { toggleDone(ctx, done.dataset.done); return; }
    const fu = e.target.closest('[data-followup]');
    if (fu) { followUpLesson(ctx, fu.dataset.followup); return; }
    const rep = e.target.closest('[data-report]');
    if (rep) { moveDialog(ctx, rep.dataset.report, 'move'); return; }
    if (e.target.closest('[data-act=daydone]')) {
      const r = ctx.run((d) => markDayDone(d, date, ctx.ui.groupId), { undoLabel: 'journée marquée faite', silent: true });
      if (r.ok && r.count) ctx.toast(`${r.count} séance(s) marquée(s) faite(s).`, { undo: true });
      return;
    }
    if (e.target.closest('[data-act=dayex]')) { dayExceptionDialog(ctx, date); return; }
    if (e.target.closest('[data-act=print]')) {
      ctx.flushPending?.();
      printHtml('sub', substitutionHtml(projectSubstitution(ctx.doc(), cat, date, { groupId: ctx.ui.groupId })));
      return;
    }
    if (e.target.closest('[data-act=copysub]')) {
      ctx.flushPending?.();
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
    if (e.target.closest('[data-act=quick-sub-tpl]')) {
      ctx.run((d) => { d.substitutionBlock = substitutionTemplateFor(d.profile.roleId); }, { undoLabel: 'canevas de suppléance', success: 'Canevas type inséré — vous pouvez le personnaliser.', undoToast: true });
      return;
    }
    if (e.target.closest('[data-act=open-memo]')) {
      ctx.ui.panelSections = { ...(ctx.ui.panelSections || {}), memo: true };
      if (!ctx.isPanelOpen()) ctx.togglePanel(true);
      else ctx.setUI({}, 'side');
      return;
    }
    if (e.target.closest('.day-sub-switch') || e.target.closest('.day-prep-pill')) return;
    gridClick(e);
  };
  el.onchange = (e) => {
    const sub = e.target.closest('[data-sub]');
    if (sub) {
      ctx.run((d) => { d.lessons.find((x) => x.id === sub.dataset.sub).includeSubstitution = sub.checked; }, { undoLabel: 'inclusion suppléance' });
      return;
    }
    const prepChk = e.target.closest('[data-day-prep]');
    if (prepChk) {
      const key = prepChk.dataset.dayPrep;
      ctx.run((d) => {
        d.prepDone = Array.isArray(d.prepDone) ? d.prepDone : [];
        if (prepChk.checked) { if (!d.prepDone.includes(key)) d.prepDone.push(key); }
        else d.prepDone = d.prepDone.filter((x) => x !== key);
      }, { undoLabel: 'matériel préparé' });
    }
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
  const tpl = substitutionTemplateFor(ctx.doc().profile.roleId);
  await formDialog({
    title: 'Bloc fixe de suppléance',
    body: `<p class="hint" style="margin:0">Texte imprimé en tête de chaque feuille de suppléance (routines, départs/SDG, consignes, contacts de l’école). N’y inscrivez aucune donnée nominative d’élève.</p>
      <label class="field">Texte <textarea name="txt" rows="10">${esc(ctx.doc().substitutionBlock)}</textarea></label>
      <div><button type="button" class="btn btn-ghost btn-sm" data-insert-tpl>${icon('sparkles', 'ico ico-sm')}Insérer un canevas type</button></div>`,
    actions: [{ label: 'Annuler', value: 'cancel' }, { label: 'Enregistrer', value: 'ok', primary: true, icon: icon('check', 'ico ico-sm') }],
    onMount(form) {
      form.querySelector('[data-insert-tpl]')?.addEventListener('click', () => {
        const cur = form.txt.value.trim();
        form.txt.value = cur ? `${cur}\n\n${tpl}` : tpl;
        form.txt.focus();
      });
    },
    onSubmit(_, form) {
      const r = ctx.run((d) => { d.substitutionBlock = form.txt.value; }, { undoLabel: 'bloc de suppléance', success: 'Bloc de suppléance enregistré.' });
      return r.ok || r.error;
    },
  });
}
