// Lesson and day actions shared by the week, day, month and side-panel views.
import { esc } from '../util.js';
import { entryOf } from '../catalog.js';
import { formatDate, teachingPeriods, mondayOf, addDays, lessonsOn, exceptionOn } from '../calendar.js';
import { moveLesson, nextFreeCell, placementError, shiftFrom, shiftDay, setSpan, duplicateWeek, applyTemplate, ideaToLesson } from '../moves.js';
import { formDialog, confirmDialog, openMenu, $, $$ } from './dom.js';
import { openLessonDialog } from './lesson-dialog.js';
import { lessonTitle } from './render.js';
import { icon } from './icons.js';

export function lessonMenu(ctx, anchor, lessonId) {
  const l = ctx.doc().lessons.find((x) => x.id === lessonId);
  if (!l) return;
  openMenu(anchor, [
    { label: 'Ouvrir', icon: icon('edit', 'ico ico-sm'), run: () => openLessonDialog(ctx, l.id) },
    { label: l.statut === 'faite' ? 'Marquer non faite' : 'Marquer faite', icon: icon('check', 'ico ico-sm'), run: () => toggleDone(ctx, l.id) },
    '-',
    { label: 'Reporter / Déplacer…', icon: icon('forward', 'ico ico-sm'), disabled: l.locked, run: () => moveDialog(ctx, l.id, 'move') },
    { label: 'Décaler à partir d’ici…', icon: icon('shift', 'ico ico-sm'), disabled: l.locked, run: () => shiftWithPreview(ctx, l.date, l.slotId) },
    { label: 'Copier vers une date…', icon: icon('copy', 'ico ico-sm'), run: () => moveDialog(ctx, l.id, 'copy') },
    '-',
    { label: l.span === 2 ? 'Bloc simple' : 'Bloc double (2 périodes)', icon: icon('span', 'ico ico-sm'), run: () => ctx.run((d) => setSpan(d, l.id, l.span === 2 ? 1 : 2), { undoLabel: 'bloc double', success: l.span === 2 ? 'Passé en bloc simple.' : 'Passé en bloc double.', undoToast: true }) },
    { label: l.locked ? 'Déverrouiller' : 'Verrouiller', icon: icon(l.locked ? 'unlock' : 'lock', 'ico ico-sm'), run: () => ctx.run((d) => { d.lessons.find((x) => x.id === l.id).locked = !l.locked; }, { undoLabel: 'verrou', success: l.locked ? 'Séance déverrouillée.' : 'Séance verrouillée.', undoToast: true }) },
    { label: 'Supprimer', icon: icon('trash', 'ico ico-sm'), danger: true, run: () => ctx.run((d) => { d.lessons = d.lessons.filter((x) => x.id !== l.id); }, { undoLabel: 'suppression', success: 'Séance supprimée.', undoToast: true }) },
  ]);
}

export function toggleDone(ctx, id) {
  let nextDone = false;
  ctx.run((d) => {
    const l = d.lessons.find((x) => x.id === id);
    if (!l) return { ok: false, error: 'Séance introuvable.' };
    nextDone = l.statut !== 'faite';
    l.statut = nextDone ? 'faite' : 'planifiee';
    return { ok: true };
  }, { undoLabel: 'statut fait', success: nextDone ? 'Séance marquée faite.' : 'Séance remise en planifiée.', undoToast: true });
}

function periodSelect(doc, selected) {
  return teachingPeriods(doc).map((p, i) => `<option value="${esc(p.id)}" ${p.id === selected ? 'selected' : ''}>Période ${i + 1} (${p.debut}–${p.fin})</option>`).join('');
}

