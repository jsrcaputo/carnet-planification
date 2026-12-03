// Lesson actions shared by the week, day and month views.
import { esc } from '../util.js';
import { formatDate, teachingPeriods, mondayOf, addDays } from '../calendar.js';
import { moveLesson, nextFreeCell, placementError, shiftFrom, setSpan, duplicateWeek, applyTemplate } from '../moves.js';
import { formDialog, confirmDialog, openMenu } from './dom.js';
import { openLessonDialog } from './lesson-dialog.js';
import { lessonTitle } from './render.js';

export function lessonMenu(ctx, anchor, lessonId) {
  const l = ctx.doc().lessons.find((x) => x.id === lessonId);
  if (!l) return;
  openMenu(anchor, [
    { label: 'Ouvrir', icon: '✎', run: () => openLessonDialog(ctx, l.id) },
    { label: l.statut === 'faite' ? 'Marquer non faite' : 'Marquer faite', icon: '✓', run: () => toggleDone(ctx, l.id) },
    '-',
    { label: 'Reporter…', icon: '↪', disabled: l.locked, run: () => moveDialog(ctx, l.id, 'report') },
    { label: 'Décaler à partir d’ici…', icon: '⇥', disabled: l.locked, run: () => shiftWithPreview(ctx, l.date, l.slotId) },
    { label: 'Déplacer vers une date…', icon: '⇄', disabled: l.locked, run: () => moveDialog(ctx, l.id, 'move') },
    { label: 'Copier vers une date…', icon: '⧉', run: () => moveDialog(ctx, l.id, 'copy') },
    '-',
    { label: l.span === 2 ? 'Bloc simple' : 'Bloc double (2 périodes)', icon: '▭', run: () => ctx.run((d) => setSpan(d, l.id, l.span === 2 ? 1 : 2), { undoLabel: 'bloc double' }) },
    { label: l.locked ? 'Déverrouiller' : 'Verrouiller', icon: '🔒', run: () => ctx.run((d) => { d.lessons.find((x) => x.id === l.id).locked = !l.locked; }, { undoLabel: 'verrou' }) },
    { label: 'Supprimer', icon: '🗑', danger: true, run: () => ctx.run((d) => { d.lessons = d.lessons.filter((x) => x.id !== l.id); }, { undoLabel: 'suppression', success: 'Séance supprimée.', undoToast: true }) },
  ]);
}

export function toggleDone(ctx, id) {
  ctx.run((d) => {
    const l = d.lessons.find((x) => x.id === id);
    l.statut = l.statut === 'faite' ? 'planifiee' : 'faite';
  }, { undoLabel: 'statut fait' });
}

function periodSelect(doc, selected) {
  return teachingPeriods(doc).map((p, i) => `<option value="${esc(p.id)}" ${p.id === selected ? 'selected' : ''}>Période ${i + 1} (${p.debut}–${p.fin})</option>`).join('');
}

/** Reporter / déplacer / copier vers une date et une période choisies. */
export async function moveDialog(ctx, id, mode) {
  const doc = ctx.doc();
  const l = doc.lessons.find((x) => x.id === id);
  if (!l) return;
  const suggestion = mode === 'copy' ? null : nextFreeCell(doc, l);
  const target = suggestion || { date: l.date, slotId: l.slotId };
  const titles = { report: 'Reporter la séance', move: 'Déplacer vers…', copy: 'Copier vers…' };
  await formDialog({
    title: titles[mode],
    body: `<p class="meta-line">« ${esc(lessonTitle(ctx.cat, doc, l))} » — ${esc(formatDate(l.date))}</p>
      <div class="form-grid">
        <label class="field">Date <input type="date" name="date" value="${esc(target.date)}" min="${esc(doc.year.debut)}" max="${esc(doc.year.fin)}"></label>
        <label class="field">Période <select name="slot">${periodSelect(doc, target.slotId)}</select></label>
      </div>
      ${mode === 'report' ? '<p class="hint">Suggestion : prochaine case libre. Seule cette séance bouge.</p>' : ''}
      <p class="hint" data-check></p>`,
    actions: [{ label: 'Annuler', value: 'cancel' }, { label: mode === 'copy' ? 'Copier' : mode === 'report' ? 'Reporter' : 'Déplacer', value: 'ok', primary: true }],
    onMount(form) {
      const check = () => {
        const err = form.date.value ? placementError(ctx.doc(), l, form.date.value, form.slot.value, mode === 'copy' ? new Set() : new Set([l.id])) : 'Choisissez une date.';
        form.querySelector('[data-check]').textContent = err ? `⚠ ${err}` : '✓ Case libre.';
      };
      form.date.addEventListener('input', check);
      form.slot.addEventListener('change', check);
      check();
    },
    onSubmit(_, form) {
      const r = ctx.run((d) => moveLesson(d, id, form.date.value, form.slot.value, { copy: mode === 'copy' }), {
        undoLabel: titles[mode].toLowerCase(), silent: true,
      });
      if (!r.ok) return r.error;
      ctx.toast(mode === 'copy' ? 'Séance copiée.' : `Séance ${mode === 'report' ? 'reportée' : 'déplacée'} au ${formatDate(form.date.value, { weekday: 'long', day: 'numeric', month: 'long' })}.`, { undo: true });
      return true;
    },
  });
}

