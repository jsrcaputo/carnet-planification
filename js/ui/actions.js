// Lesson, day, backup and shortcut actions shared across views.
import { esc, uid, normalizeText } from '../util.js';
import { entryOf } from '../catalog.js';
import { formatDate, teachingPeriods, mondayOf, addDays, lessonsOn, exceptionOn, weekday } from '../calendar.js';
import {
  moveLesson, nextFreeCell, placementError, shiftFrom, shiftDay, setSpan,
  duplicateWeek, applyTemplate, ideaToLesson, createFollowUpLesson, lessonToIdea, isBlankLesson,
} from '../moves.js';
import { normalizeDoc, normalizeLesson } from '../storage.js';
import { formDialog, confirmDialog, openMenu, pickFile, $, $$ } from './dom.js';
import { openLessonDialog } from './lesson-dialog.js';
import { lessonTitle } from './render.js';
import { icon } from './icons.js';

export function followUpLesson(ctx, lessonId) {
  const r = ctx.run((d) => createFollowUpLesson(d, lessonId, { markDone: true }), { undoLabel: 'suite de séance', silent: true });
  if (!r.ok) {
    ctx.toast(r.error || 'Impossible de créer la suite.', { kind: 'error' });
    return;
  }
  ctx.toast(`Séance marquée faite et suite planifiée le ${formatDate(r.cell.date, { weekday: 'short', day: 'numeric', month: 'short' })}.`, { undo: true });
}