/** Reporter / déplacer / copier vers une date et une période choisies. */
export async function moveDialog(ctx, id, mode = 'move') {
  const doc = ctx.doc();
  const l = doc.lessons.find((x) => x.id === id);
  if (!l) return;
  const suggestion = mode === 'copy' ? null : nextFreeCell(doc, l, l.date, l.slotId, { preferSameSubject: true });
  const target = suggestion || { date: l.date, slotId: l.slotId };
  const isCopy = mode === 'copy';
  const subj = l.catalogId ? entryOf(ctx.cat, doc, l.catalogId) : null;
  await formDialog({
    title: isCopy ? 'Copier vers…' : 'Reporter / Déplacer la séance',
    body: `<p class="meta-line">« ${esc(lessonTitle(ctx.cat, doc, l))} » — ${esc(formatDate(l.date))}</p>
      <div class="form-grid">
        <label class="field">Date <input type="date" name="date" value="${esc(target.date)}" min="${esc(doc.year.debut)}" max="${esc(doc.year.fin)}"></label>
        <label class="field">Période <select name="slot">${periodSelect(doc, target.slotId)}</select></label>
      </div>
      ${!isCopy ? `<p class="hint">Suggestion : prochaine case libre${subj ? ` de ${esc(subj.nom)}` : ''}. Seule cette séance bouge.</p>` : ''}
      <p class="hint" data-check></p>`,
    actions: [{ label: 'Annuler', value: 'cancel' }, { label: isCopy ? 'Copier' : 'Déplacer', value: 'ok', primary: true }],
    onMount(form) {
      const check = () => {
        const err = form.date.value ? placementError(ctx.doc(), l, form.date.value, form.slot.value, isCopy ? new Set() : new Set([l.id])) : 'Choisissez une date.';
        form.querySelector('[data-check]').textContent = err ? `Attention : ${err}` : 'Case libre.';
      };
      form.date.addEventListener('input', check);
      form.slot.addEventListener('change', check);
      check();
    },
    onSubmit(_, form) {
      const r = ctx.run((d) => moveLesson(d, id, form.date.value, form.slot.value, { copy: isCopy }), {
        undoLabel: isCopy ? 'copie de séance' : 'report de séance', silent: true,
      });
      if (!r.ok) return r.error;
      ctx.toast(isCopy ? 'Séance copiée.' : `Séance déplacée au ${formatDate(form.date.value, { weekday: 'long', day: 'numeric', month: 'long' })}.`, { undo: true });
      return true;
    },
  });
}

/** Décaler: preview the cascade (same subject or entire grid), then confirm. */
export async function shiftWithPreview(ctx, date, slotId) {
  const doc = ctx.doc();
  const start = doc.lessons.find((l) => l.date === date && l.slotId === slotId);
  const subj = start?.catalogId ? entryOf(ctx.cat, doc, start.catalogId) : null;
  let sameSubject = Boolean(subj);

  const compute = (onlySame) => {
    const draft = structuredClone(doc);
    const r = shiftFrom(draft, date, slotId, { sameSubject: onlySame });
    return { draft, r };
  };
  const renderPreview = (form, showError) => {
    const { draft, r } = compute(sameSubject);
    const host = $('[data-shift-preview]', form);
    const submitBtn = form.querySelector('button[type=submit]');
    if (!r.ok) {
      host.innerHTML = '';
      showError(r.error);
      if (submitBtn) submitBtn.disabled = true;
      return;
    }
    showError('');
    if (submitBtn) submitBtn.disabled = false;
    const fmt = (c) => `${formatDate(c.date, { weekday: 'short', day: 'numeric', month: 'short' })} P${teachingPeriods(draft).findIndex((p) => p.id === c.slotId) + 1}`;
    const rows = r.moves.map((m) => {
      const l = draft.lessons.find((x) => x.id === m.id);
      return `<li><strong>${esc(lessonTitle(ctx.cat, draft, l))}</strong> : ${esc(fmt(m.from))} → ${esc(fmt(m.to))}</li>`;
    }).join('');
    host.innerHTML = `<p style="margin:0">${r.moves.length} séance(s) seront décalées. Les blocs verrouillés, pauses et journées non scolaires sont sautés.</p>
      <ul class="preview-list">${rows}</ul>`;
  };

  await formDialog({
    title: 'Aperçu du décalage',
    body: `${subj ? `<div class="field"><span>Portée du décalage</span>
        <div class="seg-control" role="group" aria-label="Portée du décalage">
          <button type="button" data-scope="same" aria-pressed="true">${esc(subj.nom)} seulement</button>
          <button type="button" data-scope="all" aria-pressed="false">Toute la grille</button>
        </div></div>` : ''}
      <div data-shift-preview></div>`,
    actions: [{ label: 'Annuler', value: 'cancel' }, { label: 'Décaler', value: 'ok', primary: true, icon: icon('shift', 'ico ico-sm') }],
    onMount(form, _, showError) {
      renderPreview(form, showError);
      form.addEventListener('click', (e) => {
        const b = e.target.closest('[data-scope]');
        if (!b) return;
        sameSubject = b.dataset.scope === 'same';
        $$('[data-scope]', form).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        renderPreview(form, showError);
      });
    },
    onSubmit() {
      const r = ctx.run((d) => shiftFrom(d, date, slotId, { sameSubject }), { undoLabel: 'décalage', success: 'Décalage effectué.', undoToast: true, silent: true });
      return r.ok ? true : r.error;
    },
  });
}

