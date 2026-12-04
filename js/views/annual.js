import { esc, uid } from '../util.js';
import { trackedSubjects, competencesFor, progressionBadges, shortNiveau, niveauName, entryOf, groupByCategory, STATUT_LABELS } from '../catalog.js';
import { formatDate, termWeekInfo, termOf, todayISO } from '../calendar.js';
import { notionStatuses, statusOf, evaluations, termSummary, scopeNotions, targetNotionSet, targetEvalSet, targetsFor, lessonsForNotion } from '../coverage.js';
import { formDialog } from '../ui/dom.js';
import { openLessonDialog } from '../ui/lesson-dialog.js';
import { lessonTitle } from '../ui/render.js';
import { printHtml } from '../print.js';
import { icon } from '../ui/icons.js';

const ORDER = ['reinvesti', 'vu', 'planifie', 'a_voir'];

const catKey = (competenceId, categorie) => `${competenceId}::${categorie}`;

/** Session-only set of collapsed competence ids and category keys in the annual table. */
function collapsedSet(ctx) {
  if (!(ctx.ui.annualCollapsed instanceof Set)) ctx.ui.annualCollapsed = new Set();
  return ctx.ui.annualCollapsed;
}

function bar(counts) {
  const total = ORDER.reduce((s, k) => s + counts[k], 0) || 1;
  return `<div class="cov-bar" role="img" aria-label="${ORDER.map((k) => `${STATUT_LABELS[k]} ${counts[k]}`).join(', ')}">${ORDER.map((k) => `<span class="cov-${k}" style="width:${(counts[k] / total) * 100}%"></span>`).join('')}</div>
    <div class="cov-legend">${ORDER.map((k) => `<span><i class="cov-dot cov-${k}"></i> ${STATUT_LABELS[k]} ${counts[k]}</span>`).join('')}</div>`;
}

function computeAnnualData(ctx, subjectId = '') {
  const doc = ctx.doc();
  const { cat } = ctx;
  const nv = ctx.ui.niveauId;
  const scope = { groupId: ctx.ui.groupId, niveauId: nv };
  const subjects = trackedSubjects(cat, doc, subjectId);
  const perTerm = doc.year.terms.map((t) => notionStatuses(doc, { ...scope, from: t.debut, to: t.fin, termId: t.id }));
  const evalTerm = doc.year.terms.map((t) => evaluations(doc, cat, { ...scope, from: t.debut, to: t.fin, termId: t.id }));
  const year = notionStatuses(doc, scope);
  const targetSets = doc.year.terms.map((t) => targetNotionSet(doc, { ...scope, termId: t.id }));
  const evalTargetSets = doc.year.terms.map((t) => targetEvalSet(doc, { ...scope, termId: t.id }));
  const allTargets = new Set(targetSets.flatMap((s) => [...s]));
  return { subjects, scope, perTerm, evalTerm, year, targetSets, evalTargetSets, allTargets };
}

