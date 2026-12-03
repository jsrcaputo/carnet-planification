import { esc, uid } from '../util.js';
import { roleOf, shortNiveau, entryOf } from '../catalog.js';
import { DAY_NAMES, isValidISO } from '../calendar.js';
import { normalizeDoc, MAX_PERIODS, MIN_PERIODS } from '../storage.js';
import { formDialog, $ } from './dom.js';
import { subjectOptions } from './render.js';

const TABS = [
  ['annee', 'Année et étapes'],
  ['profil', 'Profil et groupes'],
  ['horaire', 'Horaire'],
  ['conges', 'Pédagos et congés'],
  ['perso', 'Couleurs, blocs et tags'],
  ['supp', 'Suppléance'],
];

function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (const k of keys.slice(0, -1)) o = o[k];
  o[keys.at(-1)] = value;
}

function tabHtml(ctx, w, tab) {
  const { cat } = ctx;
  if (tab === 'annee') {
    return `<div class="form-grid">
      <label class="field">Libellé <input data-bind="year.libelle" value="${esc(w.year.libelle)}"></label><span></span>
      <label class="field">Début de l'année <input type="date" data-bind="year.debut" value="${esc(w.year.debut)}"></label>
      <label class="field">Fin de l'année <input type="date" data-bind="year.fin" value="${esc(w.year.fin)}"></label>
      ${w.year.terms.map((t, i) => `<label class="field">Étape ${i + 1} — début <input type="date" data-bind="year.terms.${i}.debut" value="${esc(t.debut)}"></label>
        <label class="field">Étape ${i + 1} — fin <input type="date" data-bind="year.terms.${i}.fin" value="${esc(t.fin)}"></label>`).join('')}
    </div><p class="hint">Les 3 étapes doivent se suivre sans se chevaucher, à l'intérieur de l'année.</p>`;
  }
  if (tab === 'profil') {
    const role = roleOf(cat, w);
    return `<div class="form-grid">
      <label class="field span-2">Profil
        <select data-bind="profile.roleId" data-rerender>${cat.roles.map((r) => `<option value="${esc(r.id)}" ${r.id === w.profile.roleId ? 'selected' : ''}>${esc(r.nom)}</option>`).join('')}</select></label>
      <fieldset class="field span-2"><legend>Niveaux enseignés</legend><div class="chips">
        ${(role?.niveauxDisponibles || []).map((nv) => `<button type="button" class="chip" data-op="profile-niveau" data-v="${esc(nv)}" aria-pressed="${w.profile.niveauIds.includes(nv)}">${esc(cat.niveaux.find((n) => n.id === nv)?.nom || nv)}</button>`).join('')}
      </div></fieldset></div>
      <h3 class="sub-title">Groupes ${role?.multiGroupes ? '<small class="hint">(spécialiste : un groupe par classe visitée)</small>' : ''}</h3>
      <ul class="edit-list">${w.groups.map((g, i) => `<li>
        <input data-bind="groups.${i}.nom" value="${esc(g.nom)}" placeholder="Nom du groupe" aria-label="Nom du groupe">
        <span class="chips">${(w.profile.niveauIds.length ? w.profile.niveauIds : role?.niveauxDisponibles || []).map((nv) => `<button type="button" class="chip" data-op="group-niveau" data-i="${i}" data-v="${esc(nv)}" aria-pressed="${g.niveauIds.includes(nv)}">${esc(shortNiveau(nv))}</button>`).join('')}</span>
        <button type="button" class="icon-btn" data-op="group-del" data-i="${i}" aria-label="Supprimer le groupe">🗑</button></li>`).join('')}</ul>
      <button type="button" class="btn btn-ghost" data-op="group-add">+ Ajouter un groupe</button>
      <p class="hint">Aucune donnée d'élève : seulement un nom de groupe (ex. « 4e — 402 »).</p>`;
  }
  if (tab === 'horaire') {
    const count = w.timetable.periods.filter((p) => p.type === 'periode').length;
    let n = 0;
    return `<p class="hint">${count} période(s) — de ${MIN_PERIODS} à ${MAX_PERIODS}. Les matières par jour forment l'horaire-type (cases suggérées, appliquables à l'année). Cochez 🔒 pour un bloc fixe (surveillance, libération…) que rien ne peut déplacer.</p>
      <div class="table-scroll"><table class="tt-table"><thead><tr><th>Ligne</th><th>Début</th><th>Fin</th>${DAY_NAMES.map((d) => `<th>${d}</th>`).join('')}<th></th></tr></thead><tbody>
      ${w.timetable.periods.map((p, i) => {
        const label = p.type === 'periode' ? `P${++n}` : p.type === 'diner' ? 'Dîner' : 'Récré';
        return `<tr class="${p.type !== 'periode' ? 'pause' : ''}">
          <td><strong>${label}</strong>${p.type !== 'periode' ? `<label class="check"><input type="checkbox" data-bind-check="timetable.periods.${i}.locked" ${p.locked ? 'checked' : ''}> 🔒</label>` : ''}</td>
          <td><input type="time" data-bind="timetable.periods.${i}.debut" value="${esc(p.debut)}"></td>
          <td><input type="time" data-bind="timetable.periods.${i}.fin" value="${esc(p.fin)}"></td>
          ${p.type === 'periode' ? [1, 2, 3, 4, 5].map((j) => {
            const t = w.timetable.template[`${j}-${p.id}`] || {};
            return `<td class="tt-cell"><select data-tpl="${j}-${p.id}" data-field="catalogId" aria-label="${DAY_NAMES[j - 1]} ${label}">${subjectOptions(cat, w, t.catalogId || '', { empty: '—' })}</select>
              <label class="check" title="Bloc fixe verrouillé"><input type="checkbox" data-tpl="${j}-${p.id}" data-field="locked" ${t.locked ? 'checked' : ''}>🔒</label></td>`;
          }).join('') : `<td colspan="5" class="hint">${p.locked ? 'Pause verrouillée' : 'Pause'}</td>`}
          <td><button type="button" class="icon-btn" data-op="period-del" data-i="${i}" aria-label="Supprimer la ligne">🗑</button></td></tr>`;
      }).join('')}</tbody></table></div>
      <div class="toolbar-actions">
        <button type="button" class="btn btn-ghost" data-op="period-add" data-v="periode" ${count >= MAX_PERIODS ? 'disabled' : ''}>+ Période</button>
        <button type="button" class="btn btn-ghost" data-op="period-add" data-v="recreation">+ Récréation</button>
        <button type="button" class="btn btn-ghost" data-op="period-add" data-v="diner">+ Dîner</button>
      </div>`;
  }
  if (tab === 'conges') {
    const list = [...w.calendarExceptions].map((e, i) => ({ e, i })).sort((a, b) => a.e.date.localeCompare(b.e.date));
    return `<ul class="edit-list">${list.map(({ e, i }) => `<li>
        <input type="date" data-bind="calendarExceptions.${i}.date" value="${esc(e.date)}" aria-label="Date">
        <select data-bind="calendarExceptions.${i}.type" aria-label="Type"><option value="pedago" ${e.type === 'pedago' ? 'selected' : ''}>Pédagogique</option><option value="conge" ${e.type === 'conge' ? 'selected' : ''}>Congé</option></select>
        <input data-bind="calendarExceptions.${i}.titre" value="${esc(e.titre)}" placeholder="Titre (facultatif)" aria-label="Titre">
        <button type="button" class="icon-btn" data-op="ex-del" data-i="${i}" aria-label="Retirer">🗑</button></li>`).join('') || '<li class="hint">Aucune journée pédagogique ou congé.</li>'}</ul>
      <button type="button" class="btn btn-ghost" data-op="ex-add">+ Ajouter une journée</button>
      <p class="hint">Astuce : dans la vue Mensuelle, le menu ⋯ d'une journée permet aussi de la marquer.</p>`;
  }
  if (tab === 'perso') {
    const role = roleOf(cat, w);
    const ids = [...new Set([...(role?.matieresParDefaut || []), ...cat.subjects.filter((s) => s.niveaux.some((n) => w.profile.niveauIds.includes(n))).map((s) => s.id), ...cat.blocks.filter((b) => !b.separateur).map((b) => b.id)])];
    return `<h3 class="sub-title">Couleurs par matière / bloc</h3>
      <div class="color-grid">${ids.map((id) => { const e = entryOf(cat, w, id); return `<label class="color-item"><input type="color" data-color="${esc(id)}" value="${esc(e.couleur)}"> ${esc(e.nom)}</label>`; }).join('')}</div>
      <button type="button" class="btn btn-ghost btn-sm" data-op="colors-reset">Couleurs d'origine</button>
      <h3 class="sub-title">Blocs perso</h3>
      <ul class="edit-list">${w.customBlocks.map((b, i) => `<li>
        <input type="color" data-bind="customBlocks.${i}.couleur" value="${esc(b.couleur)}" aria-label="Couleur">
        <input data-bind="customBlocks.${i}.nom" value="${esc(b.nom)}" placeholder="Nom du bloc" aria-label="Nom du bloc">
        <button type="button" class="icon-btn" data-op="block-del" data-i="${i}" aria-label="Supprimer le bloc">🗑</button></li>`).join('')}</ul>
      <button type="button" class="btn btn-ghost" data-op="block-add">+ Ajouter bloc perso</button>
      <h3 class="sub-title">Tags</h3>
      <ul class="edit-list">${w.tagDefs.map((t, i) => `<li>
        <input type="color" data-bind="tagDefs.${i}.couleur" value="${esc(t.couleur)}" aria-label="Couleur">
        <input data-bind="tagDefs.${i}.label" value="${esc(t.label)}" placeholder="Libellé" aria-label="Libellé du tag">
        ${t.id === 'evaluation' ? '<small class="hint">compte dans les évaluations</small>' : `<button type="button" class="icon-btn" data-op="tag-del" data-i="${i}" aria-label="Supprimer le tag">🗑</button>`}</li>`).join('')}</ul>
      <button type="button" class="btn btn-ghost" data-op="tag-add">+ Ajouter un tag</button>`;
  }
  return `<label class="field">Bloc fixe réutilisable sur chaque feuille de suppléance
      <textarea data-bind="substitutionBlock" rows="10">${esc(w.substitutionBlock)}</textarea></label>
    <p class="hint">Routines, consignes, contacts. Aucune donnée nominative d'élève. Les notes privées des séances ne sont jamais imprimées.</p>`;
}