/** Atomic storm / holiday / pedago day handler (1 Ctrl+Z). */
export async function dayExceptionDialog(ctx, date, defaultType = 'conge') {
  const doc = ctx.doc();
  const existing = exceptionOn(doc, date);
  const activeLessons = lessonsOn(doc, date).filter((l) => !l.locked && l.statut !== 'annulee');
  let exType = existing?.type || defaultType;
  let action = 'shift';

  const renderPreview = (form, showError) => {
    const host = $('[data-day-preview]', form);
    const submitBtn = form.querySelector('button[type=submit]');
    if (!activeLessons.length) {
      showError('');
      if (submitBtn) submitBtn.disabled = false;
      host.innerHTML = '<p class="hint" style="margin:0">Aucune séance active à déplacer pour cette journée.</p>';
      return;
    }
    if (action === 'cancel') {
      showError('');
      if (submitBtn) submitBtn.disabled = false;
      host.innerHTML = `<p style="margin:0">${activeLessons.length} séance(s) de cette journée seront marquées <strong>Annulée</strong> (aucune autre journée ne bouge).</p>`;
      return;
    }
    const draft = structuredClone(doc);
    const r = shiftDay(draft, date, { type: exType, titre: form.titre?.value || '', action: 'shift' });
    if (!r.ok) {
      host.innerHTML = '';
      showError(r.error);
      if (submitBtn) submitBtn.disabled = true;
      return;
    }
    showError('');
    if (submitBtn) submitBtn.disabled = false;
    const fmt = (c) => `${formatDate(c.date, { weekday: 'short', day: 'numeric', month: 'short' })} P${teachingPeriods(draft).findIndex((p) => p.id === c.slotId) + 1}`;
    const rows = r.moves.slice(0, 14).map((m) => {
      const l = draft.lessons.find((x) => x.id === m.id);
      return `<li><strong>${esc(lessonTitle(ctx.cat, draft, l))}</strong> : ${esc(fmt(m.from))} → ${esc(fmt(m.to))}</li>`;
    }).join('');
    host.innerHTML = `<p style="margin:0">${r.moves.length} séance(s) décalée(s) en une seule opération (Ctrl+Z pour tout annuler).</p>
      <ul class="preview-list">${rows}${r.moves.length > 14 ? `<li>… et ${r.moves.length - 14} autre(s)</li>` : ''}</ul>`;
  };

  await formDialog({
    title: `Imprévu / Congé — ${formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' })}`,
    body: `<div class="form-grid">
        <div class="field"><span>Type de journée</span>
          <div class="seg-control" role="group" aria-label="Type de journée">
            <button type="button" data-extype="conge" aria-pressed="${exType === 'conge'}">Congé / Tempête</button>
            <button type="button" data-extype="pedago" aria-pressed="${exType === 'pedago'}">Pédagogique</button>
          </div>
        </div>
        <label class="field">Titre <input name="titre" value="${esc(existing?.titre || (exType === 'conge' ? 'Tempête / Congé' : 'Journée pédagogique'))}" autocomplete="off"></label>
      </div>
      ${activeLessons.length ? `<div class="field"><span>Que faire des ${activeLessons.length} séance(s) de ce jour ?</span>
        <div class="seg-control" role="group" aria-label="Sort des séances">
          <button type="button" data-dayact="shift" aria-pressed="true">Décaler au prochain jour de classe</button>
          <button type="button" data-dayact="cancel" aria-pressed="false">Annuler les séances du jour</button>
        </div>
      </div>` : ''}
      <div data-day-preview></div>`,
    actions: [
      ...(existing ? [{ label: 'Retirer l’exception', value: 'remove', danger: true, ghost: true, left: true, icon: icon('close', 'ico ico-sm') }] : []),
      { label: 'Annuler', value: 'cancel' },
      { label: 'Appliquer', value: 'ok', primary: true, icon: icon('check', 'ico ico-sm') },
    ],
    onMount(form, _, showError) {
      renderPreview(form, showError);
      form.addEventListener('click', (e) => {
        const tBtn = e.target.closest('[data-extype]');
        if (tBtn) {
          exType = tBtn.dataset.extype;
          $$('[data-extype]', form).forEach((x) => x.setAttribute('aria-pressed', String(x === tBtn)));
          if (!existing && ['Tempête / Congé', 'Journée pédagogique', 'Congé'].includes(form.titre.value.trim())) {
            form.titre.value = exType === 'conge' ? 'Tempête / Congé' : 'Journée pédagogique';
          }
          renderPreview(form, showError);
          return;
        }
        const aBtn = e.target.closest('[data-dayact]');
        if (aBtn) {
          action = aBtn.dataset.dayact;
          $$('[data-dayact]', form).forEach((x) => x.setAttribute('aria-pressed', String(x === aBtn)));
          renderPreview(form, showError);
        }
      });
    },
    onSubmit(btn, form) {
      if (btn === 'remove') {
        ctx.run((d) => { d.calendarExceptions = d.calendarExceptions.filter((x) => x.date !== date); }, { undoLabel: 'retrait congé/pédago', success: 'Journée rétablie.', undoToast: true });
        return true;
      }
      const titre = form.titre.value.trim();
      const r = ctx.run((d) => shiftDay(d, date, { type: exType, titre, action }), { undoLabel: exType === 'pedago' ? 'journée pédagogique' : 'congé / tempête', silent: true });
      if (!r.ok) return r.error;
      const msg = r.moves.length
        ? `${titre || 'Journée non scolaire'} : ${r.moves.length} séance(s) décalée(s).`
        : r.cancelled
          ? `${titre || 'Journée non scolaire'} : ${r.cancelled} séance(s) annulée(s).`
          : `${titre || 'Journée non scolaire'} enregistrée.`;
      ctx.toast(msg, { undo: true });
      return true;
    },
  });
}

