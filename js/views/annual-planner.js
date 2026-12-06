// Visual 3-term Annual Planner ("carte structurée de l'année"):
// 3 columns (Étape 1 | Étape 2 | Étape 3) + optional Theme/Project cards + collapsible Picker drawer.
// Shares doc.annualTargets[] (and optional doc.annualThemes[]) seamlessly with the Suivi PDA matrix.
import { esc, uid, normalizeText } from '../util.js';
import {
  competencesFor, progressionBadges, shortNiveau, niveauName, entryOf, groupByCategory,
  isPrescolaire, isBulletinEvaluable, bulletinCompetenceId, STATUT_LABELS,
} from '../catalog.js';
import { formatDate, termOf, todayISO } from '../calendar.js';
import {
  statusOf, termCapacity, themesFor, notionTermIndices, missingESNotions,
  TERM_PERIODS, scopeNotions, targetsFor,
} from '../coverage.js';
import { formDialog, confirmDialog, $, $$ } from '../ui/dom.js';
import { icon } from '../ui/icons.js';

const THEME_SWATCHES = ['#4338ca', '#2563eb', '#0284c7', '#059669', '#d97706', '#7c3aed', '#db2777', '#475569'];

function findTarget(doc, termId, groupId, niveauId) {
  return doc.annualTargets.find((t) => t.termId === termId && t.groupId === (groupId || '') && t.niveauId === (niveauId || '')) || null;
}

function ensureTarget(doc, termId, groupId, niveauId) {
  let t = findTarget(doc, termId, groupId, niveauId);
  if (!t) {
    t = { id: uid('obj'), termId, groupId: groupId || '', niveauId: niveauId || '', notionIds: [], evalCompetenceIds: [] };
    doc.annualTargets.push(t);
  }
  return t;
}

function addNotionToTermDraft(doc, termId, groupId, niveauId, notionId) {
  const scope = { termId, groupId: groupId || '', niveauId: niveauId || '' };
  if (targetsFor(doc, scope).some((t) => t.notionIds.includes(notionId))) return;
  const t = ensureTarget(doc, termId, groupId, niveauId);
  t.notionIds = [...t.notionIds, notionId];
}

function removeNotionFromTermDraft(doc, termId, groupId, niveauId, notionId) {
  const scope = { termId, groupId: groupId || '', niveauId: niveauId || '' };
  for (const t of targetsFor(doc, scope)) {
    if (t.notionIds.includes(notionId)) t.notionIds = t.notionIds.filter((x) => x !== notionId);
  }
  // Also detach from themes in that term if no longer targeted there
  for (const th of (doc.annualThemes || [])) {
    if (th.termId === termId && th.notionIds.includes(notionId)) {
      th.notionIds = th.notionIds.filter((x) => x !== notionId);
    }
  }
}

export function setNotionInTerm(ctx, termIndex, notionId, present) {
  ctx.run((d) => {
    const term = d.year.terms[termIndex];
    if (!term) return;
    if (present) addNotionToTermDraft(d, term.id, ctx.ui.groupId, ctx.ui.niveauId, notionId);
    else removeNotionFromTermDraft(d, term.id, ctx.ui.groupId, ctx.ui.niveauId, notionId);
  }, { undoLabel: present ? `ajout Étape ${termIndex + 1}` : `retrait Étape ${termIndex + 1}` });
}

export function moveNotionBetweenTerms(ctx, notionId, fromIdx, toIdx, { copy = false, targetThemeId = '' } = {}) {
  if (fromIdx === toIdx && !targetThemeId) return;
  ctx.run((d) => {
    const fromTerm = fromIdx >= 0 ? d.year.terms[fromIdx] : null;
    const toTerm = d.year.terms[toIdx];
    if (!toTerm) return;
    addNotionToTermDraft(d, toTerm.id, ctx.ui.groupId, ctx.ui.niveauId, notionId);
    if (targetThemeId) {
      const th = (d.annualThemes || []).find((x) => x.id === targetThemeId && x.termId === toTerm.id);
      if (th && !th.notionIds.includes(notionId)) th.notionIds.push(notionId);
    }
    if (!copy && fromTerm && fromIdx !== toIdx) {
      removeNotionFromTermDraft(d, fromTerm.id, ctx.ui.groupId, ctx.ui.niveauId, notionId);
    }
  }, {
    undoLabel: copy ? `réinvestissement Étape ${toIdx + 1}` : `report vers Étape ${toIdx + 1}`,
    success: copy
      ? `Notion ajoutée aussi à l’Étape ${toIdx + 1} (spirale).`
      : targetThemeId
        ? `Notion épinglée dans le thème (Étape ${toIdx + 1}).`
        : `Notion déplacée à l’Étape ${toIdx + 1}.`,
    undoToast: true,
  });
}

export function shiftThemeToTerm(ctx, themeId, toIdx) {
  ctx.run((d) => {
    const th = (d.annualThemes || []).find((x) => x.id === themeId);
    const toTerm = d.year.terms[toIdx];
    if (!th || !toTerm || th.termId === toTerm.id) return;
    const oldTermId = th.termId;
    th.termId = toTerm.id;
    for (const nid of th.notionIds) {
      addNotionToTermDraft(d, toTerm.id, ctx.ui.groupId, ctx.ui.niveauId, nid);
      // Remove from old term unless still pinned in another theme of old term
      const stillPinned = (d.annualThemes || []).some((other) => other.id !== th.id && other.termId === oldTermId && other.notionIds.includes(nid));
      if (!stillPinned) removeNotionFromTermDraft(d, oldTermId, ctx.ui.groupId, ctx.ui.niveauId, nid);
    }
  }, { undoLabel: `report thème vers Étape ${toIdx + 1}`, success: `Thème déplacé à l’Étape ${toIdx + 1}.`, undoToast: true });
}

export function bulkAssignNotions(ctx, notionIds, termIndex) {
  if (!notionIds.length) return;
  ctx.run((d) => {
    const term = d.year.terms[termIndex];
    if (!term) return;
    for (const nid of notionIds) addNotionToTermDraft(d, term.id, ctx.ui.groupId, ctx.ui.niveauId, nid);
  }, { undoLabel: `placement lot Étape ${termIndex + 1}`, success: `${notionIds.length} notion(s) placée(s) à l’Étape ${termIndex + 1}.`, undoToast: true });
}