export function termCardsHtml(ctx, { print = false, data = null } = {}) {
  const doc = ctx.doc();
  const d = data || computeAnnualData(ctx);
  const activeTermId = termOf(doc, todayISO())?.id || '';
  return doc.year.terms.map((t, i) => {
    const s = termSummary(doc, ctx.cat, d.subjects, t, {
      groupId: ctx.ui.groupId,
      niveauId: ctx.ui.niveauId,
      statuses: d.perTerm[i],
      evalMap: d.evalTerm[i],
    });
    const info = t.debut ? termWeekInfo(doc, t.debut) : null;
    const isCurrent = t.id === activeTermId;
    const evalDoneLabel = `${s.evalDone} faite${s.evalDone > 1 ? 's' : ''}`;
    const evalPlannedLabel = `${s.evalPlanned} prévue${s.evalPlanned > 1 ? 's' : ''}`;
    return `<article class="term-card ${isCurrent ? 'is-current' : ''}">
      <header>
        <h3>Étape ${i + 1}${isCurrent && !print ? '<span class="term-current-pill">En cours</span>' : ''}</h3>
        <span class="hint num" style="margin:0">${esc(formatDate(t.debut, { day: 'numeric', month: 'short' }))} → ${esc(formatDate(t.fin, { day: 'numeric', month: 'short' }))}${info ? ` · ${info.total} sem.` : ''}</span>
      </header>
      <span class="term-basis">${s.basedOnTargets ? `Progression sur ${s.targetCount} objectif${s.targetCount > 1 ? 's' : ''} d’étape` : 'Toutes les notions du niveau'}</span>
      ${bar(s.notions)}
      <dl class="stats">
        <div><dt>Séances faites</dt><dd>${s.lessons.faite} / ${s.lessons.faite + s.lessons.planifiee}</dd></div>
        <div><dt>Évaluations</dt><dd>${evalDoneLabel} · ${evalPlannedLabel}</dd></div>
        <div><dt>Annulées</dt><dd>${s.lessons.annulee}</dd></div>
      </dl>
      ${s.missingEvalTargets ? `<div class="term-warn">${icon('alert', 'ico ico-xs')}${s.missingEvalTargets} compétence${s.missingEvalTargets > 1 ? 's' : ''} au bulletin sans évaluation</div>` : ''}
      ${print ? '' : `<button type="button" class="btn btn-ghost btn-sm" data-bilan="${i}">${icon('chart', 'ico ico-sm')}Mini-bilan d’étape</button>`}
    </article>`;
  }).join('');
}

