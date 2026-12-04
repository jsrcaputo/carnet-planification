import { esc, lines, safeUrl, normalizeText } from '../util.js';
import { entryOf, competencesFor, progressionBadges, shortNiveau, roleOf, groupByCategory, STATUT_LABELS } from '../catalog.js';
import { formatDate, nextAdjacentPeriodId } from '../calendar.js';
import { placementError, createRoutine, updateRoutineSeries, stopRoutine } from '../moves.js';
import { lessonNiveaux, notionStatuses, statusOf } from '../coverage.js';
import { formDialog, confirmDialog, $, $$ } from './dom.js';
import { subjectOptions, groupOptions, periodLabel } from './render.js';
import { icon, subjectIcon } from './icons.js';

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

export async function openLessonDialog(ctx, lessonId, draft = null) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const original = draft || doc.lessons.find((l) => l.id === lessonId);
  if (!original) return;
  const isNew = !!draft;
  const l = structuredClone(original);
  const st = {
    catalogId: l.catalogId,
    linked: [...l.linkedCatalogIds],
    groupId: l.groupId,
    niveauIds: [...l.niveauIds],
    notions: new Set(l.notionIds),
    comps: new Set(l.competenceIds),
    statut: l.statut,
    coverageAction: l.coverageAction === 'reinvesti' ? 'reinvesti' : 'vu',
    span: l.span === 2 ? 2 : 1,
    pdaQuery: '',
    pdaSubjectTab: '',
  };
  const role = roleOf(cat, doc);
  const allowedNiveaux = doc.profile.niveauIds.length ? doc.profile.niveauIds : role?.niveauxDisponibles || [];
  const activeNiveaux = () => lessonNiveaux(doc, { ...l, groupId: st.groupId, niveauIds: st.niveauIds });
  const routine = l.routineId ? doc.routines.find((r) => r.id === l.routineId) : null;
  const canDouble = Boolean(nextAdjacentPeriodId(doc, l.slotId));
  const showGroupField = doc.groups.length > 1;
  const initEntry = entryOf(cat, doc, st.catalogId);
  const hasPdaSelection = st.notions.size > 0 || st.comps.size > 0;

  const headerHtml = `
    <span class="ld-subj-badge" data-head-badge>${subjectIcon(st.catalogId, 'ico ico-lg')}</span>
    <h2>${isNew ? 'Nouvelle séance' : 'Modifier la séance'}</h2>
    <span class="dialog-head-pill" data-head-time>${icon('calendar', 'ico ico-xs')}${esc(formatDate(l.date, { weekday: 'short', day: 'numeric', month: 'short' }))} · ${esc(periodLabel(doc, l))}</span>
  `;

  const body = `
    <div class="ld-top-block">
      <div class="ld-title-row">
        <label class="field">Titre de la séance
          <input name="titre" class="ld-title-input" value="${esc(l.titre)}" placeholder="Ex. : Lecture partagée, Atelier fractions…" autocomplete="off" autofocus>
        </label>
        <div class="field">
          <span>Statut</span>
          <div class="seg-control" role="group" aria-label="Statut de la séance" data-statut-seg>
            <button type="button" data-statut="planifiee" aria-pressed="${st.statut === 'planifiee'}">Planifiée</button>
            <button type="button" class="is-done" data-statut="faite" aria-pressed="${st.statut === 'faite'}">${icon('check', 'ico ico-xs')}Faite</button>
            <button type="button" class="is-cancel" data-statut="annulee" aria-pressed="${st.statut === 'annulee'}">Annulée</button>
          </div>
        </div>
      </div>

      <div class="ld-meta-grid">
        <label class="field">Matière ou bloc
          <div class="ld-subject-select">
            <span class="ld-swatch" data-swatch></span>
            <select name="catalogId">${subjectOptions(cat, doc, l.catalogId)}</select>
          </div>
        </label>
        <label class="field">Matière liée <small class="hint">(interdisciplinaire)</small>
          <select name="addLinked" data-no-enter aria-label="Lier une autre matière">${subjectOptions(cat, doc, '', { empty: '+ Lier une matière…' })}</select>
        </label>
        ${showGroupField ? `<label class="field">Groupe <select name="groupId">${groupOptions(doc, l.groupId)}</select></label>` : '<span></span>'}
      </div>

      <div class="ld-inline-extras" data-inline-extras>
        <div class="chips" data-linked></div>
        <div class="ld-coverage-row" data-cov-wrap ${st.statut === 'faite' ? '' : 'hidden'}>
          <span>Notions marquées :</span>
          <div class="seg-control" role="group" aria-label="Impact sur les notions" data-cov-seg>
            <button type="button" data-cov="vu" aria-pressed="${st.coverageAction !== 'reinvesti'}">Vues</button>
            <button type="button" data-cov="reinvesti" aria-pressed="${st.coverageAction === 'reinvesti'}">Réinvesties</button>
          </div>
        </div>
        <div class="ld-coverage-row" data-niveaux-wrap>
          <span>Niveaux :</span>
          <div class="chips" data-niveaux></div>
        </div>
      </div>
    </div>

    <div class="ld-grid">
      <div class="ld-col">
        <div class="ld-card is-grow">
          <div class="ld-card-title">${icon('note', 'ico ico-sm')}Déroulement et notes</div>
          <label class="field">Déroulement et consignes <small class="hint">(aperçu grille et suppléance)</small>
            <textarea name="notes" rows="5" placeholder="Ex. : Modelage 10 min, pratique guidée en dyades, retour en grand groupe…">${esc(l.notes)}</textarea>
          </label>
          <div class="ld-private">
            <div class="ld-private-head">
              <label for="ldPrivateNotes">Notes privées</label>
              <span class="ld-private-badge">${icon('eyeOff', 'ico ico-xs')}Jamais imprimées</span>
            </div>
            <textarea id="ldPrivateNotes" name="privateNotes" rows="3" placeholder="Aide-mémoire personnel (invisible sur la grille et la feuille de suppléance)…">${esc(l.privateNotes)}</textarea>
          </div>
        </div>
        <div class="ld-card">
          <div class="ld-card-title">${icon('tag', 'ico ico-sm')}Tags</div>
          <div class="chips">
            ${doc.tagDefs.map((t) => `<label class="chip-check" style="--c:${esc(t.couleur)}">
              <input type="checkbox" name="tag" value="${esc(t.id)}" ${l.tagIds.includes(t.id) ? 'checked' : ''}>
              <span class="chip-dot"></span>
              <span>${esc(t.label || 'Tag')}</span>
            </label>`).join('')}
          </div>
        </div>
      </div>

      <div class="ld-col">
        <div class="ld-card">
          <div class="ld-card-title">${icon('package', 'ico ico-sm')}Matériel et ressources</div>
          <label class="field">Matériel à préparer <small class="hint">(1 par ligne)</small>
            <textarea name="materiel" rows="2" placeholder="Albums jeunesse, fiches, blocs base 10…">${esc(l.materiel.join('\n'))}</textarea>
          </label>
          <label class="field">Liens utiles <small class="hint">(1 URL par ligne)</small>
            <textarea name="liens" rows="2" placeholder="https://…">${esc(l.liens.join('\n'))}</textarea>
          </label>
          <div class="ld-links" data-links></div>
        </div>

        <div class="ld-card is-grow">
          <div class="ld-card-title">${icon('settings', 'ico ico-sm')}Options de la séance</div>
          <div class="switch-list">
            ${switchRow({ name: 'includeSubstitution', label: 'Feuille de suppléance', hint: 'Inclure cette séance à l’impression', checked: l.includeSubstitution, ico: 'print' })}
            ${switchRow({ name: 'span2', label: 'Bloc double (2 périodes)', hint: canDouble ? 'Occupe aussi la période suivante' : 'Indisponible avant une pause ou en fin de journée', checked: st.span === 2, ico: 'span', disabled: !canDouble && st.span !== 2 })}
            ${switchRow({ name: 'locked', label: 'Verrouiller la séance', hint: 'Reste en place lors d’un décalage', checked: l.locked, ico: 'lock' })}
            ${routine
              ? `${switchRow({ name: 'applySeries', label: 'Appliquer à la série', hint: 'Met à jour les prochaines séances planifiées', ico: 'repeat' })}
                 ${switchRow({ name: 'stopRoutine', label: 'Arrêter la routine ici', hint: 'Supprime les occurrences futures', ico: 'close' })}`
              : switchRow({ name: 'makeRoutine', label: 'Répéter chaque semaine', hint: 'Crée une routine sur les semaines libres', ico: 'repeat' })}
          </div>
        </div>
      </div>
    </div>

    <details class="ld-pda" ${hasPdaSelection ? 'open' : ''}>
      <summary>
        <span class="ld-pda-summary-left">
          ${icon('book', 'ico ico-sm')}
          <span>Compétences et notions du programme (PDA)</span>
          <span class="ld-pda-count" data-pda-count></span>
        </span>
        <span class="ld-pda-chev">${icon('chevronDown', 'ico ico-sm')}</span>
      </summary>
      <div class="ld-pda-pinned" data-pda-pinned></div>
      <div class="ld-pda-body">
        <div class="ld-pda-bar">
          <div class="ld-pda-tabs" data-pda-tabs role="tablist" aria-label="Matières du PDA"></div>
          <div class="ld-pda-filter">
            ${icon('search', 'ico')}
            <input type="search" name="pdaFilter" data-no-enter placeholder="Filtrer les notions…" aria-label="Filtrer les notions du PDA" autocomplete="off">
          </div>
        </div>
        <div class="pda-comp-list" data-pda></div>
        <div class="pda-legend-foot">
          <div class="legend">
            <span><strong>Repères MEQ :</strong></span>
            ${Object.values(cat.legend).map((g) => `<span class="legend-item"><span style="color:${esc(g.couleur)};font-weight:700">${esc(g.symbole)}</span> ${esc(g.label)}</span>`).join('')}
          </div>
          <span>Cochez une compétence pour le suivi d'évaluation ou ses notions précises.</span>
        </div>
      </div>
    </details>
  `;

  const syncAccent = (dlg) => {
    const entry = entryOf(cat, doc, st.catalogId);
    const col = entry?.couleur || '#1d4ed8';
    dlg.style.setProperty('--dlg-c', col);
    const badge = $('[data-head-badge]', dlg);
    if (badge) badge.innerHTML = subjectIcon(st.catalogId, 'ico ico-lg');
    const timePill = $('[data-head-time]', dlg);
    if (timePill) {
      timePill.innerHTML = `${icon('calendar', 'ico ico-xs')}${esc(formatDate(l.date, { weekday: 'short', day: 'numeric', month: 'short' }))} · ${esc(periodLabel(doc, { ...l, span: st.span }))}`;
    }
  };

  const syncInlineExtras = (form) => {
    const extras = $('[data-inline-extras]', form);
    const hasLinked = st.linked.length > 0;
    const covVisible = st.statut === 'faite';
    const nivVisible = !$('[data-niveaux-wrap]', form).hidden;
    if (extras) extras.hidden = !hasLinked && !covVisible && !nivVisible;
  };

  const renderLinked = (form) => {
    const host = $('[data-linked]', form);
    host.hidden = !st.linked.length;
    host.innerHTML = st.linked.map((id) => {
      const e = entryOf(cat, doc, id);
      return `<button type="button" class="chip" aria-pressed="true" style="--c:${esc(e.couleur)}" data-unlink="${esc(id)}" aria-label="Retirer ${esc(e.nom)}">
        <span class="chip-dot"></span><span>${esc(e.nom)}</span>${icon('close', 'ico ico-xs')}
      </button>`;
    }).join('');
    syncInlineExtras(form);
  };

  const renderNiveaux = (form) => {
    const group = doc.groups.find((g) => g.id === st.groupId);
    const options = group && group.niveauIds.length ? group.niveauIds : allowedNiveaux;
    const wrap = $('[data-niveaux-wrap]', form);
    if (wrap) wrap.hidden = options.length <= 1;
    $('[data-niveaux]', form).innerHTML = options.map((nv) => `<button type="button" class="chip" aria-pressed="${st.niveauIds.includes(nv)}" data-niveau="${esc(nv)}">${esc(shortNiveau(nv))}</button>`).join('');
    syncInlineExtras(form);
  };

  const renderPda = (form) => {
    const niv = activeNiveaux();
    const coverage = notionStatuses(doc, { groupId: st.groupId, niveauId: niv.length === 1 ? niv[0] : '' });
    const subjects = [st.catalogId, ...st.linked].filter((id) => cat.subjectById.has(id));
    if (!subjects.includes(st.pdaSubjectTab)) st.pdaSubjectTab = subjects[0] || '';
    const qTerms = normalizeText(st.pdaQuery).split(/\s+/).filter(Boolean);
    const matchesQ = (txt) => !qTerms.length || qTerms.every((w) => normalizeText(txt).includes(w));

    const totalSel = st.notions.size + st.comps.size;
    const countEl = $('[data-pda-count]', form);
    if (countEl) {
      countEl.classList.toggle('is-empty', totalSel === 0);
      const parts = [];
      if (st.comps.size) parts.push(`${st.comps.size} compétence${st.comps.size > 1 ? 's' : ''}`);
      if (st.notions.size) parts.push(`${st.notions.size} notion${st.notions.size > 1 ? 's' : ''}`);
      countEl.textContent = parts.length ? parts.join(' · ') : 'Optionnel';
    }

    const pinned = [...st.comps, ...st.notions].map((id) => {
      const n = cat.notionById.get(id);
      const c = !n ? cat.competenceById.get(id) : null;
      const mat = entryOf(cat, doc, (n || c)?.matiereId || '');
      const kind = n ? 'notion' : 'comp';
      return `<button type="button" class="chip" aria-pressed="true" style="--c:${esc(mat?.couleur || '#1d4ed8')}" data-${kind}="${esc(id)}" title="Cliquer pour retirer">
        <span class="chip-dot"></span><span>${c ? 'Comp. : ' : ''}${esc(n?.titre || c?.nom || id)}</span>${icon('close', 'ico ico-xs')}
      </button>`;
    });
    $('[data-pda-pinned]', form).innerHTML = pinned.join('');

    const tabsEl = $('[data-pda-tabs]', form);
    if (subjects.length > 1) {
      tabsEl.hidden = false;
      tabsEl.innerHTML = subjects.map((sid) => {
        const s = cat.subjectById.get(sid);
        const e = entryOf(cat, doc, sid);
        const selCount = [...st.notions].filter((id) => cat.notionById.get(id)?.matiereId === sid).length
          + [...st.comps].filter((id) => cat.competenceById.get(id)?.matiereId === sid).length;
        return `<button type="button" role="tab" class="ld-pda-tab" data-pda-tab="${esc(sid)}" aria-selected="${sid === st.pdaSubjectTab}" style="--c:${esc(e.couleur)}">
          <span class="chip-dot" style="--c:${esc(e.couleur)}"></span><span>${esc(s.nom)}</span>${selCount ? `<span>(${selCount})</span>` : ''}
        </button>`;
      }).join('');
    } else if (subjects.length === 1) {
      const e = entryOf(cat, doc, subjects[0]);
      tabsEl.hidden = false;
      tabsEl.innerHTML = `<span class="ld-pda-tab" aria-selected="true" style="--c:${esc(e.couleur)};cursor:default"><span class="chip-dot" style="--c:${esc(e.couleur)}"></span>${esc(e.nom)}</span>`;
    } else {
      tabsEl.hidden = true;
      tabsEl.innerHTML = '';
    }

    const activeSubjectIds = qTerms.length ? subjects : (st.pdaSubjectTab ? [st.pdaSubjectTab] : []);
    const compCards = activeSubjectIds.flatMap((sid) => {
      const e = entryOf(cat, doc, sid);
      return competencesFor(cat, sid, niv).map((c) => {
        const compMatch = matchesQ(c.nom);
        const filteredNotions = compMatch ? c.notions : c.notions.filter((n) => matchesQ(n.titre));
        if (qTerms.length && !compMatch && !filteredNotions.length) return '';
        const selectedInComp = c.notions.filter((n) => st.notions.has(n.id)).length;
        const rowHtml = (n) => {
          const badges = progressionBadges(cat, n, niv).map((b) => `<span class="pda-prog-tag" style="color:${esc(b.couleur)}" title="${esc(`${shortNiveau(b.niveau)} : ${b.label}`)}">${niv.length > 1 ? esc(shortNiveau(b.niveau)) : ''}${esc(b.symbole)}</span>`).join('');
          const cov = statusOf(coverage, n.id);
          return `<button type="button" class="pda-notion-row" aria-pressed="${st.notions.has(n.id)}" data-notion="${esc(n.id)}">
            ${CHECK_BOX}
            <span class="pda-notion-copy">
              <span class="pda-notion-title">${esc(n.titre)}</span>
              <span class="pda-notion-meta">
                ${badges}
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
            const all = g.notions.every((n) => st.notions.has(n.id));
            return `<div class="pda-cat">
              <button type="button" class="pda-cat-head" aria-pressed="${all}" data-notion-cat="${esc(g.notions.map((n) => n.id).join(' '))}" title="${all ? 'Retirer' : 'Cocher'} toutes les notions de cette catégorie">
                ${CHECK_BOX}<span>${esc(g.categorie || 'Autres notions')}</span><small class="num">${g.notions.filter((n) => st.notions.has(n.id)).length} / ${g.notions.length}</small>
              </button>
              ${gridHtml(g.notions)}
            </div>`;
          }).join('')
          : gridHtml(filteredNotions);
        return `<section class="pda-comp-card" style="--c:${esc(e.couleur)}">
          <div class="pda-comp-head">
            <button type="button" class="pda-comp-toggle" aria-pressed="${st.comps.has(c.id)}" data-comp="${esc(c.id)}">
              ${CHECK_BOX}
              <span>${esc(c.nom)}</span>
            </button>
            <span class="pda-comp-meta ${selectedInComp ? 'has-sel' : ''}">${selectedInComp} / ${c.notions.length}</span>
          </div>
          ${filteredNotions.length
            ? bodyHtml
            : '<p class="hint" style="padding:.5rem .75rem;margin:0">Aucune notion à ce niveau.</p>'}
        </section>`;
      });
    }).filter(Boolean).join('');

    $('[data-pda]', form).innerHTML = compCards || (qTerms.length
      ? '<p class="hint" style="margin:0">Aucune notion ne correspond au filtre.</p>'
      : '<p class="hint" style="margin:0">Choisissez une matière scolaire pour afficher ses compétences et notions du PDA.</p>');
  };

  const renderLinks = (form) => {
    const items = lines(form.liens.value).map((u) => safeUrl(u)).filter(Boolean);
    const host = $('[data-links]', form);
    host.hidden = !items.length;
    host.innerHTML = items.map((u) => `<a class="ld-link-pill" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${icon('externalLink', 'ico ico-xs')}${esc(u.replace(/^https?:\/\//, '').slice(0, 36))}</a>`).join('');
  };

  const result = await formDialog({
    title: isNew ? 'Nouvelle séance' : 'Modifier la séance',
    headerHtml,
    footHint: 'Ctrl+Entrée pour enregistrer',
    body,
    wide: true,
    className: 'lesson-dialog',
    actions: [
      ...(isNew ? [] : [{ label: 'Supprimer', value: 'delete', danger: true, ghost: true, left: true, icon: icon('trash', 'ico ico-sm') }]),
      { label: 'Annuler', value: 'cancel' },
      { label: isNew ? 'Ajouter la séance' : 'Enregistrer', value: 'save', primary: true, icon: icon('check', 'ico ico-sm') },
    ],
    onMount(form, dlg) {
      if (initEntry?.couleur) dlg.style.setProperty('--dlg-c', initEntry.couleur);
      syncAccent(dlg);
      renderLinked(form);
      renderNiveaux(form);
      renderPda(form);
      renderLinks(form);

      form.catalogId.addEventListener('change', () => {
        st.catalogId = form.catalogId.value;
        st.pdaSubjectTab = st.catalogId;
        syncAccent(dlg);
        renderPda(form);
      });
      form.addLinked.addEventListener('change', () => {
        const v = form.addLinked.value;
        if (v && v !== st.catalogId && !st.linked.includes(v)) {
          st.linked.push(v);
          if (cat.subjectById.has(v)) st.pdaSubjectTab = v;
        }
        form.addLinked.value = '';
        renderLinked(form);
        renderPda(form);
      });
      if (form.groupId) {
        form.groupId.addEventListener('change', () => {
          st.groupId = form.groupId.value;
          st.niveauIds = [];
          renderNiveaux(form);
          renderPda(form);
        });
      }
      form.liens.addEventListener('input', () => renderLinks(form));
      form.pdaFilter.addEventListener('input', () => {
        st.pdaQuery = form.pdaFilter.value;
        renderPda(form);
      });
      form.span2.addEventListener('change', () => {
        st.span = form.span2.checked ? 2 : 1;
        syncAccent(dlg);
      });

      form.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.statut) {
          st.statut = b.dataset.statut;
          $$('[data-statut]', form).forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.statut === st.statut)));
          $('[data-cov-wrap]', form).hidden = st.statut !== 'faite';
          syncInlineExtras(form);
        } else if (b.dataset.cov) {
          st.coverageAction = b.dataset.cov;
          $$('[data-cov]', form).forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.cov === st.coverageAction)));
        } else if (b.dataset.pdaTab) {
          st.pdaSubjectTab = b.dataset.pdaTab;
          renderPda(form);
        } else if (b.dataset.unlink) {
          st.linked = st.linked.filter((x) => x !== b.dataset.unlink);
          renderLinked(form);
          renderPda(form);
        } else if (b.dataset.niveau) {
          const nv = b.dataset.niveau;
          st.niveauIds = st.niveauIds.includes(nv) ? st.niveauIds.filter((x) => x !== nv) : [...st.niveauIds, nv];
          renderNiveaux(form);
          renderPda(form);
        } else if (b.dataset.notionCat) {
          const ids = b.dataset.notionCat.split(' ').filter(Boolean);
          const all = ids.every((id) => st.notions.has(id));
          ids.forEach((id) => (all ? st.notions.delete(id) : st.notions.add(id)));
          renderPda(form);
        } else if (b.dataset.notion) {
          toggle(st.notions, b.dataset.notion);
          renderPda(form);
        } else if (b.dataset.comp) {
          toggle(st.comps, b.dataset.comp);
          renderPda(form);
        }
      });
    },
    async onSubmit(action, form) {
      if (action === 'delete') {
        return (await confirmDialog('Supprimer cette séance ?', { ok: 'Supprimer', danger: true })) ? true : false;
      }
      const next = {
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
        tagIds: $$('input[name=tag]:checked', form).map((i) => i.value),
        includeSubstitution: form.includeSubstitution.checked,
        span: form.span2.checked ? 2 : 1,
        locked: form.locked.checked,
      };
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
      if (opts.makeRoutine && r.created != null) ctx.toast(`Routine créée : ${r.created} séance(s) ajoutée(s)${r.skipped ? `, ${r.skipped} case(s) occupée(s) ignorée(s)` : ''}.`);
      return true;
    },
  });
  if (result?.action === 'delete') {
    ctx.run((d) => { d.lessons = d.lessons.filter((x) => x.id !== l.id); }, { undoLabel: 'suppression de séance', success: 'Séance supprimée.', undoToast: true });
  }
}

function toggle(set, v) {
  if (set.has(v)) set.delete(v); else set.add(v);
}
