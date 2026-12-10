import { esc, safeUrl } from '../util.js';
import { entryOf, selectableEntries, shortNiveau } from '../catalog.js';
import { periodById, lessonCells, teachingPeriods } from '../calendar.js';
import { isBlankLesson } from '../moves.js';
import { EVAL_TAG } from '../storage.js';
import { icon, subjectIcon } from './icons.js';

export function subjectOptions(cat, doc, selected = '', { empty = '— Aucune —', exclude = [], onlySubjects = false } = {}) {
  const groups = selectableEntries(cat, doc, { onlySubjects });
  const known = groups.some((g) => g.items.some((i) => i.id === selected && !exclude.includes(i.id)));
  return `${empty != null ? `<option value="">${esc(empty)}</option>` : ''}${
    selected && !known ? `<option value="${esc(selected)}" selected>${esc(entryOf(cat, doc, selected)?.nom)}</option>` : ''
  }${groups
    .map((g) => {
      const items = g.items.filter((i) => !exclude.includes(i.id));
      if (!items.length) return '';
      return `<optgroup label="${esc(g.label)}">${items
        .map((i) => `<option value="${esc(i.id)}" ${i.id === selected ? 'selected' : ''}>${esc(i.nom)}</option>`)
        .join('')}</optgroup>`;
    })
    .filter(Boolean)
    .join('')}`;
}

export function groupOptions(doc, selected = '', { all = false } = {}) {
  return `${all ? '<option value="">Tous les groupes</option>' : '<option value="">— Aucun —</option>'}${doc.groups
    .map((g) => `<option value="${esc(g.id)}" ${g.id === selected ? 'selected' : ''}>${esc(g.nom || 'Groupe sans nom')}${g.niveauIds.length ? ` (${g.niveauIds.map(shortNiveau).join(', ')})` : ''}</option>`)
    .join('')}`;
}

export function periodOptions(doc, selected = '') {
  return teachingPeriods(doc).map((p, i) => `<option value="${esc(p.id)}" ${p.id === selected ? 'selected' : ''}>Période ${i + 1} (${esc(p.debut)}–${esc(p.fin)})</option>`).join('');
}

export function lessonTitle(cat, doc, l) {
  return l.titre?.trim() || entryOf(cat, doc, l.catalogId)?.nom || 'Séance';
}

export function periodLabel(doc, l) {
  const cells = lessonCells(doc, l);
  const a = periodById(doc, cells[0]);
  const b = periodById(doc, cells.at(-1));
  return a ? `${a.debut}–${b?.fin || a.fin}` : '';
}

