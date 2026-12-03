import { esc } from '../util.js';
import { trackedSubjects, competencesFor, progressionBadges, shortNiveau, niveauName, entryOf, STATUT_LABELS } from '../catalog.js';
import { formatDate, termWeekInfo } from '../calendar.js';
import { notionStatuses, statusOf, evaluations, termSummary, scopeNotions } from '../coverage.js';
import { formDialog } from '../ui/dom.js';
import { printHtml } from '../print.js';
import { uid } from '../util.js';

const ORDER = ['reinvesti', 'vu', 'planifie', 'a_voir'];

function bar(counts) {
  const total = ORDER.reduce((s, k) => s + counts[k], 0) || 1;
  return `<div class="cov-bar" role="img" aria-label="${ORDER.map((k) => `${STATUT_LABELS[k]} ${counts[k]}`).join(', ')}">${ORDER.map((k) => `<span class="cov-${k}" style="width:${(counts[k] / total) * 100}%"></span>`).join('')}</div>
    <div class="cov-legend">${ORDER.map((k) => `<span><i class="cov-dot cov-${k}"></i>${STATUT_LABELS[k]} ${counts[k]}</span>`).join('')}</div>`;
}

export function termCardsHtml(ctx, { print = false } = {}) {
  const doc = ctx.doc();
  const subjects = trackedSubjects(ctx.cat, doc);
  return doc.year.terms.map((t, i) => {
    const s = termSummary(doc, ctx.cat, subjects, t, { groupId: ctx.ui.groupId, niveauId: ctx.ui.niveauId });
    const info = t.debut ? termWeekInfo(doc, t.debut) : null;
    return `<article class="term-card">
      <header><h3>Étape ${i + 1}</h3><span class="hint">${esc(formatDate(t.debut, { day: 'numeric', month: 'short' }))} → ${esc(formatDate(t.fin, { day: 'numeric', month: 'short' }))}${info ? ` · ${info.total} sem.` : ''}</span></header>
      ${bar(s.notions)}
      <dl class="stats">
        <div><dt>Séances faites</dt><dd>${s.lessons.faite} / ${s.lessons.faite + s.lessons.planifiee}</dd></div>
        <div><dt>Évaluations</dt><dd>${s.evalDone} faites · ${s.evalPlanned} prévues</dd></div>
        <div><dt>Annulées</dt><dd>${s.lessons.annulee}</dd></div>
      </dl>
      ${print ? '' : `<button type="button" class="btn btn-ghost btn-sm" data-bilan="${i}">Mini-bilan d'étape</button>`}
    </article>`;
  }).join('');
}

export function annualTablesHtml(ctx, { print = false, subjectId = '' } = {}) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const nv = ctx.ui.niveauId;
  const scope = { groupId: ctx.ui.groupId, niveauId: nv };
  const perTerm = doc.year.terms.map((t) => notionStatuses(doc, { ...scope, from: t.debut, to: t.fin, termId: t.id }));
  const evalTerm = doc.year.terms.map((t) => evaluations(doc, cat, { ...scope, from: t.debut, to: t.fin, termId: t.id }));
  const year = notionStatuses(doc, scope);
  const targets = doc.year.terms.map((t) => findTarget(doc, t.id, ctx.ui.groupId, nv));
  const subjects = trackedSubjects(cat, doc).filter((s) => !subjectId || s.id === subjectId);
  const status = (map, id, term) => {
    const st = statusOf(map, id);
    const pressed = term != null && targets[term]?.notionIds.includes(id);
    if (print) return `<span class="status st-${st}">${STATUT_LABELS[st]}</span>`;
    return `<button type="button" class="status st-${st}" data-target-notion="${esc(id)}" data-term="${term}" aria-pressed="${!!pressed}" title="${pressed ? 'Objectif de l’étape — cliquer pour retirer' : 'Cliquer pour planifier à cette étape'}">${pressed ? '◉ ' : ''}${STATUT_LABELS[st]}</button>`;
  };
  return subjects.map((s) => {
    const comps = competencesFor(cat, s.id, nv ? [nv] : []);
    if (!comps.length) return '';
    return `<section class="annual-subject" style="--c:${esc(entryOf(cat, doc, s.id).couleur)}">
      <h3>${esc(s.nom)}</h3>
      <div class="table-scroll"><table class="annual-table">
        <thead><tr><th>Compétence / notion</th><th title="Repère de progression officiel">Repère</th>${doc.year.terms.map((_, i) => `<th>Étape ${i + 1}</th>`).join('')}<th>Année</th></tr></thead>
        <tbody>${comps.map((c) => `
          <tr class="comp-row"><th scope="row" colspan="2">${esc(c.nom)}</th>
            ${evalTerm.map((m, i) => {
              const e = m.get(c.id) || { done: 0, planned: 0 };
              const prevue = targets[i]?.evalCompetenceIds.includes(c.id);
              return `<td>${print ? `${prevue ? '★ prévue · ' : ''}${e.done} faite(s)` : `<button type="button" class="eval-toggle" data-target-comp="${esc(c.id)}" data-term="${i}" aria-pressed="${!!prevue}" title="Évaluation prévue à cette étape">${prevue ? '★' : '☆'} Éval.</button> <small>${e.done} faite${e.done > 1 ? 's' : ''}${e.planned ? ` · ${e.planned} prévue${e.planned > 1 ? 's' : ''}` : ''}</small>`}</td>`;
            }).join('')}
            <td>${[...evalTerm].reduce((sum, m) => sum + (m.get(c.id)?.done || 0), 0)} éval.</td></tr>
          ${c.notions.map((n) => `<tr>
            <td>${esc(n.titre)}${n.essentiel ? ' <span class="essential" title="Apprentissage essentiel">•</span>' : ''}</td>
            <td class="prog-cell">${progressionBadges(cat, n, nv ? [nv] : []).map((b) => `<span style="color:${esc(b.couleur)}" title="${esc(b.label)}">${esc(b.symbole)}</span>`).join('')}</td>
            ${perTerm.map((m, i) => `<td>${status(m, n.id, i)}</td>`).join('')}
            <td>${print ? `<span class="status st-${statusOf(year, n.id)}">${STATUT_LABELS[statusOf(year, n.id)]}</span>` : `<span class="status st-${statusOf(year, n.id)} static">${STATUT_LABELS[statusOf(year, n.id)]}</span>`}</td>
          </tr>`).join('')}`).join('')}
        </tbody></table></div></section>`;
  }).join('');
}

function findTarget(doc, termId, groupId, niveauId) {
  return doc.annualTargets.find((t) => t.termId === termId && t.groupId === (groupId || '') && t.niveauId === (niveauId || '')) || null;
}

function toggleTarget(ctx, termIndex, key, id) {
  ctx.run((d) => {
    const term = d.year.terms[termIndex];
    let t = findTarget(d, term.id, ctx.ui.groupId, ctx.ui.niveauId);
    if (!t) {
      t = { id: uid('obj'), termId: term.id, groupId: ctx.ui.groupId || '', niveauId: ctx.ui.niveauId || '', notionIds: [], evalCompetenceIds: [] };
      d.annualTargets.push(t);
    }
    t[key] = t[key].includes(id) ? t[key].filter((x) => x !== id) : [...t[key], id];
  }, { undoLabel: 'objectif annuel' });
}

export function renderAnnual(ctx, el) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const subjects = trackedSubjects(cat, doc);
  const sel = ctx.ui.annualSubject || '';
  const nv = ctx.ui.niveauId;
  el.innerHTML = `<div class="view-toolbar">
      <h2>Année ${esc(doc.year.libelle)}${nv ? ` · ${esc(niveauName(cat, nv))}` : ''}</h2>
      <div class="toolbar-actions">
        <label class="inline-field">Matière <select data-subject><option value="">Toutes</option>${subjects.map((s) => `<option value="${esc(s.id)}" ${s.id === sel ? 'selected' : ''}>${esc(s.nom)}</option>`).join('')}</select></label>
        <button type="button" class="btn btn-ghost" data-act="print">🖨 Imprimer l'annuel</button>
      </div></div>
    <div class="term-cards">${termCardsHtml(ctx)}</div>
    <p class="hint">Suivi de couverture : <span class="status st-a_voir static">À voir</span> <span class="status st-planifie static">Planifié</span> <span class="status st-vu static">Vu</span> <span class="status st-reinvesti static">Réinvesti</span> — calculé à partir des séances et des objectifs d'étape (◉, cliquer une case pour l'ajouter). Repères officiels : ${Object.values(cat.legend).map((g) => `<span style="color:${esc(g.couleur)}">${esc(g.symbole)}</span> ${esc(g.label)}`).join(' · ')}.</p>
    ${nv ? annualTablesHtml(ctx, { subjectId: sel }) : '<div class="notice">Choisissez un niveau dans la barre du haut pour afficher les notions.</div>'}`;

  el.onchange = (e) => {
    if (e.target.matches('[data-subject]')) ctx.setUI({ annualSubject: e.target.value });
  };
  el.onclick = (e) => {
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
  const group = doc.groups.find((g) => g.id === ctx.ui.groupId);
  printHtml('annual', `<section class="print-annual"><h1>Planification annuelle ${esc(doc.year.libelle)}</h1>
    <p class="print-date">${esc([group?.nom, nv && niveauName(ctx.cat, nv)].filter(Boolean).join(' · '))}</p>
    <div class="term-cards">${termCardsHtml(ctx, { print: true })}</div>
    ${nv ? annualTablesHtml(ctx, { print: true, subjectId: ctx.ui.annualSubject || '' }) : ''}</section>`);
}

export function openTermReport(ctx, termIndex) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const term = doc.year.terms[termIndex];
  const nv = ctx.ui.niveauId;
  const scope = { groupId: ctx.ui.groupId, niveauId: nv, from: term.debut, to: term.fin, termId: term.id };
  const statuses = notionStatuses(doc, scope);
  const evals = evaluations(doc, cat, scope);
  const rows = trackedSubjects(cat, doc).map((s) => {
    const counts = { a_voir: 0, planifie: 0, vu: 0, reinvesti: 0 };
    for (const n of scopeNotions([s], nv)) counts[statusOf(statuses, n.id)]++;
    const total = ORDER.reduce((x, k) => x + counts[k], 0);
    if (!total) return '';
    const comps = s.competences.map((c) => ({ c, e: evals.get(c.id) })).filter((x) => x.e);
    return `<tr><th scope="row">${esc(s.nom)}</th><td>${counts.vu + counts.reinvesti} / ${total}</td><td>${counts.reinvesti}</td><td>${counts.planifie}</td><td>${counts.a_voir}</td>
      <td>${comps.map(({ c, e }) => `${esc(c.nom)} : ${e.done} faite(s)${e.planned ? `, ${e.planned} prévue(s)` : ''}`).join('<br>') || '—'}</td></tr>`;
  }).join('');
  formDialog({
    title: `Mini-bilan — Étape ${termIndex + 1}`,
    wide: true,
    body: `<p class="hint">${esc(formatDate(term.debut))} → ${esc(formatDate(term.fin))}${nv ? ` · ${esc(niveauName(cat, nv))}` : ''}</p>
      ${bar(termSummary(doc, cat, trackedSubjects(cat, doc), term, scope).notions)}
      <div class="table-scroll"><table class="annual-table"><thead><tr><th>Matière</th><th>Vu ou réinvesti</th><th>Réinvesti</th><th>Planifié</th><th>À voir</th><th>Évaluations</th></tr></thead><tbody>${rows || '<tr><td colspan="6">Aucune donnée.</td></tr>'}</tbody></table></div>
      <p class="hint">Notions comptées au niveau ${esc(nv ? shortNiveau(nv) : 'actif')}; séances annulées exclues.</p>`,
    actions: [{ label: 'Fermer', value: 'ok', primary: true }],
  });
}