export function annualTablesHtml(ctx, { print = false, subjectId = '', filter = 'all', data = null } = {}) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const nv = ctx.ui.niveauId;
  const d = data || computeAnnualData(ctx, subjectId);
  const subjects = d.subjects.filter((s) => !subjectId || s.id === subjectId);

  const statusCell = (map, id, term) => {
    const st = statusOf(map, id);
    const pressed = term != null && d.targetSets[term].has(id);
    if (print) return `<span class="status st-${st}">${pressed ? '◉ ' : ''}${STATUT_LABELS[st]}</span>`;
    return `<button type="button" class="status st-${st}" data-target-notion="${esc(id)}" data-term="${term}" aria-pressed="${!!pressed}" title="${pressed ? 'Objectif de cette étape — cliquer pour retirer' : 'Cliquer pour cibler comme objectif de cette étape'}">
      ${icon(pressed ? 'target' : 'targetOutline', 'ico ico-xs target-ico')}<span>${STATUT_LABELS[st]}</span>
    </button>`;
  };

  const passNotion = (n) => {
    if (filter === 'a_voir') return statusOf(d.year, n.id) === 'a_voir';
    if (filter === 'essentiel') return Boolean(n.essentiel) && statusOf(d.year, n.id) === 'a_voir';
    if (filter === 'objectifs') return d.allTargets.has(n.id);
    return true;
  };

  const colgroup = `<colgroup>
    <col>
    <col style="width:72px">
    ${doc.year.terms.map(() => '<col style="width:136px">').join('')}
    <col style="width:108px">
  </colgroup>`;
  const colCount = doc.year.terms.length + 3;
  const collapsed = print ? new Set() : collapsedSet(ctx);

  const notionRow = (n) => {
    const badges = progressionBadges(cat, n, nv ? [nv] : []).map((b) => `<span class="prog-${esc(b.key)}" title="${esc(b.label)}">${esc(b.symbole)}</span>`).join('');
    const yearSt = statusOf(d.year, n.id);
    return `<tr data-notion-row="${esc(n.id)}">
      <td>${print ? esc(n.titre) : `<button type="button" class="notion-link" data-notion-lessons="${esc(n.id)}" title="Détails et séances liées à cette notion">${esc(n.titre)}</button>`}${n.essentiel ? '<span class="essential" title="Apprentissage essentiel" aria-label="Apprentissage essentiel"></span>' : ''}</td>
      <td class="prog-cell">${print ? badges : `<button type="button" class="cell-link" data-notion-lessons="${esc(n.id)}" title="Repères de progression par niveau">${badges || '—'}</button>`}</td>
      ${d.perTerm.map((m, i) => `<td>${statusCell(m, n.id, i)}</td>`).join('')}
      <td>${print
        ? `<span class="status is-readonly st-${yearSt}">${STATUT_LABELS[yearSt]}</span>`
        : `<button type="button" class="status is-readonly st-${yearSt}" data-notion-lessons="${esc(n.id)}" title="Voir les séances qui couvrent cette notion">${STATUT_LABELS[yearSt]}</button>`}</td>
    </tr>`;
  };

  const notionRows = (c) => {
    const groups = groupByCategory(c.notions);
    const showCats = groups.length > 1;
    return groups.map((g) => {
      const key = catKey(c.id, g.categorie);
      const closed = collapsed.has(key);
      const head = showCats && g.categorie
        ? `<tr class="cat-row"><th scope="rowgroup" colspan="${colCount}">${print
          ? esc(g.categorie)
          : `<button type="button" class="cat-toggle" data-toggle-collapse="${esc(key)}" aria-expanded="${!closed}">${icon('chevronDown', 'ico ico-xs cat-chev')}<span>${esc(g.categorie)}</span><small class="num">${g.notions.length}</small></button>`}</th></tr>`
        : '';
      return head + (closed ? '' : g.notions.map(notionRow).join(''));
    }).join('');
  };

  return subjects.map((s) => {
    const comps = competencesFor(cat, s.id, nv ? [nv] : [])
      .map((c) => ({ ...c, notions: c.notions.filter(passNotion) }))
      .filter((c) => c.notions.length || filter === 'all');
    if (!comps.length) return '';
    return `<section class="annual-subject" style="--c:${esc(entryOf(cat, doc, s.id).couleur)}">
      <h3>${esc(s.nom)}</h3>
      <div class="${print ? '' : 'annual-table-wrap'}"><table class="annual-table">
        ${colgroup}
        <thead><tr><th>Compétence / notion</th><th title="Repère de progression officiel">Repère</th>${doc.year.terms.map((_, i) => `<th>Étape ${i + 1}</th>`).join('')}<th>Année</th></tr></thead>
        <tbody>${comps.map((c) => {
          const compClosed = collapsed.has(c.id);
          return `
          <tr class="comp-row"><th scope="row" colspan="2">${print
            ? esc(c.nom)
            : `<button type="button" class="comp-toggle" data-toggle-collapse="${esc(c.id)}" aria-expanded="${!compClosed}" title="${compClosed ? 'Afficher' : 'Masquer'} les notions de cette compétence">${icon('chevronDown', 'ico ico-xs cat-chev')}<span>${esc(c.nom)}</span><small class="num">${c.notions.length}</small></button>`}</th>
            ${d.evalTerm.map((m, i) => {
              const e = m.get(c.id) || { done: 0, planned: 0 };
              const prevue = d.evalTargetSets[i].has(c.id);
              const missing = prevue && e.done + e.planned === 0;
              if (print) return `<td>${prevue ? '★ bulletin · ' : ''}${e.done} faite${e.done > 1 ? 's' : ''}${e.planned ? ` · ${e.planned} prévue${e.planned > 1 ? 's' : ''}` : ''}</td>`;
              return `<td>
                <button type="button" class="eval-toggle" data-target-comp="${esc(c.id)}" data-term="${i}" aria-pressed="${!!prevue}" title="${prevue ? 'Compétence évaluée au bulletin à cette étape' : 'Marquer cette compétence au bulletin pour cette étape'}">${icon(prevue ? 'starFilled' : 'star', 'ico ico-xs')}Éval.</button>
                ${missing
                  ? `<span class="eval-warn" title="Compétence au bulletin sans évaluation planifiée">${icon('alert', 'ico ico-xs')}0 éval.</span>`
                  : `<small>${e.done} faite${e.done > 1 ? 's' : ''}${e.planned ? ` · ${e.planned} prévue${e.planned > 1 ? 's' : ''}` : ''}</small>`}
              </td>`;
            }).join('')}
            <td>${d.evalTerm.reduce((sum, m) => sum + (m.get(c.id)?.done || 0), 0)} éval.</td></tr>
          ${compClosed ? '' : notionRows(c)}`;
        }).join('')}
        </tbody></table></div></section>`;
  }).filter(Boolean).join('') || '<div class="notice">Aucune notion ne correspond à ce filtre.</div>';
}

