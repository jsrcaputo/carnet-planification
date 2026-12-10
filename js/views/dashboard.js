import { entryOf, niveauName, trackedSubjects } from '../catalog.js';
import { notionMasteryInScope, notionVisitCounts, scopeNotions } from '../coverage.js';
import { esc, normalizeText } from '../util.js';
import { icon } from '../ui/icons.js';
import { masteryButton, toggleMastery, visitBadge } from '../ui/notion-progress.js';
import { openNotionLessonsDialog } from './annual.js';

export function renderDashboard(ctx, el) {
  const doc = ctx.doc();
  const { cat, ui } = ctx;
  const levels = ctx.niveaux();
  const { niveauId } = ui;
  const subjects = trackedSubjects(cat, doc).filter((s) => scopeNotions([s], niveauId).length);
  const selected = subjects.find((s) => s.id === ui.dashboardSubject)?.id || '';
  const counts = notionVisitCounts(doc, ui);
  const mastery = notionMasteryInScope(doc, ui);
  const notions = niveauId ? scopeNotions(subjects, niveauId) : [];
  const seen = notions.filter((n) => counts.has(n.id)).length;
  const acquired = notions.filter((n) => mastery.counts.get(n.id) === mastery.total).length;
  const groupName = doc.groups.find((g) => g.id === (ui.groupId || mastery.groupId))?.nom || 'Tous les groupes';

  const renderList = (query) => {
    const words = normalizeText(query).split(/\s+/).filter(Boolean);
    const matches = notions.filter((n) => (!selected || n.matiereId === selected) && words.every((w) => n._searchNorm.includes(w)));
    if (!matches.length) return `<p class="notice">${niveauId ? 'Aucune notion ne correspond à ces filtres.' : 'Choisissez un niveau dans les paramètres.'}</p>`;
    const bySubject = new Map();
    for (const n of matches) {
      if (!bySubject.has(n.matiereId)) bySubject.set(n.matiereId, []);
      bySubject.get(n.matiereId).push(n);
    }
    return [...bySubject].map(([id, list]) => {
      const subject = entryOf(cat, doc, id);
      return `<section class="dash-subject section-card" style="--c:${esc(subject.couleur)}">
        <h3><i class="chip-dot" aria-hidden="true"></i>${esc(subject.nom)}</h3>
        <ul>${list.map((n) => `<li class="dash-notion">
          <button type="button" class="notion-link" data-dash-notion="${esc(n.id)}">${esc(n.titre)}</button>
          ${visitBadge(counts.get(n.id) || 0)}
          <span class="dash-mastery">${masteryButton(mastery, n)}</span>
        </li>`).join('')}</ul>
      </section>`;
    }).join('');
  };

  el.innerHTML = `<div class="view-toolbar">
      <div class="view-nav-cluster"><h2 class="view-title">Tableau de bord</h2><span class="term-badge">${esc(doc.year.libelle)}</span></div>
      <span class="hint">${esc(groupName)}${niveauId ? ` · ${esc(niveauName(cat, niveauId))}` : ''}</span>
    </div>
    <div class="dash-summary" aria-label="Bilan de l’année">
      <div class="section-card"><strong class="num">${notions.length}</strong><span>Notions au catalogue</span></div>
      <div class="section-card"><strong class="num">${seen}</strong><span>Vues au moins une fois</span></div>
      <div class="section-card"><strong class="num">${acquired}</strong><span>${mastery.total > 1 ? 'Acquises dans tous les groupes' : 'Marquées acquises'}</span></div>
    </div>
    <div class="dash-filters">
      <label class="field">Rechercher une notion
        <input type="search" data-dash-search value="${esc(ui.dashboardQuery)}" placeholder="Ex. : lecture, mesure…" autocomplete="off">
      </label>
      <label class="field">Matière
        <select data-dash-subject><option value="">Toutes</option>${subjects.map((s) => `<option value="${esc(s.id)}" ${s.id === selected ? 'selected' : ''}>${esc(s.nom)}</option>`).join('')}</select>
      </label>
      ${levels.length > 1 ? `<label class="field">Niveau
        <select data-dash-level>${levels.map((id) => `<option value="${esc(id)}" ${id === niveauId ? 'selected' : ''}>${esc(niveauName(cat, id))}</option>`).join('')}</select>
      </label>` : ''}
    </div>
    <p class="hint dash-help">${icon('info', 'ico ico-xs')} Le compteur indique les séances faites. « Acquis » est un choix manuel.${mastery.total > 1 ? ' Choisissez un groupe pour modifier ce statut.' : ''}</p>
    <div class="dash-list" data-dash-list>${renderList(ui.dashboardQuery)}</div>`;

  el.oninput = (e) => {
    if (!e.target.matches('[data-dash-search]')) return;
    ui.dashboardQuery = e.target.value;
    el.querySelector('[data-dash-list]').innerHTML = renderList(ui.dashboardQuery);
  };
  el.onchange = (e) => {
    if (e.target.matches('[data-dash-subject]')) ctx.setUI({ dashboardSubject: e.target.value });
    if (e.target.matches('[data-dash-level]')) ctx.setUI({ niveauId: e.target.value });
  };
  el.onclick = (e) => {
    const b = e.target.closest('[data-dash-notion], [data-master-notion]');
    if (b?.dataset.dashNotion) openNotionLessonsDialog(ctx, b.dataset.dashNotion);
    if (b?.dataset.masterNotion) toggleMastery(ctx, b.dataset.masterNotion);
  };
}