/** Plan an idea from Bac à idées without requiring drag-and-drop (keyboard & mobile friendly). */
export async function planIdeaDialog(ctx, ideaId) {
  const doc = ctx.doc();
  const idea = doc.ideas.find((i) => i.id === ideaId);
  if (!idea) return;
  const dummy = { id: '__idea__', date: ctx.ui.date, slotId: teachingPeriods(doc)[0]?.id || 'p1', span: 1, catalogId: idea.catalogId, groupId: ctx.ui.groupId };
  const suggestion = nextFreeCell(doc, dummy, ctx.ui.date, dummy.slotId, { preferSameSubject: true }) || { date: ctx.ui.date, slotId: dummy.slotId };
  await formDialog({
    title: 'Planifier l’idée',
    body: `<p class="meta-line">« <strong>${esc(idea.titre || 'Idée')}</strong> »</p>
      <div class="form-grid">
        <label class="field">Date <input type="date" name="date" value="${esc(suggestion.date)}" min="${esc(doc.year.debut)}" max="${esc(doc.year.fin)}"></label>
        <label class="field">Période <select name="slot">${periodSelect(doc, suggestion.slotId)}</select></label>
      </div>
      <label class="switch-row">
        <span class="switch-copy"><span class="switch-label">Garder dans le bac à idées</span><small>Copie l'idée dans la grille sans la retirer du bac</small></span>
        <span class="sp-switch"><input type="checkbox" role="switch" name="keepIdea"><span class="sp-switch-track" aria-hidden="true"></span></span>
      </label>
      <p class="hint" data-check></p>`,
    actions: [{ label: 'Annuler', value: 'cancel' }, { label: 'Planifier', value: 'ok', primary: true, icon: icon('calendarPlus', 'ico ico-sm') }],
    onMount(form) {
      const check = () => {
        const err = form.date.value ? placementError(ctx.doc(), dummy, form.date.value, form.slot.value) : 'Choisissez une date.';
        form.querySelector('[data-check]').textContent = err ? `Attention : ${err}` : 'Case libre.';
      };
      form.date.addEventListener('input', check);
      form.slot.addEventListener('change', check);
      check();
    },
    onSubmit(_, form) {
      const keepIdea = form.keepIdea.checked;
      const r = ctx.run((d) => ideaToLesson(d, ideaId, form.date.value, form.slot.value, ctx.ui.groupId, { keepIdea }), { undoLabel: 'idée planifiée', silent: true });
      if (!r.ok) return r.error;
      ctx.toast(`Idée planifiée le ${formatDate(form.date.value, { weekday: 'short', day: 'numeric', month: 'short' })}.`, { undo: true });
      return true;
    },
  });
}

