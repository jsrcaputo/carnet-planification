import { esc, lines, safeUrl, normalizeText } from '../util.js';
import {
  entryOf, competencesFor, progressionBadges, shortNiveau, roleOf, groupByCategory,
  selectableEntries, isPrescolaire, isBulletinEvaluable, bulletinCompetenceId, STATUT_LABELS,
} from '../catalog.js';
import { formatDate, termWeekInfo } from '../calendar.js';
import {
  placementError, createRoutine, updateRoutineSeries, stopRoutine,
  isBlankLesson, nextPlannableCell, lastLessonBefore, newLesson,
} from '../moves.js';
import { lessonNiveaux, notionStatuses, statusOf, targetNotionSet, targetEvalSet, evaluations } from '../coverage.js';
import { EVAL_TAG } from '../storage.js';
import { formDialog, confirmDialog, $, $$ } from './dom.js';
import { subjectOptions, groupOptions, periodLabel, lessonTitle } from './render.js';
import { icon, subjectIcon } from './icons.js';
import { moveDialog } from './actions.js';

const TRAMES = {
  explicite: 'Modelage (10 min) :\nPratique guidée (15 min) :\nPratique autonome (20 min) :\nRetour / bilan (5 min) :',
  atelier: 'Mise en situation (5 min) :\nRotations / ateliers (35 min) :\nObjectivation (10 min) :',
  evaluation: 'Consignes et critères (5 min) :\nRéalisation autonome (35 min) :\nObservation / traces :',
};

function switchRow({ name, label, hint = '', checked = false, ico = '', disabled = false }) {
  return `<label class="switch-row">
    <span class="switch-copy">
      <span class="switch-label">${ico ? icon(ico, 'ico ico-sm') : ''}${esc(label)}</span>
      ${hint ? `<small>${esc(hint)}</small>` : ''}
    </span>
    <span class="sp-switch">
      <input type="checkbox" role="switch" name="${esc(name)}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}>
      <span class="sp-switch-track" aria-hidden="true"></span>
    </span>
  </label>`;
}

const CHECK_BOX = `<span class="pda-check" aria-hidden="true">${icon('check', '')}</span>`;

