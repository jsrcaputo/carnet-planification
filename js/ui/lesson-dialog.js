import { esc, lines, safeUrl } from '../util.js';
import { entryOf, competencesFor, progressionBadges, shortNiveau, roleOf, STATUT_LABELS } from '../catalog.js';
import { formatDate } from '../calendar.js';
import { placementError, createRoutine, updateRoutineSeries, stopRoutine } from '../moves.js';
import { lessonNiveaux, notionStatuses, statusOf } from '../coverage.js';
import { formDialog, confirmDialog, $, $$ } from './dom.js';
import { subjectOptions, groupOptions, periodLabel } from './render.js';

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
  };
  const role = roleOf(cat, doc);
  const allowedNiveaux = doc.profile.niveauIds.length ? doc.profile.niveauIds : role?.niveauxDisponibles || [];
  const activeNiveaux = () => lessonNiveaux(doc, { ...l, groupId: st.groupId, niveauIds: st.niveauIds });
  const routine = l.routineId ? doc.routines.find((r) => r.id === l.routineId) : null;

  const body = `<div class="form-grid">
    <label class="field span-2">Titre
      <input name="titre" value="${esc(l.titre)}" placeholder="Facultatif — le nom de la matière sera affiché" autocomplete="off" autofocus></label>
    <label class="field">Matière / bloc (couleur)
      <select name="catalogId">${subjectOptions(cat, doc, l.catalogId)}</select></label>
    <div class="field"><span>Matières liées</span>
      <div class="chips" data-linked></div>
      <select name="addLinked" data-no-enter aria-label="Lier une autre matière">${subjectOptions(cat, doc, '', { empty: '+ Lier autre matière' })}</select></div>
    <label class="field">Groupe
      <select name="groupId">${groupOptions(doc, l.groupId)}</select></label>
    <fieldset class="field"><legend>Niveau(x) de la séance</legend>
      <div class="chips" data-niveaux></div>
      <small class="hint">Sans choix : niveaux du groupe.</small></fieldset>
    <p class="field span-2 meta-line">📅 ${esc(formatDate(l.date, { weekday: 'long', day: 'numeric', month: 'long' }))} · ${esc(periodLabel(doc, l))}</p>
    <label class="field">Statut
      <select name="statut">${[['planifiee', 'Planifiée'], ['faite', 'Faite'], ['annulee', 'Annulée']].map(([v, t]) => `<option value="${v}" ${l.statut === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <fieldset class="field"><legend>Une fois faite, les notions sont</legend>
      <label class="check"><input type="radio" name="coverageAction" value="vu" ${l.coverageAction !== 'reinvesti' ? 'checked' : ''}> Vues</label>
      <label class="check"><input type="radio" name="coverageAction" value="reinvesti" ${l.coverageAction === 'reinvesti' ? 'checked' : ''}> Réinvesties</label></fieldset>
    <label class="field span-2">Notes libres <small class="hint">(aperçu sur la case, imprimées)</small>
      <textarea name="notes" rows="3">${esc(l.notes)}</textarea></label>
    <label class="field span-2">Notes privées <small class="hint">🔒 jamais imprimées ni affichées sur la case</small>
      <textarea name="privateNotes" rows="2" class="private">${esc(l.privateNotes)}</textarea></label>
    <section class="field span-2 pda" aria-label="Notions et compétences du PDA">
      <div class="pda-head"><span>Notions et compétences (PDA)</span><span class="legend">${Object.values(cat.legend).map((g) => `<span style="color:${esc(g.couleur)}">${esc(g.symbole)}</span> ${esc(g.label)}`).join(' · ')}</span></div>
      <div data-pda></div></section>
    <label class="field">Matériel <small class="hint">(un par ligne)</small>
      <textarea name="materiel" rows="3">${esc(l.materiel.join('\n'))}</textarea></label>
    <label class="field">Liens <small class="hint">(un par ligne)</small>
      <textarea name="liens" rows="3">${esc(l.liens.join('\n'))}</textarea>
      <span class="links" data-links></span></label>
    <fieldset class="field span-2"><legend>Tags</legend><div class="chips">
      ${doc.tagDefs.map((t) => `<label class="chip-check" style="--c:${esc(t.couleur)}"><input type="checkbox" name="tag" value="${esc(t.id)}" ${l.tagIds.includes(t.id) ? 'checked' : ''}> ${esc(t.label || 'Tag')}</label>`).join('')}
    </div></fieldset>
    <fieldset class="field span-2 options"><legend>Options</legend>
      <label class="check"><input type="checkbox" name="includeSubstitution" ${l.includeSubstitution ? 'checked' : ''}> Inclure dans la feuille de suppléance</label>
      <label class="check"><input type="checkbox" name="span2" ${l.span === 2 ? 'checked' : ''}> Bloc double (2 périodes)</label>
      <label class="check"><input type="checkbox" name="locked" ${l.locked ? 'checked' : ''}> Verrouiller (ne bouge pas lors d'un décalage)</label>
      ${routine
        ? `<label class="check"><input type="checkbox" name="applySeries"> Appliquer aussi aux prochaines séances de la routine ↻</label>
           <label class="check"><input type="checkbox" name="stopRoutine"> Arrêter la routine à partir de cette date</label>`
        : `<label class="check"><input type="checkbox" name="makeRoutine"> Répéter chaque semaine (routine) ↻</label>`}
    </fieldset>
  </div>`;

  const renderLinked = (form) => {
    $('[data-linked]', form).innerHTML = st.linked.length
      ? st.linked.map((id) => { const e = entryOf(cat, doc, id); return `<button type="button" class="chip removable" style="--c:${esc(e.couleur)}" data-unlink="${esc(id)}" aria-label="Retirer ${esc(e.nom)}">${esc(e.nom)} ✕</button>`; }).join('')
      : '<small class="hint">Aucune</small>';
  };
  const renderNiveaux = (form) => {
    const group = doc.groups.find((g) => g.id === st.groupId);
    const options = group && group.niveauIds.length ? group.niveauIds : allowedNiveaux;
    $('[data-niveaux]', form).innerHTML = options.map((nv) => `<button type="button" class="chip" aria-pressed="${st.niveauIds.includes(nv)}" data-niveau="${esc(nv)}">${esc(shortNiveau(nv))}</button>`).join('') || '<small class="hint">Aucun niveau défini</small>';
  };
  const renderPda = (form) => {
    const niv = activeNiveaux();
    const coverage = notionStatuses(doc, { groupId: st.groupId, niveauId: niv.length === 1 ? niv[0] : '' });
    const subjects = [st.catalogId, ...st.linked].filter((id) => cat.subjectById.has(id));
    const shown = new Set();
    let html = subjects.map((sid) => {
      const s = cat.subjectById.get(sid);
      const comps = competencesFor(cat, sid, niv);
      return `<div class="pda-subject" style="--c:${esc(entryOf(cat, doc, sid).couleur)}"><h4>${esc(s.nom)}</h4>${comps.map((c) => {
        shown.add(c.id);
        return `<div class="pda-comp"><button type="button" class="chip comp" aria-pressed="${st.comps.has(c.id)}" data-comp="${esc(c.id)}">${esc(c.nom)}</button>
          <div class="chips">${c.notions.map((n) => {
            shown.add(n.id);
            const badges = progressionBadges(cat, n, niv).map((b) => `<span class="prog" style="color:${esc(b.couleur)}" title="${esc(`${shortNiveau(b.niveau)} : ${b.label}`)}">${niv.length > 1 ? esc(shortNiveau(b.niveau)) : ''}${esc(b.symbole)}</span>`).join('');
            const cov = statusOf(coverage, n.id);
            return `<button type="button" class="chip notion" aria-pressed="${st.notions.has(n.id)}" data-notion="${esc(n.id)}" title="Suivi : ${esc(STATUT_LABELS[cov])}">${badges}<span>${esc(n.titre)}</span><span class="cov cov-${cov}" aria-label="${esc(STATUT_LABELS[cov])}"></span></button>`;
          }).join('') || '<small class="hint">Aucune notion à ce niveau</small>'}</div></div>`;
      }).join('') || '<small class="hint">Aucune compétence pour ce niveau.</small>'}</div>`;
    }).join('');
    const hidden = [...st.comps, ...st.notions].filter((id) => !shown.has(id));
    if (hidden.length) {
      html += `<div class="pda-subject"><h4>Autres sélections</h4><div class="chips">${hidden.map((id) => {
        const n = cat.notionById.get(id) || cat.competenceById.get(id);
        const kind = cat.notionById.has(id) ? 'notion' : 'comp';
        return `<button type="button" class="chip" aria-pressed="true" data-${kind}="${esc(id)}">${esc(n?.titre || n?.nom || id)} ✕</button>`;
      }).join('')}</div></div>`;
    }
    $('[data-pda]', form).innerHTML = html || '<small class="hint">Choisissez une matière pour afficher ses notions et compétences.</small>';
  };
  const renderLinks = (form) => {
    $('[data-links]', form).innerHTML = lines(form.liens.value).map((u) => safeUrl(u)).filter(Boolean).map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(u.replace(/^https?:\/\//, '').slice(0, 40))}</a>`).join(' ');
  };

  const result = await formDialog({
    title: isNew ? 'Nouvelle séance' : 'Séance',
    body,
    wide: true,
    className: 'lesson-dialog',
    actions: [
      ...(isNew ? [] : [{ label: 'Supprimer', value: 'delete', danger: true, left: true }]),
      { label: 'Annuler', value: 'cancel' },
      { label: 'Enregistrer', value: 'save', primary: true },
    ],
    onMount(form) {
      renderLinked(form); renderNiveaux(form); renderPda(form); renderLinks(form);
      form.catalogId.addEventListener('change', () => { st.catalogId = form.catalogId.value; renderPda(form); });
      form.addLinked.addEventListener('change', () => {
        const v = form.addLinked.value;
        if (v && v !== st.catalogId && !st.linked.includes(v)) st.linked.push(v);
        form.addLinked.value = '';
        renderLinked(form); renderPda(form);
      });
      form.groupId.addEventListener('change', () => { st.groupId = form.groupId.value; st.niveauIds = []; renderNiveaux(form); renderPda(form); });
      form.liens.addEventListener('input', () => renderLinks(form));
      form.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.unlink) { st.linked = st.linked.filter((x) => x !== b.dataset.unlink); renderLinked(form); renderPda(form); }
        else if (b.dataset.niveau) {
          const nv = b.dataset.niveau;
          st.niveauIds = st.niveauIds.includes(nv) ? st.niveauIds.filter((x) => x !== nv) : [...st.niveauIds, nv];
          renderNiveaux(form); renderPda(form);
        } else if (b.dataset.notion) { toggle(st.notions, b.dataset.notion); renderPda(form); }
        else if (b.dataset.comp) { toggle(st.comps, b.dataset.comp); renderPda(form); }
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
        statut: form.statut.value,
        coverageAction: form.coverageAction.value,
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
    ctx.run((d) => { d.lessons = d.lessons.filter((x) => x.id !== l.id); }, { undoLabel: 'suppression de séance', success: 'Séance supprimée.' });
  }
}

function toggle(set, v) {
  if (set.has(v)) set.delete(v); else set.add(v);
}