export async function duplicateWeekDialog(ctx, monday) {
  const doc = ctx.doc();
  const res = await formDialog({
    title: 'Dupliquer la semaine',
    body: `<p>Copier les séances de la semaine du ${esc(formatDate(monday, { day: 'numeric', month: 'long' }))} vers la semaine du :</p>
      <label class="field">Lundi cible <input type="date" name="to" value="${esc(addDays(monday, 7))}" min="${esc(doc.year.debut)}" max="${esc(doc.year.fin)}"></label>
      <p class="hint">Les cases occupées, verrouillées ou non scolaires sont ignorées ; rien n'est écrasé.</p>`,
    actions: [{ label: 'Annuler', value: 'cancel' }, { label: 'Dupliquer', value: 'ok', primary: true, icon: icon('copy', 'ico ico-sm') }],
  });
  if (!res || !res.form.to.value) return;
  const to = mondayOf(res.form.to.value);
  const r = ctx.run((d) => duplicateWeek(d, monday, to), { undoLabel: 'duplication de semaine', silent: true });
  if (r.ok) ctx.toast(`${r.created} séance(s) copiée(s)${r.skipped ? `, ${r.skipped} ignorée(s) (case occupée ou bloquée)` : ''}.`, { undo: r.created > 0 });
}

/** Materializes the horaire-type ONLY for the displayed week (never saturating the whole year). */
export async function applyTemplateDialog(ctx, monday) {
  const from = monday || mondayOf(ctx.ui.date);
  const to = addDays(from, 4);
  const draft = structuredClone(ctx.doc());
  const preview = applyTemplate(draft, from, to);
  if (!preview.created) {
    ctx.toast("Rien à créer pour cette semaine : définissez l'horaire-type (Paramètres › Horaire) ou les cases sont déjà remplies.");
    return;
  }
  const ok = await confirmDialog(`Créer ${preview.created} séance(s) selon l'horaire-type pour la semaine du ${formatDate(from, { day: 'numeric', month: 'long' })} ?`, {
    title: 'Remplir cette semaine (horaire-type)', ok: 'Remplir la semaine',
    details: '<p class="hint">Seule cette semaine est remplie, afin de garder les semaines suivantes libres pour les reports et décalages. Ctrl+Z pour annuler.</p>',
  });
  if (ok) ctx.run((d) => applyTemplate(d, from, to), { undoLabel: 'semaine remplie (horaire-type)', success: `${preview.created} séance(s) créée(s).`, undoToast: true });
}