export function cardHtml(cat, doc, l, { showGroup = doc.groups.length > 1, draggable = true, showDetails = false, showQuickDone = true, prepDoneSet = null } = {}) {
  const e = l.catalogId ? entryOf(cat, doc, l.catalogId) : null;
  const tags = l.tagIds.map((id) => doc.tagDefs.find((t) => t.id === id)).filter(Boolean);
  const linked = l.linkedCatalogIds.map((id) => entryOf(cat, doc, id));
  const group = doc.groups.find((g) => g.id === l.groupId);
  const baseNiveaux = group?.niveauIds.length ? group.niveauIds : doc.profile.niveauIds;
  const subNiveaux = l.niveauIds.length && baseNiveaux.length > 1 && l.niveauIds.length < baseNiveaux.length
    ? l.niveauIds.map(shortNiveau)
    : [];
  const blank = isBlankLesson(l);
  const cls = [
    'card',
    blank && 'is-blank',
    l.statut === 'faite' && 'is-done',
    l.statut === 'annulee' && 'is-cancelled',
    l.locked && 'is-locked',
    l.span === 2 && 'is-double',
  ].filter(Boolean).join(' ');
  const hasCustomTitle = Boolean(l.titre && l.titre.trim());
  const validLinks = showDetails ? l.liens.map((u) => safeUrl(u)).filter(Boolean) : [];
  const hasDetails = showDetails && (l.materiel.length > 0 || validLinks.length > 0);
  const hasTags = tags.length > 0 || linked.length > 0 || l.statut === 'annulee';
  const showMetaLine = (showGroup && group) || subNiveaux.length > 0;
  return `<article class="${cls}" style="--c:${esc(e?.couleur || '#64748b')}" data-lesson="${esc(l.id)}" tabindex="0" ${draggable && !l.locked ? 'draggable="true"' : ''}
      aria-label="${esc(`${e?.nom || ''} ${lessonTitle(cat, doc, l)}`)}">
    <div class="card-top">
      ${e ? subjectIcon(e.id, 'card-subj-ico') : ''}
      <span class="card-subject">${esc(e?.nom || 'Sans matière')}</span>
      <span class="card-badges">
        ${l.span === 2 ? '<span class="badge-pill-meta" title="Bloc double (2 périodes)">2P</span>' : ''}
        ${l.routineId ? `<span class="badge-ico" role="img" title="Routine hebdomadaire" aria-label="Routine">${icon('repeat', 'ico ico-xs')}</span>` : ''}
        ${l.locked ? `<span class="badge-ico" role="img" title="Verrouillée" aria-label="Verrouillée">${icon('lock', 'ico ico-xs')}</span>` : ''}
      </span>
      <span class="card-actions">
        ${showQuickDone ? `<button type="button" class="card-quick-done" data-quick-done="${esc(l.id)}" title="${l.statut === 'faite' ? 'Marquer non faite' : 'Marquer faite'}" aria-label="${l.statut === 'faite' ? 'Marquer non faite' : 'Marquer faite'}" aria-pressed="${l.statut === 'faite'}">${icon('check', 'ico ico-xs')}</button>` : ''}
        <button type="button" class="card-menu icon-btn" data-menu aria-label="Actions de la séance">${icon('more', 'ico ico-sm')}</button>
      </span>
    </div>
    ${showMetaLine ? `<div class="card-group">${showGroup && group ? `<span>${esc(group.nom)}</span>` : ''}${subNiveaux.length ? `<span class="badge-pill-meta">${esc(subNiveaux.join(', '))}</span>` : ''}</div>` : ''}
    ${hasCustomTitle
      ? `<div class="card-title">${esc(l.titre)}</div>`
      : `<div class="card-title is-placeholder">${e ? 'À planifier…' : 'Séance sans titre'}</div>`}
    ${l.notes ? `<div class="card-notes">${esc(l.notes)}</div>` : ''}
    ${hasTags ? `<div class="card-tags">
      ${l.statut === 'annulee' ? '<span class="badge-pill-meta is-cancel">Annulée</span>' : ''}
      ${linked.map((x) => `<span class="badge-dot" style="--c:${esc(x.couleur)}" title="Matière liée : ${esc(x.nom)}">+ ${esc(x.nom)}</span>`).join('')}
      ${tags.map((t) => `<span class="badge-tag ${t.id === EVAL_TAG ? 'is-eval' : ''}" style="--c:${esc(t.couleur)}">${esc(t.label)}</span>`).join('')}
    </div>` : ''}
    ${hasDetails ? `<div class="card-meta-row">
      ${l.materiel.length ? (prepDoneSet
        ? `<div class="day-prep-list">${l.materiel.map((m) => {
            const k = `${l.id}|${m}`;
            const done = prepDoneSet.has(k);
            return `<label class="day-prep-pill ${done ? 'is-checked' : ''}"><input type="checkbox" data-day-prep="${esc(k)}" ${done ? 'checked' : ''}><span>${esc(m)}</span></label>`;
          }).join('')}</div>`
        : `<span class="card-meta-item">${icon('package', 'ico ico-xs')}<span>${esc(l.materiel.join(' · '))}</span></span>`) : ''}
      ${validLinks.length ? `<span class="card-meta-links">${validLinks.map((u) => `<a class="card-meta-link" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${icon('externalLink', 'ico ico-xs')}${esc(u.replace(/^https?:\/\//, '').slice(0, 32))}</a>`).join('')}</span>` : ''}
    </div>` : ''}
  </article>`;
}