export async function openLessonDialog(ctx, lessonId, draft = null, { prefill = null } = {}) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const original = draft || doc.lessons.find((l) => l.id === lessonId);
  if (!original) return;
  const isNew = !!draft;
  const isFresh = isNew || isBlankLesson(original);
  const l = structuredClone(original);
  if (prefill) Object.assign(l, prefill);
  const presco = isPrescolaire(cat, doc);
  const accueil = roleOf(cat, doc)?.modeSuivi === 'accueil';
  const termInfo = termWeekInfo(doc, l.date);

  const st = {
    catalogId: l.catalogId,
    linked: l.linkedCatalogIds.filter((x) => x !== l.catalogId),
    groupId: l.groupId,
    niveauIds: [...l.niveauIds],
    notions: new Set(l.notionIds),
    comps: new Set(l.competenceIds),
    tags: new Set(l.tagIds),
    statut: l.statut,
    coverageAction: l.coverageAction === 'reinvesti' ? 'reinvesti' : 'vu',
    covUserTouched: l.coverageAction === 'reinvesti',
    span: l.span === 2 ? 2 : 1,
    pdaQuery: '',
    pdaQuickFilter: 'all',
    pdaQuickUserTouched: false,
    pdaSubjectTab: '',
    collapsedComps: new Set(),
    continuedFrom: '',
  };

  const role = roleOf(cat, doc);
  const allowedNiveaux = doc.profile.niveauIds.length ? doc.profile.niveauIds : role?.niveauxDisponibles || [];
  const activeNiveaux = () => lessonNiveaux(doc, { ...l, groupId: st.groupId, niveauIds: st.niveauIds });
  const routine = l.routineId ? doc.routines.find((r) => r.id === l.routineId) : null;
  const doubleErr = st.span === 2 ? null : placementError(doc, { ...l, span: 2 }, l.date, l.slotId, new Set([l.id]));
  const canDouble = !doubleErr;
  const showGroupField = doc.groups.length > 1;
  let pdaOpen = false;

  const initEntry = entryOf(cat, doc, st.catalogId);
  const hasPrivateNote = Boolean(l.privateNotes.trim());
  const hasLinks = l.liens.length > 0;
  const showMetaRow = showGroupField || allowedNiveaux.length > 1;
  const dialogTitle = isNew ? 'Nouvelle séance' : isFresh ? 'Planifier la séance' : 'Modifier la séance';

  // Split profile subjects (1-click pills) vs other subjects / blocks (compact select)
  const entryGroups = selectableEntries(cat, doc);
  const profileGroup = entryGroups.find((g) => g.label === 'Matières du profil');
  const profileItems = profileGroup?.items || [];
  const profileIds = new Set(profileItems.map((i) => i.id));
  const otherGroups = entryGroups.filter((g) => g.label !== 'Matières du profil');

  const otherSelectHtml = (selectedId) => {
    const isOther = selectedId && !profileIds.has(selectedId);
    const knownInOther = otherGroups.some((g) => g.items.some((i) => i.id === selectedId));
    return `<option value="">${profileItems.length ? 'Autres / Blocs…' : '— Aucune —'}</option>`
      + (isOther && !knownInOther ? `<option value="${esc(selectedId)}" selected>${esc(entryOf(cat, doc, selectedId)?.nom || selectedId)}</option>` : '')
      + otherGroups.map((g) => `<optgroup label="${esc(g.label)}">${g.items.map((i) => `<option value="${esc(i.id)}" ${i.id === selectedId ? 'selected' : ''}>${esc(i.nom)}</option>`).join('')}</optgroup>`).join('');
  };

  const statutSegHtml = isFresh ? '' : `
    <div class="seg-control ld-head-statut" role="group" aria-label="Statut de la séance" data-statut-seg>
      <button type="button" data-statut="planifiee" aria-pressed="${st.statut === 'planifiee'}">Planifiée</button>
      <button type="button" class="is-done" data-statut="faite" aria-pressed="${st.statut === 'faite'}">${icon('check', 'ico ico-xs')}Faite</button>
      <button type="button" class="is-cancel" data-statut="annulee" aria-pressed="${st.statut === 'annulee'}">Annulée</button>
    </div>`;

  const headerHtml = `
    <span class="ld-subj-badge" data-head-badge>${subjectIcon(st.catalogId, 'ico ico-lg')}</span>
    <h2>${dialogTitle}</h2>
    <span class="dialog-head-pill" data-head-time>${icon('calendar', 'ico ico-xs')}${esc(formatDate(l.date, { weekday: 'short', day: 'numeric', month: 'short' }))} · ${esc(periodLabel(doc, l))}</span>
    ${canDouble || st.span === 2 ? `<button type="button" class="ld-span-pill" data-toggle-span aria-pressed="${st.span === 2}" title="Basculer en bloc double (2 périodes consécutives)">${icon('span', 'ico ico-xs')}2 pér.</button>` : ''}
    ${statutSegHtml}
  `;

  const body = `
    <div class="ld-top-block">
      <div class="ld-subj-row">
        ${profileItems.length ? `<div class="ld-subj-pills" role="radiogroup" aria-label="Matière principale" data-subj-pills>
          ${profileItems.map((item, idx) => {
            const active = st.catalogId === item.id;
            const tabIdx = active || (!profileIds.has(st.catalogId) && idx === 0) ? 0 : -1;
            const shortLabel = item.id === 'ccq' ? 'CCQ' : item.nom;
            return `<button type="button" role="radio" class="ld-subj-pill" data-pick-subj="${esc(item.id)}" aria-checked="${active}" tabindex="${tabIdx}" title="${esc(item.nom)}" aria-label="${esc(item.nom)}" style="--c:${esc(item.couleur)}">
              ${subjectIcon(item.id, 'ico ico-sm')}<span>${esc(shortLabel)}</span>
            </button>`;
          }).join('')}
        </div>` : ''}
        <select class="ld-other-select" name="otherCatalogId" data-no-enter aria-label="Autres matières ou blocs">${otherSelectHtml(st.catalogId)}</select>
        <div class="chips" data-linked></div>
        <select class="ld-link-add" name="addLinked" data-no-enter aria-label="Ajouter une matière liée (interdisciplinaire)"></select>
      </div>

      ${showMetaRow ? `<div class="ld-inline-extras" data-inline-extras>
        ${showGroupField ? `<label class="ld-coverage-row"><span>Groupe :</span><select name="groupId" class="ld-link-add" data-no-enter>${groupOptions(doc, l.groupId)}</select></label>` : ''}
        <div class="ld-coverage-row" data-niveaux-wrap>
          <span>Niveaux :</span>
          <div class="chips" data-niveaux></div>
        </div>
      </div>` : ''}

      <div class="ld-title-wrap">
        <label class="field">Titre de la séance
          <input name="titre" class="ld-title-input" value="${esc(l.titre)}" placeholder="Ex. : Lecture partagée, Atelier fractions…" autocomplete="off" autofocus>
        </label>
        <div class="ld-continue-row" data-continue-bar hidden></div>
      </div>
    </div>

    <div class="ld-grid">
      <div class="ld-col">
        <div class="ld-field-group">
          <div class="ld-trame-bar">
            <label for="ldNotes" class="ld-sec-label">Déroulement et consignes <small class="hint">(aperçu grille et suppléance)</small></label>
            <select class="ld-trame-select" data-trame data-no-enter aria-label="Insérer une trame de déroulement">
              <option value="">Insérer une trame…</option>
              <option value="explicite">Enseignement explicite</option>
              <option value="atelier">Ateliers / Centres</option>
              <option value="evaluation">Évaluation</option>
            </select>
          </div>
          <textarea id="ldNotes" name="notes" rows="5" placeholder="Ex. : Modelage 10 min, pratique guidée en dyades, retour en grand groupe…">${esc(l.notes)}</textarea>
        </div>

        <details class="ld-private-details" ${hasPrivateNote ? 'open' : ''}>
          <summary>
            ${icon('eyeOff', 'ico ico-xs')}
            <span>Note privée</span>
            <small>jamais imprimée</small>
          </summary>
          <div class="ld-private-body">
            <textarea id="ldPrivateNotes" name="privateNotes" rows="3" aria-label="Note privée (jamais imprimée)" placeholder="Aide-mémoire personnel (invisible sur la grille et la feuille de suppléance)…">${esc(l.privateNotes)}</textarea>
          </div>
        </details>
      </div>

      <div class="ld-col">
        <label class="field">Matériel à préparer <small class="hint">(1 article par ligne)</small>
          <textarea name="materiel" rows="3" placeholder="Albums jeunesse, fiches, blocs base 10…">${esc(l.materiel.join('\n'))}</textarea>
        </label>

        <details class="ld-links-details" ${hasLinks ? 'open' : ''}>
          <summary>
            ${icon('externalLink', 'ico ico-xs')}
            <span data-links-summary>${hasLinks ? `Liens utiles (${l.liens.length})` : '+ Liens utiles'}</span>
          </summary>
          <div class="ld-links-body">
            <textarea name="liens" rows="2" placeholder="https://…" aria-label="Liens utiles (1 URL par ligne)">${esc(l.liens.join('\n'))}</textarea>
            <div class="ld-links" data-links></div>
          </div>
        </details>

        <div class="ld-tags-block">
          <span class="ld-sec-label">Tags</span>
          <div class="chips ld-tags-chips" data-tags></div>
          <div class="ld-eval-assist" data-eval-assist hidden></div>
        </div>
      </div>
    </div>

    <section class="ld-pda-section" data-pda-wrap>
      <div class="ld-pda-head">
        <span class="ld-pda-summary-left">
          ${icon('book', 'ico ico-sm')}
          <span>${presco ? 'Programme (Préscolaire)' : accueil ? 'Programme (ILSS)' : 'Programme (PDA)'}</span>
          <span class="ld-pda-count" data-pda-count hidden></span>
        </span>
        <button type="button" class="ld-pda-toggle" data-pda-toggle aria-expanded="false">
          <span data-pda-toggle-label>+ Ajouter des ${presco ? 'axes' : 'notions'}</span>
          <span class="ld-pda-chev">${icon('chevronDown', 'ico ico-sm')}</span>
        </button>
      </div>
      <div class="ld-pda-pinned" data-pda-pinned hidden></div>
      <div class="ld-pda-cov-inline" data-cov-wrap hidden>
        <span data-cov-label>Notions marquées :</span>
        <div class="seg-control" role="group" aria-label="Impact sur les notions" data-cov-seg>
          <button type="button" data-cov="vu" aria-pressed="${st.coverageAction !== 'reinvesti'}">Vu</button>
          <button type="button" data-cov="reinvesti" aria-pressed="${st.coverageAction === 'reinvesti'}">Réinvesti</button>
        </div>
      </div>
      <div class="ld-pda-panel" data-pda-panel hidden>
        <div class="ld-pda-bar">
          <div class="ld-pda-tabs" data-pda-tabs></div>
          <div class="chips" data-pda-qfilters></div>
          <div class="ld-pda-filter">
            ${icon('search', 'ico')}
            <input type="search" name="pdaFilter" data-no-enter placeholder="Filtrer notions, catégories…" aria-label="Filtrer les notions du PDA" autocomplete="off">
            <button type="button" class="ld-filter-clear" data-clear-pda hidden aria-label="Effacer le filtre">${icon('close', 'ico ico-xs')}</button>
          </div>
        </div>
        <div class="pda-comp-list" data-pda></div>
        <div class="pda-legend-foot">
          <div class="legend">
            <span><strong>Repères MEQ :</strong></span>
            ${Object.entries(cat.legend).map(([k, g]) => `<span class="legend-item"><span class="prog-${esc(k)}">${esc(g.symbole)}</span> ${esc(g.label)}</span>`).join('')}
          </div>
          <span>${presco ? 'Cochez un axe pour suivre le développement continu.' : 'Cocher une notion lie automatiquement sa compétence au suivi.'}</span>
        </div>
      </div>
    </section>

    <details class="ld-more" data-ld-more>
      <summary>
        <span class="ld-more-left">
          ${icon('settings', 'ico ico-sm')}
          <span>Options avancées</span>
          <span class="ld-more-chips" data-more-summary></span>
        </span>
        <span class="ld-pda-chev">${icon('chevronDown', 'ico ico-sm')}</span>
      </summary>
      <div class="ld-more-body">
        <div class="switch-list">
          ${switchRow({ name: 'includeSubstitution', label: 'Feuille de suppléance', hint: 'Inclure cette séance à l’impression', checked: l.includeSubstitution, ico: 'print' })}
          ${switchRow({ name: 'locked', label: 'Verrouiller la séance', hint: 'Reste en place lors d’un décalage', checked: l.locked, ico: 'lock' })}
          ${routine
            ? `${switchRow({ name: 'applySeries', label: 'Appliquer à la série', hint: 'Met à jour les prochaines séances planifiées', ico: 'repeat' })}
               ${switchRow({ name: 'stopRoutine', label: 'Arrêter la routine ici', hint: 'Supprime les occurrences futures', ico: 'close' })}`
            : switchRow({ name: 'makeRoutine', label: 'Répéter chaque semaine', hint: 'Crée une routine sur les semaines libres', ico: 'repeat' })}
        </div>
      </div>
    </details>
  `;

  let cachedCoverage = null;
  let cachedTermTargets = null;
  let cachedTermEvals = null;
  let cachedEvalMap = null;
  let initialSnapshot = '';

  const recomputeScope = () => {
    const niv = activeNiveaux();
    const scope = { groupId: st.groupId, niveauId: niv.length === 1 ? niv[0] : '' };
    cachedCoverage = notionStatuses(doc, scope);
    if (termInfo?.term) {
      const tCtx = { ...scope, termId: termInfo.term.id, from: termInfo.term.debut, to: termInfo.term.fin };
      cachedTermTargets = targetNotionSet(doc, tCtx);
      cachedTermEvals = targetEvalSet(doc, tCtx, cat);
      cachedEvalMap = evaluations(doc, cat, tCtx);
    } else {
      cachedTermTargets = new Set();
      cachedTermEvals = new Set();
      cachedEvalMap = new Map();
    }
  };

  const syncAccent = (dlg) => {
    const entry = entryOf(cat, doc, st.catalogId);
    const col = entry?.couleur || '#4338ca';
    dlg.style.setProperty('--dlg-c', col);
    const badge = $('[data-head-badge]', dlg);
    if (badge) badge.innerHTML = subjectIcon(st.catalogId, 'ico ico-lg');
    const timePill = $('[data-head-time]', dlg);
    if (timePill) {
      timePill.innerHTML = `${icon('calendar', 'ico ico-xs')}${esc(formatDate(l.date, { weekday: 'short', day: 'numeric', month: 'short' }))} · ${esc(periodLabel(doc, { ...l, span: st.span }))}`;
    }
  };

  const syncSubjectControls = (form) => {
    const pills = $$('[data-pick-subj]', form);
    const inProfile = profileIds.has(st.catalogId);
    pills.forEach((p, idx) => {
      const on = p.dataset.pickSubj === st.catalogId;
      p.setAttribute('aria-checked', String(on));
      p.tabIndex = on || (!inProfile && idx === 0) ? 0 : -1;
    });
    if (form.otherCatalogId) {
      form.otherCatalogId.innerHTML = otherSelectHtml(inProfile ? '' : st.catalogId);
      form.otherCatalogId.value = inProfile ? '' : st.catalogId;
    }
  };

  const renderContinueBar = (form) => {
    const bar = $('[data-continue-bar]', form);
    if (!bar) return;
    if (!isFresh || st.continuedFrom || !st.catalogId) { bar.hidden = true; bar.innerHTML = ''; return; }
    const prev = lastLessonBefore(doc, l.date, l.slotId, st.catalogId, st.groupId);
    if (!prev) { bar.hidden = true; bar.innerHTML = ''; return; }
    bar.hidden = false;
    bar.innerHTML = `<button type="button" class="ld-continue-chip" data-continue-prev="${esc(prev.id)}">
      ${icon('arrowRight', 'ico ico-xs')}<span>Poursuivre « ${esc(lessonTitle(cat, doc, prev))} » <small>(${esc(formatDate(prev.date, { day: 'numeric', month: 'short' }))})</small></span>
    </button>`;
  };

  const renderLinked = (form) => {
    st.linked = st.linked.filter((x) => x && x !== st.catalogId);
    const host = $('[data-linked]', form);
    host.hidden = !st.linked.length;
    host.innerHTML = st.linked.map((id) => {
      const e = entryOf(cat, doc, id);
      return `<button type="button" class="chip" aria-pressed="true" style="--c:${esc(e.couleur)}" data-unlink="${esc(id)}" aria-label="Retirer ${esc(e.nom)}">
        <span class="chip-dot"></span><span>${esc(e.nom)}</span>${icon('close', 'ico ico-xs')}
      </button>`;
    }).join('');
    if (form.addLinked) {
      form.addLinked.innerHTML = subjectOptions(cat, doc, '', {
        empty: '+ Matière liée…',
        onlySubjects: true,
        exclude: [st.catalogId, ...st.linked].filter(Boolean),
      });
      form.addLinked.value = '';
    }
  };

  const renderNiveaux = (form) => {
    const group = doc.groups.find((g) => g.id === st.groupId);
    const options = group && group.niveauIds.length ? group.niveauIds : allowedNiveaux;
    const wrap = $('[data-niveaux-wrap]', form);
    if (wrap) wrap.hidden = options.length <= 1;
    const extras = $('[data-inline-extras]', form);
    if (extras) extras.hidden = !showGroupField && options.length <= 1;
    if (options.length <= 1) return;
    const allActive = st.niveauIds.length === 0;
    $('[data-niveaux]', form).innerHTML = `<button type="button" class="chip" data-niveau-all aria-pressed="${allActive}">Tous (${esc(options.map(shortNiveau).join(' + '))})</button>`
      + options.map((nv) => `<button type="button" class="chip" aria-pressed="${st.niveauIds.includes(nv)}" data-niveau="${esc(nv)}">${esc(shortNiveau(nv))}</button>`).join('');
  };

  const renderTags = (form) => {
    const host = $('[data-tags]', form);
    const ordered = [...doc.tagDefs].sort((a, b) => (a.id === EVAL_TAG ? -1 : b.id === EVAL_TAG ? 1 : 0));
    host.innerHTML = ordered.map((t) => {
      const on = st.tags.has(t.id);
      return `<button type="button" class="chip ${t.id === EVAL_TAG ? 'is-eval' : ''}" style="--c:${esc(t.couleur)}" data-tag="${esc(t.id)}" aria-pressed="${on}">
        ${on ? icon('check', 'ico ico-xs') : '<span class="chip-dot"></span>'}<span>${esc(t.label || 'Tag')}</span>
      </button>`;
    }).join('');
  };

  const renderEvalAssist = (form) => {
    const host = $('[data-eval-assist]', form);
    if (!host) return;
    const subjects = [st.catalogId, ...st.linked].filter((id) => cat.subjectById.has(id));
    if (!st.tags.has(EVAL_TAG) || st.notions.size > 0 || st.comps.size > 0 || !subjects.length) {
      host.hidden = true;
      host.innerHTML = '';
      return;
    }
    const niv = activeNiveaux();
    const nvSingle = niv.length === 1 ? niv[0] : '';
    const comps = subjects.flatMap((sid) => competencesFor(cat, sid, niv).filter((c) => isBulletinEvaluable(cat, c, nvSingle)));
    if (!comps.length) {
      host.hidden = true;
      host.innerHTML = '';
      return;
    }
    host.hidden = false;
    host.innerHTML = `<span class="ld-eval-assist-label">${icon('bulletinFilled', 'ico ico-xs')}${presco ? 'Domaine observé :' : 'Compétence évaluée :'}</span>`
      + comps.map((c) => {
        const bid = bulletinCompetenceId(cat, c.id);
        const targeted = cachedTermEvals?.has(bid);
        const ev = cachedEvalMap?.get(bid);
        const emptyWarn = targeted && (!ev || ev.done + ev.planned === 0);
        const e = entryOf(cat, doc, c.matiereId);
        return `<button type="button" class="chip" style="--c:${esc(e?.couleur || '#4338ca')}" data-quick-comp="${esc(c.id)}">
          ${targeted ? icon('bulletinFilled', 'ico ico-xs') : '<span class="chip-dot"></span>'}
          <span>${esc(c.nom)}</span>${emptyWarn ? '<small class="hint">(0 éval.)</small>' : ''}
        </button>`;
      }).join('');
  };

  const renderCovInline = (form) => {
    const wrap = $('[data-cov-wrap]', form);
    if (!wrap) return;
    const show = st.notions.size > 0 && st.statut !== 'annulee';
    wrap.hidden = !show;
    if (!show) return;
    const lbl = $('[data-cov-label]', wrap);
    if (lbl) lbl.textContent = st.statut === 'faite' ? 'Notions marquées comme :' : 'Lorsque la séance sera faite :';
    $$('[data-cov]', wrap).forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.cov === st.coverageAction)));
  };

  const maybeAutoCoverage = () => {
    if (st.covUserTouched || !st.notions.size || !cachedCoverage) return;
    const allAlreadySeen = [...st.notions].every((id) => {
      const s = statusOf(cachedCoverage, id);
      return s === 'vu' || s === 'reinvesti';
    });
    st.coverageAction = allAlreadySeen ? 'reinvesti' : 'vu';
  };

  const renderMoreSummary = (form) => {
    const el = $('[data-more-summary]', form);
    if (!el) return;
    const chips = [];
    if (form.includeSubstitution?.checked) {
      chips.push('<span class="ld-more-pill">Inclus en suppléance</span>');
    } else {
      chips.push('<span class="ld-more-pill is-warn">Hors suppléance</span>');
    }
    if (form.locked?.checked) chips.push('<span class="ld-more-pill">Verrouillée</span>');
    if (routine || form.makeRoutine?.checked) chips.push('<span class="ld-more-pill">Routine</span>');
    el.innerHTML = chips.join('');
  };

  const renderLinks = (form) => {
    const items = lines(form.liens.value).map((u) => safeUrl(u)).filter(Boolean);
    const host = $('[data-links]', form);
    host.hidden = !items.length;
    host.innerHTML = items.map((u) => `<a class="ld-link-pill" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${icon('externalLink', 'ico ico-xs')}${esc(u.replace(/^https?:\/\//, '').slice(0, 36))}</a>`).join('');
    const sumEl = $('[data-links-summary]', form);
    if (sumEl) sumEl.textContent = items.length ? `Liens utiles (${items.length})` : '+ Liens utiles';
  };

  const syncPdaToggleUi = (form) => {
    const btn = $('[data-pda-toggle]', form);
    const lbl = $('[data-pda-toggle-label]', form);
    const panel = $('[data-pda-panel]', form);
    const wrap = $('[data-pda-wrap]', form);
    if (panel) panel.hidden = !pdaOpen;
    if (wrap) wrap.classList.toggle('is-open', pdaOpen);
    if (btn) btn.setAttribute('aria-expanded', String(pdaOpen));
    if (lbl) {
      const hasSel = st.notions.size + st.comps.size > 0;
      lbl.textContent = pdaOpen
        ? 'Masquer'
        : hasSel
          ? 'Modifier'
          : `+ Ajouter des ${presco ? 'axes' : 'notions'}`;
    }
  };

  const renderPdaSummaryAndPinned = (form) => {
    const subjects = [st.catalogId, ...st.linked].filter((id) => cat.subjectById.has(id));
    const subjectSet = new Set(subjects);
    const totalSel = st.notions.size + st.comps.size;
    const countEl = $('[data-pda-count]', form);
    if (countEl) {
      countEl.hidden = totalSel === 0;
      const parts = [];
      if (st.comps.size) parts.push(`${st.comps.size} ${presco ? 'domaine' : 'compétence'}${st.comps.size > 1 ? 's' : ''}`);
      if (st.notions.size) parts.push(`${st.notions.size} ${presco ? 'axe' : 'notion'}${st.notions.size > 1 ? 's' : ''}`);
      countEl.textContent = parts.join(' · ');
    }

    const orphanCount = [...st.notions].filter((id) => !subjectSet.has(cat.notionById.get(id)?.matiereId)).length
      + [...st.comps].filter((id) => !subjectSet.has(cat.competenceById.get(id)?.matiereId)).length;

    const pinned = [...st.comps, ...st.notions].map((id) => {
      const n = cat.notionById.get(id);
      const c = !n ? cat.competenceById.get(id) : null;
      const mat = entryOf(cat, doc, (n || c)?.matiereId || '');
      const kind = n ? 'notion' : 'comp';
      return `<button type="button" class="chip" aria-pressed="true" style="--c:${esc(mat?.couleur || '#4338ca')}" data-unpin-${kind}="${esc(id)}" title="Cliquer pour retirer">
        <span class="chip-dot"></span><span>${c ? 'Comp. : ' : ''}${esc(n?.titre || c?.nom || id)}</span>${icon('close', 'ico ico-xs')}
      </button>`;
    });

    const pinnedHost = $('[data-pda-pinned]', form);
    pinnedHost.hidden = pinned.length === 0 && orphanCount === 0;
    pinnedHost.innerHTML = pinned.join('')
      + (orphanCount
        ? `<div class="ld-pda-orphan"><span>${orphanCount} sélection(s) d’une autre matière</span><button type="button" class="btn btn-sm btn-ghost" data-prune-orphans>Retirer</button></div>`
        : '');

    syncPdaToggleUi(form);
    renderCovInline(form);
    renderEvalAssist(form);
  };

  const porteeFor = (n, niv) => {
    if (!n.portee) return '';
    const entries = niv.filter((nv) => n.portee[nv]).map((nv) => (niv.length > 1 ? `${shortNiveau(nv)} : ${n.portee[nv]}` : n.portee[nv]));
    return entries.join(' · ');
  };

  const renderPda = (form, { preserveFocusKey = '' } = {}) => {
    const dlgBody = form.closest('.dialog')?.querySelector('.dialog-body');
    const prevScroll = dlgBody ? dlgBody.scrollTop : 0;

    const pdaWrap = $('[data-pda-wrap]', form);
    const subjects = [st.catalogId, ...st.linked].filter((id) => cat.subjectById.has(id));
    if (pdaWrap) pdaWrap.hidden = subjects.length === 0 && st.notions.size === 0 && st.comps.size === 0;

    renderPdaSummaryAndPinned(form);

    if (!subjects.length) {
      $('[data-pda]', form).innerHTML = '<p class="hint" style="margin:0">Choisissez une matière scolaire pour afficher ses compétences et notions du PDA.</p>';
      $('[data-pda-tabs]', form).innerHTML = '';
      $('[data-pda-qfilters]', form).innerHTML = '';
      return;
    }

    const niv = activeNiveaux();
    const coverage = cachedCoverage || notionStatuses(doc, { groupId: st.groupId, niveauId: niv.length === 1 ? niv[0] : '' });
    if (!subjects.includes(st.pdaSubjectTab)) st.pdaSubjectTab = subjects[0] || '';
    const qTerms = normalizeText(st.pdaQuery).split(/\s+/).filter(Boolean);
    const matchesQ = (...fields) => {
      if (!qTerms.length) return true;
      const hay = normalizeText(fields.filter(Boolean).join(' '));
      return qTerms.every((w) => hay.includes(w));
    };

    const clearBtn = $('[data-clear-pda]', form);
    if (clearBtn) clearBtn.hidden = !st.pdaQuery;

    // Subject tabs (proper ARIA tablist ONLY when > 1 subject)
    const tabsEl = $('[data-pda-tabs]', form);
    if (subjects.length > 1) {
      tabsEl.hidden = false;
      tabsEl.setAttribute('role', 'tablist');
      tabsEl.setAttribute('aria-label', 'Matières du PDA');
      tabsEl.innerHTML = subjects.map((sid) => {
        const s = cat.subjectById.get(sid);
        const e = entryOf(cat, doc, sid);
        const selCount = [...st.notions].filter((id) => cat.notionById.get(id)?.matiereId === sid).length
          + [...st.comps].filter((id) => cat.competenceById.get(id)?.matiereId === sid).length;
        const active = sid === st.pdaSubjectTab;
        return `<button type="button" role="tab" class="ld-pda-tab" data-pda-tab="${esc(sid)}" aria-selected="${active}" tabindex="${active ? 0 : -1}" style="--c:${esc(e.couleur)}">
          <span class="chip-dot" style="--c:${esc(e.couleur)}"></span><span>${esc(s.nom)}</span>${selCount ? `<span>(${selCount})</span>` : ''}
        </button>`;
      }).join('');
    } else {
      const e = entryOf(cat, doc, subjects[0]);
      tabsEl.hidden = false;
      tabsEl.removeAttribute('role');
      tabsEl.removeAttribute('aria-label');
      tabsEl.innerHTML = `<span class="ld-pda-tab" aria-selected="true" style="--c:${esc(e.couleur)};cursor:default"><span class="chip-dot" style="--c:${esc(e.couleur)}"></span>${esc(e.nom)}</span>`;
    }

    // Quick filters scoped to active tab(s)
    const activeSubjectIds = qTerms.length ? subjects : [st.pdaSubjectTab];
    const allScopedNotions = activeSubjectIds.flatMap((sid) => competencesFor(cat, sid, niv).flatMap((c) => c.notions));
    const objCount = termInfo ? allScopedNotions.filter((n) => cachedTermTargets?.has(n.id)).length : 0;
    const aVoirCount = allScopedNotions.filter((n) => statusOf(coverage, n.id) === 'a_voir').length;
    if (!st.pdaQuickUserTouched && st.notions.size === 0 && !st.pdaQuery && objCount > 0) {
      st.pdaQuickFilter = 'obj';
    }
    if (st.pdaQuickFilter === 'obj' && !objCount) st.pdaQuickFilter = 'all';

    const qfEl = $('[data-pda-qfilters]', form);
    const qfButtons = [];
    if (objCount > 0 && termInfo) qfButtons.push({ id: 'obj', label: `Objectifs Ét. ${termInfo.termIndex} (${objCount})` });
    qfButtons.push({ id: 'a_voir', label: `À voir (${aVoirCount})` });
    if (!presco) qfButtons.push({ id: 'essentiel', label: 'Essentiels' });
    qfButtons.push({ id: 'all', label: 'Tout' });
    qfEl.innerHTML = qfButtons.map((q) => `<button type="button" class="chip" data-pda-qf="${q.id}" aria-pressed="${st.pdaQuickFilter === q.id}">${esc(q.label)}</button>`).join('');

    const matchesQuick = (n) => {
      if (st.pdaQuickFilter === 'obj') return Boolean(cachedTermTargets?.has(n.id));
      if (st.pdaQuickFilter === 'a_voir') return statusOf(coverage, n.id) === 'a_voir';
      if (st.pdaQuickFilter === 'essentiel') return Boolean(n.essentiel);
      return true;
    };

    const compCards = activeSubjectIds.flatMap((sid) => {
      const e = entryOf(cat, doc, sid);
      return competencesFor(cat, sid, niv).map((c) => {
        const compMatch = qTerms.length > 0 && matchesQ(c.nom);
        const filteredNotions = c.notions.filter((n) => matchesQuick(n) && (compMatch || matchesQ(n._searchNorm)));
        if ((qTerms.length || st.pdaQuickFilter !== 'all') && !filteredNotions.length) return '';

        const selectedInComp = c.notions.filter((n) => st.notions.has(n.id)).length;
        const collapsed = st.collapsedComps.has(c.id) && !qTerms.length;
        const bid = bulletinCompetenceId(cat, c.id);
        const isTargetedEval = Boolean(cachedTermEvals?.has(bid) && !c.estVoletConnaissances);

        const rowHtml = (n) => {
          const badges = progressionBadges(cat, n, niv)
            .map((b) => `<span class="pda-prog-tag prog-${esc(b.key)}" title="${esc(`${shortNiveau(b.niveau)} : ${b.label}`)}">${niv.length > 1 ? esc(shortNiveau(b.niveau)) : ''}${esc(b.symbole)}</span>`)
            .join('');
          const cov = statusOf(coverage, n.id);
          const portee = porteeFor(n, niv);
          const isObj = termInfo && cachedTermTargets?.has(n.id);
          return `<button type="button" class="pda-notion-row" aria-pressed="${st.notions.has(n.id)}" data-notion="${esc(n.id)}" data-comp-of="${esc(c.id)}">
            ${CHECK_BOX}
            <span class="pda-notion-copy">
              <span class="pda-notion-title">${esc(n.titre)}${n.essentiel && !presco ? '<span class="essential" title="Apprentissage à prioriser"></span>' : ''}</span>
              ${portee ? `<span class="pda-portee">${esc(portee)}</span>` : ''}
              <span class="pda-notion-meta">
                ${badges}
                ${isObj ? `<span class="pda-obj-pill">Objectif Ét. ${termInfo.termIndex}</span>` : ''}
                <span class="pda-cov-pill st-${cov}">${esc(STATUT_LABELS[cov])}</span>
              </span>
            </span>
          </button>`;
        };

        const gridHtml = (list) => {
          const rows = list.map(rowHtml);
          if (rows.length % 2 === 1) rows.push('<div class="pda-empty-cell" aria-hidden="true"></div>');
          return `<div class="pda-notion-grid">${rows.join('')}</div>`;
        };

        const groups = groupByCategory(filteredNotions);
        const bodyHtml = groups.length > 1
          ? groups.map((g) => {
            const selCat = g.notions.filter((n) => st.notions.has(n.id)).length;
            const all = selCat === g.notions.length;
            return `<div class="pda-cat" data-cat-wrap>
              <div class="pda-cat-head-row">
                <span>${esc(g.categorie || 'Autres notions')} <small class="num" data-cat-count>${selCat} / ${g.notions.length}</small></span>
                <button type="button" class="pda-cat-bulk" data-notion-cat="${esc(g.notions.map((n) => n.id).join(' '))}">${all ? 'Tout retirer' : 'Tout cocher'}</button>
              </div>
              ${gridHtml(g.notions)}
            </div>`;
          }).join('')
          : gridHtml(filteredNotions);

        const rightSlot = selectedInComp > 0
          ? `<span class="pda-comp-linked" data-comp-status="${esc(c.id)}">${icon('check', 'ico ico-xs')}Liée (${selectedInComp})</span>`
          : c.estVoletConnaissances
            ? `<span class="hint" style="font-size:.71rem" data-comp-status="${esc(c.id)}">→ Écrire</span>`
            : `<button type="button" class="pda-comp-target-btn" data-comp="${esc(c.id)}" aria-pressed="${st.comps.has(c.id)}" title="Lier cette compétence à la séance sans cocher de notion précise">${st.comps.has(c.id) ? `${icon('check', 'ico ico-xs')}Ciblée` : 'Cibler sans notion'}</button>`;

        return `<section class="pda-comp-card" style="--c:${esc(e.couleur)}" data-comp-card="${esc(c.id)}">
          <div class="pda-comp-head">
            <button type="button" class="pda-comp-collapse" data-comp-collapse="${esc(c.id)}" aria-expanded="${!collapsed}">
              ${icon('chevronDown', 'ico ico-xs cat-chev')}
              <span>${esc(c.nom)}</span>
              ${isTargetedEval ? `<span class="pda-obj-pill" title="Ciblée au ${presco ? 'portrait' : 'bulletin'} de cette étape">${icon('bulletinFilled', 'ico ico-xs')}${presco ? 'Portrait' : 'Bulletin'}</span>` : ''}
            </button>
            <div class="pda-comp-right">
              <span class="pda-comp-meta ${selectedInComp ? 'has-sel' : ''}" data-comp-count="${esc(c.id)}">${selectedInComp} / ${c.notions.length}</span>
              ${rightSlot}
            </div>
          </div>
          ${collapsed ? '' : (filteredNotions.length ? bodyHtml : '<p class="hint" style="padding:.5rem .75rem;margin:0">Aucune notion à ce niveau.</p>')}
        </section>`;
      });
    }).filter(Boolean).join('');

    $('[data-pda]', form).innerHTML = compCards || '<p class="hint" style="margin:0">Aucune notion ne correspond au filtre actif.</p>';

    if (dlgBody) dlgBody.scrollTop = prevScroll;
    if (preserveFocusKey) {
      const target = form.querySelector(preserveFocusKey);
      target?.focus({ preventScroll: true });
    }
  };

  /** Surgical update when clicking a notion row inside `.pda-comp-list` — zero DOM destruction & zero focus loss! */
  const syncNotionSurgical = (form, rowBtn, notionId) => {
    const on = st.notions.has(notionId);
    rowBtn.setAttribute('aria-pressed', String(on));

    const compId = rowBtn.dataset.compOf;
    const card = form.querySelector(`[data-comp-card="${CSS.escape(compId)}"]`);
    if (card) {
      const comp = cat.competenceById.get(compId);
      const niv = activeNiveaux();
      const compNotions = comp ? comp.notions.filter((n) => !niv.length || n.niveaux.some((x) => niv.includes(x))) : [];
      const selectedInComp = compNotions.filter((n) => st.notions.has(n.id)).length;
      const cntEl = card.querySelector(`[data-comp-count="${CSS.escape(compId)}"]`);
      if (cntEl) {
        cntEl.textContent = `${selectedInComp} / ${compNotions.length}`;
        cntEl.classList.toggle('has-sel', selectedInComp > 0);
      }
      const right = card.querySelector('.pda-comp-right');
      const existingAction = right?.querySelector(`[data-comp-status="${CSS.escape(compId)}"], [data-comp="${CSS.escape(compId)}"]`);
      if (existingAction) {
        const html = selectedInComp > 0
          ? `<span class="pda-comp-linked" data-comp-status="${esc(compId)}">${icon('check', 'ico ico-xs')}Liée (${selectedInComp})</span>`
          : comp?.estVoletConnaissances
            ? `<span class="hint" style="font-size:.71rem" data-comp-status="${esc(compId)}">→ Écrire</span>`
            : `<button type="button" class="pda-comp-target-btn" data-comp="${esc(compId)}" aria-pressed="${st.comps.has(compId)}" title="Lier cette compétence à la séance sans cocher de notion précise">${st.comps.has(compId) ? `${icon('check', 'ico ico-xs')}Ciblée` : 'Cibler sans notion'}</button>`;
        existingAction.outerHTML = html;
      }
    }

    const catWrap = rowBtn.closest('[data-cat-wrap]');
    if (catWrap) {
      const bulk = catWrap.querySelector('[data-notion-cat]');
      const ids = (bulk?.dataset.notionCat || '').split(' ').filter(Boolean);
      const selCat = ids.filter((id) => st.notions.has(id)).length;
      const catCnt = catWrap.querySelector('[data-cat-count]');
      if (catCnt) catCnt.textContent = `${selCat} / ${ids.length}`;
      if (bulk) bulk.textContent = selCat === ids.length ? 'Tout retirer' : 'Tout cocher';
    }

    // Update subject tab counts if multi-subject
    $$('[data-pda-tab]', form).forEach((tab) => {
      const sid = tab.dataset.pdaTab;
      const s = cat.subjectById.get(sid);
      const e = entryOf(cat, doc, sid);
      const selCount = [...st.notions].filter((id) => cat.notionById.get(id)?.matiereId === sid).length
        + [...st.comps].filter((id) => cat.competenceById.get(id)?.matiereId === sid).length;
      tab.innerHTML = `<span class="chip-dot" style="--c:${esc(e.couleur)}"></span><span>${esc(s.nom)}</span>${selCount ? `<span>(${selCount})</span>` : ''}`;
    });

    maybeAutoCoverage();
    renderPdaSummaryAndPinned(form);
  };

  const snapshot = (form) => JSON.stringify({
    titre: form.titre.value,
    catalogId: st.catalogId,
    linked: st.linked,
    groupId: st.groupId,
    niveauIds: st.niveauIds,
    notions: [...st.notions].sort(),
    comps: [...st.comps].sort(),
    tags: [...st.tags].sort(),
    statut: st.statut,
    coverageAction: st.coverageAction,
    notes: form.notes.value,
    privateNotes: form.privateNotes.value,
    materiel: form.materiel.value,
    liens: form.liens.value,
    includeSubstitution: form.includeSubstitution.checked,
    span: st.span,
    locked: form.locked.checked,
    makeRoutine: Boolean(form.makeRoutine?.checked),
    applySeries: Boolean(form.applySeries?.checked),
    stopRoutine: Boolean(form.stopRoutine?.checked),
  });

  const buildNext = (form) => ({
    ...l,
    titre: form.titre.value.trim(),
    catalogId: st.catalogId,
    linkedCatalogIds: st.linked.filter((x) => x !== st.catalogId),
    groupId: st.groupId,
    niveauIds: st.niveauIds,
    statut: st.statut,
    coverageAction: st.coverageAction,
    notes: form.notes.value,
    privateNotes: form.privateNotes.value,
    notionIds: [...st.notions],
    competenceIds: [...st.comps],
    materiel: lines(form.materiel.value),
    liens: lines(form.liens.value),
    tagIds: [...st.tags],
    includeSubstitution: form.includeSubstitution.checked,
    span: st.span,
    locked: form.locked.checked,
  });

  const saveForm = (form) => {
    const next = buildNext(form);
    const opts = { makeRoutine: form.makeRoutine?.checked, applySeries: form.applySeries?.checked, stopRoutine: form.stopRoutine?.checked };
    const r = ctx.run((d) => {
      const err = placementError(d, next, next.date, next.slotId, new Set([next.id]));
      if (err && (isNew || next.span !== original.span)) return { ok: false, error: err };
      if (isNew) d.lessons.push(next);
      else d.lessons[d.lessons.findIndex((x) => x.id === next.id)] = next;
      if (opts.stopRoutine && next.routineId) {
        const rid = next.routineId;
        stopRoutine(d, rid, next.date);
        if (!d.lessons.some((x) => x.id === next.id)) d.lessons.push({ ...next, routineId: '' });
      } else if (opts.applySeries && next.routineId) updateRoutineSeries(d, next.routineId, next, next.date);
      else if (opts.makeRoutine) return createRoutine(d, next.id);
      return { ok: true };
    }, { undoLabel: isNew ? 'création de séance' : 'modification de séance', silent: true });
    if (!r.ok) return r.error || 'Enregistrement impossible.';
    if (opts.makeRoutine && r.created != null) {
      ctx.toast(`Routine créée : ${r.created} séance(s) ajoutée(s)${r.skipped ? `, ${r.skipped} case(s) occupée(s) ignorée(s)` : ''}.`);
    } else if (next.tagIds.includes(EVAL_TAG) && next.notionIds.length === 0 && next.competenceIds.length === 0 && cat.subjectById.has(next.catalogId)) {
      ctx.toast('Évaluation enregistrée sans compétence liée : elle ne comptera pas au suivi annuel.');
    }
    return true;
  };

  const skipAutoFocus = Boolean(window.matchMedia?.('(pointer: coarse)').matches && !isNew && l.titre.trim());

  const result = await formDialog({
    title: dialogTitle,
    headerHtml,
    footHint: isFresh ? 'Alt+Entrée : suivante' : 'Ctrl+Entrée pour enregistrer',
    body,
    wide: true,
    className: 'lesson-dialog',
    skipAutoFocus,
    isDirty: (form) => Boolean(initialSnapshot) && snapshot(form) !== initialSnapshot,
    actions: [
      ...(isNew ? [] : [{ label: 'Supprimer', value: 'delete', danger: true, ghost: true, left: true, icon: icon('trash', 'ico ico-sm') }]),
      ...(!isNew && !l.locked ? [{ label: 'Reporter…', value: 'report', ghost: true, left: true, icon: icon('forward', 'ico ico-sm') }] : []),
      { label: 'Annuler', value: 'cancel' },
      ...(isFresh ? [{ label: 'Enregistrer + suivante', value: 'save_next', icon: icon('arrowRight', 'ico ico-sm') }] : []),
      { label: isNew ? 'Ajouter la séance' : 'Enregistrer', value: 'save', primary: true, icon: icon('check', 'ico ico-sm') },
    ],
    onMount(form, dlg) {
      if (initEntry?.couleur) dlg.style.setProperty('--dlg-c', initEntry.couleur);
      recomputeScope();
      syncAccent(dlg);
      syncSubjectControls(form);
      renderContinueBar(form);
      renderLinked(form);
      renderNiveaux(form);
      renderTags(form);
      renderPda(form);
      renderLinks(form);
      renderMoreSummary(form);
      initialSnapshot = snapshot(form);

      const selectSubject = (id) => {
        st.catalogId = id;
        st.linked = st.linked.filter((x) => x !== st.catalogId);
        if (cat.subjectById.has(id)) st.pdaSubjectTab = id;
        syncAccent(dlg);
        syncSubjectControls(form);
        renderContinueBar(form);
        renderLinked(form);
        renderPda(form);
      };

      form.otherCatalogId?.addEventListener('change', () => {
        selectSubject(form.otherCatalogId.value);
      });

      $('[data-subj-pills]', form)?.addEventListener('keydown', (e) => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        const pills = $$('[data-pick-subj]', form);
        const i = pills.indexOf(document.activeElement);
        if (i < 0) return;
        e.preventDefault();
        const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
        const nextPill = pills[(i + dir + pills.length) % pills.length];
        selectSubject(nextPill.dataset.pickSubj);
        nextPill.focus();
      });

      form.addLinked?.addEventListener('change', () => {
        const v = form.addLinked.value;
        if (v && v !== st.catalogId && !st.linked.includes(v)) {
          st.linked.push(v);
          if (cat.subjectById.has(v)) st.pdaSubjectTab = v;
        }
        renderLinked(form);
        renderPda(form);
      });

      form.groupId?.addEventListener('change', () => {
        st.groupId = form.groupId.value;
        st.niveauIds = [];
        recomputeScope();
        renderContinueBar(form);
        renderNiveaux(form);
        renderPda(form);
      });

      $('[data-trame]', form)?.addEventListener('change', (e) => {
        const key = e.target.value;
        if (!key || !TRAMES[key]) return;
        const cur = form.notes.value.trim();
        form.notes.value = cur ? `${cur}\n\n${TRAMES[key]}` : TRAMES[key];
        e.target.value = '';
        form.notes.focus();
      });

      form.liens.addEventListener('input', () => renderLinks(form));
      form.includeSubstitution.addEventListener('change', () => renderMoreSummary(form));
      form.locked.addEventListener('change', () => renderMoreSummary(form));
      form.makeRoutine?.addEventListener('change', () => renderMoreSummary(form));

      form.pdaFilter.addEventListener('input', () => {
        if (!st.pdaQuery && form.pdaFilter.value.trim()) {
          st.pdaQuickFilter = 'all';
          st.pdaQuickUserTouched = true;
        }
        st.pdaQuery = form.pdaFilter.value;
        renderPda(form);
      });

      form.pdaFilter.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') {
          const first = $('[data-pda] .pda-notion-row', form);
          if (first) { e.preventDefault(); first.focus(); }
        } else if (e.key === 'Enter') {
          const rows = $$('[data-pda] .pda-notion-row', form);
          if (rows.length === 1) {
            e.preventDefault();
            rows[0].click();
          }
        }
      });

      $('[data-pda-tabs]', form)?.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        const tabs = $$('[data-pda-tab]', form);
        const i = tabs.indexOf(document.activeElement);
        if (i < 0) return;
        e.preventDefault();
        const nextTab = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
        st.pdaSubjectTab = nextTab.dataset.pdaTab;
        renderPda(form, { preserveFocusKey: `[data-pda-tab="${CSS.escape(st.pdaSubjectTab)}"]` });
      });

      form.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.toggleSpan != null) {
          st.span = st.span === 2 ? 1 : 2;
          b.setAttribute('aria-pressed', String(st.span === 2));
          syncAccent(dlg);
        } else if (b.dataset.pdaToggle != null) {
          pdaOpen = !pdaOpen;
          syncPdaToggleUi(form);
        } else if (b.dataset.pickSubj) {
          selectSubject(b.dataset.pickSubj);
        } else if (b.dataset.continuePrev) {
          const prev = doc.lessons.find((x) => x.id === b.dataset.continuePrev);
          if (!prev) return;
          st.continuedFrom = prev.id;
          prev.notionIds.forEach((id) => st.notions.add(id));
          prev.competenceIds.forEach((id) => st.comps.add(id));
          st.linked = prev.linkedCatalogIds.filter((x) => x !== st.catalogId);
          st.niveauIds = [...prev.niveauIds];
          if (!form.titre.value.trim() && prev.titre.trim()) {
            const t = prev.titre.trim();
            form.titre.value = /^suite\b/i.test(t) ? t : `Suite — ${t}`;
          }
          if (!form.materiel.value.trim() && prev.materiel.length) {
            form.materiel.value = prev.materiel.join('\n');
          }
          if (prev.statut === 'faite') {
            st.coverageAction = 'reinvesti';
            st.covUserTouched = false;
          }
          recomputeScope();
          renderContinueBar(form);
          renderLinked(form);
          renderNiveaux(form);
          renderPda(form);
        } else if (b.dataset.statut) {
          st.statut = b.dataset.statut;
          $$('[data-statut]', form).forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.statut === st.statut)));
          renderCovInline(form);
        } else if (b.dataset.cov) {
          st.coverageAction = b.dataset.cov;
          st.covUserTouched = true;
          renderCovInline(form);
        } else if (b.dataset.tag) {
          toggle(st.tags, b.dataset.tag);
          renderTags(form);
          renderEvalAssist(form);
        } else if (b.dataset.quickComp) {
          st.comps.add(b.dataset.quickComp);
          renderPda(form);
        } else if (b.dataset.pdaTab) {
          st.pdaSubjectTab = b.dataset.pdaTab;
          renderPda(form, { preserveFocusKey: `[data-pda-tab="${CSS.escape(st.pdaSubjectTab)}"]` });
        } else if (b.dataset.pdaQf) {
          st.pdaQuickFilter = b.dataset.pdaQf;
          st.pdaQuickUserTouched = true;
          renderPda(form, { preserveFocusKey: `[data-pda-qf="${CSS.escape(st.pdaQuickFilter)}"]` });
        } else if (b.dataset.clearPda != null) {
          st.pdaQuery = '';
          form.pdaFilter.value = '';
          renderPda(form);
          form.pdaFilter.focus();
        } else if (b.dataset.unlink) {
          st.linked = st.linked.filter((x) => x !== b.dataset.unlink);
          renderLinked(form);
          renderPda(form);
        } else if (b.dataset.niveauAll != null) {
          st.niveauIds = [];
          recomputeScope();
          renderNiveaux(form);
          renderPda(form);
        } else if (b.dataset.niveau) {
          const group = doc.groups.find((g) => g.id === st.groupId);
          const options = group && group.niveauIds.length ? group.niveauIds : allowedNiveaux;
          const nv = b.dataset.niveau;
          st.niveauIds = st.niveauIds.includes(nv) ? st.niveauIds.filter((x) => x !== nv) : [...st.niveauIds, nv];
          if (st.niveauIds.length >= options.length) st.niveauIds = [];
          recomputeScope();
          renderNiveaux(form);
          renderPda(form);
        } else if (b.dataset.compCollapse) {
          toggle(st.collapsedComps, b.dataset.compCollapse);
          renderPda(form, { preserveFocusKey: `[data-comp-collapse="${CSS.escape(b.dataset.compCollapse)}"]` });
        } else if (b.dataset.notionCat) {
          const ids = b.dataset.notionCat.split(' ').filter(Boolean);
          const all = ids.every((id) => st.notions.has(id));
          ids.forEach((id) => (all ? st.notions.delete(id) : st.notions.add(id)));
          maybeAutoCoverage();
          renderPda(form, { preserveFocusKey: `[data-notion-cat="${CSS.escape(b.dataset.notionCat)}"]` });
        } else if (b.dataset.notion) {
          toggle(st.notions, b.dataset.notion);
          syncNotionSurgical(form, b, b.dataset.notion);
        } else if (b.dataset.unpinNotion) {
          st.notions.delete(b.dataset.unpinNotion);
          maybeAutoCoverage();
          renderPda(form);
        } else if (b.dataset.unpinComp) {
          st.comps.delete(b.dataset.unpinComp);
          renderPda(form);
        } else if (b.dataset.pruneOrphans != null) {
          const subjectSet = new Set([st.catalogId, ...st.linked].filter((id) => cat.subjectById.has(id)));
          for (const id of [...st.notions]) if (!subjectSet.has(cat.notionById.get(id)?.matiereId)) st.notions.delete(id);
          for (const id of [...st.comps]) if (!subjectSet.has(cat.competenceById.get(id)?.matiereId)) st.comps.delete(id);
          renderPda(form);
        } else if (b.dataset.comp) {
          toggle(st.comps, b.dataset.comp);
          renderPda(form, { preserveFocusKey: `[data-comp="${CSS.escape(b.dataset.comp)}"]` });
        }
      });
    },
    async onSubmit(action, form) {
      if (action === 'delete') {
        return (await confirmDialog('Supprimer cette séance ?', { ok: 'Supprimer', danger: true })) ? true : false;
      }
      if (action === 'report') {
        if (initialSnapshot && snapshot(form) !== initialSnapshot) return saveForm(form);
        return true;
      }
      return saveForm(form);
    },
  });

  if (result?.action === 'delete') {
    ctx.run((d) => { d.lessons = d.lessons.filter((x) => x.id !== l.id); }, { undoLabel: 'suppression de séance', success: 'Séance supprimée.', undoToast: true });
  } else if (result?.action === 'report') {
    await moveDialog(ctx, l.id, 'move');
  } else if (result?.action === 'save_next') {
    const curDoc = ctx.doc();
    const nxt = nextPlannableCell(curDoc, l.date, l.slotId);
    if (!nxt) {
      ctx.toast('Séance enregistrée. Aucune autre case libre ou vide trouvée.');
    } else if (nxt.existingId) {
      await openLessonDialog(ctx, nxt.existingId);
    } else {
      await openLessonDialog(ctx, null, newLesson(curDoc, nxt.date, nxt.slotId, { groupId: ctx.ui.groupId || st.groupId }));
    }
  }
}

function toggle(set, v) {
  if (set.has(v)) set.delete(v); else set.add(v);
}
