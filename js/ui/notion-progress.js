import { notionMasteryInScope, setNotionMastery } from '../coverage.js';
import { esc } from '../util.js';

export function visitBadge(count) {
  return `<span class="visit-badge${count ? ' is-seen' : ''}" aria-label="${count} séance${count > 1 ? 's' : ''} faite${count > 1 ? 's' : ''}">${count}×</span>`;
}

export function masteryBadge(mastery, notionId) {
  const count = mastery.counts.get(notionId) || 0;
  if (!count) return '';
  return `<span class="mastery-badge">${count === mastery.total ? 'Acquis' : `Acquis ${count}/${mastery.total}`}</span>`;
}

export function masteryButton(mastery, notion) {
  if (!mastery.groupId) return masteryBadge(mastery, notion.id);
  const on = mastery.counts.has(notion.id);
  return `<button type="button" class="btn btn-ghost btn-sm mastery-btn" data-master-notion="${esc(notion.id)}" aria-label="Acquis : ${esc(notion.titre)}" aria-pressed="${on}">${on ? 'Acquis' : 'Marquer acquis'}</button>`;
}

export function toggleMastery(ctx, notionId) {
  const doc = ctx.doc();
  const { niveauId } = ctx.ui;
  const mastery = notionMasteryInScope(doc, ctx.ui);
  if (!mastery.groupId || !ctx.cat.notionById.get(notionId)?.niveaux.includes(niveauId)) {
    ctx.toast('Choisissez un groupe et un niveau applicable pour modifier le statut.', { kind: 'error' });
    return;
  }
  const on = !mastery.counts.has(notionId);
  return ctx.run((d) => setNotionMastery(d, { groupId: mastery.groupId, niveauId, notionId }, on), {
    undoLabel: 'statut d’acquisition',
    success: on ? 'Notion marquée acquise.' : 'Statut acquis retiré.',
    undoToast: true,
  });
}
