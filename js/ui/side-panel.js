import { esc, uid } from '../util.js';
import { entryOf } from '../catalog.js';
import { mondayOf, addDays, weekDates, formatDate, lessonsOn, isSchoolDay } from '../calendar.js';
import { formDialog, confirmDialog } from './dom.js';
import { subjectOptions, lessonTitle } from './render.js';
import { planIdeaDialog } from './actions.js';
import { icon } from './icons.js';

const PANEL_SECTIONS_KEY = 'maplanif.panelSections';
const prepKey = (lessonId, item) => `${lessonId}|${item}`;

function loadPanelSections() {
  try {
    const raw = JSON.parse(localStorage.getItem(PANEL_SECTIONS_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      return { memo: raw.memo !== false, prep: raw.prep !== false, ideas: Boolean(raw.ideas) };
    }
  } catch { /* ignore */ }
  return { memo: true, prep: true, ideas: false };
}

function savePanelSections(sections) {
  try { localStorage.setItem(PANEL_SECTIONS_KEY, JSON.stringify(sections)); } catch { /* ignore */ }
}

/** Counts unchecked prep items for a given week (used for #btnPanel badge when panel is closed). */
export function pendingPrepCount(doc, monday, groupId = '') {
  const doneSet = new Set(doc.prepDone || []);
  const customPrep = doc.prepCustom?.[monday] || [];
  let pending = customPrep.filter((x) => !x.done).length;
  for (const date of weekDates(monday)) {
    if (!isSchoolDay(doc, date)) continue;
    for (const l of lessonsOn(doc, date)) {
      if (l.statut !== 'planifiee' || !l.materiel.length) continue;
      if (groupId && l.groupId && l.groupId !== groupId) continue;
      for (const m of l.materiel) {
        if (!doneSet.has(prepKey(l.id, m))) pending++;
      }
    }
  }
  return pending;
}

export function renderSidePanel(ctx, el) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const monday = mondayOf(ctx.ui.date);
  const weekLabel = `${formatDate(monday, { day: 'numeric', month: 'short' })} – ${formatDate(addDays(monday, 4), { day: 'numeric', month: 'short' })}`;
  const memo = doc.weekMemos?.[monday] || '';
  const memoInSub = Boolean(doc.weekMemoInSub?.[monday]);
  const doneSet = new Set(doc.prepDone || []);
  const customPrep = doc.prepCustom?.[monday] || [];
  const onlyPending = Boolean(ctx.ui.prepOnlyPending);
  const sections = ctx.ui.panelSections || (ctx.ui.panelSections = loadPanelSections());

  const days = weekDates(monday);
  let totalPrep = customPrep.length;
  let checkedPrep = customPrep.filter((x) => x.done).length;

  const prep = days
    .filter((date) => isSchoolDay(doc, date))
    .map((date) => ({
      date,
      items: lessonsOn(doc, date)
        .filter((l) => l.statut === 'planifiee' && l.materiel.length && (!ctx.ui.groupId || !l.groupId || l.groupId === ctx.ui.groupId))
        .map((l) => {
          const rows = l.materiel.map((m) => {
            const k = prepKey(l.id, m);
            const checked = doneSet.has(k);
            totalPrep++;
            if (checked) checkedPrep++;
            return { m, k, checked };
          });
          const visibleRows = onlyPending ? rows.filter((r) => !r.checked) : rows;
          return { l, e: entryOf(cat, doc, l.catalogId), rows: visibleRows };
        })
        .filter((x) => x.rows.length),
    }))
    .filter((d) => d.items.length);

  const visibleCustom = onlyPending ? customPrep.filter((x) => !x.done) : customPrep;
  const pct = totalPrep ? Math.round((checkedPrep / totalPrep) * 100) : 0;

  el.innerHTML = `<div class="panel-head">
      <h2>Outils</h2>
      <button type="button" class="icon-btn btn-sm panel-close-mobile" data-close-panel aria-label="Fermer le panneau">${icon('close', 'ico')}</button>
    </div>

    <details class="panel-section" data-panel-section="memo" ${sections.memo ? 'open' : ''}>
      <summary class="panel-section-head">
        <h3>${icon('note', 'ico ico-sm')}Mémo de la semaine</h3>
        <span class="panel-section-meta">
          <span class="panel-count">${esc(weekLabel)}</span>
          ${icon('chevronDown', 'ico ico-xs panel-chev')}
        </span>
      </summary>
      <div class="memo-box">
        <textarea data-week-memo rows="3" placeholder="Devoirs, mots de dictée, étude, agenda, sorties, rappels…">${esc(memo)}</textarea>
        <div class="memo-foot">
          <label><input type="checkbox" data-memo-sub ${memoInSub ? 'checked' : ''}><span>Inclure sur la suppléance</span></label>
          <span data-memo-status>${memo ? 'Enregistré' : ''}</span>
        </div>
      </div>
    </details>

    <details class="panel-section" data-panel-section="prep" ${sections.prep ? 'open' : ''}>
      <summary class="panel-section-head">
        <h3>${icon('checklist', 'ico ico-sm')}À préparer</h3>
        <span class="panel-section-meta">
          ${totalPrep ? `<span class="panel-count">${checkedPrep}/${totalPrep}</span>` : ''}
          ${icon('chevronDown', 'ico ico-xs panel-chev')}
        </span>
      </summary>
      ${totalPrep ? `<div class="prep-toolbar">
        <button type="button" class="btn btn-ghost btn-sm prep-filter-btn" data-toggle-pending aria-pressed="${onlyPending}">${onlyPending ? 'Afficher tout' : 'Restant'}</button>
        <button type="button" class="icon-btn btn-sm" data-copy-prep title="Copier la liste de matériel" aria-label="Copier la liste de matériel">${icon('copy', 'ico ico-xs')}</button>
      </div>` : ''}
      ${totalPrep ? `<div class="prep-progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><span style="width:${pct}%"></span></div>` : ''}
      <form class="idea-add" data-custom-prep-form>
        <input name="text" data-custom-prep-input placeholder="Tâche libre (ex. photocopier devoirs)…" aria-label="Ajouter un item à préparer" autocomplete="off">
        <button class="btn btn-ghost btn-sm" type="submit" aria-label="Ajouter">${icon('plus', 'ico ico-sm')}</button>
      </form>
      ${visibleCustom.length ? `<ul class="prep-items">${visibleCustom.map((x) => `<li class="prep-custom-row">
        <label class="prep-check ${x.done ? 'is-checked' : ''}"><input type="checkbox" data-custom-prep="${esc(x.id)}" ${x.done ? 'checked' : ''}><span>${esc(x.text)}</span></label>
        <button type="button" class="icon-btn btn-sm is-danger" data-del-custom-prep="${esc(x.id)}" aria-label="Supprimer">${icon('close', 'ico ico-xs')}</button>
      </li>`).join('')}</ul>` : ''}
      ${prep.length ? prep.map((d) => `<h4>${esc(formatDate(d.date, { weekday: 'long', day: 'numeric' }))}</h4>
        <ul class="prep-list">${d.items.map(({ l, e, rows }) => `<li style="--c:${esc(e?.couleur || '#94a3b8')}">
          <button type="button" class="link-btn" data-open="${esc(l.id)}">${esc(lessonTitle(cat, doc, l))}</button>
          <ul class="prep-items">${rows.map(({ m, k, checked }) => `<li><label class="prep-check ${checked ? 'is-checked' : ''}"><input type="checkbox" data-prep="${esc(k)}" ${checked ? 'checked' : ''}><span>${esc(m)}</span></label></li>`).join('')}</ul>
        </li>`).join('')}</ul>`).join('') : (!visibleCustom.length ? `<p class="hint">${totalPrep && onlyPending ? 'Tout est prêt pour cette semaine.' : 'Rien à préparer pour les séances planifiées de cette semaine.'}</p>` : '')}
    </details>

    <details class="panel-section" data-panel-section="ideas" ${sections.ideas ? 'open' : ''}>
      <summary class="panel-section-head">
        <h3>${icon('lightbulb', 'ico ico-sm')}Bac à idées</h3>
        <span class="panel-section-meta">
          <span class="panel-count">${doc.ideas.length}</span>
          ${icon('chevronDown', 'ico ico-xs panel-chev')}
        </span>
      </summary>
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
    </details>`;

  el.querySelectorAll('[data-panel-section]').forEach((section) => {
    section.addEventListener('toggle', () => {
      sections[section.dataset.panelSection] = section.open;
      savePanelSections(sections);
    });
  });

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
  ctx.registerFlush?.('weekMemo', saveMemo);

  el.querySelector('[data-custom-prep-form]').onsubmit = (e) => {
    e.preventDefault();
    const text = e.target.text.value.trim();
    if (!text) return;
    ctx.run((d) => {
      d.prepCustom = d.prepCustom || {};
      d.prepCustom[monday] = d.prepCustom[monday] || [];
      d.prepCustom[monday].push({ id: uid('pr'), text, done: false });
    }, { scope: 'side', undoLabel: 'item à préparer' });
  };

  el.querySelector('[data-idea-form]').onsubmit = (e) => {
    e.preventDefault();
    const titre = e.target.titre.value.trim();
    if (!titre) return;
    const catalogId = e.target.catalogId.value || '';
    ctx.run((d) => { d.ideas.unshift({ id: uid('idee'), titre, catalogId, notes: '' }); }, { scope: 'side', undoLabel: 'ajout d’idée' });
  };

  el.onchange = (e) => {
    const memoSub = e.target.closest('[data-memo-sub]');
    if (memoSub) {
      ctx.run((d) => {
        d.weekMemoInSub = d.weekMemoInSub || {};
        if (memoSub.checked) d.weekMemoInSub[monday] = true;
        else delete d.weekMemoInSub[monday];
      }, { scope: 'chrome', undoLabel: 'mémo sur suppléance' });
      return;
    }
    const chk = e.target.closest('[data-prep], [data-custom-prep]');
    if (chk) {
      // Preserve keyboard focus smoothly when checking an item under the "Restant" filter
      let nextFocusSel = '';
      if (onlyPending && chk.checked) {
        const boxes = [...el.querySelectorAll('[data-prep], [data-custom-prep]')];
        const idx = boxes.indexOf(chk);
        const nxt = boxes[idx + 1] || boxes[idx - 1];
        if (nxt?.dataset.prep) nextFocusSel = `[data-prep="${CSS.escape(nxt.dataset.prep)}"]`;
        else if (nxt?.dataset.customPrep) nextFocusSel = `[data-custom-prep="${CSS.escape(nxt.dataset.customPrep)}"]`;
        else nextFocusSel = '[data-toggle-pending]';
      }
      if (chk.dataset.prep) {
        const key = chk.dataset.prep;
        ctx.run((d) => {
          d.prepDone = Array.isArray(d.prepDone) ? d.prepDone : [];
          if (chk.checked) { if (!d.prepDone.includes(key)) d.prepDone.push(key); }
          else d.prepDone = d.prepDone.filter((x) => x !== key);
        }, { scope: ctx.ui.view === 'day' ? 'all' : 'side' });
      } else {
        const id = chk.dataset.customPrep;
        ctx.run((d) => {
          const item = d.prepCustom?.[monday]?.find((x) => x.id === id);
          if (item) item.done = chk.checked;
        }, { scope: 'side' });
      }
      if (nextFocusSel) el.querySelector(nextFocusSel)?.focus({ preventScroll: true });
    }
  };

  el.onclick = async (e) => {
    if (e.target.closest('[data-close-panel]')) { ctx.togglePanel(false); return; }
    if (e.target.closest('[data-toggle-pending]')) { ctx.setUI({ prepOnlyPending: !onlyPending }, 'side'); return; }
    const delC = e.target.closest('[data-del-custom-prep]');
    if (delC) {
      const id = delC.dataset.delCustomPrep;
      ctx.run((d) => {
        if (!d.prepCustom?.[monday]) return;
        d.prepCustom[monday] = d.prepCustom[monday].filter((x) => x.id !== id);
        if (!d.prepCustom[monday].length) delete d.prepCustom[monday];
      }, { scope: 'side', undoLabel: 'retrait item à préparer' });
      return;
    }
    if (e.target.closest('[data-copy-prep]')) {
      const out = [`À préparer — semaine du ${weekLabel}`];
      if (customPrep.length) out.push('', 'Général :', ...customPrep.map((x) => `  ${x.done ? '[x]' : '[ ]'} ${x.text}`));
      for (const d of prep) {
        out.push('', formatDate(d.date, { weekday: 'long', day: 'numeric', month: 'long' }));
        for (const { l, rows } of d.items) {
          out.push(`  • ${lessonTitle(cat, doc, l)} : ${rows.map((r) => `${r.checked ? '[x]' : '[ ]'} ${r.m}`).join(', ')}`);
        }
      }
      try {
        await navigator.clipboard.writeText(out.join('\n'));
        ctx.toast('Liste de matériel copiée.');
      } catch {
        ctx.toast('Copie impossible dans ce navigateur.', { kind: 'error' });
      }
      return;
    }
    const open = e.target.closest('[data-open]');
    if (open) { const { openLessonDialog } = await import('./lesson-dialog.js'); openLessonDialog(ctx, open.dataset.open); return; }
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
