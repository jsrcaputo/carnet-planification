import { esc, uid } from '../util.js';
import {
  trackedSubjects, competencesFor, progressionBadges, shortNiveau, niveauName, entryOf, groupByCategory, roleOf,
  isPrescolaire, isBulletinEvaluable, competenceWeightLabel, hasEpreuveMEQ, suggestedBulletinCompetences,
  bulletinCompetenceId, STATUT_LABELS,
} from '../catalog.js';
import { formatDate, termWeekInfo, termOf, todayISO, teachingPeriods, isValidISO, lessonAt } from '../calendar.js';
import {
  notionStatuses, statusOf, evaluations, termSummary, scopeNotions, targetNotionSet, targetEvalSet,
  targetsFor, lessonsForNotion, lessonsForCompetenceEval, groupCoverageCounts,
  notionVisitCounts, notionMasteryInScope,
} from '../coverage.js';
import {
  renderAnnualPlannerHtml, bindAnnualPlanner, setNotionInTerm, moveNotionBetweenTerms,
  shiftThemeToTerm, openThemeDialog, openTermEvalsPicker, printAnnualOverviewHtml,
} from './annual-planner.js';
import { nextFreeCell, newLesson, isBlankLesson, placementError } from '../moves.js';
import { EVAL_TAG } from '../storage.js';
import { formDialog } from '../ui/dom.js';
import { openLessonDialog } from '../ui/lesson-dialog.js';
import { lessonTitle, periodOptions } from '../ui/render.js';
import { printHtml } from '../print.js';
import { icon } from '../ui/icons.js';
import { masteryBadge, masteryButton, toggleMastery, visitBadge } from '../ui/notion-progress.js';
import { notionPedagogyHtml } from '../ui/pedagogy.js';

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
  const subjects = trackedSubjects(cat, doc, subjectId, ctx.ui.groupId);
  const perTerm = doc.year.terms.map((t) => notionStatuses(doc, { ...scope, from: t.debut, to: t.fin, termId: t.id }));
  const evalTerm = doc.year.terms.map((t) => evaluations(doc, cat, { ...scope, from: t.debut, to: t.fin, termId: t.id }));
  const year = notionStatuses(doc, { ...scope, from: doc.year.debut, to: doc.year.fin });
  const targetSets = doc.year.terms.map((t) => targetNotionSet(doc, { ...scope, termId: t.id }));
  const evalTargetSets = doc.year.terms.map((t) => targetEvalSet(doc, { ...scope, termId: t.id }, cat));
  const allTargets = new Set(targetSets.flatMap((s) => [...s]));
  const visits = notionVisitCounts(doc, scope);
  const mastery = notionMasteryInScope(doc, scope);
  return { subjects, scope, perTerm, evalTerm, year, targetSets, evalTargetSets, allTargets, visits, mastery };
}

export function termCardsHtml(ctx, { print = false, data = null } = {}) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const presco = isPrescolaire(cat, doc);
  const d = data || computeAnnualData(ctx);
  const activeTermId = termOf(doc, todayISO())?.id || '';
  return doc.year.terms.map((t, i) => {
    const s = termSummary(doc, cat, d.subjects, t, {
      groupId: ctx.ui.groupId,
      niveauId: ctx.ui.niveauId,
      statuses: d.perTerm[i],
      evalMap: d.evalTerm[i],
    });
    const info = t.debut ? termWeekInfo(doc, t.debut) : null;
    const isCurrent = t.id === activeTermId;
    const weight = !presco && doc.year.terms.length === 3 ? cat.ponderationEtapes?.[t.id] : null;
    const evalDoneLabel = `${s.evalDone} faite${s.evalDone > 1 ? 's' : ''}`;
    const evalPlannedLabel = `${s.evalPlanned} prévue${s.evalPlanned > 1 ? 's' : ''}`;
    const warnLabel = presco
      ? `${s.missingEvalTargets} domaine${s.missingEvalTargets > 1 ? 's' : ''} au portrait sans observation`
      : `${s.missingEvalTargets} compétence${s.missingEvalTargets > 1 ? 's' : ''} au bulletin sans évaluation`;
    return `<article class="term-card ${isCurrent ? 'is-current' : ''}">
      <header>
        <h3>Étape ${i + 1}${weight ? ` <small class="hint" style="font-weight:600">(${weight} %)</small>` : ''}${isCurrent && !print ? '<span class="term-current-pill">En cours</span>' : ''}</h3>
        <span class="hint num" style="margin:0">${esc(formatDate(t.debut, { day: 'numeric', month: 'short' }))} → ${esc(formatDate(t.fin, { day: 'numeric', month: 'short' }))}${info ? ` · ${info.total} sem.` : ''}</span>
      </header>
      <span class="term-basis">${s.basedOnTargets ? `Progression sur ${s.targetCount} objectif${s.targetCount > 1 ? 's' : ''} d’étape` : presco ? 'Développement continu — attentes de fin de cycle' : 'Toutes les notions du niveau'}</span>
      ${bar(s.notions)}
      <dl class="stats">
        <div><dt>Séances faites</dt><dd>${s.lessons.faite} / ${s.lessons.faite + s.lessons.planifiee}</dd></div>
        <div><dt>${presco ? 'Observations' : 'Évaluations'}</dt><dd>${evalDoneLabel} · ${evalPlannedLabel}</dd></div>
        <div><dt>Annulées</dt><dd>${s.lessons.annulee}</dd></div>
      </dl>
      ${s.missingEvalTargets ? (print
        ? `<div class="term-warn">${icon('alert', 'ico ico-xs')}${esc(warnLabel)}</div>`
        : `<button type="button" class="term-warn-btn" data-bilan="${i}" title="Ouvrir le mini-bilan de cette étape">${icon('alert', 'ico ico-xs')}${esc(warnLabel)}</button>`) : ''}
      ${print ? '' : `<button type="button" class="btn btn-ghost btn-sm" data-bilan="${i}">${icon('chart', 'ico ico-sm')}Mini-bilan d’étape</button>`}
    </article>`;
  }).join('');
}