export async function openSettings(ctx, startTab = 'annee') {
  const w = structuredClone(ctx.doc());
  let tab = startTab;
  const render = (form) => {
    const body = $('.settings-body', form);
    const scroll = body.scrollTop;
    $('.tabs', form).innerHTML = TABS.map(([id, label]) => `<button type="button" role="tab" class="tab" data-tab="${id}" aria-selected="${id === tab}">${label}</button>`).join('');
    body.innerHTML = tabHtml(ctx, w, tab);
    body.scrollTop = scroll;
  };
  await formDialog({
    title: 'Paramètres',
    wide: true,
    className: 'settings-dialog',
    body: '<div class="tabs" role="tablist"></div><div class="settings-body"></div>',
    actions: [{ label: 'Annuler', value: 'cancel' }, { label: 'Enregistrer', value: 'ok', primary: true }],
    onMount(form) {
      render(form);
      form.addEventListener('input', (e) => {
        const t = e.target;
        if (t.dataset.bind) setPath(w, t.dataset.bind, t.value);
        if (t.dataset.bindCheck) setPath(w, t.dataset.bindCheck, t.checked);
        if (t.dataset.color) w.colors[t.dataset.color] = t.value;
        if (t.dataset.tpl) {
          const cell = w.timetable.template[t.dataset.tpl] || { catalogId: '', locked: false, groupId: '' };
          cell[t.dataset.field] = t.type === 'checkbox' ? t.checked : t.value;
          w.timetable.template[t.dataset.tpl] = cell;
        }
      });
      form.addEventListener('change', (e) => {
        if (e.target.dataset.rerender !== undefined) {
          const role = roleOf(ctx.cat, w);
          w.profile.niveauIds = w.profile.niveauIds.filter((n) => role.niveauxDisponibles.includes(n));
          render(form);
        }
      });
      form.addEventListener('click', (e) => {
        const tb = e.target.closest('[data-tab]');
        if (tb) { tab = tb.dataset.tab; render(form); $('.settings-body', form).scrollTop = 0; return; }
        const b = e.target.closest('[data-op]');
        if (!b) return;
        const i = Number(b.dataset.i);
        const v = b.dataset.v;
        const tog = (arr, x) => (arr.includes(x) ? arr.filter((y) => y !== x) : [...arr, x]);
        switch (b.dataset.op) {
          case 'profile-niveau': w.profile.niveauIds = tog(w.profile.niveauIds, v); break;
          case 'group-niveau': w.groups[i].niveauIds = tog(w.groups[i].niveauIds, v); break;
          case 'group-add': w.groups.push({ id: uid('g'), nom: '', niveauIds: w.profile.niveauIds.length === 1 ? [...w.profile.niveauIds] : [] }); break;
          case 'group-del': w.groups.splice(i, 1); break;
          case 'period-add': {
            const last = w.timetable.periods.at(-1);
            const debut = last?.fin || '08:00';
            const [h, m] = debut.split(':').map(Number);
            const mins = Math.min(23 * 60 + 59, h * 60 + m + (v === 'periode' ? 60 : v === 'diner' ? 60 : 20));
            w.timetable.periods.push({ id: uid('p'), type: v, debut, fin: `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`, locked: v !== 'periode' });
            break;
          }
          case 'period-del': w.timetable.periods.splice(i, 1); break;
          case 'ex-add': w.calendarExceptions.push({ date: '', type: 'pedago', titre: '' }); break;
          case 'ex-del': w.calendarExceptions.splice(i, 1); break;
          case 'colors-reset': w.colors = {}; break;
          case 'block-add': w.customBlocks.push({ id: uid('perso'), nom: '', couleur: '#64748b', verrouillable: true }); break;
          case 'block-del': w.customBlocks.splice(i, 1); break;
          case 'tag-add': w.tagDefs.push({ id: uid('tag'), label: '', couleur: '#64748b' }); break;
          case 'tag-del': w.tagDefs.splice(i, 1); break;
          default: return;
        }
        render(form);
      });
    },
    onSubmit() {
      w.calendarExceptions = w.calendarExceptions.filter((e) => isValidISO(e.date));
      const periodIds = new Set(w.timetable.periods.filter((p) => p.type === 'periode').map((p) => p.id));
      const orphans = w.lessons.filter((l) => !periodIds.has(l.slotId)).length;
      if (orphans) return `${orphans} séance(s) utilisent une période supprimée ou changée en pause. Déplacez-les d'abord ou rétablissez la période.`;
      const tagIds = new Set(w.tagDefs.map((t) => t.id));
      const blockIds = new Set(w.customBlocks.map((b) => b.id));
      const removedBlocks = ctx.doc().customBlocks.filter((b) => !blockIds.has(b.id)).map((b) => b.id);
      if (w.lessons.some((l) => removedBlocks.includes(l.catalogId))) return 'Un bloc perso supprimé est encore utilisé par des séances.';
      w.lessons.forEach((l) => { l.tagIds = l.tagIds.filter((t) => tagIds.has(t)); });
      const { doc, errors } = normalizeDoc(w, ctx.cat);
      if (errors.length) return errors.slice(0, 3).join(' ');
      const r = ctx.run(() => doc, { undoLabel: 'paramètres', replace: true, success: 'Paramètres enregistrés.' });
      return r.ok || r.error;
    },
  });
}
