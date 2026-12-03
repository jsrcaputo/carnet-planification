import { esc, uid } from '../util.js';
import { entryOf } from '../catalog.js';
import { mondayOf, weekDates, formatDate, lessonsOn } from '../calendar.js';
import { formDialog, confirmDialog } from './dom.js';
import { subjectOptions, lessonTitle } from './render.js';

export function renderSidePanel(ctx, el) {
  const doc = ctx.doc();
  const { cat } = ctx;
  const days = weekDates(mondayOf(ctx.ui.date));
  const prep = days
    .map((date) => ({
      date,
      items: lessonsOn(doc, date)
        .filter((l) => l.statut !== 'annulee' && l.materiel.length && (!ctx.ui.groupId || !l.groupId || l.groupId === ctx.ui.groupId))
        .map((l) => ({ l, e: entryOf(cat, doc, l.catalogId) })),
    }))
    .filter((d) => d.items.length);
  el.innerHTML = `<div class="panel-head"><h2>Outils</h2><button type="button" class="icon-btn" data-close-panel aria-label="Replier le panneau">⇥</button></div>
    <section class="panel-section">
      <h3>💡 Bac à idées</h3>
      <form class="idea-add" data-idea-form><input name="titre" placeholder="Nouvelle idée…" aria-label="Nouvelle idée" autocomplete="off"><button class="btn btn-primary btn-sm" type="submit">Ajouter</button></form>
      <ul class="idea-list">${doc.ideas.map((i) => {
        const e = i.catalogId ? entryOf(cat, doc, i.catalogId) : null;
        return `<li class="idea" draggable="true" data-idea="${esc(i.id)}" style="--c:${esc(e?.couleur || '#94a3b8')}" tabindex="0">
          <span class="idea-title">${esc(i.titre || 'Idée sans titre')}</span>${e ? `<small>${esc(e.nom)}</small>` : ''}
          <button type="button" class="icon-btn btn-sm" data-edit-idea="${esc(i.id)}" aria-label="Modifier l'idée">✎</button></li>`;
      }).join('') || '<li class="hint">Notez vos idées ici, puis glissez-les dans la grille.</li>'}</ul>
      ${doc.ideas.length ? '<p class="hint">Glissez une idée vers une case de la semaine ou du jour. Ctrl+Z pour annuler.</p>' : ''}
    </section>
    <section class="panel-section">
      <h3>🧺 À préparer cette semaine</h3>
      ${prep.length ? prep.map((d) => `<h4>${esc(formatDate(d.date, { weekday: 'long', day: 'numeric' }))}</h4>
        <ul class="prep-list">${d.items.map(({ l, e }) => `<li style="--c:${esc(e?.couleur || '#94a3b8')}"><button type="button" class="link-btn" data-open="${esc(l.id)}">${esc(lessonTitle(cat, doc, l))}</button>
          <ul>${l.materiel.map((m) => `<li>${esc(m)}</li>`).join('')}</ul></li>`).join('')}</ul>`).join('') : '<p class="hint">Rien à préparer : le champ « Matériel » des séances de la semaine est vide.</p>'}
    </section>`;

  el.querySelector('[data-idea-form]').onsubmit = (e) => {
    e.preventDefault();
    const titre = e.target.titre.value.trim();
    if (!titre) return;
    ctx.run((d) => { d.ideas.unshift({ id: uid('idee'), titre, catalogId: '', notes: '' }); }, { undoLabel: 'ajout d’idée' });
  };
  el.onclick = async (e) => {
    if (e.target.closest('[data-close-panel]')) { ctx.togglePanel(false); return; }
    const open = e.target.closest('[data-open]');
    if (open) { const { openLessonDialog } = await import('./lesson-dialog.js'); openLessonDialog(ctx, open.dataset.open); return; }
    const edit = e.target.closest('[data-edit-idea]');
    if (edit) editIdea(ctx, edit.dataset.editIdea);
  };
  el.onkeydown = (e) => {
    const idea = e.target.closest?.('[data-idea]');
    if (idea && e.target === idea && e.key === 'Enter') editIdea(ctx, idea.dataset.idea);
  };
  el.ondragstart = (e) => {
    const idea = e.target.closest('[data-idea]');
    if (!idea) return;
    e.dataTransfer.setData('text/plain', `idea:${idea.dataset.idea}`);
    e.dataTransfer.effectAllowed = 'move';
  };
}

async function editIdea(ctx, id) {
  const doc = ctx.doc();
  const idea = doc.ideas.find((i) => i.id === id);
  if (!idea) return;
  await formDialog({
    title: 'Idée',
    body: `<div class="form-grid">
      <label class="field span-2">Titre <input name="titre" value="${esc(idea.titre)}" autocomplete="off"></label>
      <label class="field span-2">Matière / bloc <select name="catalogId">${subjectOptions(ctx.cat, doc, idea.catalogId)}</select></label>
      <label class="field span-2">Notes <textarea name="notes" rows="4">${esc(idea.notes)}</textarea></label></div>
      <p class="hint">Pour planifier l'idée, glissez-la vers une case de la grille.</p>`,
    actions: [{ label: 'Supprimer', value: 'delete', danger: true, left: true }, { label: 'Annuler', value: 'cancel' }, { label: 'Enregistrer', value: 'ok', primary: true }],
    async onSubmit(action, form) {
      if (action === 'delete') {
        if (!(await confirmDialog('Supprimer cette idée ?', { ok: 'Supprimer', danger: true }))) return false;
        ctx.run((d) => { d.ideas = d.ideas.filter((i) => i.id !== id); }, { undoLabel: 'suppression d’idée', undoToast: true, success: 'Idée supprimée.' });
        return true;
      }
      const r = ctx.run((d) => {
        Object.assign(d.ideas.find((i) => i.id === id), { titre: form.titre.value.trim(), catalogId: form.catalogId.value, notes: form.notes.value });
      }, { undoLabel: 'modification d’idée' });
      return r.ok || r.error;
    },
  });
}