function findTarget(doc, termId, groupId, niveauId) {
  return doc.annualTargets.find((t) => t.termId === termId && t.groupId === (groupId || '') && t.niveauId === (niveauId || '')) || null;
}

function toggleTarget(ctx, termIndex, key, id) {
  ctx.run((d) => {
    const term = d.year.terms[termIndex];
    const scope = { termId: term.id, groupId: ctx.ui.groupId || '', niveauId: ctx.ui.niveauId || '' };
    const existing = targetsFor(d, scope).filter((t) => t[key].includes(id));
    if (existing.length) {
      for (const t of existing) t[key] = t[key].filter((x) => x !== id);
      return;
    }
    let t = findTarget(d, term.id, ctx.ui.groupId, ctx.ui.niveauId);
    if (!t) {
      t = { id: uid('obj'), termId: term.id, groupId: ctx.ui.groupId || '', niveauId: ctx.ui.niveauId || '', notionIds: [], evalCompetenceIds: [] };
      d.annualTargets.push(t);
    }
    t[key] = [...t[key], id];
  }, { undoLabel: 'objectif annuel' });
}

async function openNotionLessonsDialog(ctx, notionId) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const notion = cat.notionById.get(notionId);
  if (!notion) return;
  const list = lessonsForNotion(doc, notionId, { groupId: ctx.ui.groupId, niveauId: ctx.ui.niveauId });
  let chosen = null;
  const subject = entryOf(cat, doc, notion.matiereId);
  const competence = cat.competenceById.get(notion.competenceId);
  const reperes = progressionBadges(cat, notion, notion.niveaux);
  const infoHtml = `<dl class="notion-facts" style="--c:${esc(subject?.couleur || '#64748b')}">
      <div><dt>Matière</dt><dd>${esc(subject?.nom || '')}</dd></div>
      <div><dt>Compétence</dt><dd>${esc(competence?.nom || '')}</dd></div>
      ${notion.categorie ? `<div><dt>Catégorie</dt><dd>${esc(notion.categorie)}</dd></div>` : ''}
      ${notion.essentiel ? '<div><dt>Statut</dt><dd><span class="essential" style="margin:0 .3rem 0 0"></span>Apprentissage essentiel</dd></div>' : ''}
    </dl>
    ${reperes.length ? `<div class="notion-reperes" aria-label="Repères de progression MEQ">${reperes.map((b) => `<span class="notion-repere${b.niveau === ctx.ui.niveauId ? ' is-active' : ''}" title="${esc(b.label)}"><strong>${esc(shortNiveau(b.niveau))}</strong><span class="prog-${esc(b.key)}">${esc(b.symbole)}</span><small>${esc(b.label)}</small></span>`).join('')}</div>` : ''}`;

  await formDialog({
    title: notion.titre,
    body: `${infoHtml}${list.length
      ? `<p class="hint" style="margin:0">${list.length} séance${list.length > 1 ? 's' : ''} liée${list.length > 1 ? 's' : ''} à cette notion (séances annulées et journées non scolaires exclues).</p>
         <ul class="edit-list" style="max-height:46vh;overflow:auto">
           ${list.map((l) => {
             const e = entryOf(cat, doc, l.catalogId);
             const st = l.statut === 'faite' ? l.coverageAction : 'planifie';
             return `<li style="padding:.35rem .55rem;border:1px solid var(--line);border-left:3.5px solid ${esc(e?.couleur || '#64748b')};border-radius:var(--radius-sm);background:var(--surface-2)">
               <span style="min-width:98px;font-size:.78rem;color:var(--muted)" class="num">${esc(formatDate(l.date, { weekday: 'short', day: 'numeric', month: 'short' }))}</span>
               <strong style="flex:1 1 180px;font-size:.86rem">${esc(lessonTitle(cat, doc, l))}</strong>
               <span class="status is-readonly st-${st}">${STATUT_LABELS[st]}</span>
               <button type="button" class="btn btn-sm btn-ghost" data-jump="${esc(l.id)}">Ouvrir</button>
             </li>`;
           }).join('')}
         </ul>`
      : '<p class="notice" style="margin:0">Aucune séance planifiée ou faite n’est encore associée à cette notion.</p>'}`,
    actions: [{ label: 'Fermer', value: 'ok', primary: true }],
    onMount(form, dlg) {
      form.addEventListener('click', (e) => {
        const b = e.target.closest('[data-jump]');
        if (!b) return;
        chosen = list.find((l) => l.id === b.dataset.jump) || null;
        dlg.close('jump');
      });
    },
  });

  if (chosen) {
    ctx.setUI({ view: 'week', date: chosen.date });
    openLessonDialog(ctx, chosen.id);
  }
}

