import { esc } from '../util.js';
import { entryOf, selectableEntries, shortNiveau } from '../catalog.js';
import { periodById, lessonCells } from '../calendar.js';

export function subjectOptions(cat, doc, selected = '', { empty = '— Aucune —', exclude = [] } = {}) {
  const groups = selectableEntries(cat, doc);
  const known = groups.some((g) => g.items.some((i) => i.id === selected));
  return `${empty != null ? `<option value="">${esc(empty)}</option>` : ''}${
    selected && !known ? `<option value="${esc(selected)}" selected>${esc(entryOf(cat, doc, selected)?.nom)}</option>` : ''
  }${groups
    .map((g) => `<optgroup label="${esc(g.label)}">${g.items
      .filter((i) => !exclude.includes(i.id))
      .map((i) => `<option value="${esc(i.id)}" ${i.id === selected ? 'selected' : ''}>${esc(i.nom)}</option>`)
      .join('')}</optgroup>`)
    .join('')}`;
}

export function groupOptions(doc, selected = '', { all = false } = {}) {
  return `${all ? '<option value="">Tous les groupes</option>' : '<option value="">— Aucun —</option>'}${doc.groups
    .map((g) => `<option value="${esc(g.id)}" ${g.id === selected ? 'selected' : ''}>${esc(g.nom || 'Groupe sans nom')}${g.niveauIds.length ? ` (${g.niveauIds.map(shortNiveau).join(', ')})` : ''}</option>`)
    .join('')}`;
}

export function lessonTitle(cat, doc, l) {
  return l.titre || entryOf(cat, doc, l.catalogId)?.nom || 'Séance';
}

export function periodLabel(doc, l) {
  const cells = lessonCells(doc, l);
  const a = periodById(doc, cells[0]);
  const b = periodById(doc, cells.at(-1));
  return a ? `${a.debut}–${b?.fin || a.fin}` : '';
}

export function cardHtml(cat, doc, l, { showGroup = doc.groups.length > 1, draggable = true } = {}) {
  const e = l.catalogId ? entryOf(cat, doc, l.catalogId) : null;
  const tags = l.tagIds.map((id) => doc.tagDefs.find((t) => t.id === id)).filter(Boolean);
  const linked = l.linkedCatalogIds.map((id) => entryOf(cat, doc, id));
  const group = showGroup ? doc.groups.find((g) => g.id === l.groupId) : null;
  const cls = ['card', l.statut === 'faite' && 'is-done', l.statut === 'annulee' && 'is-cancelled', l.locked && 'is-locked', l.span === 2 && 'is-double'].filter(Boolean).join(' ');
  return `<article class="${cls}" style="--c:${esc(e?.couleur || '#94a3b8')}" data-lesson="${esc(l.id)}" tabindex="0" ${draggable && !l.locked ? 'draggable="true"' : ''}
      aria-label="${esc(`${e?.nom || ''} ${lessonTitle(cat, doc, l)}`)}">
    <div class="card-top">
      <span class="card-subject">${esc(e?.nom || 'Sans matière')}</span>
      <span class="card-badges">
        ${linked.map((x) => `<span class="badge-dot" style="--c:${esc(x.couleur)}" title="Lié : ${esc(x.nom)}">+${esc(x.nom.slice(0, 3))}</span>`).join('')}
        ${tags.map((t) => `<span class="badge-tag" style="--c:${esc(t.couleur)}" title="${esc(t.label)}">${esc(t.label.slice(0, 1))}</span>`).join('')}
        ${l.routineId ? '<span title="Routine hebdomadaire" aria-label="Routine">↻</span>' : ''}
        ${l.locked ? '<span title="Verrouillée" aria-label="Verrouillée">🔒</span>' : ''}
        ${l.statut === 'faite' ? '<span class="badge-done" title="Faite" aria-label="Faite">✓</span>' : ''}
      </span>
      <button type="button" class="card-menu icon-btn" data-menu aria-label="Actions de la séance">⋯</button>
    </div>
    ${group ? `<div class="card-group">${esc(group.nom)}</div>` : ''}
    <div class="card-title">${esc(lessonTitle(cat, doc, l))}</div>
    ${l.notes ? `<div class="card-notes">${esc(l.notes)}</div>` : ''}
  </article>`;
}