export function annualTablesHtml(ctx, { print = false, subjectId = '', filter = 'all', data = null } = {}) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const nv = ctx.ui.niveauId;
  const presco = isPrescolaire(cat, doc);
  const classNiveaux = ctx.niveaux();
  const isMultiNiveau = classNiveaux.length > 1;
  const showGroupCounts = !print && !ctx.ui.groupId && doc.groups.length > 1;
  const d = data || computeAnnualData(ctx, subjectId);
  const subjects = d.subjects.filter((s) => !subjectId || s.id === subjectId);

  const statusCell = (map, id, term) => {
    const st = statusOf(map, id);
    const pressed = term != null && d.targetSets[term].has(id);
    if (print) return `<span class="status st-${st}">${pressed ? '◉ ' : ''}${STATUT_LABELS[st]}</span>`;
    const subtle = !pressed && st === 'a_voir';
    return `<button type="button" class="status st-${st}${subtle ? ' is-subtle' : ''}" data-target-notion="${esc(id)}" data-term="${term}" aria-pressed="${!!pressed}" title="${pressed ? 'Objectif de cette étape — cliquer pour retirer' : 'Cliquer pour cibler comme objectif de cette étape'}">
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
    ${doc.year.terms.map(() => '<col style="width:142px">').join('')}
    <col style="width:124px">
  </colgroup>`;
  const colCount = doc.year.terms.length + 3;
  const collapsed = print ? new Set() : collapsedSet(ctx);

  const notionRow = (n) => {
    const badges = progressionBadges(cat, n, nv ? [nv] : []).map((b) => `<span class="prog-${esc(b.key)}" title="${esc(b.label)}">${esc(b.symbole)}</span>`).join('');
    const yearSt = statusOf(d.year, n.id);
    const onlyThisLevel = isMultiNiveau && nv && classNiveaux.filter((x) => n.niveaux.includes(x)).length === 1;
    const gc = showGroupCounts ? groupCoverageCounts(doc, n.id, { niveauId: nv }) : null;
    return `<tr data-notion-row="${esc(n.id)}">
      <td>${print ? `${esc(n.titre)}${n.essentiel && !presco ? '&nbsp;<span class="essential" style="margin-left:0" title="Apprentissage à prioriser" aria-label="Apprentissage à prioriser"></span>' : ''}` : `<button type="button" class="notion-link" data-notion-lessons="${esc(n.id)}" title="Détails, portée et séances liées">${esc(n.titre)}${n.essentiel && !presco ? '&nbsp;<span class="essential" style="margin-left:0" title="Apprentissage à prioriser" aria-label="Apprentissage à prioriser"></span>' : ''}</button>`}${onlyThisLevel ? ` <span class="comp-meta-tag" title="Présent uniquement pour ce niveau de votre classe multiniveau">${esc(shortNiveau(nv))} seule</span>` : ''}</td>
      <td class="prog-cell">${print ? badges : `<button type="button" class="cell-link" data-notion-lessons="${esc(n.id)}" title="Repères de progression par niveau">${badges || '—'}</button>`}</td>
      ${d.perTerm.map((m, i) => `<td>${statusCell(m, n.id, i)}</td>`).join('')}
      <td>${print
        ? `<span class="status is-readonly st-${yearSt}">${STATUT_LABELS[yearSt]}</span>`
        : `<button type="button" class="status is-readonly st-${yearSt}" data-notion-lessons="${esc(n.id)}" title="Voir les séances qui couvrent cette notion">${STATUT_LABELS[yearSt]}</button> <span class="notion-progress">${visitBadge(d.visits.get(n.id) || 0)} ${masteryBadge(d.mastery, n.id)}</span>${gc ? `<span class="group-cov-pill num" title="${gc.seen} groupe(s) sur ${gc.total} ont vu cette notion">${gc.seen}/${gc.total} gr.</span>` : ''}`}</td>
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
        <thead><tr><th>${presco ? 'Domaine / axe de développement' : 'Compétence / notion'}</th><th title="Repère de progression officiel">Repère</th>${doc.year.terms.map((_, i) => `<th>Étape ${i + 1}</th>`).join('')}<th>Année</th></tr></thead>
        <tbody>${comps.map((c) => {
          const compClosed = collapsed.has(c.id);
          const evaluable = isBulletinEvaluable(cat, c, nv);
          const weightTag = !presco ? competenceWeightLabel(cat, c, nv) : '';
          const meqTag = !presco && hasEpreuveMEQ(c, nv);
          const evalLabel = presco ? 'Portrait' : 'Bulletin';
          const shortWord = presco ? 'obs.' : 'éval.';
          const totalDone = d.evalTerm.reduce((sum, m) => sum + (m.get(c.id)?.done || 0), 0);
          return `
          <tr class="comp-row"><th scope="row" colspan="2">${print
            ? `${esc(c.nom)}${weightTag ? ` (${esc(weightTag)})` : ''}`
            : `<button type="button" class="comp-toggle" data-toggle-collapse="${esc(c.id)}" aria-expanded="${!compClosed}" title="${compClosed ? 'Afficher' : 'Masquer'} les notions de cette compétence">${icon('chevronDown', 'ico ico-xs cat-chev')}<span>${esc(c.nom)}</span><small class="num">${c.notions.length}</small>${weightTag ? `<span class="comp-meta-tag">${esc(weightTag)}</span>` : ''}${meqTag ? '<span class="comp-meta-tag is-meq" title="Épreuve obligatoire du MEQ à ce niveau">Épreuve MEQ</span>' : ''}</button>`}</th>
            ${evaluable
              ? `${d.evalTerm.map((m, i) => {
                const e = m.get(c.id) || { done: 0, planned: 0 };
                const prevue = d.evalTargetSets[i].has(c.id);
                const missing = prevue && e.done + e.planned === 0;
                if (print) return `<td>${prevue ? `${evalLabel} · ` : ''}${e.done} faite${e.done > 1 ? 's' : ''}${e.planned ? ` · ${e.planned} prévue${e.planned > 1 ? 's' : ''}` : ''}</td>`;
                return `<td><div class="comp-eval-cell">
                  <button type="button" class="eval-toggle" data-target-comp="${esc(c.id)}" data-term="${i}" aria-pressed="${!!prevue}" title="${prevue ? `Ciblée au ${evalLabel.toLowerCase()} à cette étape` : `Marquer au ${evalLabel.toLowerCase()} pour cette étape`}">${icon(prevue ? 'bulletinFilled' : 'bulletin', 'ico ico-xs')}${evalLabel}</button>
                  <button type="button" class="eval-count-btn ${missing ? 'is-warn' : ''}" data-comp-evals="${esc(c.id)}" data-term="${i}" title="Voir ou planifier les ${presco ? 'observations' : 'évaluations'} de cette compétence">
                    ${missing
                      ? `${icon('alert', 'ico ico-xs')}0 ${shortWord}`
                      : `${e.done} faite${e.done > 1 ? 's' : ''}${e.planned ? ` · ${e.planned} prévue${e.planned > 1 ? 's' : ''}` : ''}`}
                  </button>
                </div></td>`;
              }).join('')}<td>${totalDone} ${shortWord}</td>`
              : `<td colspan="${doc.year.terms.length}" class="hint" style="font-weight:500">${c.rattachBulletinId
                ? `Volet connaissances — évalué via « ${esc(cat.competenceById.get(c.rattachBulletinId)?.nom || 'Écrire')} »`
                : 'Exploration — non noté au bulletin'}</td><td class="hint">—</td>`}
          </tr>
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

function planLessonFromAnnual(ctx, { catalogId, notionIds = [], competenceIds = [], tagIds = [], fromDate = '', termIndex = -1, coverageAction = 'vu' }) {
  const doc = ctx.doc();
  const firstSlot = teachingPeriods(doc)[0]?.id || 'p1';
  let refDate = fromDate;
  if (!refDate && termIndex >= 0 && doc.year.terms[termIndex]) {
    const t = doc.year.terms[termIndex];
    const td = todayISO();
    refDate = td >= t.debut && td <= t.fin ? td : t.debut;
  }
  refDate = refDate && refDate >= doc.year.debut && refDate <= doc.year.fin ? refDate : ctx.ui.date;
  const dummy = { id: '__plan__', date: refDate, slotId: firstSlot, span: 1, catalogId, groupId: ctx.ui.groupId };
  const target = nextFreeCell(doc, dummy, refDate, firstSlot, { preferSameSubject: true });
  if (!target) {
    ctx.toast("Aucune période libre trouvée avant la fin de l'année scolaire.", { kind: 'error' });
    return;
  }
  ctx.setUI({ view: 'week', date: target.date });
  openLessonDialog(ctx, null, newLesson(ctx.doc(), target.date, target.slotId, {
    catalogId,
    notionIds,
    competenceIds,
    tagIds,
    coverageAction,
    niveauIds: ctx.ui.niveauId ? [ctx.ui.niveauId] : [],
    groupId: ctx.ui.groupId,
  }));
}

async function planNotion(ctx, notion, { termIndex = -1, reinvest = false } = {}) {
  const doc = ctx.doc();
  const periods = teachingPeriods(doc);
  if (!periods.length) {
    ctx.toast('Ajoutez une période dans les paramètres de l’horaire.', { kind: 'error' });
    return;
  }
  const term = doc.year.terms[termIndex];
  const today = todayISO();
  const refDate = term ? (today >= term.debut && today <= term.fin ? today : term.debut) : ctx.ui.date;
  const probe = { id: '__plan__', date: refDate, slotId: periods[0].id, span: 1, catalogId: notion.matiereId, groupId: ctx.ui.groupId };
  const suggested = nextFreeCell(doc, probe, refDate, periods[0].id, { preferSameSubject: true })
    || { date: refDate, slotId: periods[0].id };
  let choice;
  const check = (form) => {
    const current = ctx.doc();
    const date = form.elements.date.value;
    const slotId = form.elements.slot.value;
    if (!isValidISO(date)) return { error: 'Choisissez une date valide.' };
    if (!teachingPeriods(current).some((p) => p.id === slotId)) return { error: 'Choisissez une période valide.' };
    const existing = lessonAt(current, date, slotId);
    const blank = existing?.slotId === slotId && isBlankLesson(existing) ? existing : null;
    if (blank && ctx.ui.groupId && blank.groupId && blank.groupId !== ctx.ui.groupId) {
      return { error: 'Cette période est réservée à un autre groupe.' };
    }
    const error = placementError(current, probe, date, slotId, blank ? new Set([blank.id]) : new Set());
    return { error, date, slotId, blank };
  };
  const res = await formDialog({
    title: 'Planifier / Réinvestir',
    body: `<p>Choisissez quand enseigner « ${esc(notion.titre)} ».</p>
      <div class="form-grid">
        <label class="field">Date <input type="date" name="date" value="${esc(suggested.date)}" min="${esc(doc.year.debut)}" max="${esc(doc.year.fin)}"></label>
        <label class="field">Période <select name="slot">${periodOptions(doc, suggested.slotId)}</select></label>
      </div>
      <p class="hint" data-placement-check aria-live="polite"></p>`,
    actions: [{ label: 'Annuler', value: 'cancel' }, { label: 'Continuer', value: 'ok', primary: true }],
    onMount(form) {
      const update = () => {
        const result = check(form);
        form.querySelector('[data-placement-check]').textContent = result.error
          ? `Attention : ${result.error}`
          : result.blank ? 'Cette séance vide de l’horaire sera complétée.' : 'Cette période est libre.';
      };
      form.elements.date.addEventListener('input', update);
      form.elements.slot.addEventListener('change', update);
      update();
    },
    onSubmit(_, form) {
      choice = check(form);
      return choice.error || true;
    },
  });
  if (res?.action !== 'ok') return;
  ctx.setUI({ view: 'week', date: choice.date });
  const fields = {
    catalogId: notion.matiereId,
    notionIds: [notion.id],
    coverageAction: reinvest ? 'reinvesti' : 'vu',
    niveauIds: ctx.ui.niveauId ? [ctx.ui.niveauId] : [],
    groupId: ctx.ui.groupId || choice.blank?.groupId || '',
  };
  if (choice.blank) await openLessonDialog(ctx, choice.blank.id, null, { prefill: fields });
  else await openLessonDialog(ctx, null, newLesson(ctx.doc(), choice.date, choice.slotId, fields));
}

async function openCompetenceEvalsDialog(ctx, compId, termIndex) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const comp = cat.competenceById.get(compId);
  const term = doc.year.terms[termIndex];
  if (!comp || !term) return;
  const presco = isPrescolaire(cat, doc);
  const list = lessonsForCompetenceEval(doc, cat, compId, {
    groupId: ctx.ui.groupId,
    niveauId: ctx.ui.niveauId,
    from: term.debut,
    to: term.fin,
  });
  let chosen = null;
  const subject = entryOf(cat, doc, comp.matiereId);

  const res = await formDialog({
    title: `${comp.nom} — Étape ${termIndex + 1}`,
    body: `<dl class="notion-facts" style="--c:${esc(subject?.couleur || '#64748b')}">
        <div><dt>Matière</dt><dd>${esc(subject?.nom || '')}</dd></div>
        <div><dt>Période</dt><dd>${esc(formatDate(term.debut, { day: 'numeric', month: 'short' }))} → ${esc(formatDate(term.fin, { day: 'numeric', month: 'short' }))}</dd></div>
      </dl>
      ${list.length
        ? `<ul class="edit-list" style="max-height:42vh;overflow:auto">${list.map((l) => {
          const e = entryOf(cat, doc, l.catalogId);
          return `<li class="lesson-row-item" style="--c:${esc(e?.couleur || '#64748b')}">
            <span class="lesson-row-date num">${esc(formatDate(l.date, { weekday: 'short', day: 'numeric', month: 'short' }))}</span>
            <strong class="lesson-row-title">${esc(lessonTitle(cat, doc, l))}</strong>
            <span class="status is-readonly st-${l.statut === 'faite' ? 'vu' : 'planifie'}">${l.statut === 'faite' ? 'Faite' : 'Prévue'}</span>
            <button type="button" class="btn btn-sm btn-ghost" data-jump="${esc(l.id)}">Ouvrir</button>
          </li>`;
        }).join('')}</ul>`
        : `<p class="notice" style="margin:0">Aucune ${presco ? 'observation' : 'évaluation'} liée à cette compétence durant l’étape ${termIndex + 1}.</p>`}`,
    actions: [
      { label: `Planifier une ${presco ? 'observation' : 'évaluation'}…`, value: 'plan', left: true, icon: icon('calendarPlus', 'ico ico-sm') },
      { label: 'Fermer', value: 'ok', primary: true },
    ],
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
  } else if (res?.action === 'plan') {
    const startFrom = todayISO() > term.debut && todayISO() <= term.fin ? todayISO() : term.debut;
    planLessonFromAnnual(ctx, { catalogId: comp.matiereId, competenceIds: [comp.id], tagIds: [EVAL_TAG], fromDate: startFrom });
  }
}

export async function openNotionLessonsDialog(ctx, notionId, termIndex = -1) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const notion = cat.notionById.get(notionId);
  if (!notion) return;
  const presco = isPrescolaire(cat, doc);
  const list = lessonsForNotion(doc, notionId, { ...ctx.ui, from: doc.year.debut, to: doc.year.fin });
  const visits = list.filter((l) => l.statut === 'faite').length;
  const mastery = notionMasteryInScope(doc, ctx.ui);
  let chosen = null;
  const subject = entryOf(cat, doc, notion.matiereId);
  const competence = cat.competenceById.get(notion.competenceId);
  const reperes = progressionBadges(cat, notion, notion.niveaux);
  const classNiveaux = ctx.niveaux();
  const porteeEntries = notion.portee
    ? notion.niveaux.filter((nv) => notion.portee[nv]).map((nv) => ({ nv, txt: notion.portee[nv], active: classNiveaux.includes(nv) || nv === ctx.ui.niveauId }))
    : [];

  const infoHtml = `<dl class="notion-facts" style="--c:${esc(subject?.couleur || '#64748b')}">
      <div><dt>Matière</dt><dd>${esc(subject?.nom || '')}</dd></div>
      <div><dt>${presco ? 'Domaine' : 'Compétence'}</dt><dd>${esc(competence?.nom || '')}</dd></div>
      ${notion.categorie ? `<div><dt>Catégorie</dt><dd>${esc(notion.categorie)}</dd></div>` : ''}
      ${notion.essentiel && !presco ? '<div><dt>Statut</dt><dd><span class="essential" style="margin:0 .3rem 0 0"></span>Apprentissage à prioriser</dd></div>' : ''}
    </dl>
    ${reperes.length ? `<div class="notion-reperes" aria-label="Repères de progression MEQ">${reperes.map((b) => `<span class="notion-repere${b.niveau === ctx.ui.niveauId ? ' is-active' : ''}" title="${esc(b.label)}"><strong>${esc(shortNiveau(b.niveau))}</strong><span class="prog-${esc(b.key)}">${esc(b.symbole)}</span><small>${esc(b.label)}</small></span>`).join('')}</div>` : ''}
    ${porteeEntries.length ? `<div class="section-card" style="padding:.55rem .75rem;gap:.25rem">
      <div class="ld-card-title">${presco ? 'Exemples de situations (non prescriptifs)' : 'Portée par niveau'}</div>
      <ul class="preview-list" style="margin:0">${porteeEntries.map((p) => `<li${p.active ? ' style="font-weight:600;color:var(--ink)"' : ''}><strong>${esc(shortNiveau(p.nv))} :</strong> ${esc(p.txt)}</li>`).join('')}</ul>
    </div>` : ''}${notionPedagogyHtml(cat, notion, competence, presco)}`;

  const res = await formDialog({
    title: notion.titre,
    wide: true,
    body: `<div class="notion-progress notion-detail-progress">
      ${visitBadge(visits)} <span>Séances faites</span>
      <span data-notion-mastery>${masteryButton(mastery, notion)}</span>
      ${mastery.total > 1 ? '<small class="hint">Choisissez un groupe pour modifier le statut acquis.</small>' : ''}
    </div>${infoHtml}${list.length
      ? `<p class="hint" style="margin:0">${list.length} séance${list.length > 1 ? 's' : ''} liée${list.length > 1 ? 's' : ''} à cette notion (séances annulées et journées non scolaires exclues).</p>
         <ul class="edit-list" style="max-height:42vh;overflow:auto">
           ${list.map((l) => {
             const e = entryOf(cat, doc, l.catalogId);
             const st = l.statut === 'faite' ? l.coverageAction : 'planifie';
             const isInter = l.catalogId && l.catalogId !== notion.matiereId;
             return `<li class="lesson-row-item" style="--c:${esc(e?.couleur || '#64748b')}">
               <span class="lesson-row-date num">${esc(formatDate(l.date, { weekday: 'short', day: 'numeric', month: 'short' }))}</span>
               <strong class="lesson-row-title">${esc(lessonTitle(cat, doc, l))}${isInter ? ' <span class="comp-meta-tag">Interdisciplinaire</span>' : ''}</strong>
               <span class="status is-readonly st-${st}">${STATUT_LABELS[st]}</span>
               <button type="button" class="btn btn-sm btn-ghost" data-jump="${esc(l.id)}">Ouvrir</button>
             </li>`;
           }).join('')}
         </ul>`
      : '<p class="notice" style="margin:0">Aucune séance planifiée ou faite n’est encore associée à cette notion.</p>'}`,
    actions: [
      { label: 'Planifier / Réinvestir…', value: 'plan', left: true, icon: icon('calendarPlus', 'ico ico-sm') },
      { label: '+ Bac à idées', value: 'idea', left: true, icon: icon('lightbulb', 'ico ico-sm') },
      { label: 'Fermer', value: 'ok', primary: true },
    ],
    onMount(form, dlg) {
      form.addEventListener('click', (e) => {
        const masteryAction = e.target.closest('[data-master-notion]');
        if (masteryAction) {
          const result = toggleMastery(ctx, notionId);
          if (result?.ok) {
            const wrap = form.querySelector('[data-notion-mastery]');
            wrap.innerHTML = masteryButton(notionMasteryInScope(ctx.doc(), ctx.ui), notion);
            wrap.querySelector('button')?.focus();
          }
          return;
        }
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
  } else if (res?.action === 'plan') {
    planNotion(ctx, notion, { termIndex, reinvest: visits > 0 });
  } else if (res?.action === 'idea') {
    ctx.run((d) => {
      d.ideas.unshift({ id: uid('idee'), titre: notion.titre, catalogId: notion.matiereId, notes: '' });
    }, { undoLabel: 'notion ajoutée au bac à idées', success: 'Notion ajoutée au bac à idées.', undoToast: true });
  }
}

export function renderAnnual(ctx, el) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const presco = isPrescolaire(cat, doc);
  const accueil = roleOf(cat, doc)?.modeSuivi === 'accueil';
  const mode = ctx.ui.annualMode === 'tracking' ? 'tracking' : 'planner';
  const sel = ctx.ui.annualSubject || '';
  const filter = presco && ctx.ui.annualFilter === 'essentiel' ? 'all' : (ctx.ui.annualFilter || 'all');
  const nv = ctx.ui.niveauId;
  const niveaux = ctx.niveaux();
  const data = computeAnnualData(ctx, sel);
  ctx.ui.trackedSubjectIds = data.subjects.map((s) => s.id);

  const hl = cat.notionById.get(ctx.ui.highlightNotionId);
  if (hl) {
    const set = collapsedSet(ctx);
    set.delete(hl.competenceId);
    set.delete(catKey(hl.competenceId, hl.categorie || ''));
  }

  const visibleCompIds = data.subjects
    .filter((s) => !sel || s.id === sel)
    .flatMap((s) => competencesFor(cat, s.id, nv ? [nv] : []).map((c) => c.id));
  const cSet = collapsedSet(ctx);
  const allCollapsed = visibleCompIds.length > 0 && visibleCompIds.every((id) => cSet.has(id));
  const totalEvalTargets = data.evalTargetSets.reduce((sum, s) => sum + s.size, 0);
  const canSeedEvals = !presco && !accueil && nv && doc.year.terms.length === 3 && totalEvalTargets === 0;

  const niveauHtml = niveaux.length > 1
    ? `<label class="inline-field">Niveau <select data-ctx-niveau>${niveaux.map((id) => `<option value="${esc(id)}" ${id === nv ? 'selected' : ''}>${esc(niveauName(cat, id))}</option>`).join('')}</select></label>`
    : (nv ? `<span class="term-badge">${esc(niveauName(cat, nv))}</span>` : '');

  const modeSwitcher = `<div class="seg-control" role="tablist" aria-label="Mode de la vue annuelle">
    <button type="button" role="tab" data-annual-mode="planner" aria-pressed="${mode === 'planner'}" aria-selected="${mode === 'planner'}">${icon('columns', 'ico ico-xs')}Planificateur</button>
    <button type="button" role="tab" data-annual-mode="tracking" aria-pressed="${mode === 'tracking'}" aria-selected="${mode === 'tracking'}">${icon('table', 'ico ico-xs')}${presco ? 'Suivi des domaines' : accueil ? 'Suivi ILSS' : 'Suivi PDA'}</button>
  </div>`;

  const trackingControls = `<div class="seg-control" role="group" aria-label="Filtrer les notions">
      <button type="button" data-filter="all" aria-pressed="${filter === 'all'}">Toutes</button>
      ${!presco ? `<button type="button" data-filter="essentiel" aria-pressed="${filter === 'essentiel'}">À prioriser</button>` : ''}
      <button type="button" data-filter="objectifs" aria-pressed="${filter === 'objectifs'}">Objectifs</button>
      <button type="button" data-filter="a_voir" aria-pressed="${filter === 'a_voir'}">À voir</button>
    </div>
    <label class="inline-field">Matière <select data-subject><option value="">Toutes</option>${data.subjects.map((s) => `<option value="${esc(s.id)}" ${s.id === sel ? 'selected' : ''}>${esc(s.nom)}</option>`).join('')}</select></label>
    ${visibleCompIds.length ? `<button type="button" class="btn btn-ghost btn-sm" data-act="toggle-all">${allCollapsed ? 'Déplier tout' : 'Replier tout'}</button>` : ''}
    ${canSeedEvals ? `<button type="button" class="btn btn-ghost btn-sm" data-act="seed-evals" title="Pré-coche une base indicative des compétences évaluées aux 3 étapes (modifiable)">${icon('bulletinFilled', 'ico ico-xs')}Pré-cocher le bulletin</button>` : ''}`;

  const bodyHtml = !nv
    ? '<div class="notice">Choisissez un niveau dans Paramètres › Profil pour afficher la planification annuelle.</div>'
    : mode === 'planner'
      ? renderAnnualPlannerHtml(ctx, data)
      : `<div class="term-cards">${termCardsHtml(ctx, { data })}</div>
        <details class="annual-legend">
          <summary class="annual-legend-summary">
            <span><strong>Couverture :</strong></span>
            <span class="status is-readonly st-a_voir">À voir</span>
            <span class="status is-readonly st-planifie">Planifié</span>
            <span class="status is-readonly st-vu">Vu</span>
            <span class="status is-readonly st-reinvesti">Réinvesti</span>
            <span class="legend-item">${icon('target', 'ico ico-xs')} Objectif d’étape (enseigné)</span>
            <span class="legend-item">${icon('bulletinFilled', 'ico ico-xs')} ${presco ? 'Portrait (observé)' : 'Bulletin (évalué)'}</span>
            <span style="margin-left:auto;color:var(--brand-fg);font-weight:600">Repères MEQ ▾</span>
          </summary>
          <div class="annual-legend-extra">
            <span><strong>Repères MEQ :</strong> ${Object.entries(cat.legend).map(([k, g]) => `<span class="prog-${esc(k)}">${esc(g.symbole)}</span> ${esc(g.label)}`).join(' · ')}</span>
            ${!presco ? '<span class="legend-item"><span class="essential" style="margin:0"></span> Apprentissage à prioriser</span>' : ''}
          </div>
        </details>
        ${annualTablesHtml(ctx, { subjectId: sel, filter, data })}`;

  el.innerHTML = `<div class="view-toolbar">
      <div class="view-nav-cluster">
        <h2 class="view-title">Année ${esc(doc.year.libelle)}</h2>
        ${niveauHtml}
        ${modeSwitcher}
      </div>
      <div class="toolbar-actions">
        ${mode === 'tracking' ? trackingControls : ''}
        <button type="button" class="btn btn-ghost btn-sm" data-act="print" title="${mode === 'planner' ? 'Imprimer la planification globale (1–2 pages paysage)' : 'Imprimer le suivi PDA détaillé'}">${icon('print', 'ico ico-sm')}${mode === 'planner' ? 'Imprimer le plan' : 'Imprimer'}</button>
      </div>
    </div>
    ${bodyHtml}`;

  if (mode === 'planner' && nv) bindAnnualPlanner(ctx, el, data);

  el.onchange = (e) => {
    if (e.target.matches('[data-subject]')) ctx.setUI({ annualSubject: e.target.value });
    if (e.target.matches('[data-ctx-niveau]')) ctx.setUI({ niveauId: e.target.value });
  };
  el.onclick = (e) => {
    const mBtn = e.target.closest('[data-annual-mode]');
    if (mBtn) { ctx.setUI({ annualMode: mBtn.dataset.annualMode }); return; }
    const ps = e.target.closest('[data-plan-subj]');
    if (ps) { ctx.setUI({ annualSubject: ps.dataset.planSubj }); return; }
    const mob = e.target.closest('[data-mobile-term]');
    if (mob) { ctx.setUI({ annualMobileTerm: Number(mob.dataset.mobileTerm) }); return; }
    if (e.target.closest('[data-toggle-picker]')) {
      ctx.setUI({ annualPickerOpen: !ctx.ui.annualPickerOpen });
      return;
    }
    const openTermPicker = e.target.closest('[data-open-picker-term]');
    if (openTermPicker) {
      ctx.setUI({ annualPickerOpen: true, annualPickerTarget: Number(openTermPicker.dataset.openPickerTerm) });
      return;
    }
    const pickTarget = e.target.closest('[data-picker-target]');
    if (pickTarget) {
      ctx.setUI({ annualPickerTarget: Number(pickTarget.dataset.pickerTarget) });
      return;
    }
    if (e.target.closest('[data-toggle-prio-only]')) {
      ctx.setUI({ annualPrioOnly: !ctx.ui.annualPrioOnly });
      return;
    }
    const pf = e.target.closest('[data-picker-filter]');
    if (pf) { ctx.setUI({ annualPickerFilter: pf.dataset.pickerFilter }); return; }
    const pt = e.target.closest('[data-plan-toggle]');
    if (pt) {
      const nid = pt.dataset.planToggle;
      const ti = Number(pt.dataset.term);
      const on = data.targetSets[ti].has(nid);
      setNotionInTerm(ctx, ti, nid, !on);
      return;
    }
    const mn = e.target.closest('[data-move-next]');
    if (mn) {
      const from = Number(mn.dataset.fromTerm);
      if (from + 1 < doc.year.terms.length) moveNotionBetweenTerms(ctx, mn.dataset.moveNext, from, from + 1);
      return;
    }
    const pn = e.target.closest('[data-plan-notion]');
    if (pn) {
      const n = cat.notionById.get(pn.dataset.planNotion);
      if (n) planLessonFromAnnual(ctx, { catalogId: n.matiereId, notionIds: [n.id], termIndex: Number(pn.dataset.fromTerm) });
      return;
    }
    const at = e.target.closest('[data-add-theme]');
    if (at) { openThemeDialog(ctx, { termIndex: Number(at.dataset.addTheme) }); return; }
    const et = e.target.closest('[data-edit-theme]');
    if (et) { openThemeDialog(ctx, { themeId: et.dataset.editTheme }); return; }
    const st = e.target.closest('[data-shift-theme]');
    if (st) { shiftThemeToTerm(ctx, st.dataset.shiftTheme, Number(st.dataset.toTerm)); return; }
    const ete = e.target.closest('[data-edit-term-evals]');
    if (ete) { e.preventDefault(); openTermEvalsPicker(ctx, Number(ete.dataset.editTermEvals)); return; }

    const f = e.target.closest('[data-filter]');
    if (f) { ctx.setUI({ annualFilter: f.dataset.filter }); return; }
    const nl = e.target.closest('[data-notion-lessons]');
    if (nl) {
      const ti = nl.dataset.fromTerm != null ? Number(nl.dataset.fromTerm) : -1;
      openNotionLessonsDialog(ctx, nl.dataset.notionLessons, ti);
      return;
    }
    const reinvest = e.target.closest('[data-reinvest-notion]');
    if (reinvest) {
      const notion = cat.notionById.get(reinvest.dataset.reinvestNotion);
      if (notion) planNotion(ctx, notion, { reinvest: true });
      return;
    }
    const ce = e.target.closest('[data-comp-evals]');
    if (ce) { openCompetenceEvalsDialog(ctx, ce.dataset.compEvals, Number(ce.dataset.term)); return; }
    const tc = e.target.closest('[data-toggle-collapse]');
    if (tc) {
      const set = collapsedSet(ctx);
      const key = tc.dataset.toggleCollapse;
      if (set.has(key)) set.delete(key); else set.add(key);
      ctx.setUI({});
      el.querySelector(`[data-toggle-collapse="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
      return;
    }
    if (e.target.closest('[data-act=toggle-all]')) {
      const set = collapsedSet(ctx);
      if (allCollapsed) visibleCompIds.forEach((id) => set.delete(id));
      else visibleCompIds.forEach((id) => set.add(id));
      ctx.setUI({});
      return;
    }
    if (canSeedEvals && e.target.closest('[data-act=seed-evals]')) {
      const perTerm = suggestedBulletinCompetences(cat, doc, nv, ctx.ui.groupId);
      ctx.run((d) => {
        d.year.terms.forEach((term, idx) => {
          const ids = perTerm[idx] || [];
          if (!ids.length) return;
          let t = findTarget(d, term.id, ctx.ui.groupId, nv);
          if (!t) {
            t = { id: uid('obj'), termId: term.id, groupId: ctx.ui.groupId || '', niveauId: nv || '', notionIds: [], evalCompetenceIds: [] };
            d.annualTargets.push(t);
          }
          t.evalCompetenceIds = [...new Set([...t.evalCompetenceIds, ...ids])];
        });
      }, { undoLabel: 'pré-cochage bulletin', success: 'Base indicative MEQ appliquée — ajustez selon votre école.', undoToast: true });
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

export function annualPrintPayload(ctx) {
  const doc = ctx.doc();
  const nv = ctx.ui.niveauId;
  const sel = ctx.ui.annualSubject || '';
  const data = computeAnnualData(ctx, sel);
  if (ctx.ui.annualMode !== 'tracking' && nv) {
    return { mode: 'week', html: printAnnualOverviewHtml(ctx, data) };
  }
  const group = doc.groups.find((g) => g.id === ctx.ui.groupId);
  return {
    mode: 'annual',
    html: `<section class="print-annual"><h1>Planification annuelle ${esc(doc.year.libelle)}</h1>
    <p class="print-date">${esc([group?.nom, nv && niveauName(ctx.cat, nv)].filter(Boolean).join(' · '))}</p>
    <div class="term-cards" style="--term-count:${doc.year.terms.length}">${termCardsHtml(ctx, { print: true, data })}</div>
    ${nv ? annualTablesHtml(ctx, { print: true, subjectId: sel, filter: ctx.ui.annualFilter || 'all', data }) : ''}</section>`,
  };
}

export function printAnnual(ctx) {
  const { mode, html } = annualPrintPayload(ctx);
  printHtml(mode, html);
}

export async function openTermReport(ctx, termIndex) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const presco = isPrescolaire(cat, doc);
  const term = doc.year.terms[termIndex];
  const nv = ctx.ui.niveauId;
  const group = doc.groups.find((g) => g.id === ctx.ui.groupId);
  const scope = { groupId: ctx.ui.groupId, niveauId: nv, from: term.debut, to: term.fin, termId: term.id };
  const statuses = notionStatuses(doc, scope);
  const evals = evaluations(doc, cat, scope);
  const evalTargets = targetEvalSet(doc, scope, cat);
  const subjects = trackedSubjects(cat, doc, '', ctx.ui.groupId);
  const summary = termSummary(doc, cat, subjects, term, { groupId: ctx.ui.groupId, niveauId: nv, statuses, evalMap: evals });

  const headerParts = [
    `${formatDate(term.debut)} → ${formatDate(term.fin)}`,
    group?.nom,
    nv && niveauName(cat, nv),
  ].filter(Boolean);
  const plainLines = [`Mini-bilan — Étape ${termIndex + 1} (${headerParts.join(' · ')})`];

  const rows = subjects.map((s) => {
    const counts = { a_voir: 0, planifie: 0, vu: 0, reinvesti: 0 };
    for (const n of scopeNotions([s], nv)) counts[statusOf(statuses, n.id)]++;
    const total = ORDER.reduce((x, k) => x + counts[k], 0);
    if (!total) return '';

    const comps = competencesFor(cat, s.id, nv ? [nv] : [])
      .filter((c) => isBulletinEvaluable(cat, c, nv))
      .map((c) => {
        const bid = bulletinCompetenceId(cat, c.id);
        const e = evals.get(bid) || { done: 0, planned: 0 };
        const targeted = evalTargets.has(bid);
        return { c, e, targeted };
      })
      .filter((x) => x.targeted || x.e.done + x.e.planned > 0);

    const evalTxt = comps.map(({ c, e, targeted }) => {
      if (e.done + e.planned === 0 && targeted) return `${c.nom} : 0 (au ${presco ? 'portrait' : 'bulletin'})`;
      return `${c.nom} : ${e.done} faite${e.done > 1 ? 's' : ''}${e.planned ? `, ${e.planned} prévue${e.planned > 1 ? 's' : ''}` : ''}`;
    }).join(' ; ');
    plainLines.push(`• ${s.nom} : ${counts.vu + counts.reinvesti}/${total} vu(s) (${counts.reinvesti} réinvesti, ${counts.planifie} planifié, ${counts.a_voir} à voir)${evalTxt ? ` — ${presco ? 'Obs.' : 'Éval.'} : ${evalTxt}` : ''}`);

    const evalHtml = comps.map(({ c, e, targeted }) => {
      const missing = targeted && e.done + e.planned === 0;
      if (missing) {
        return `<div style="display:flex;align-items:center;gap:.35rem;flex-wrap:wrap"><span class="eval-warn">${icon('alert', 'ico ico-xs')}${esc(c.nom)} : 0 ${presco ? 'obs.' : 'éval.'}</span><button type="button" class="link-btn" style="font-size:.73rem" data-plan-eval="${esc(c.id)}">Planifier</button></div>`;
      }
      return `<div>${esc(c.nom)} : ${e.done} faite${e.done > 1 ? 's' : ''}${e.planned ? `, ${e.planned} prévue${e.planned > 1 ? 's' : ''}` : ''}</div>`;
    }).join('') || '—';

    return `<tr><th scope="row">${esc(s.nom)}</th><td>${counts.vu + counts.reinvesti} / ${total}</td><td>${counts.reinvesti}</td><td>${counts.planifie}</td><td>${counts.a_voir}</td><td>${evalHtml}</td></tr>`;
  }).join('');

  let planCompId = '';
  await formDialog({
    title: `Mini-bilan — Étape ${termIndex + 1}`,
    wide: true,
    body: `<p class="hint" style="margin:0">${esc(headerParts.join(' · '))}</p>
      <p class="term-basis" style="margin:0">${summary.basedOnTargets ? `Barre basée sur ${summary.targetCount} objectif(s) ciblé(s) pour l’étape ${termIndex + 1} · Tableau ci-dessous : toutes les notions du niveau.` : 'Toutes les notions du niveau actif.'}</p>
      ${bar(summary.notions)}
      <div class="table-scroll"><table class="annual-table"><thead><tr><th>Matière</th><th>Vu ou réinvesti</th><th>Réinvesti</th><th>Planifié</th><th>À voir</th><th>${presco ? 'Observations / Portrait' : 'Évaluations / Bulletin'}</th></tr></thead><tbody>${rows || '<tr><td colspan="6">Aucune donnée.</td></tr>'}</tbody></table></div>
      <p class="hint" style="margin:0">Notions comptées au niveau ${esc(nv ? shortNiveau(nv) : 'actif')} ; séances annulées et journées non scolaires exclues.</p>`,
    actions: [
      { label: 'Copier le bilan', value: 'copy', left: true, icon: icon('copy', 'ico ico-sm') },
      { label: 'Fermer', value: 'ok', primary: true },
    ],
    onMount(form, dlg) {
      form.addEventListener('click', (e) => {
        const b = e.target.closest('[data-plan-eval]');
        if (!b) return;
        planCompId = b.dataset.planEval;
        dlg.close('plan');
      });
    },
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

  if (planCompId) {
    const comp = cat.competenceById.get(planCompId);
    if (comp) {
      const startFrom = todayISO() > term.debut && todayISO() <= term.fin ? todayISO() : term.debut;
      planLessonFromAnnual(ctx, { catalogId: comp.matiereId, competenceIds: [comp.id], tagIds: [EVAL_TAG], fromDate: startFrom });
    }
  }
}
