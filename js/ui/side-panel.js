import { esc, uid } from '../util.js';
import { entryOf } from '../catalog.js';
import { mondayOf, addDays, formatDate, todayISO, isValidISO } from '../calendar.js';
import { formDialog, confirmDialog } from './dom.js';
import { subjectOptions } from './render.js';
import { planIdeaDialog } from './actions.js';
import { icon } from './icons.js';

function remindersForWeek(doc, monday) {
  return Object.entries(doc.prepCustom || {}).flatMap(([week, items]) =>
    week <= monday ? items.filter((item) => week === monday || !item.done).map((item) => ({ ...item, week })) : []);
}

export function reminderCounts(doc, monday, today = todayISO()) {
  const pending = remindersForWeek(doc, monday).filter((item) => !item.done);
  return {
    normal: pending.filter((item) => !item.priority).length,
    priority: pending.filter((item) => item.priority).length,
    overdue: pending.filter((item) => item.dueDate && item.dueDate < today).length,
  };
}

export function renderSidePanel(ctx, el) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const monday = mondayOf(ctx.ui.date);
  const weekLabel = `${formatDate(monday, { day: 'numeric', month: 'short' })} – ${formatDate(addDays(monday, 4), { day: 'numeric', month: 'short' })}`;
  const memo = doc.weekMemos?.[monday] || '';
  const customPrep = remindersForWeek(doc, monday);
  const today = todayISO();
  const counts = reminderCounts(doc, monday, today);
  const sections = ctx.ui.openTools;
  const prepForm = el.querySelector('[data-custom-prep-form]');
  const ideaForm = el.querySelector('[data-idea-form]');
  const prepDraft = !prepForm?.dataset.submitting ? prepForm?.text.value : '';
  const ideaDraft = !ideaForm?.dataset.submitting ? ideaForm?.titre.value : '';
  const ideaSubject = !ideaForm?.dataset.submitting ? ideaForm?.catalogId.value : '';
  const pinButton = (name, label) => `<button type="button" class="icon-btn btn-sm tool-pin ${ctx.ui.pinnedTools[name] ? 'is-pinned' : ''}" data-pin-tool="${name}" aria-pressed="${Boolean(ctx.ui.pinnedTools[name])}" aria-label="${ctx.ui.pinnedTools[name] ? 'Désépingler' : 'Épingler'} ${label}" title="${ctx.ui.pinnedTools[name] ? 'Désépingler' : 'Épingler'}">${icon('pin', 'ico ico-xs')}</button>
    <button type="button" class="icon-btn btn-sm" data-close-tool="${name}" aria-label="Fermer ${label}" title="Fermer">${icon('close', 'ico ico-xs')}</button>`;

  el.innerHTML = `<section id="tool-memo" class="panel-section" data-panel-section="memo" ${sections.memo ? '' : 'hidden'}>
      <div class="panel-section-head">
        <h3>${icon('note', 'ico ico-sm')}Mémo de la semaine</h3>
        <span class="panel-section-meta">
          <span class="panel-count">${esc(weekLabel)}</span>
          ${pinButton('memo', 'le mémo')}
        </span>
      </div>
      <div class="memo-box">
        <textarea data-week-memo rows="3" placeholder="Devoirs, mots de dictée, étude, agenda, sorties, rappels…">${esc(memo)}</textarea>
        <div class="memo-foot">
          <span data-memo-status>${memo ? 'Enregistré' : ''}</span>
        </div>
      </div>
    </section>

    <section id="tool-prep" class="panel-section" data-panel-section="prep" ${sections.prep ? '' : 'hidden'}>
      <div class="panel-section-head">
        <h3>${icon('checklist', 'ico ico-sm')}Ne pas oublier</h3>
        <span class="panel-section-meta">
          ${counts.priority ? `<span class="reminder-chip" aria-label="${counts.priority} rappel(s) prioritaire(s)" title="${counts.priority} rappel(s) prioritaire(s)">${counts.priority > 99 ? '99+' : counts.priority}</span>` : ''}
          ${counts.overdue ? `<span class="reminder-chip" aria-label="${counts.overdue} rappel(s) en retard" title="${counts.overdue} rappel(s) en retard">!</span>` : ''}
          ${pinButton('prep', 'Ne pas oublier')}
        </span>
      </div>
      <form class="idea-add" data-custom-prep-form>
        <input name="text" data-custom-prep-input placeholder="Ajouter un rappel…" aria-label="Ajouter un rappel" autocomplete="off">
        <button class="btn btn-ghost btn-sm" type="submit" aria-label="Ajouter">${icon('plus', 'ico ico-sm')}</button>
      </form>
      ${customPrep.length ? `<ul class="prep-items">${customPrep.map((x) => `<li class="prep-custom-row">
        <div class="prep-custom-main">
          <label class="prep-check ${x.done ? 'is-checked' : ''}"><input type="checkbox" data-custom-prep="${esc(x.id)}" data-prep-week="${esc(x.week)}" ${x.done ? 'checked' : ''}><span>${esc(x.text)}</span></label>
          <button type="button" class="icon-btn btn-sm prep-priority ${x.priority ? 'is-priority' : ''}" data-priority-prep="${esc(x.id)}" data-prep-week="${esc(x.week)}" aria-pressed="${Boolean(x.priority)}" aria-label="${x.priority ? 'Retirer la priorité' : 'Marquer prioritaire'} : ${esc(x.text)}" title="${x.priority ? 'Retirer la priorité' : 'Marquer prioritaire'}">${icon(x.priority ? 'starFilled' : 'star', 'ico ico-xs')}</button>
          <button type="button" class="icon-btn btn-sm prep-clock ${x.dueDate ? 'has-due' : ''} ${!x.done && x.dueDate && x.dueDate < today ? 'is-overdue' : ''}" data-toggle-due="${esc(x.id)}" aria-expanded="false" aria-label="Échéance pour ${esc(x.text)}${x.dueDate ? ` : ${esc(formatDate(x.dueDate, { day: 'numeric', month: 'long', year: 'numeric' }))}` : ''}" title="${x.dueDate ? `Échéance : ${esc(formatDate(x.dueDate, { day: 'numeric', month: 'long', year: 'numeric' }))}` : 'Ajouter une échéance'}">${icon('clock', 'ico ico-xs')}</button>
          <button type="button" class="icon-btn btn-sm is-danger" data-del-custom-prep="${esc(x.id)}" data-prep-week="${esc(x.week)}" aria-label="Supprimer : ${esc(x.text)}">${icon('close', 'ico ico-xs')}</button>
        </div>
        <label data-due-editor hidden class="prep-due ${!x.done && x.dueDate && x.dueDate < today ? 'is-overdue' : ''}"><span>Échéance${!x.done && x.dueDate && x.dueDate < today ? ' dépassée' : ''}</span><input type="date" data-prep-due="${esc(x.id)}" data-prep-week="${esc(x.week)}" value="${esc(x.dueDate || '')}" aria-label="Échéance : ${esc(x.text)}"></label>
      </li>`).join('')}</ul>` : ''}
      ${!customPrep.length ? '<p class="hint">Ajoutez ici les choses à ne pas oublier.</p>' : ''}
    </section>

    <section id="tool-ideas" class="panel-section" data-panel-section="ideas" ${sections.ideas ? '' : 'hidden'}>
      <div class="panel-section-head">
        <h3>${icon('lightbulb', 'ico ico-sm')}Bac à idées</h3>
        <span class="panel-section-meta">
          <span class="panel-count">${doc.ideas.length}</span>
          ${pinButton('ideas', 'le bac à idées')}
        </span>
      </div>
      <form class="idea-add" data-idea-form>
        <input name="titre" data-idea-input placeholder="Nouvelle idée…" aria-label="Nouvelle idée" autocomplete="off">
        <button class="btn btn-primary btn-sm" type="submit">Ajouter</button>
        <select name="catalogId" class="idea-add-subj" aria-label="Matière de l'idée">${subjectOptions(cat, doc, '', { empty: 'Matière (facultatif)…' })}</select>
      </form>
      <ul class="idea-list">${doc.ideas.map((i) => {
        const e = i.catalogId ? entryOf(cat, doc, i.catalogId) : null;
        return `<li class="idea" draggable="true" data-idea="${esc(i.id)}" style="--c:${esc(e?.couleur || '#64748b')}" tabindex="0">
          <div class="idea-copy">
            <span class="idea-title">${esc(i.titre || 'Idée sans titre')}</span>
            ${e ? `<span class="idea-subject">${esc(e.nom)}</span>` : ''}
          </div>
          <span class="idea-acts">
            <button type="button" class="icon-btn btn-sm" data-plan-idea="${esc(i.id)}" title="Planifier dans la grille…" aria-label="Planifier l'idée">${icon('calendarPlus', 'ico ico-xs')}</button>
            <button type="button" class="icon-btn btn-sm" data-edit-idea="${esc(i.id)}" title="Modifier l'idée" aria-label="Modifier l'idée">${icon('edit', 'ico ico-xs')}</button>
          </span>
        </li>`;
      }).join('') || '<li class="hint">Notez vos idées ici, puis planifiez-les ou glissez-les dans la grille.</li>'}</ul>
    </section>`;

  if (prepDraft) el.querySelector('[data-custom-prep-input]').value = prepDraft;
  if (ideaDraft) el.querySelector('[data-idea-input]').value = ideaDraft;
  if (ideaSubject) el.querySelector('[data-idea-form]').catalogId.value = ideaSubject;

  // Debounced auto-save for week memo + flush on blur / print / unload
  const memoEl = el.querySelector('[data-week-memo]');
  const memoStatus = el.querySelector('[data-memo-status]');
  let memoTimer = null;
  const saveMemo = () => {
    clearTimeout(memoTimer);
    memoTimer = null;
    if (!memoEl.isConnected) return;
    const val = memoEl.value.trim();
    if (val === (ctx.doc().weekMemos?.[monday] || '').trim()) {
      if (memoStatus) memoStatus.textContent = val ? 'Enregistré' : '';
      return;
    }
    ctx.run((d) => {
      d.weekMemos = d.weekMemos || {};
      if (val) d.weekMemos[monday] = val;
      else delete d.weekMemos[monday];
    }, { scope: 'chrome', undoLabel: 'mémo de semaine' });
    if (memoStatus) memoStatus.textContent = val ? 'Enregistré' : '';
  };
  memoEl.oninput = () => {
    if (memoStatus) memoStatus.textContent = 'Enregistrement…';
    clearTimeout(memoTimer);
    memoTimer = setTimeout(saveMemo, 400);
  };
  memoEl.onblur = saveMemo;
  ctx.registerFlush?.('weekMemo', sections.memo ? saveMemo : null);

  el.querySelector('[data-custom-prep-form]').onsubmit = (e) => {
    e.preventDefault();
    const text = e.target.text.value.trim();
    if (!text) return;
    e.target.dataset.submitting = 'true';
    const result = ctx.run((d) => {
      d.prepCustom = d.prepCustom || {};
      d.prepCustom[monday] = d.prepCustom[monday] || [];
      d.prepCustom[monday].push({ id: uid('pr'), text, done: false });
    }, { scope: 'side', undoLabel: 'ajout d’un rappel' });
    if (!result?.ok) delete e.target.dataset.submitting;
  };

  el.querySelector('[data-idea-form]').onsubmit = (e) => {
    e.preventDefault();
    const titre = e.target.titre.value.trim();
    if (!titre) return;
    const catalogId = e.target.catalogId.value || '';
    e.target.dataset.submitting = 'true';
    const result = ctx.run((d) => { d.ideas.unshift({ id: uid('idee'), titre, catalogId, notes: '' }); }, { scope: 'side', undoLabel: 'ajout d’idée' });
    if (!result?.ok) delete e.target.dataset.submitting;
  };

  el.onchange = (e) => {
    const due = e.target.closest('[data-prep-due]');
    if (due) {
      const date = due.value;
      const id = due.dataset.prepDue;
      if (date && !isValidISO(date)) { ctx.toast('Choisissez une date valide.', { kind: 'error' }); return; }
      ctx.run((d) => {
        const item = d.prepCustom?.[due.dataset.prepWeek]?.find((x) => x.id === due.dataset.prepDue);
        if (!item) return { ok: false, error: 'Rappel introuvable.' };
        if (date) item.dueDate = date;
        else delete item.dueDate;
      }, { scope: 'side', undoLabel: 'échéance d’un rappel' });
      el.querySelector(`[data-toggle-due="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      return;
    }
    const chk = e.target.closest('[data-custom-prep]');
    if (chk) {
      const id = chk.dataset.customPrep;
      const week = chk.dataset.prepWeek;
      ctx.run((d) => {
        const items = d.prepCustom?.[week];
        const index = items?.findIndex((x) => x.id === id) ?? -1;
        if (index < 0) return { ok: false, error: 'Rappel introuvable.' };
        const item = items[index];
        item.done = chk.checked;
        if (week !== monday) {
          items.splice(index, 1);
          if (!items.length) delete d.prepCustom[week];
          (d.prepCustom[monday] ||= []).push(item);
        }
      }, { scope: 'side', undoLabel: 'modification d’un rappel' });
    }
  };

  el.onclick = async (e) => {
    const pin = e.target.closest('[data-pin-tool]');
    if (pin) { ctx.toggleToolPin(pin.dataset.pinTool); return; }
    const close = e.target.closest('[data-close-tool]');
    if (close) { ctx.closeTool(close.dataset.closeTool); return; }
    const clock = e.target.closest('[data-toggle-due]');
    if (clock) {
      const editor = clock.closest('.prep-custom-row').querySelector('[data-due-editor]');
      editor.hidden = !editor.hidden;
      clock.setAttribute('aria-expanded', String(!editor.hidden));
      if (!editor.hidden) {
        const input = editor.querySelector('input');
        input.focus();
        try { input.showPicker?.(); } catch { input.focus(); }
      }
      return;
    }
    const priority = e.target.closest('[data-priority-prep]');
    if (priority) {
      ctx.run((d) => {
        const item = d.prepCustom?.[priority.dataset.prepWeek]?.find((x) => x.id === priority.dataset.priorityPrep);
        if (!item) return { ok: false, error: 'Rappel introuvable.' };
        item.priority = !item.priority;
      }, { scope: 'side', undoLabel: 'priorité d’un rappel' });
      return;
    }
    const delC = e.target.closest('[data-del-custom-prep]');
    if (delC) {
      const id = delC.dataset.delCustomPrep;
      const week = delC.dataset.prepWeek;
      ctx.run((d) => {
        if (!d.prepCustom?.[week]) return { ok: false, error: 'Rappel introuvable.' };
        d.prepCustom[week] = d.prepCustom[week].filter((x) => x.id !== id);
        if (!d.prepCustom[week].length) delete d.prepCustom[week];
      }, { scope: 'side', undoLabel: 'suppression d’un rappel' });
      return;
    }
    const plan = e.target.closest('[data-plan-idea]');
    if (plan) { planIdeaDialog(ctx, plan.dataset.planIdea); return; }
    const edit = e.target.closest('[data-edit-idea]');
    if (edit) editIdea(ctx, edit.dataset.editIdea);
  };
  el.onkeydown = (e) => {
    const idea = e.target.closest?.('[data-idea]');
    if (idea && e.target === idea && e.key === 'Enter') editIdea(ctx, idea.dataset.idea);
  };
  el.ondragstart = (e) => {
    const idea = e.target.closest('[data-idea]');
    if (!idea) return;
    e.dataTransfer.setData('text/plain', `idea:${idea.dataset.idea}`);
    e.dataTransfer.effectAllowed = 'copyMove';
  };
}

async function editIdea(ctx, id) {
  const doc = ctx.doc();
  const idea = doc.ideas.find((i) => i.id === id);
  if (!idea) return;
  const res = await formDialog({
    title: 'Modifier l’idée',
    body: `<div class="form-grid">
      <label class="field span-2">Titre <input name="titre" value="${esc(idea.titre)}" autocomplete="off"></label>
      <label class="field span-2">Matière / bloc <select name="catalogId">${subjectOptions(ctx.cat, doc, idea.catalogId)}</select></label>
      <label class="field span-2">Notes <textarea name="notes" rows="4">${esc(idea.notes)}</textarea></label></div>`,
    actions: [
      { label: 'Supprimer', value: 'delete', danger: true, ghost: true, left: true, icon: icon('trash', 'ico ico-sm') },
      { label: 'Planifier…', value: 'plan', icon: icon('calendarPlus', 'ico ico-sm') },
      { label: 'Annuler', value: 'cancel' },
      { label: 'Enregistrer', value: 'ok', primary: true, icon: icon('check', 'ico ico-sm') },
    ],
    async onSubmit(action, form) {
      if (action === 'delete') {
        if (!(await confirmDialog('Supprimer cette idée ?', { ok: 'Supprimer', danger: true }))) return false;
        ctx.run((d) => { d.ideas = d.ideas.filter((i) => i.id !== id); }, { scope: 'side', undoLabel: 'suppression d’idée', undoToast: true, success: 'Idée supprimée.' });
        return true;
      }
      const r = ctx.run((d) => {
        Object.assign(d.ideas.find((i) => i.id === id), { titre: form.titre.value.trim(), catalogId: form.catalogId.value, notes: form.notes.value });
      }, { scope: 'side', undoLabel: 'modification d’idée' });
      return r.ok || r.error;
    },
  });
  if (res?.action === 'plan') planIdeaDialog(ctx, id);
}