export function lessonMenu(ctx, anchor, lessonId) {
  const l = ctx.doc().lessons.find((x) => x.id === lessonId);
  if (!l) return;
  openMenu(anchor, [
    { label: 'Ouvrir', icon: icon('edit', 'ico ico-sm'), run: () => openLessonDialog(ctx, l.id) },
    { label: l.statut === 'faite' ? 'Marquer non faite' : 'Marquer faite', icon: icon('check', 'ico ico-sm'), run: () => toggleDone(ctx, l.id) },
    { label: 'Pas fini — Suite à la prochaine période…', icon: icon('arrowRight', 'ico ico-sm'), disabled: l.statut === 'annulee', run: () => followUpLesson(ctx, l.id) },
    '-',
    { label: 'Reporter / Déplacer…', icon: icon('forward', 'ico ico-sm'), disabled: l.locked, run: () => moveDialog(ctx, l.id, 'move') },
    { label: 'Décaler à partir d’ici…', icon: icon('shift', 'ico ico-sm'), disabled: l.locked, run: () => shiftWithPreview(ctx, l.date, l.slotId) },
    { label: 'Copier vers une date…', icon: icon('copy', 'ico ico-sm'), run: () => moveDialog(ctx, l.id, 'copy') },
    { label: 'Mettre dans le bac à idées', icon: icon('lightbulb', 'ico ico-sm'), disabled: l.locked, run: () => ctx.run((d) => lessonToIdea(d, l.id), { undoLabel: 'déplacement au bac à idées', success: 'Séance mise dans le bac à idées.', undoToast: true }) },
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
  const isCopy = mode === 'copy';
  const suggestion = nextFreeCell(doc, l, l.date, l.slotId, { preferSameSubject: true });
  const target = suggestion || { date: l.date, slotId: l.slotId };
  const subj = l.catalogId ? entryOf(ctx.cat, doc, l.catalogId) : null;
  await formDialog({
    title: isCopy ? 'Copier vers…' : 'Reporter / Déplacer la séance',
    body: `<p class="meta-line">« ${esc(lessonTitle(ctx.cat, doc, l))} » — ${esc(formatDate(l.date))}</p>
      <div class="form-grid">
        <label class="field">Date <input type="date" name="date" value="${esc(target.date)}" min="${esc(doc.year.debut)}" max="${esc(doc.year.fin)}"></label>
        <label class="field">Période <select name="slot">${periodSelect(doc, target.slotId)}</select></label>
      </div>
      <p class="hint">Suggestion : prochaine case libre${subj ? ` de ${esc(subj.nom)}` : ''}.${isCopy ? ' L’originale reste en place.' : ' Seule cette séance bouge.'}</p>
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

/** Atomic storm / holiday / pedago day handler (1 Ctrl+Z), absorbing untouched blank cells cleanly. */
export async function dayExceptionDialog(ctx, date, defaultType = 'conge') {
  const doc = ctx.doc();
  const existing = exceptionOn(doc, date);
  const allOnDay = lessonsOn(doc, date);
  const activeAll = allOnDay.filter((l) => l.statut !== 'annulee');
  const lockedLessons = activeAll.filter((l) => l.locked);
  const cancelledOnDay = allOnDay.filter((l) => l.statut === 'annulee');
  let exType = existing?.type || defaultType;
  let action = 'shift';
  let includeLocked = false;

  const currentEligible = () => activeAll.filter((l) => includeLocked || !l.locked);

  const renderPreview = (form, showError) => {
    const host = $('[data-day-preview]', form);
    const submitBtn = form.querySelector('button[type=submit]');
    const eligible = currentEligible();
    const prepared = eligible.filter((l) => !isBlankLesson(l));
    if (!eligible.length) {
      showError('');
      if (submitBtn) submitBtn.disabled = false;
      host.innerHTML = `<p class="hint" style="margin:0">${lockedLessons.length ? `${lockedLessons.length} séance(s) verrouillée(s) resteront en place.` : 'Aucune séance active à déplacer pour cette journée.'}</p>`;
      return;
    }
    if (action === 'cancel') {
      showError('');
      if (submitBtn) submitBtn.disabled = false;
      host.innerHTML = `<p style="margin:0">${eligible.length} séance(s) de cette journée seront marquées <strong>Annulée</strong> (aucune autre journée ne bouge).</p>`;
      return;
    }
    const draft = structuredClone(doc);
    const r = shiftDay(draft, date, { type: exType, titre: form.titre?.value || '', action: 'shift', includeLocked, absorbBlanks: true });
    if (!r.ok) {
      host.innerHTML = '';
      showError(r.error);
      if (submitBtn) submitBtn.disabled = true;
      return;
    }
    showError('');
    if (submitBtn) submitBtn.disabled = false;
    if (!r.moves.length) {
      host.innerHTML = `<p class="hint" style="margin:0">${r.absorbedBlanks ? `${r.absorbedBlanks} case(s) vide(s) de l’horaire-type absorbée(s), aucune séance préparée à déplacer.` : 'Aucune séance préparée à déplacer.'}</p>`;
      return;
    }
    const fmt = (c) => `${formatDate(c.date, { weekday: 'short', day: 'numeric', month: 'short' })} P${teachingPeriods(draft).findIndex((p) => p.id === c.slotId) + 1}`;
    const rows = r.moves.slice(0, 14).map((m) => {
      const l = draft.lessons.find((x) => x.id === m.id);
      return `<li><strong>${esc(lessonTitle(ctx.cat, draft, l))}</strong> : ${esc(fmt(m.from))} → ${esc(fmt(m.to))}</li>`;
    }).join('');
    const extras = [];
    if (r.absorbedBlanks) extras.push(`${r.absorbedBlanks} case(s) vide(s) absorbée(s)`);
    if (r.lockedKept) extras.push(`${r.lockedKept} verrouillée(s) conservée(s)`);
    host.innerHTML = `<p style="margin:0">${r.moves.length} séance(s) préparée(s) décalée(s) en une seule opération${extras.length ? ` (${extras.join(', ')})` : ''}. Ctrl+Z pour tout annuler.${!prepared.length ? '' : ''}</p>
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
      ${activeAll.length ? `<div class="field"><span>Que faire des séances de ce jour ?</span>
        <div class="seg-control" role="group" aria-label="Sort des séances">
          <button type="button" data-dayact="shift" aria-pressed="true">Décaler au prochain jour de classe</button>
          <button type="button" data-dayact="cancel" aria-pressed="false">Annuler les séances du jour</button>
        </div>
      </div>` : ''}
      ${lockedLessons.length ? `<label class="switch-row">
        <span class="switch-copy">
          <span class="switch-label">${icon('lock', 'ico ico-sm')}Déverrouiller et inclure les ${lockedLessons.length} séance(s) verrouillée(s)</span>
          <small>Par défaut, les séances verrouillées restent en place sur cette journée.</small>
        </span>
        <span class="sp-switch"><input type="checkbox" role="switch" name="includeLocked"><span class="sp-switch-track" aria-hidden="true"></span></span>
      </label>` : ''}
      ${existing && cancelledOnDay.length ? `<label class="check"><input type="checkbox" name="restoreCancelled" checked> Rétablir aussi les ${cancelledOnDay.length} séance(s) annulée(s) en planifiées si je retire l’exception</label>` : ''}
      <div data-day-preview></div>`,
    actions: [
      ...(existing ? [{ label: 'Retirer l’exception', value: 'remove', danger: true, ghost: true, left: true, icon: icon('close', 'ico ico-sm') }] : []),
      { label: 'Annuler', value: 'cancel' },
      { label: 'Appliquer', value: 'ok', primary: true, icon: icon('check', 'ico ico-sm') },
    ],
    onMount(form, _, showError) {
      renderPreview(form, showError);
      form.includeLocked?.addEventListener('change', () => {
        includeLocked = form.includeLocked.checked;
        renderPreview(form, showError);
      });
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
        const restore = Boolean(form.restoreCancelled?.checked);
        let restored = 0;
        ctx.run((d) => {
          d.calendarExceptions = d.calendarExceptions.filter((x) => x.date !== date);
          if (restore) {
            for (const l of d.lessons) {
              if (l.date === date && l.statut === 'annulee') { l.statut = 'planifiee'; restored++; }
            }
          }
        }, { undoLabel: 'retrait congé/pédago', success: restored ? `Journée rétablie (${restored} séance(s) remise(s) en planifiées).` : 'Journée rétablie.', undoToast: true });
        return true;
      }
      const titre = form.titre.value.trim();
      const r = ctx.run((d) => shiftDay(d, date, { type: exType, titre, action, includeLocked, absorbBlanks: true }), { undoLabel: exType === 'pedago' ? 'journée pédagogique' : 'congé / tempête', silent: true });
      if (!r.ok) return r.error;
      const blankInfo = r.absorbedBlanks ? ` (${r.absorbedBlanks} case(s) vide(s) absorbée(s))` : '';
      const msg = r.moves.length
        ? `${titre || 'Journée non scolaire'} : ${r.moves.length} séance(s) décalée(s)${blankInfo}.`
        : r.cancelled
          ? `${titre || 'Journée non scolaire'} : ${r.cancelled} séance(s) annulée(s).`
          : `${titre || 'Journée non scolaire'} enregistrée${blankInfo}.`;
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

/** Opens an old .json backup in read-only memory so the teacher can cherry-pick lessons or a week into the active year. */
export async function pickFromBackupDialog(ctx) {
  const file = await pickFile();
  if (!file) return;
  let raw;
  try { raw = JSON.parse(await file.text()); } catch { ctx.toast('Ce fichier n’est pas un JSON valide.', { kind: 'error' }); return; }
  const { doc: archive, errors } = normalizeDoc(raw, ctx.cat);
  if (errors.length) {
    await formDialog({
      title: 'Archive illisible',
      body: `<p>Impossible d’ouvrir cette sauvegarde en lecture seule.</p><ul class="preview-list">${errors.slice(0, 8).map((e) => `<li>${esc(e)}</li>`).join('')}</ul>`,
      actions: [{ label: 'Fermer', value: 'ok', primary: true }],
    });
    return;
  }

  const filled = archive.lessons
    .filter((l) => l.statut !== 'annulee' && !isBlankLesson(l))
    .sort((a, b) => a.date.localeCompare(b.date));
  const weeks = [...new Set(filled.map((l) => mondayOf(l.date)))].sort();
  const targetMonday = mondayOf(ctx.ui.date);
  let query = '';
  let filterSubj = '';

  const subjIds = [...new Set(filled.map((l) => l.catalogId).filter(Boolean))];

  const renderList = (form) => {
    const terms = normalizeText(query).split(/\s+/).filter(Boolean);
    const items = filled.filter((l) => {
      if (filterSubj && l.catalogId !== filterSubj) return false;
      if (!terms.length) return true;
      const e = entryOf(ctx.cat, archive, l.catalogId);
      const hay = normalizeText([l.titre, l.notes, ...l.materiel, e?.nom].filter(Boolean).join(' '));
      return terms.every((w) => hay.includes(w));
    });
    const host = $('[data-archive-list]', form);
    if (!items.length) {
      host.innerHTML = '<p class="hint">Aucune séance préparée ne correspond à ce filtre dans cette archive.</p>';
      return;
    }
    host.innerHTML = `<p class="hint" style="margin:0 0 .45rem">${items.length} séance(s) trouvée(s)${items.length > 60 ? ' (60 premières affichées — affinez la recherche)' : ''}.</p>
      <ul class="edit-list">${items.slice(0, 60).map((l) => {
        const e = entryOf(ctx.cat, archive, l.catalogId);
        return `<li class="lesson-row-item" style="--c:${esc(e?.couleur || '#64748b')}">
          <span class="lesson-row-date num">${esc(formatDate(l.date, { day: 'numeric', month: 'short', year: '2-digit' }))}</span>
          <span class="lesson-row-title"><strong>${esc(lessonTitle(ctx.cat, archive, l))}</strong> <small class="hint">${esc(e?.nom || '')}</small>${l.notes ? `<br><small class="hint">${esc(l.notes.slice(0, 90))}${l.notes.length > 90 ? '…' : ''}</small>` : ''}</span>
          <button type="button" class="btn btn-ghost btn-sm" data-pick-idea="${esc(l.id)}">${icon('lightbulb', 'ico ico-xs')}Bac à idées</button>
          <button type="button" class="btn btn-sm" data-pick-week="${esc(l.id)}">${icon('calendarPlus', 'ico ico-xs')}Cette semaine</button>
        </li>`;
      }).join('')}</ul>`;
  };

  await formDialog({
    title: `Puiser dans une archive — ${archive.year.libelle || file.name}`,
    wide: true,
    body: `<p class="hint" style="margin:0">Lecture seule : votre année active n’est jamais écrasée. Les séances reprises repartent en statut « Planifiée ».</p>
      <div class="form-grid">
        <label class="field">Rechercher dans l’archive
          <input type="search" name="q" data-no-enter placeholder="Titre, matière, matériel, notes…" autocomplete="off">
        </label>
        <label class="field">Matière
          <select name="subj" data-no-enter>
            <option value="">Toutes les matières</option>
            ${subjIds.map((id) => `<option value="${esc(id)}">${esc(entryOf(ctx.cat, archive, id)?.nom || id)}</option>`).join('')}
          </select>
        </label>
      </div>
      ${weeks.length ? `<div class="range-box" data-no-enter>
        <label class="field">Copier toute une semaine de l’archive vers la semaine du ${esc(formatDate(targetMonday, { day: 'numeric', month: 'short' }))}
          <select name="srcWeek">${weeks.map((m) => `<option value="${esc(m)}">Semaine du ${esc(formatDate(m, { day: 'numeric', month: 'long', year: 'numeric' }))}</option>`).join('')}</select>
        </label>
        <button type="button" class="btn btn-sm" data-copy-archive-week>${icon('copy', 'ico ico-xs')}Copier cette semaine</button>
      </div>` : ''}
      <div data-archive-list style="max-height:46vh;overflow:auto"></div>`,
    actions: [{ label: 'Fermer', value: 'ok', primary: true }],
    onMount(form) {
      renderList(form);
      form.q.addEventListener('input', () => { query = form.q.value; renderList(form); });
      form.subj.addEventListener('change', () => { filterSubj = form.subj.value; renderList(form); });
      form.addEventListener('click', (e) => {
        const bIdea = e.target.closest('[data-pick-idea]');
        if (bIdea) {
          const src = filled.find((x) => x.id === bIdea.dataset.pickIdea);
          if (!src) return;
          ctx.run((d) => {
            d.ideas.unshift({ id: uid('idee'), titre: lessonTitle(ctx.cat, archive, src), catalogId: src.catalogId || '', notes: src.notes || '' });
          }, { undoLabel: 'reprise archive → idée', success: 'Ajoutée au bac à idées.', undoToast: true });
          return;
        }
        const bWeek = e.target.closest('[data-pick-week]');
        if (bWeek) {
          const src = filled.find((x) => x.id === bWeek.dataset.pickWeek);
          if (!src) return;
          const curDoc = ctx.doc();
          const firstSlot = teachingPeriods(curDoc)[0]?.id || 'p1';
          const candidateDate = addDays(targetMonday, Math.min(4, Math.max(0, weekday(src.date) - 1)));
          const preferredSlot = teachingPeriods(curDoc).some((p) => p.id === src.slotId) ? src.slotId : firstSlot;
          const clone = normalizeLesson({
            ...structuredClone(src),
            id: uid('s'),
            date: candidateDate,
            slotId: preferredSlot,
            groupId: ctx.ui.groupId || (curDoc.groups.length === 1 ? curDoc.groups[0].id : ''),
            statut: 'planifiee',
            routineId: '',
            locked: false,
            span: 1,
          });
          let target = { date: candidateDate, slotId: preferredSlot };
          if (placementError(curDoc, clone, target.date, target.slotId)) {
            target = nextFreeCell(curDoc, clone, targetMonday, firstSlot, { preferSameSubject: true });
          }
          if (!target) { ctx.toast('Aucune période libre trouvée à partir de cette semaine.', { kind: 'error' }); return; }
          clone.date = target.date;
          clone.slotId = target.slotId;
          ctx.run((d) => { d.lessons.push(clone); }, { undoLabel: 'reprise séance archive', success: `Reprise le ${formatDate(target.date, { weekday: 'short', day: 'numeric', month: 'short' })}.`, undoToast: true });
          return;
        }
        if (e.target.closest('[data-copy-archive-week]') && form.srcWeek?.value) {
          const srcMon = form.srcWeek.value;
          const srcWeekLessons = filled.filter((l) => l.date >= srcMon && l.date <= addDays(srcMon, 4));
          let created = 0;
          let skipped = 0;
          ctx.run((d) => {
            const pIds = new Set(teachingPeriods(d).map((p) => p.id));
            const fallbackSlot = teachingPeriods(d)[0]?.id || 'p1';
            for (const src of srcWeekLessons) {
              const targetDate = addDays(targetMonday, weekday(src.date) - 1);
              const slotId = pIds.has(src.slotId) ? src.slotId : fallbackSlot;
              const clone = normalizeLesson({
                ...structuredClone(src),
                id: uid('s'),
                date: targetDate,
                slotId,
                groupId: ctx.ui.groupId || (d.groups.length === 1 ? d.groups[0].id : ''),
                statut: 'planifiee',
                routineId: '',
                locked: false,
              });
              if (placementError(d, clone, targetDate, slotId)) { skipped++; continue; }
              d.lessons.push(clone);
              created++;
            }
          }, { undoLabel: 'copie semaine archive', silent: true });
          ctx.toast(`${created} séance(s) reprise(s) dans votre semaine${skipped ? `, ${skipped} ignorée(s) (cases occupées)` : ''}.`, { undo: created > 0 });
        }
      });
    },
  });
}

/** Clean keyboard shortcuts cheat sheet modal (`?`). */
export function shortcutsHelpDialog() {
  const rows = [
    ['1 / 2 / 3 / 4', 'Basculer entre Année, Mois, Semaine et Jour'],
    ['← / →', 'Semaine, mois ou jour précédent / suivant'],
    ['A', 'Revenir à aujourd’hui'],
    ['/  ou  Ctrl+K', 'Ouvrir la recherche globale'],
    ['Ctrl+Z', 'Annuler la dernière action'],
    ['Ctrl+Shift+Z  ou  Ctrl+Y', 'Rétablir l’action annulée'],
    ['Ctrl+S', 'Enregistrer votre fichier de sauvegarde (.json)'],
    ['Ctrl+Entrée', 'Enregistrer la fenêtre ouverte'],
    ['Alt+Entrée', 'Enregistrer et passer à la période suivante (séance)'],
    ['Échap', 'Effacer le filtre actif, puis fermer la fenêtre'],
    ['?', 'Afficher ce pense-bête'],
  ];
  return formDialog({
    title: 'Raccourcis clavier',
    body: `<table class="annual-table" style="table-layout:auto">
      <tbody>${rows.map(([k, desc]) => `<tr><th style="width:42%;white-space:nowrap"><kbd>${esc(k)}</kbd></th><td>${esc(desc)}</td></tr>`).join('')}</tbody>
    </table>`,
    actions: [{ label: 'Fermer', value: 'ok', primary: true }],
  });
}