/** Décaler: preview the cascade, then confirm. */
export async function shiftWithPreview(ctx, date, slotId) {
  const draft = structuredClone(ctx.doc());
  const r = shiftFrom(draft, date, slotId);
  if (!r.ok) { ctx.toast(r.error, { kind: 'error' }); return; }
  const fmt = (c) => `${formatDate(c.date, { weekday: 'short', day: 'numeric', month: 'short' })} P${teachingPeriods(draft).findIndex((p) => p.id === c.slotId) + 1}`;
  const rows = r.moves.map((m) => {
    const l = draft.lessons.find((x) => x.id === m.id);
    return `<li><strong>${esc(lessonTitle(ctx.cat, draft, l))}</strong> : ${esc(fmt(m.from))} → ${esc(fmt(m.to))}</li>`;
  }).join('');
  const ok = await confirmDialog(`${r.moves.length} séance(s) seront décalées. Les blocs verrouillés, pauses et journées non scolaires sont sautés.`, {
    title: 'Aperçu du décalage', ok: 'Décaler', details: `<ul class="preview-list">${rows}</ul>`,
  });
  if (ok) ctx.run((d) => shiftFrom(d, date, slotId), { undoLabel: 'décalage', success: 'Décalage effectué.', undoToast: true });
}

export async function duplicateWeekDialog(ctx, monday) {
  const doc = ctx.doc();
  const res = await formDialog({
    title: 'Dupliquer la semaine',
    body: `<p>Copier les séances de la semaine du ${esc(formatDate(monday, { day: 'numeric', month: 'long' }))} vers la semaine du :</p>
      <label class="field">Lundi cible <input type="date" name="to" value="${esc(addDays(monday, 7))}" min="${esc(doc.year.debut)}" max="${esc(doc.year.fin)}"></label>
      <p class="hint">Les cases occupées, verrouillées ou non scolaires sont ignorées; rien n'est écrasé.</p>`,
    actions: [{ label: 'Annuler', value: 'cancel' }, { label: 'Dupliquer', value: 'ok', primary: true }],
  });
  if (!res || !res.form.to.value) return;
  const to = mondayOf(res.form.to.value);
  const r = ctx.run((d) => duplicateWeek(d, monday, to), { undoLabel: 'duplication de semaine', silent: true });
  if (r.ok) ctx.toast(`${r.created} séance(s) copiée(s)${r.skipped ? `, ${r.skipped} ignorée(s) (case occupée ou bloquée)` : ''}.`, { undo: r.created > 0 });
}

export async function applyTemplateDialog(ctx) {
  const draft = structuredClone(ctx.doc());
  const preview = applyTemplate(draft);
  if (!preview.created) {
    ctx.toast("Rien à créer : définissez les matières de l'horaire-type (Paramètres › Horaire) ou toutes les cases sont déjà remplies.");
    return;
  }
  const ok = await confirmDialog(`Créer ${preview.created} séance(s) vides selon l'horaire-type sur tous les jours de classe de l'année ?`, {
    title: "Appliquer l'horaire-type à l'année", ok: 'Appliquer',
    details: '<p class="hint">Aucune séance existante n’est modifiée. Ctrl+Z pour annuler.</p>',
  });
  if (ok) ctx.run((d) => applyTemplate(d), { undoLabel: "horaire-type appliqué", success: `${preview.created} séance(s) créée(s).`, undoToast: true });
}
