import { esc } from '../util.js';

function sourceLink(source) {
  if (typeof source?.url !== 'string' || !source.url.startsWith('https://')) return '';
  return `<a href="${esc(source.url)}" target="_blank" rel="noopener">${esc(source.titre)}</a>${source.version ? ` <small>(${esc(source.version)})</small>` : ''}`;
}

export function notionPedagogyHtml(cat, notion, competence, presco) {
  const subject = cat.subjectById.get(notion.matiereId);
  const specific = notion.reference && sourceLink(cat.references[notion.reference.id]);
  const refs = (subject?.references || []).map((id) => sourceLink(cat.references[id])).filter(Boolean);
  const criteres = competence?.criteres || [];
  const paliers = notion.paliers?.length ? notion.paliers : subject?.paliers || [];
  if (!(specific || refs.length || criteres.length || paliers.length)) return '';
  return `<details class="section-card notion-pedagogy">
    <summary>${presco ? 'Programme-cycle et repères d’observation' : 'Critères et sources pédagogiques'}</summary>
    ${criteres.length ? `<p><strong>${presco ? 'Repères d’observation' : 'Critères d’évaluation résumés'}</strong></p><ul>${criteres.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
    ${paliers.length ? `<p><strong>Paliers de référence :</strong> ${paliers.map(esc).join(' · ')}. Aucun palier n’est déduit de l’année scolaire.</p>` : ''}
    ${specific ? `<p><strong>Repère :</strong> ${specific}${notion.reference.repere ? ` — ${esc(notion.reference.repere)}` : ''}</p>` : ''}
    ${refs.length ? `<ul>${refs.map((ref) => `<li>${ref}</li>`).join('')}</ul>` : ''}
    ${!specific && refs.length ? '<p class="hint">Références de la matière : correspondance de cette entrée non vérifiée individuellement.</p>' : ''}
  </details>`;
}

export function pedagogicalSourceList(cat) {
  return Object.values(cat?.references || {}).map(sourceLink).filter(Boolean);
}