export function renderAnnual(ctx, el) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const sel = ctx.ui.annualSubject || '';
  const filter = ctx.ui.annualFilter || 'all';
  const nv = ctx.ui.niveauId;
  const niveaux = ctx.niveaux();
  const data = computeAnnualData(ctx, sel);
  const hl = cat.notionById.get(ctx.ui.highlightNotionId);
  if (hl) {
    const set = collapsedSet(ctx);
    set.delete(hl.competenceId);
    set.delete(catKey(hl.competenceId, hl.categorie || ''));
  }

  const groupHtml = doc.groups.length > 1
    ? `<label class="inline-field">Groupe <select data-ctx-group><option value="">Tous les groupes</option>${doc.groups.map((g) => `<option value="${esc(g.id)}" ${g.id === ctx.ui.groupId ? 'selected' : ''}>${esc(g.nom || 'Groupe sans nom')}</option>`).join('')}</select></label>`
    : '';
  const niveauHtml = niveaux.length > 1
    ? `<label class="inline-field">Niveau <select data-ctx-niveau>${niveaux.map((id) => `<option value="${esc(id)}" ${id === nv ? 'selected' : ''}>${esc(niveauName(cat, id))}</option>`).join('')}</select></label>`
    : (nv ? `<span class="term-badge">${esc(niveauName(cat, nv))}</span>` : '');

  el.innerHTML = `<div class="view-toolbar">
      <div class="view-nav-cluster">
        <h2 class="view-title">Année ${esc(doc.year.libelle)}</h2>
        ${groupHtml}
        ${niveauHtml}
      </div>
      <div class="toolbar-actions">
        <div class="seg-control" role="group" aria-label="Filtrer les notions">
          <button type="button" data-filter="all" aria-pressed="${filter === 'all'}">Toutes</button>
          <button type="button" data-filter="essentiel" aria-pressed="${filter === 'essentiel'}">Essentielles à voir</button>
          <button type="button" data-filter="objectifs" aria-pressed="${filter === 'objectifs'}">Objectifs</button>
          <button type="button" data-filter="a_voir" aria-pressed="${filter === 'a_voir'}">À voir</button>
        </div>
        <label class="inline-field">Matière <select data-subject><option value="">Toutes</option>${data.subjects.map((s) => `<option value="${esc(s.id)}" ${s.id === sel ? 'selected' : ''}>${esc(s.nom)}</option>`).join('')}</select></label>
        <button type="button" class="btn btn-ghost btn-sm" data-act="print">${icon('print', 'ico ico-sm')}Imprimer</button>
      </div>
    </div>
    <div class="term-cards">${termCardsHtml(ctx, { data })}</div>
    <div class="annual-legend">
      <span><strong>Couverture réelle :</strong></span>
      <span class="status is-readonly st-a_voir">À voir</span>
      <span class="status is-readonly st-planifie">Planifié</span>
      <span class="status is-readonly st-vu">Vu</span>
      <span class="status is-readonly st-reinvesti">Réinvesti</span>
      <span class="legend-item">${icon('target', 'ico ico-xs')} Cliquer une case cible un objectif d’étape (sans changer le statut réel)</span>
      <span><strong>Repères MEQ :</strong> ${Object.entries(cat.legend).map(([k, g]) => `<span class="prog-${esc(k)}">${esc(g.symbole)}</span> ${esc(g.label)}`).join(' · ')}</span>
      <span class="legend-item"><span class="essential" style="margin:0"></span> Apprentissage essentiel</span>
    </div>
    ${nv ? annualTablesHtml(ctx, { subjectId: sel, filter, data }) : '<div class="notice">Choisissez un niveau dans Paramètres › Profil pour afficher les notions.</div>'}`;

  el.onchange = (e) => {
    if (e.target.matches('[data-subject]')) ctx.setUI({ annualSubject: e.target.value });
    if (e.target.matches('[data-ctx-group]')) ctx.setUI({ groupId: e.target.value });
    if (e.target.matches('[data-ctx-niveau]')) ctx.setUI({ niveauId: e.target.value });
  };
  el.onclick = (e) => {
    const f = e.target.closest('[data-filter]');
    if (f) { ctx.setUI({ annualFilter: f.dataset.filter }); return; }
    const nl = e.target.closest('[data-notion-lessons]');
    if (nl) { openNotionLessonsDialog(ctx, nl.dataset.notionLessons); return; }
    const tc = e.target.closest('[data-toggle-collapse]');
    if (tc) {
      const set = collapsedSet(ctx);
      const key = tc.dataset.toggleCollapse;
      if (set.has(key)) set.delete(key); else set.add(key);
      ctx.setUI({});
      el.querySelector(`[data-toggle-collapse="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
      return;
    }
    const n = e.target.closest('[data-target-notion]');
    if (n) { toggleTarget(ctx, Number(n.dataset.term), 'notionIds', n.dataset.targetNotion); return; }
    const c = e.target.closest('[data-target-comp]');
    if (c) { toggleTarget(ctx, Number(c.dataset.term), 'evalCompetenceIds', c.dataset.targetComp); return; }
    const b = e.target.closest('[data-bilan]');
    if (b) { openTermReport(ctx, Number(b.dataset.bilan)); return; }
    if (e.target.closest('[data-act=print]')) printAnnual(ctx);
  };
}

export function printAnnual(ctx) {
  const doc = ctx.doc();
  const nv = ctx.ui.niveauId;
  const sel = ctx.ui.annualSubject || '';
  const data = computeAnnualData(ctx, sel);
  const group = doc.groups.find((g) => g.id === ctx.ui.groupId);
  printHtml('annual', `<section class="print-annual"><h1>Planification annuelle ${esc(doc.year.libelle)}</h1>
    <p class="print-date">${esc([group?.nom, nv && niveauName(ctx.cat, nv)].filter(Boolean).join(' · '))}</p>
    <div class="term-cards">${termCardsHtml(ctx, { print: true, data })}</div>
    ${nv ? annualTablesHtml(ctx, { print: true, subjectId: sel, filter: ctx.ui.annualFilter || 'all', data }) : ''}</section>`);
}

export function openTermReport(ctx, termIndex) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const term = doc.year.terms[termIndex];
  const nv = ctx.ui.niveauId;
  const scope = { groupId: ctx.ui.groupId, niveauId: nv, from: term.debut, to: term.fin, termId: term.id };
  const statuses = notionStatuses(doc, scope);
  const evals = evaluations(doc, cat, scope);
  const subjects = trackedSubjects(cat, doc);
  const summary = termSummary(doc, cat, subjects, term, { groupId: ctx.ui.groupId, niveauId: nv, statuses, evalMap: evals });
  const plainLines = [`Mini-bilan — Étape ${termIndex + 1} (${formatDate(term.debut)} → ${formatDate(term.fin)})${nv ? ` · ${niveauName(cat, nv)}` : ''}`];
  const rows = subjects.map((s) => {
    const counts = { a_voir: 0, planifie: 0, vu: 0, reinvesti: 0 };
    for (const n of scopeNotions([s], nv)) counts[statusOf(statuses, n.id)]++;
    const total = ORDER.reduce((x, k) => x + counts[k], 0);
    if (!total) return '';
    const comps = s.competences.map((c) => ({ c, e: evals.get(c.id) })).filter((x) => x.e);
    const evalTxt = comps.map(({ c, e }) => `${c.nom} : ${e.done} faite${e.done > 1 ? 's' : ''}${e.planned ? `, ${e.planned} prévue${e.planned > 1 ? 's' : ''}` : ''}`).join(' ; ');
    plainLines.push(`• ${s.nom} : ${counts.vu + counts.reinvesti}/${total} vu(s) (${counts.reinvesti} réinvesti, ${counts.planifie} planifié, ${counts.a_voir} à voir)${evalTxt ? ` — Éval. : ${evalTxt}` : ''}`);
    return `<tr><th scope="row">${esc(s.nom)}</th><td>${counts.vu + counts.reinvesti} / ${total}</td><td>${counts.reinvesti}</td><td>${counts.planifie}</td><td>${counts.a_voir}</td>
      <td>${comps.map(({ c, e }) => `${esc(c.nom)} : ${e.done} faite${e.done > 1 ? 's' : ''}${e.planned ? `, ${e.planned} prévue${e.planned > 1 ? 's' : ''}` : ''}`).join('<br>') || '—'}</td></tr>`;
  }).join('');
  formDialog({
    title: `Mini-bilan — Étape ${termIndex + 1}`,
    wide: true,
    body: `<p class="hint" style="margin:0">${esc(formatDate(term.debut))} → ${esc(formatDate(term.fin))}${nv ? ` · ${esc(niveauName(cat, nv))}` : ''}</p>
      ${bar(summary.notions)}
      <div class="table-scroll"><table class="annual-table"><thead><tr><th>Matière</th><th>Vu ou réinvesti</th><th>Réinvesti</th><th>Planifié</th><th>À voir</th><th>Évaluations</th></tr></thead><tbody>${rows || '<tr><td colspan="6">Aucune donnée.</td></tr>'}</tbody></table></div>
      <p class="hint" style="margin:0">Notions comptées au niveau ${esc(nv ? shortNiveau(nv) : 'actif')} ; séances annulées et journées non scolaires exclues.</p>`,
    actions: [
      { label: 'Copier le bilan', value: 'copy', left: true, icon: icon('copy', 'ico ico-sm') },
      { label: 'Fermer', value: 'ok', primary: true },
    ],
    async onSubmit(action) {
      if (action === 'copy') {
        try {
          await navigator.clipboard.writeText(plainLines.join('\n'));
          ctx.toast('Mini-bilan copié dans le presse-papiers.');
        } catch {
          ctx.toast('Copie impossible dans ce navigateur.', { kind: 'error' });
        }
        return false;
      }
      return true;
    },
  });
}