/** Quick 4-field modal to create or edit an optional Theme / Project / SAÉ card (works even with 0 PDA notions!). */
export async function openThemeDialog(ctx, { termIndex = 0, themeId = '' } = {}) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const nv = ctx.ui.niveauId;
  const presco = isPrescolaire(cat, doc);
  const existing = themeId ? (doc.annualThemes || []).find((x) => x.id === themeId) : null;
  const isNew = !existing;
  const termIdx = existing ? Math.max(0, doc.year.terms.findIndex((t) => t.id === existing.termId)) : termIndex;
  const isMultiNiveau = ctx.niveaux().length > 1;
  const allNotions = scopeNotions(
    cat.subjects.filter((s) => (doc.profile.niveauIds.length ? s.niveaux.some((x) => doc.profile.niveauIds.includes(x)) : true)),
    nv,
  );
  const selectedNotions = new Set(existing?.notionIds || []);
  let chosenColor = existing?.couleur || THEME_SWATCHES[termIdx % THEME_SWATCHES.length];
  let q = '';

  const renderNotionList = (form) => {
    const terms = normalizeText(q).split(/\s+/).filter(Boolean);
    const list = allNotions.filter((n) => !terms.length || terms.every((w) => (n._searchNorm || n._norm).includes(w)));
    // Show selected notions first, then rest
    list.sort((a, b) => Number(selectedNotions.has(b.id)) - Number(selectedNotions.has(a.id)));
    const host = $('[data-theme-notions]', form);
    const cnt = $('[data-theme-ncount]', form);
    if (cnt) cnt.textContent = selectedNotions.size ? `${selectedNotions.size} liée(s)` : 'Optionnel';
    if (!list.length) {
      host.innerHTML = '<p class="hint" style="margin:0">Aucune notion trouvée.</p>';
      return;
    }
    host.innerHTML = list.slice(0, 60).map((n) => {
      const e = entryOf(cat, doc, n.matiereId);
      const on = selectedNotions.has(n.id);
      return `<button type="button" class="chip" data-th-notion="${esc(n.id)}" aria-pressed="${on}" style="--c:${esc(e?.couleur || '#4338ca')}">
        <span class="chip-dot"></span><span>${esc(n.titre)}</span>
      </button>`;
    }).join('') + (list.length > 60 ? `<span class="hint" style="width:100%">Affinez la recherche pour voir les ${list.length - 60} autres notions…</span>` : '');
  };

  const res = await formDialog({
    title: isNew ? `Nouveau thème / projet — Étape ${termIdx + 1}` : 'Modifier le thème / projet',
    wide: true,
    body: `<div class="form-grid">
        <label class="field span-2">Titre du thème, projet ou SAÉ
          <input name="titre" value="${esc(existing?.titre || '')}" placeholder="Ex. : Iroquoiens vers 1500, Projet météo, Récits d’aventure…" autocomplete="off" autofocus>
        </label>
        <label class="field">Étape
          <select name="termId">${doc.year.terms.map((t, i) => `<option value="${esc(t.id)}" ${i === termIdx ? 'selected' : ''}>Étape ${i + 1}</option>`).join('')}</select>
        </label>
        <label class="field">Période souple <small class="hint">(facultatif)</small>
          <select name="periode">
            <option value="">— Aucune —</option>
            ${TERM_PERIODS.map((p) => `<option value="${esc(p)}" ${existing?.periode === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}
          </select>
        </label>
        <label class="field span-2">Repère court <small class="hint">(album, roman, SAÉ, sortie — facultatif)</small>
          <input name="note" value="${esc(existing?.note || '')}" placeholder="Ex. : Cercle de lecture · Sortie au parc · Exposition en classe" autocomplete="off">
        </label>
      </div>
      <div class="field"><span>Couleur d’accent</span>
        <div class="theme-swatches" data-swatches>
          ${THEME_SWATCHES.map((c) => `<button type="button" class="theme-swatch" data-swatch="${c}" style="--c:${c}" aria-pressed="${chosenColor === c}" aria-label="Couleur ${c}"></button>`).join('')}
        </div>
      </div>
      ${isMultiNiveau ? `<label class="check"><input type="checkbox" name="sharedClass" ${!existing || !existing.niveauId ? 'checked' : ''}> Partager avec toute la classe combinée (multiniveau)</label>` : ''}
      <details class="ld-more" ${selectedNotions.size ? 'open' : ''}>
        <summary>
          <span>Épingler des ${presco ? 'axes' : 'notions'} du programme <span class="ld-pda-count" data-theme-ncount></span></span>
          <span class="ld-pda-chev">${icon('chevronDown', 'ico ico-sm')}</span>
        </summary>
        <div class="ld-more-body">
          <p class="hint" style="margin:0">Facultatif : un thème fonctionne très bien sans notion liée. Les notions épinglées ici sont automatiquement ajoutées à l’étape choisie (zéro doublon).</p>
          <input type="search" name="nq" data-no-enter placeholder="Rechercher une notion ou une matière…" autocomplete="off">
          <div class="chips" data-theme-notions style="max-height:220px;overflow:auto"></div>
        </div>
      </details>`,
    actions: [
      ...(!isNew ? [{ label: 'Supprimer', value: 'delete', danger: true, ghost: true, left: true, icon: icon('trash', 'ico ico-sm') }] : []),
      { label: 'Annuler', value: 'cancel' },
      { label: isNew ? 'Ajouter le thème' : 'Enregistrer', value: 'ok', primary: true, icon: icon('check', 'ico ico-sm') },
    ],
    onMount(form) {
      renderNotionList(form);
      form.nq.addEventListener('input', () => { q = form.nq.value; renderNotionList(form); });
      form.addEventListener('click', (e) => {
        const sw = e.target.closest('[data-swatch]');
        if (sw) {
          chosenColor = sw.dataset.swatch;
          $$('[data-swatch]', form).forEach((b) => b.setAttribute('aria-pressed', String(b === sw)));
          return;
        }
        const nb = e.target.closest('[data-th-notion]');
        if (nb) {
          const id = nb.dataset.thNotion;
          if (selectedNotions.has(id)) selectedNotions.delete(id);
          else selectedNotions.add(id);
          nb.setAttribute('aria-pressed', String(selectedNotions.has(id)));
          const cnt = $('[data-theme-ncount]', form);
          if (cnt) cnt.textContent = selectedNotions.size ? `${selectedNotions.size} liée(s)` : 'Optionnel';
        }
      });
    },
    async onSubmit(action, form) {
      if (action === 'delete') {
        const ok = await confirmDialog('Supprimer cette carte Thème ? Les notions qui y étaient épinglées resteront dans votre étape, sous leur matière.', {
          title: 'Supprimer le thème', ok: 'Supprimer le thème', danger: true,
        });
        return ok ? true : false;
      }
      const titre = form.titre.value.trim();
      if (!titre) return 'Donnez un titre à votre thème ou projet.';
      const targetTermId = form.termId.value || 'e1';
      const periode = form.periode.value || '';
      const note = form.note.value.trim();
      const niveauId = isMultiNiveau && form.sharedClass?.checked ? '' : (nv || '');
      const notionIds = [...selectedNotions];
      ctx.run((d) => {
        d.annualThemes = d.annualThemes || [];
        const obj = {
          id: existing?.id || uid('thm'),
          termId: targetTermId,
          groupId: ctx.ui.groupId || '',
          niveauId,
          titre,
          periode,
          note,
          couleur: chosenColor,
          notionIds,
        };
        if (existing) {
          const idx = d.annualThemes.findIndex((x) => x.id === existing.id);
          if (idx >= 0) d.annualThemes[idx] = obj;
        } else {
          d.annualThemes.push(obj);
        }
        // Keep annualTargets in sync with all notions pinned in this theme
        for (const nid of notionIds) addNotionToTermDraft(d, targetTermId, ctx.ui.groupId, nv, nid);
      }, { undoLabel: isNew ? 'ajout thème annuel' : 'modification thème annuel', success: isNew ? 'Thème ajouté.' : 'Thème enregistré.', undoToast: true });
      return true;
    },
  });

  if (res?.action === 'delete' && existing) {
    ctx.run((d) => {
      d.annualThemes = (d.annualThemes || []).filter((x) => x.id !== existing.id);
    }, { undoLabel: 'suppression thème annuel', success: 'Thème supprimé (ses notions restent dans l’étape).', undoToast: true });
  }
}

/** Quick modal to toggle which bulletin / portrait competences are targeted in a given term. */
export async function openTermEvalsPicker(ctx, termIndex) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const term = doc.year.terms[termIndex];
  const nv = ctx.ui.niveauId;
  if (!term || !nv) return;
  const presco = isPrescolaire(cat, doc);
  const subjects = ctx.doc() ? cat.subjects.filter((s) => s.niveaux.includes(nv) && (doc.profile.niveauIds.includes(nv) || true)) : [];
  const trackedIds = new Set(ctx.ui.trackedSubjectIds || subjects.map((s) => s.id));
  const scope = { termId: term.id, groupId: ctx.ui.groupId || '', niveauId: nv };
  const activeSet = new Set(targetsFor(doc, scope).flatMap((t) => t.evalCompetenceIds.map((c) => bulletinCompetenceId(cat, c))));

  const rows = subjects
    .filter((s) => trackedIds.has(s.id))
    .map((s) => {
      const comps = competencesFor(cat, s.id, [nv]).filter((c) => isBulletinEvaluable(cat, c, nv));
      if (!comps.length) return '';
      const e = entryOf(cat, doc, s.id);
      return `<div class="section-card" style="padding:.55rem .72rem;gap:.4rem">
        <div class="ld-card-title" style="color:var(--ink)"><span class="chip-dot" style="--c:${esc(e?.couleur || '#4338ca')}"></span>${esc(s.nom)}</div>
        <div class="chips">${comps.map((c) => `<button type="button" class="chip" data-ev-comp="${esc(c.id)}" aria-pressed="${activeSet.has(c.id)}" style="--c:${esc(e?.couleur || '#4338ca')}">
          ${icon(activeSet.has(c.id) ? 'bulletinFilled' : 'bulletin', 'ico ico-xs')}<span>${esc(c.nom)}</span>
        </button>`).join('')}</div>
      </div>`;
    }).filter(Boolean).join('');

  await formDialog({
    title: `${presco ? 'Domaines au portrait' : 'Compétences au bulletin'} — Étape ${termIndex + 1}`,
    wide: true,
    body: `<p class="hint" style="margin:0">Cochez les ${presco ? 'domaines observés au portrait' : 'compétences évaluées au bulletin'} pour l’Étape ${termIndex + 1}.</p>${rows}`,
    actions: [{ label: 'Annuler', value: 'cancel' }, { label: 'Enregistrer', value: 'ok', primary: true, icon: icon('check', 'ico ico-sm') }],
    onMount(form) {
      form.addEventListener('click', (e) => {
        const b = e.target.closest('[data-ev-comp]');
        if (!b) return;
        const cid = b.dataset.evComp;
        if (activeSet.has(cid)) activeSet.delete(cid);
        else activeSet.add(cid);
        const on = activeSet.has(cid);
        b.setAttribute('aria-pressed', String(on));
        const ico = b.querySelector('svg');
        if (ico) ico.outerHTML = icon(on ? 'bulletinFilled' : 'bulletin', 'ico ico-xs');
      });
    },
    onSubmit() {
      ctx.run((d) => {
        for (const t of targetsFor(d, scope)) t.evalCompetenceIds = [];
        const t = ensureTarget(d, term.id, ctx.ui.groupId, nv);
        t.evalCompetenceIds = [...activeSet];
      }, { undoLabel: `compétences Étape ${termIndex + 1}`, success: `${presco ? 'Portrait' : 'Bulletin'} de l’Étape ${termIndex + 1} mis à jour.`, undoToast: true });
      return true;
    },
  });
}

/** Main renderer for the Visual 3-term Annual Planner view inside #view (called by annual.js). */
export function renderAnnualPlannerHtml(ctx, data) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const nv = ctx.ui.niveauId;
  const sel = ctx.ui.annualSubject || '';
  const presco = isPrescolaire(cat, doc);
  const isMultiNiveau = ctx.niveaux().length > 1;
  const hideSeen = Boolean(ctx.ui.annualHideSeen);
  const activeTermId = termOf(doc, todayISO())?.id || '';
  const activeTermIdx = Math.max(0, doc.year.terms.findIndex((t) => t.id === activeTermId));
  const mobileTerm = ctx.ui.annualMobileTerm ?? activeTermIdx;

  // All notions in scope for active level
  const allScopeNotions = scopeNotions(data.subjects, nv);
  const totalNotions = allScopeNotions.length;
  const placedCount = allScopeNotions.filter((n) => data.allTargets.has(n.id)).length;
  const unplacedCount = totalNotions - placedCount;
  const missingES = !presco ? missingESNotions(cat, doc, { groupId: ctx.ui.groupId, niveauId: nv }) : [];
  const totalEvalTargets = data.evalTargetSets.reduce((sum, s) => sum + s.size, 0);

  // Picker auto-opens ONLY when 0 notions are placed yet and user hasn't explicitly toggled it
  const pickerOpen = ctx.ui.annualPickerOpen ?? (placedCount === 0);
  const pickerFilter = ctx.ui.annualPickerFilter || (placedCount === 0 && !presco ? 'prio' : 'unplaced');
  const pickerQuery = ctx.ui.annualPickerQuery || '';

  // Subject pills
  const subjPills = `<div class="planner-subj-pills" role="group" aria-label="Filtrer par matière">
    <button type="button" class="chip" data-plan-subj="" aria-pressed="${!sel}">Toutes <small class="num">${placedCount}/${totalNotions}</small></button>
    ${data.subjects.map((s) => {
      const sNotions = scopeNotions([s], nv);
      if (!sNotions.length) return '';
      const sPlaced = sNotions.filter((n) => data.allTargets.has(n.id)).length;
      const e = entryOf(cat, doc, s.id);
      return `<button type="button" class="chip" data-plan-subj="${esc(s.id)}" aria-pressed="${sel === s.id}" style="--c:${esc(e?.couleur || '#4338ca')}">
        <span class="chip-dot"></span><span>${esc(s.nom)}</span><small class="num">${sPlaced}/${sNotions.length}</small>
      </button>`;
    }).join('')}
  </div>`;

  // Context summary bar
  const contextBar = `<div class="planner-context">
    ${subjPills}
    <div class="planner-summary-row">
      <span class="planner-macro-stat num"><strong>${placedCount}</strong> / ${totalNotions} ${presco ? 'axes placés' : 'notions placées'} · ${unplacedCount} à placer</span>
      ${missingES.length ? `<button type="button" class="comp-meta-tag is-es planner-es-btn" data-picker-prio title="Afficher les apprentissages prioritaires et contenus obligatoires d’éducation à la sexualité">${icon('alert', 'ico ico-xs')}${missingES.length} ÉS obligatoire à placer</button>` : ''}
      <button type="button" class="chip" data-toggle-hide-seen aria-pressed="${hideSeen}" title="Masque les notions déjà vues ou réinvesties">${icon('eyeOff', 'ico ico-xs')}Masquer ce qui est vu</button>
      <button type="button" class="btn btn-sm ${pickerOpen ? 'btn-ghost' : 'btn-primary'}" data-toggle-picker aria-expanded="${pickerOpen}">
        ${icon(pickerOpen ? 'close' : 'plus', 'ico ico-sm')}${pickerOpen ? 'Fermer le tiroir' : `Placer des ${presco ? 'axes' : 'notions'} (${unplacedCount})`}
      </button>
    </div>
  </div>`;

  // Build Picker Drawer HTML
  const pickerHtml = pickerOpen ? renderPickerDrawerHtml(ctx, data, allScopeNotions, { sel, presco, pickerFilter, pickerQuery, unplacedCount }) : '';

  // Build 3 Term Columns
  const colCounts = [];
  const colsHtml = doc.year.terms.map((t, i) => {
    const isCurrent = t.id === activeTermId;
    const weight = !presco ? cat.ponderationEtapes?.[t.id] : null;
    const cap = termCapacity(doc, t, nv);
    const termThemes = themesFor(doc, { termId: t.id, groupId: ctx.ui.groupId, niveauId: nv });

    // All targeted notions for this term (filtered by selected subject if any)
    const termAllNotions = allScopeNotions.filter((n) => data.targetSets[i].has(n.id));
    const termScopedNotions = sel ? termAllNotions.filter((n) => n.matiereId === sel) : termAllNotions;
    colCounts.push(termScopedNotions.length);

    // Subject distribution micro-bar (always on full term load so teacher sees real balance)
    const bySubjCount = new Map();
    let seenInTerm = 0;
    for (const n of termAllNotions) {
      bySubjCount.set(n.matiereId, (bySubjCount.get(n.matiereId) || 0) + 1);
      const st = statusOf(data.perTerm[i], n.id);
      if (st === 'vu' || st === 'reinvesti') seenInTerm++;
    }
    const subjBarHtml = termAllNotions.length
      ? `<div class="planner-subj-bar" aria-label="Répartition par matière">${[...bySubjCount.entries()].map(([sid, cnt]) => {
          const e = entryOf(cat, doc, sid);
          const pct = (cnt / termAllNotions.length) * 100;
          return `<span style="width:${pct}%;background:${esc(e?.couleur || '#64748b')}" title="${esc(e?.nom || sid)} : ${cnt}"></span>`;
        }).join('')}</div>`
      : '';

    // Bulletin / Portrait strip
    const evalIds = [...data.evalTargetSets[i]].filter((cid) => {
      const c = cat.competenceById.get(cid);
      if (!c) return false;
      if (sel && c.matiereId !== sel) return false;
      return isBulletinEvaluable(cat, c, nv);
    });
    const evalStripHtml = `<div class="planner-eval-strip">
      <span class="planner-eval-lbl">${icon('bulletinFilled', 'ico ico-xs')}${presco ? 'Portrait' : 'Bulletin'}</span>
      <div class="planner-eval-chips">
        ${evalIds.map((cid) => {
          const c = cat.competenceById.get(cid);
          const e = entryOf(cat, doc, c.matiereId);
          const ev = data.evalTerm[i].get(cid) || { done: 0, planned: 0 };
          const missing = ev.done + ev.planned === 0;
          return `<button type="button" class="planner-eval-chip ${missing ? 'is-missing' : ''}" data-comp-evals="${esc(cid)}" data-term="${i}" style="--c:${esc(e?.couleur || '#4338ca')}" title="${esc(`${e?.nom} — ${c.nom} (${ev.done} faite(s), ${ev.planned} prévue(s))`)}">
            <span class="chip-dot"></span><span>${esc(shortCompLabel(c.nom))}</span>${missing ? '<small>0</small>' : ''}
          </button>`;
        }).join('')}
        <button type="button" class="planner-eval-add" data-edit-term-evals="${i}" title="Choisir les ${presco ? 'domaines au portrait' : 'compétences au bulletin'} de l’Étape ${i + 1}" aria-label="Modifier les compétences de l’Étape ${i + 1}">${icon('plus', 'ico ico-xs')}</button>
        ${!presco && totalEvalTargets === 0 && i === 0 ? '<button type="button" class="link-btn" style="font-size:.73rem" data-act="seed-evals">Pré-cocher (MEQ)</button>' : ''}
      </div>
    </div>`;

    // Track notionIds already displayed inside a Theme card in this term → ZERO visual duplication!
    const pinnedInTerm = new Set();
    const visibleThemes = termThemes.filter((th) => {
      if (!sel) return true;
      // When filtering by 1 subject, show themes that contain at least 1 notion of that subject OR have 0 notions (class-wide project)
      return th.notionIds.length === 0 || th.notionIds.some((nid) => cat.notionById.get(nid)?.matiereId === sel);
    });

    const themesHtml = visibleThemes.map((th) => {
      const thNotions = th.notionIds
        .map((nid) => cat.notionById.get(nid))
        .filter((n) => n && (!nv || n.niveaux.includes(nv)));
      thNotions.forEach((n) => pinnedInTerm.add(n.id));
      const shownNotions = thNotions.filter((n) => {
        if (sel && n.matiereId !== sel) return false;
        if (hideSeen) {
          const st = statusOf(data.perTerm[i], n.id);
          if (st === 'vu' || st === 'reinvesti') return false;
        }
        return true;
      });
      return `<article class="theme-card" style="--tc:${esc(th.couleur || '#4338ca')}" draggable="true" data-drag-theme="${esc(th.id)}" data-drop-theme="${esc(th.id)}" data-drop-term="${i}">
        <div class="theme-card-head">
          <div class="theme-card-title-wrap">
            ${th.periode ? `<span class="theme-period-pill">${esc(th.periode)}</span>` : ''}
            <strong class="theme-card-title">${esc(th.titre)}</strong>
            ${isMultiNiveau && !th.niveauId ? '<span class="comp-meta-tag" title="Thème partagé pour toute la classe combinée">Classe</span>' : ''}
          </div>
          <div class="theme-card-acts">
            ${i < 2 ? `<button type="button" class="icon-btn btn-sm" data-shift-theme="${esc(th.id)}" data-to-term="${i + 1}" title="Reporter ce thème à l’Étape ${i + 2}" aria-label="Reporter à l’Étape ${i + 2}">${icon('arrowRight', 'ico ico-xs')}</button>` : ''}
            <button type="button" class="icon-btn btn-sm" data-edit-theme="${esc(th.id)}" title="Modifier le thème" aria-label="Modifier le thème">${icon('edit', 'ico ico-xs')}</button>
          </div>
        </div>
        ${th.note ? `<p class="theme-card-note">${esc(th.note)}</p>` : ''}
        ${shownNotions.length ? `<div class="theme-notion-list">${shownNotions.map((n) => {
          const e = entryOf(cat, doc, n.matiereId);
          const st = statusOf(data.perTerm[i], n.id);
          const spiral = spiralLabel(doc, n.id, { groupId: ctx.ui.groupId, niveauId: nv });
          return `<button type="button" class="plan-chip st-${st}" data-notion-lessons="${esc(n.id)}" data-from-term="${i}" style="--c:${esc(e?.couleur || '#64748b')}" title="${esc(`${e?.nom} · ${STATUT_LABELS[st]}`)}">
            <i class="cov-dot cov-${st}" aria-hidden="true"></i>
            <span class="chip-dot" aria-hidden="true"></span>
            <span class="plan-chip-txt">${esc(n.titre)}</span>
            ${spiral ? `<small class="spiral-pill">${esc(spiral)}</small>` : ''}
          </button>`;
        }).join('')}</div>` : ''}
      </article>`;
    }).join('');

    // Unpinned (disciplinary / "fil rouge") notions in this term
    const looseNotions = termScopedNotions.filter((n) => {
      if (pinnedInTerm.has(n.id)) return false;
      if (hideSeen) {
        const st = statusOf(data.perTerm[i], n.id);
        if (st === 'vu' || st === 'reinvesti') return false;
      }
      return true;
    });

    const renderNotionRow = (n) => {
      const st = statusOf(data.perTerm[i], n.id);
      const spiral = spiralLabel(doc, n.id, { groupId: ctx.ui.groupId, niveauId: nv });
      const badges = progressionBadges(cat, n, nv ? [nv] : []).map((b) => `<span class="prog-${esc(b.key)}" title="${esc(b.label)}">${esc(b.symbole)}</span>`).join('');
      return `<li class="plan-row st-${st}" draggable="true" data-drag-notion="${esc(n.id)}" data-from-term="${i}">
        <i class="cov-dot cov-${st}" title="Statut réel : ${STATUT_LABELS[st]}"></i>
        <button type="button" class="plan-row-title" data-notion-lessons="${esc(n.id)}" data-from-term="${i}">${esc(n.titre)}${n.essentiel && !presco ? '&nbsp;<span class="essential" style="margin-left:0" title="Apprentissage à prioriser"></span>' : ''}${n.obligatoireES ? ' <span class="comp-meta-tag is-es">ÉS</span>' : ''}${badges ? ` <span class="plan-row-prog">${badges}</span>` : ''}${spiral ? ` <span class="spiral-pill" title="Travaillée en spirale sur plusieurs étapes">${esc(spiral)}</span>` : ''}</button>
        <span class="plan-row-acts">
          <button type="button" class="icon-btn btn-sm" data-plan-notion="${esc(n.id)}" data-from-term="${i}" title="Planifier une séance dans l’Étape ${i + 1}" aria-label="Planifier dans l’horaire">${icon('calendarPlus', 'ico ico-xs')}</button>
          ${i < 2 ? `<button type="button" class="icon-btn btn-sm" data-move-next="${esc(n.id)}" data-from-term="${i}" title="Reporter à l’Étape ${i + 2}" aria-label="Reporter à l’Étape ${i + 2}">${icon('arrowRight', 'ico ico-xs')}</button>` : ''}
          <button type="button" class="icon-btn btn-sm is-danger" data-plan-toggle="${esc(n.id)}" data-term="${i}" title="Retirer de l’Étape ${i + 1}" aria-label="Retirer de l’Étape ${i + 1}">${icon('close', 'ico ico-xs')}</button>
        </span>
      </li>`;
    };

    let looseHtml = '';
    if (looseNotions.length) {
      if (!sel) {
        // Group by subject
        const bySubj = new Map();
        for (const n of looseNotions) {
          if (!bySubj.has(n.matiereId)) bySubj.set(n.matiereId, []);
          bySubj.get(n.matiereId).push(n);
        }
        looseHtml = [...bySubj.entries()].map(([sid, list]) => {
          const e = entryOf(cat, doc, sid);
          return `<div class="plan-subj-group" style="--c:${esc(e?.couleur || '#64748b')}">
            <div class="plan-subj-head"><span class="chip-dot"></span><span>${esc(e?.nom || sid)}</span><small class="num">${list.length}</small></div>
            <ul class="plan-list">${list.map(renderNotionRow).join('')}</ul>
          </div>`;
        }).join('');
      } else {
        // Single subject: group by category
        const groups = groupByCategory(looseNotions);
        looseHtml = groups.map((g) => `<div class="plan-subj-group" style="--c:${esc(entryOf(cat, doc, sel)?.couleur || '#64748b')}">
          ${groups.length > 1 && g.categorie ? `<div class="plan-subj-head"><span>${esc(g.categorie)}</span><small class="num">${g.notions.length}</small></div>` : ''}
          <ul class="plan-list">${g.notions.map(renderNotionRow).join('')}</ul>
        </div>`).join('');
      }
    }

    const isEmptyCol = !visibleThemes.length && !looseNotions.length;

    return `<section class="planner-col ${isCurrent ? 'is-current' : ''} ${mobileTerm === i ? 'is-mobile-active' : ''}" data-drop-term="${i}">
      <header class="planner-col-head">
        <div class="planner-col-title-row">
          <h3>Étape ${i + 1}${weight ? ` <small>(${weight} %)</small>` : ''}${isCurrent ? '<span class="term-current-pill">En cours</span>' : ''}</h3>
          <button type="button" class="link-btn planner-bilan-link" data-bilan="${i}">${icon('chart', 'ico ico-xs')}Mini-bilan</button>
        </div>
        <div class="planner-cap-row num">
          <span>${esc(formatDate(t.debut, { day: 'numeric', month: 'short' }))} → ${esc(formatDate(t.fin, { day: 'numeric', month: 'short' }))}</span>
          <span>·</span>
          <strong>${cap.weeks} sem. · ${cap.days} j.</strong>
          ${cap.milestones.map((m) => `<span class="planner-milestone">${esc(m)}</span>`).join('')}
        </div>
        ${subjBarHtml}
        <div class="planner-load-meta num">
          <span>${termScopedNotions.length} ${presco ? 'axe' : 'notion'}${termScopedNotions.length > 1 ? 's' : ''}</span>
          ${termAllNotions.length ? `<span>· ${seenInTerm}/${termAllNotions.length} vu(s)</span>` : ''}
        </div>
      </header>
      ${evalStripHtml}
      <div class="planner-col-body">
        ${themesHtml ? `<div class="planner-themes">${themesHtml}</div>` : ''}
        <button type="button" class="planner-add-theme-btn" data-add-theme="${i}">${icon('plus', 'ico ico-xs')}Ajouter un thème / projet</button>
        ${looseHtml ? `<div class="planner-notions">${looseHtml}</div>` : ''}
        ${isEmptyCol ? `<div class="planner-empty-drop">Glissez des notions ici ou cliquez <strong>É${i + 1}</strong> dans le tiroir « Placer des notions ».</div>` : ''}
      </div>
    </section>`;
  }).join('');

  const mobileTabs = `<div class="planner-mobile-tabs" role="tablist" aria-label="Étapes">
    ${doc.year.terms.map((_, i) => `<button type="button" role="tab" class="btn btn-sm ${mobileTerm === i ? 'btn-primary' : 'btn-ghost'}" data-mobile-term="${i}" aria-selected="${mobileTerm === i}">Étape ${i + 1} <small class="num">(${colCounts[i] || 0})</small></button>`).join('')}
  </div>`;

  return `${contextBar}
    <div class="planner-shell ${pickerOpen ? 'is-picker-open' : ''}">
      ${pickerHtml}
      <div class="planner-board-wrap">
        ${mobileTabs}
        <div class="planner-board">${colsHtml}</div>
        <p class="hint planner-dnd-hint">Astuce : glissez une notion vers une autre étape pour la <strong>déplacer</strong>, ou maintenez <kbd>Alt</kbd> en glissant pour la <strong>réinvestir en spirale</strong>. Un clic sur un titre ouvre sa portée PDA et ses séances.</p>
      </div>
    </div>`;
}

function renderPickerDrawerHtml(ctx, data, allScopeNotions, { sel, presco, pickerFilter, pickerQuery, unplacedCount }) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const nv = ctx.ui.niveauId;
  const scoped = sel ? allScopeNotions.filter((n) => n.matiereId === sel) : allScopeNotions;
  const prioCount = scoped.filter((n) => (n.essentiel || n.obligatoireES) && !data.allTargets.has(n.id)).length;
  const scopedUnplaced = scoped.filter((n) => !data.allTargets.has(n.id)).length;

  return `<aside class="planner-picker" aria-label="Notions à placer dans l’année">
    <div class="planner-picker-head">
      <strong>${presco ? 'Axes à placer' : 'Notions à placer'}</strong>
      <button type="button" class="icon-btn btn-sm" data-toggle-picker aria-label="Fermer le tiroir">${icon('close', 'ico ico-sm')}</button>
    </div>
    <div class="planner-picker-search">
      ${icon('search', 'ico ico-xs')}
      <input type="search" data-picker-search value="${esc(pickerQuery)}" placeholder="Filtrer notions, catégories…" autocomplete="off" aria-label="Filtrer les notions à placer">
    </div>
    <div class="chips planner-picker-filters">
      <button type="button" class="chip" data-picker-filter="unplaced" aria-pressed="${pickerFilter === 'unplaced'}">Non placées (${scopedUnplaced})</button>
      ${!presco ? `<button type="button" class="chip" data-picker-filter="prio" aria-pressed="${pickerFilter === 'prio'}" title="Apprentissages à prioriser et éducation à la sexualité obligatoire">Essentielles + ÉS (${prioCount})</button>` : ''}
      <button type="button" class="chip" data-picker-filter="all" aria-pressed="${pickerFilter === 'all'}">Toutes (${scoped.length})</button>
    </div>
    <div class="planner-picker-list" data-picker-list>
      ${renderPickerListInnerHtml(ctx, data, scoped, { presco, pickerFilter, pickerQuery, nv, unplacedCount })}
    </div>
  </aside>`;
}

export function renderPickerListInnerHtml(ctx, data, scoped, { presco, pickerFilter, pickerQuery, nv }) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const terms = normalizeText(pickerQuery).split(/\s+/).filter(Boolean);
  const filtered = scoped.filter((n) => {
    if (pickerFilter === 'unplaced' && data.allTargets.has(n.id)) return false;
    if (pickerFilter === 'prio' && (!(n.essentiel || n.obligatoireES) || data.allTargets.has(n.id))) return false;
    if (terms.length && !terms.every((w) => (n._searchNorm || n._norm).includes(w))) return false;
    return true;
  });

  if (!filtered.length) {
    return `<p class="hint" style="margin:.4rem 0">${pickerFilter === 'unplaced' ? 'Toutes les notions de ce filtre sont déjà placées ! Passez sur « Toutes » pour ajouter des réinvestissements en spirale.' : 'Aucune notion ne correspond à ce filtre.'}</p>`;
  }

  // Group by Subject -> Category
  const bySubj = new Map();
  for (const n of filtered) {
    if (!bySubj.has(n.matiereId)) bySubj.set(n.matiereId, []);
    bySubj.get(n.matiereId).push(n);
  }

  return [...bySubj.entries()].map(([sid, sList]) => {
    const e = entryOf(cat, doc, sid);
    const cats = groupByCategory(sList);
    return `<div class="picker-subj" style="--c:${esc(e?.couleur || '#4338ca')}">
      <div class="picker-subj-head"><span class="chip-dot"></span><span>${esc(e?.nom || sid)}</span><small class="num">${sList.length}</small></div>
      ${cats.map((g) => {
        const idsStr = g.notions.map((n) => n.id).join(' ');
        return `<div class="picker-cat">
          ${cats.length > 1 && g.categorie ? `<div class="picker-cat-head">
            <span>${esc(g.categorie)}</span>
            <span class="picker-cat-bulk" title="Placer toute cette catégorie dans une étape">
              <button type="button" data-bulk-cat="${esc(idsStr)}" data-term="0">+É1</button>
              <button type="button" data-bulk-cat="${esc(idsStr)}" data-term="1">+É2</button>
              <button type="button" data-bulk-cat="${esc(idsStr)}" data-term="2">+É3</button>
            </span>
          </div>` : ''}
          <ul class="picker-items">${g.notions.map((n) => {
            const portee = nv && n.portee?.[nv] ? n.portee[nv] : '';
            return `<li class="picker-row" draggable="true" data-drag-notion="${esc(n.id)}" data-from-term="-1">
              <div class="picker-row-copy">
                <span class="picker-row-title">${esc(n.titre)}${n.essentiel && !presco ? '&nbsp;<span class="essential" style="margin-left:0" title="À prioriser"></span>' : ''}${n.obligatoireES ? ' <span class="comp-meta-tag is-es">ÉS</span>' : ''}</span>
                ${portee ? `<span class="picker-row-portee">${esc(portee)}</span>` : ''}
              </div>
              <div class="term-mini-btns" role="group" aria-label="Placer dans une étape">
                ${[0, 1, 2].map((ti) => {
                  const on = data.targetSets[ti].has(n.id);
                  return `<button type="button" class="term-mini-btn" data-plan-toggle="${esc(n.id)}" data-term="${ti}" aria-pressed="${on}" title="${on ? `Retirer de l’Étape ${ti + 1}` : `Placer à l’Étape ${ti + 1}`}">É${ti + 1}</button>`;
                }).join('')}
              </div>
            </li>`;
          }).join('')}</ul>
        </div>`;
      }).join('')}
    </div>`;
  }).join('');
}

/** Binds drag-and-drop & live search inside the Annual Planner without destroying search input focus. */
export function bindAnnualPlanner(ctx, el, data) {
  const searchIn = el.querySelector('[data-picker-search]');
  if (searchIn) {
    const allScopeNotions = scopeNotions(data.subjects, ctx.ui.niveauId);
    const sel = ctx.ui.annualSubject || '';
    const scoped = sel ? allScopeNotions.filter((n) => n.matiereId === sel) : allScopeNotions;
    searchIn.oninput = () => {
      ctx.ui.annualPickerQuery = searchIn.value;
      const listEl = el.querySelector('[data-picker-list]');
      if (listEl) {
        listEl.innerHTML = renderPickerListInnerHtml(ctx, data, scoped, {
          presco: isPrescolaire(ctx.cat, ctx.doc()),
          pickerFilter: ctx.ui.annualPickerFilter || 'unplaced',
          pickerQuery: searchIn.value,
          nv: ctx.ui.niveauId,
        });
      }
    };
  }

  // Drag & drop (notion across columns / into theme, or theme across columns)
  el.ondragstart = (e) => {
    const nEl = e.target.closest('[data-drag-notion]');
    if (nEl) {
      e.dataTransfer.setData('text/plain', `pnotion:${nEl.dataset.dragNotion}:${nEl.dataset.fromTerm ?? -1}`);
      e.dataTransfer.effectAllowed = 'copyMove';
      requestAnimationFrame(() => nEl.classList.add('dragging'));
      return;
    }
    const thEl = e.target.closest('[data-drag-theme]');
    if (thEl) {
      e.dataTransfer.setData('text/plain', `ptheme:${thEl.dataset.dragTheme}`);
      e.dataTransfer.effectAllowed = 'move';
      requestAnimationFrame(() => thEl.classList.add('dragging'));
    }
  };
  el.ondragend = (e) => {
    e.target.closest?.('[data-drag-notion], [data-drag-theme]')?.classList.remove('dragging');
    el.querySelectorAll('.drop-over').forEach((x) => x.classList.remove('drop-over'));
  };
  el.ondragover = (e) => {
    const zone = e.target.closest('[data-drop-theme], [data-drop-term]');
    if (!zone) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = e.altKey || e.ctrlKey ? 'copy' : 'move';
    el.querySelectorAll('.drop-over').forEach((x) => x !== zone && x.classList.remove('drop-over'));
    zone.classList.add('drop-over');
  };
  el.ondragleave = (e) => {
    const zone = e.target.closest('[data-drop-theme], [data-drop-term]');
    if (zone && !zone.contains(e.relatedTarget)) zone.classList.remove('drop-over');
  };
  el.ondrop = (e) => {
    const themeZone = e.target.closest('[data-drop-theme]');
    const colZone = e.target.closest('[data-drop-term]');
    if (!colZone) return;
    e.preventDefault();
    el.querySelectorAll('.drop-over').forEach((x) => x.classList.remove('drop-over'));
    const raw = e.dataTransfer.getData('text/plain') || '';
    const toIdx = Number(colZone.dataset.dropTerm);
    if (raw.startsWith('pnotion:')) {
      const [, nid, fromStr] = raw.split(':');
      const fromIdx = Number(fromStr);
      const copy = e.altKey || e.ctrlKey || fromIdx < 0;
      const targetThemeId = themeZone?.dataset.dropTheme || '';
      moveNotionBetweenTerms(ctx, nid, fromIdx, toIdx, { copy, targetThemeId });
    } else if (raw.startsWith('ptheme:')) {
      const tid = raw.slice(7);
      shiftThemeToTerm(ctx, tid, toIdx);
    }
  };
}

/** 1–2 page Letter Landscape print layout for Planification globale (never prints the Picker drawer). */
export function printAnnualOverviewHtml(ctx, data) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const nv = ctx.ui.niveauId;
  const presco = isPrescolaire(cat, doc);
  const group = doc.groups.find((g) => g.id === ctx.ui.groupId);
  const subTitle = [group?.nom, nv && niveauName(cat, nv)].filter(Boolean).join(' · ');

  const termHeaders = doc.year.terms.map((t, i) => {
    const cap = termCapacity(doc, t, nv);
    const weight = !presco ? cat.ponderationEtapes?.[t.id] : null;
    const ms = cap.milestones.length ? ` · ${cap.milestones.join(', ')}` : '';
    return `<th><strong>Étape ${i + 1}${weight ? ` (${weight} %)` : ''}</strong><div class="print-th-note">${esc(formatDate(t.debut, { day: 'numeric', month: 'short' }))} → ${esc(formatDate(t.fin, { day: 'numeric', month: 'short' }))} · ${cap.days} j.${esc(ms)}</div></th>`;
  }).join('');

  const themesRow = `<tr><th>Thèmes / Projets</th>${doc.year.terms.map((t) => {
    const list = themesFor(doc, { termId: t.id, groupId: ctx.ui.groupId, niveauId: nv });
    if (!list.length) return '<td class="print-muted">—</td>';
    return `<td>${list.map((th) => `<div class="po-theme"><strong>${th.periode ? `[${esc(th.periode)}] ` : ''}${esc(th.titre)}</strong>${th.note ? `<div class="po-note">${esc(th.note)}</div>` : ''}</div>`).join('')}</td>`;
  }).join('')}</tr>`;

  const evalsRow = `<tr><th>${presco ? 'Domaines au portrait' : 'Compétences au bulletin'}</th>${doc.year.terms.map((_, i) => {
    const names = [...data.evalTargetSets[i]]
      .map((cid) => cat.competenceById.get(cid))
      .filter((c) => c && isBulletinEvaluable(cat, c, nv))
      .map((c) => `${entryOf(cat, doc, c.matiereId)?.nom?.slice(0, 3) || ''}. : ${shortCompLabel(c.nom)}`);
    return `<td>${names.length ? names.map(esc).join('<br>') : '—'}</td>`;
  }).join('')}</tr>`;

  const subjectRows = data.subjects.map((s) => {
    const sNotions = scopeNotions([s], nv);
    const cols = doc.year.terms.map((_, i) => sNotions.filter((n) => data.targetSets[i].has(n.id)));
    if (cols.every((c) => !c.length)) return '';
    return `<tr><th><span class="dot" style="background:${esc(entryOf(cat, doc, s.id)?.couleur || '#4338ca')}"></span>${esc(s.nom)}</th>${cols.map((list) => `<td>${list.length ? `<ul class="po-list">${list.map((n) => `<li>${esc(n.titre)}${n.essentiel && !presco ? ' ★' : ''}${n.obligatoireES ? ' (ÉS)' : ''}</li>`).join('')}</ul>` : '—'}</td>`).join('')}</tr>`;
  }).filter(Boolean).join('');

  return `<section class="print-overview">
    <div class="print-head-bar">
      <div>
        <h1>Planification annuelle globale ${esc(doc.year.libelle)}</h1>
        ${subTitle ? `<p class="print-date">${esc(subTitle)}</p>` : ''}
      </div>
    </div>
    <table class="print-table po-table">
      <colgroup><col style="width:16%"><col style="width:28%"><col style="width:28%"><col style="width:28%"></colgroup>
      <thead><tr><th>Volet / Matière</th>${termHeaders}</tr></thead>
      <tbody>${themesRow}${evalsRow}${subjectRows || '<tr><td colspan="4">Aucune notion ciblée dans le planificateur annuel.</td></tr>'}</tbody>
    </table>
  </section>`;
}

function spiralLabel(doc, notionId, scope) {
  const idxs = notionTermIndices(doc, notionId, scope);
  if (idxs.length <= 1) return '';
  return idxs.map((x) => `É${x + 1}`).join('·');
}

function shortCompLabel(nom) {
  if (!nom) return '';
  if (/^Lire des textes/i.test(nom)) return 'Lire';
  if (/^Écrire des textes/i.test(nom)) return 'Écrire';
  if (/^Communiquer oralement/i.test(nom)) return 'Oral';
  if (/^Résoudre une situation-problème/i.test(nom)) return 'C1 Résoudre';
  if (/^Raisonner à l’aide|^Raisonner à l'aide/i.test(nom)) return 'C2 Raisonner';
  if (/^Proposer des explications/i.test(nom)) return 'Science';
  if (/^Lire l’organisation|^Lire l'organisation/i.test(nom)) return 'Territoire';
  if (/^Interpréter le changement/i.test(nom)) return 'Changement';
  if (/^S’ouvrir|^S'ouvrir/i.test(nom)) return 'Diversité';
  if (/^Explorer|^Examiner|^Réfléchir/i.test(nom)) return 'CCQ';
  if (/^Réaliser des créations/i.test(nom)) return 'Création';
  if (/^Apprécier/i.test(nom)) return 'Apprécier';
  return nom.length > 22 ? `${nom.slice(0, 21)}…` : nom;
}
