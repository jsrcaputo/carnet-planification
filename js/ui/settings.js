import { esc, uid } from '../util.js';
import { roleOf, shortNiveau, entryOf, isPrescolaire, cycleOfNiveau, profileSubjectIds } from '../catalog.js';
import {
  DAY_NAMES, isValidISO, addDays, weekday, periodMinutes, formatHours,
  quebecHolidays, holidayRanges, schoolDayCount, periodById,
} from '../calendar.js';
import { normalizeDoc, MAX_PERIODS, MIN_PERIODS, substitutionTemplateFor } from '../storage.js';
import { generateRoutine, stopRoutine, suggestedTemplate } from '../moves.js';
import { formDialog, confirmDialog, $ } from './dom.js';
import { subjectOptions } from './render.js';
import { icon } from './icons.js';

const TABS = [
  ['annee', 'Année et étapes', 'calendar'],
  ['profil', 'Profil et groupes', 'users'],
  ['horaire', 'Horaire', 'clock'],
  ['conges', 'Pédagos et congés', 'flag'],
  ['perso', 'Couleurs, blocs et tags', 'palette'],
  ['supp', 'Suppléance', 'print'],
];

const ONBOARD_FLOW = ['profil', 'conges', 'horaire'];

const SPECIALIST_PRESETS = [
  { nom: 'Éducation physique', couleur: '#ea580c' },
  { nom: 'Anglais', couleur: '#0ea5e9' },
  { nom: 'Musique', couleur: '#9333ea' },
  { nom: 'Arts plastiques', couleur: '#db2777' },
  { nom: 'Bibliothèque', couleur: '#0d9488' },
];

function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (const k of keys.slice(0, -1)) o = o[k];
  o[keys.at(-1)] = value;
}

function addExceptionRange(w, from, to, type, titre) {
  let d = from;
  let added = 0;
  while (d <= to) {
    if (weekday(d) <= 5) {
      w.calendarExceptions = w.calendarExceptions.filter((x) => x.date !== d);
      w.calendarExceptions.push({ date: d, type, titre });
      added++;
    }
    d = addDays(d, 1);
  }
  return added;
}

function meqHintHtml(cat, w) {
  if (isPrescolaire(cat, w)) return '';
  const nv = w.profile.niveauIds[0] || '';
  const cyc = cycleOfNiveau(nv) || 'c2';
  const grid = cat.grilleMatieresIndicative?.[cyc];
  if (!grid) return '';
  const cycleLabel = cyc === 'c1' ? '1er cycle (1re–2e)' : cyc === 'c2' ? '2e cycle (3e–4e)' : '3e cycle (5e–6e)';
  const parts = Object.entries(grid).map(([sid, hrs]) => {
    const e = entryOf(cat, w, sid);
    return `${e?.nom || sid} ~${hrs} h`;
  });
  return `<details class="meq-hint-details">
    <summary>${icon('info', 'ico ico-xs')}Repères indicatifs MEQ (${esc(cycleLabel)})</summary>
    <p>Grille-matières indicative du Régime pédagogique (hors spécialités non suivies ici) : ${esc(parts.join(' · '))}. À titre informatif uniquement — chaque école ajuste sa grille locale.</p>
  </details>`;
}

function templateHoursHtml(cat, w) {
  const totals = new Map();
  const groupTotals = new Map();
  let plannedMins = 0;
  let fixedMins = 0;
  for (const p of w.timetable.periods) {
    if (p.type !== 'periode') continue;
    const mins = periodMinutes(p);
    for (let j = 1; j <= 5; j++) {
      const t = w.timetable.template[`${j}-${p.id}`];
      if (!t?.catalogId) continue;
      const effMins = Math.round(mins * (t.freq === 'biweekly_a' || t.freq === 'biweekly_b' ? 0.5 : 1));
      if (t.locked) { fixedMins += effMins; continue; }
      plannedMins += effMins;
      totals.set(t.catalogId, (totals.get(t.catalogId) || 0) + effMins);
      if (w.groups.length > 1 && t.groupId) {
        groupTotals.set(t.groupId, (groupTotals.get(t.groupId) || 0) + effMins);
      }
    }
  }
  const totalAll = plannedMins + fixedMins;
  if (!totalAll) return meqHintHtml(cat, w);
  const items = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  const groupLine = groupTotals.size
    ? `<div style="width:100%;display:flex;flex-wrap:wrap;gap:.3rem;padding-top:.25rem;border-top:1px solid var(--line)">
        <span class="hint" style="margin:0;align-self:center">Par groupe :</span>
        ${[...groupTotals.entries()].map(([gid, m]) => {
          const g = w.groups.find((x) => x.id === gid);
          return `<span class="tt-hour-pill">${esc(g?.nom || 'Groupe')} · ${esc(formatHours(m))}</span>`;
        }).join('')}
      </div>`
    : '';
  return `<div class="tt-hours" aria-label="Temps hebdomadaire par matière">
    <span class="hint" style="margin:0;align-self:center"><strong>${esc(formatHours(plannedMins))} planifiées${fixedMins ? ` + ${esc(formatHours(fixedMins))} fixes = ${esc(formatHours(totalAll))}/sem.` : '/sem.'}</strong></span>
    ${items.map(([id, m]) => {
      const e = entryOf(cat, w, id);
      return `<span class="tt-hour-pill"><span class="chip-dot" style="--c:${esc(e.couleur)}"></span>${esc(e.nom)} · ${esc(formatHours(m))}</span>`;
    }).join('')}
    ${groupLine}
  </div>${meqHintHtml(cat, w)}`;
}

function syncProfileGroups(w) {
  const allowed = new Set(w.profile.niveauIds);
  if (w.groups.length === 1) {
    w.groups[0].niveauIds = [...w.profile.niveauIds];
    return;
  }
  if (allowed.size) {
    for (const g of w.groups) g.niveauIds = g.niveauIds.filter((n) => allowed.has(n));
  }
}

function tabHtml(ctx, w, tab) {
  const { cat } = ctx;
  if (tab === 'annee') {
    return `<div class="section-card">
      <div class="ld-card-title">${icon('calendar', 'ico ico-sm')}Calendrier scolaire</div>
      <div class="form-grid">
        <label class="field span-2">Libellé de l'année <input data-bind="year.libelle" value="${esc(w.year.libelle)}" placeholder="Ex. : 2026-2027"></label>
        <label class="field">Début de l'année <input type="date" data-bind="year.debut" value="${esc(w.year.debut)}"></label>
        <label class="field">Fin de l'année <input type="date" data-bind="year.fin" value="${esc(w.year.fin)}"></label>
      </div>
    </div>
    <div class="section-card">
      <div class="ld-card-title">${icon('chart', 'ico ico-sm')}Les 3 étapes</div>
      <div class="form-grid">
        ${w.year.terms.map((t, i) => `<label class="field">Étape ${i + 1} — début <input type="date" data-bind="year.terms.${i}.debut" value="${esc(t.debut)}"></label>
          <label class="field">Étape ${i + 1} — fin <input type="date" data-bind="year.terms.${i}.fin" value="${esc(t.fin)}"></label>`).join('')}
      </div>
      <p class="hint" style="margin:0">Les 3 étapes doivent se suivre sans chevauchement. Modifier le début ou la fin de l'année ajuste automatiquement les bornes des étapes 1 et 3 si elles coïncidaient.</p>
    </div>`;
  }
  if (tab === 'profil') {
    const role = roleOf(cat, w);
    const singleGroup = w.groups.length === 1 && !role?.multiGroupes;
    const activeNiv = new Set(w.profile.niveauIds.length ? w.profile.niveauIds : role?.niveauxDisponibles || []);
    const activeSubjIds = new Set(profileSubjectIds(cat, w));
    const hasCustomSubjects = Array.isArray(w.profile.subjectIds) && w.profile.subjectIds.length > 0;
    const availSubjects = cat.subjects.filter((s) => s.niveaux.some((n) => activeNiv.has(n)) || activeSubjIds.has(s.id));
    const specialists = w.customBlocks.map((b, i) => ({ b, i })).filter(({ b }) => b.specialist);
    const existingSpecNames = new Set(w.customBlocks.map((b) => b.nom.trim().toLowerCase()));
    const availPresets = SPECIALIST_PRESETS.filter((p) => !existingSpecNames.has(p.nom.toLowerCase()));

    return `<div class="section-card">
      <div class="ld-card-title">${icon('users', 'ico ico-sm')}Profil enseignant</div>
      <div class="form-grid">
        <label class="field span-2">Profil
          <select data-bind="profile.roleId" data-rerender>${cat.roles.map((r) => `<option value="${esc(r.id)}" ${r.id === w.profile.roleId ? 'selected' : ''}>${esc(r.nom)}</option>`).join('')}</select></label>
        <fieldset class="field span-2"><legend>Niveau(x) enseigné(s)</legend><div class="chips">
          ${(role?.niveauxDisponibles || []).map((nv) => `<button type="button" class="chip" data-op="profile-niveau" data-v="${esc(nv)}" aria-pressed="${w.profile.niveauIds.includes(nv)}">${esc(cat.niveaux.find((n) => n.id === nv)?.nom || nv)}</button>`).join('')}
        </div></fieldset>
        <fieldset class="field span-2">
          <legend>Matières que j’enseigne ${hasCustomSubjects ? `<button type="button" class="link-btn" style="font-size:.75rem;margin-left:.45rem" data-op="profile-subjects-reset">Réinitialiser selon le profil</button>` : ''}</legend>
          <div class="chips">
            ${availSubjects.map((s) => {
              const e = entryOf(cat, w, s.id);
              const on = activeSubjIds.has(s.id);
              return `<button type="button" class="chip" data-op="profile-subject" data-v="${esc(s.id)}" aria-pressed="${on}" style="--c:${esc(e?.couleur || s.couleur)}"><span class="chip-dot"></span><span>${esc(s.nom)}</span></button>`;
            }).join('')}
          </div>
          <small class="hint">Cliquez pour activer ou retirer les matières de votre tâche (sélecteurs et suivi annuel).</small>
        </fieldset>
      </div>
    </div>
    <div class="section-card">
      <div class="ld-card-title">${icon('lock', 'ico ico-sm')}Spécialistes (hors de ma tâche)</div>
      <p class="hint" style="margin:0">Ajoutez à la main les spécialistes que vous n’enseignez pas pour l’année, avec leur couleur. Placez-les ensuite dans l’onglet <strong>Horaire</strong> (chaque semaine ou 1 semaine sur 2).</p>
      ${availPresets.length ? `<div class="chips">${availPresets.map((p) => `<button type="button" class="chip" data-op="spec-preset" data-name="${esc(p.nom)}" data-col="${esc(p.couleur)}" style="--c:${esc(p.couleur)}"><span class="chip-dot"></span><span>+ ${esc(p.nom)}</span></button>`).join('')}</div>` : ''}
      <ul class="edit-list">${specialists.map(({ b, i }) => `<li>
        <input type="color" data-bind="customBlocks.${i}.couleur" value="${esc(b.couleur)}" aria-label="Couleur du spécialiste">
        <input data-bind="customBlocks.${i}.nom" value="${esc(b.nom)}" placeholder="Ex. : Éducation physique, Anglais…" aria-label="Nom du spécialiste">
        <button type="button" class="icon-btn btn-sm is-danger" data-op="block-del" data-i="${i}" aria-label="Supprimer le spécialiste">${icon('trash', 'ico ico-sm')}</button></li>`).join('') || '<li class="hint">Aucun spécialiste hors tâche ajouté.</li>'}</ul>
      <div><button type="button" class="btn btn-ghost btn-sm" data-op="spec-add">${icon('plus', 'ico ico-sm')}Ajouter un spécialiste</button></div>
    </div>
    <div class="section-card">
      <div class="ld-card-title">${icon('users', 'ico ico-sm')}Groupes ${role?.multiGroupes ? '(spécialiste : 1 groupe par classe visitée)' : ''}</div>
      <ul class="edit-list">${w.groups.map((g, i) => `<li>
        <input data-bind="groups.${i}.nom" value="${esc(g.nom)}" placeholder="Nom du groupe (ex. 4e — 402)" aria-label="Nom du groupe">
        ${singleGroup
          ? `<span class="hint" style="margin:0">Suit automatiquement le niveau du profil</span>`
          : `<span class="chips">${(w.profile.niveauIds.length ? w.profile.niveauIds : role?.niveauxDisponibles || []).map((nv) => `<button type="button" class="chip" data-op="group-niveau" data-i="${i}" data-v="${esc(nv)}" aria-pressed="${g.niveauIds.includes(nv)}">${esc(shortNiveau(nv))}</button>`).join('')}</span>`}
        ${w.groups.length > 1 ? `<button type="button" class="icon-btn btn-sm is-danger" data-op="group-del" data-i="${i}" aria-label="Supprimer le groupe">${icon('trash', 'ico ico-sm')}</button>` : ''}</li>`).join('')}</ul>
      <div><button type="button" class="btn btn-ghost btn-sm" data-op="group-add">${icon('plus', 'ico ico-sm')}Ajouter un groupe</button></div>
      <p class="hint" style="margin:0">Aucune donnée d'élève : seulement un nom de groupe ou numéro de local.</p>
    </div>`;
  }
  if (tab === 'horaire') {
    const count = w.timetable.periods.filter((p) => p.type === 'periode').length;
    const multiGroup = w.groups.length > 1;
    const hasTpl = Object.values(w.timetable.template).some((t) => t?.catalogId);
    const usedPeriods = new Set([...w.lessons.map((l) => l.slotId), ...w.routines.map((r) => r.slotId)]);
    let n = 0;
    return `<div style="display:flex;align-items:center;justify-content:space-between;gap:.5rem;flex-wrap:wrap">
        <p class="hint" style="margin:0">${count} période(s) — de ${MIN_PERIODS} à ${MAX_PERIODS}. Verrouillez un bloc fixe (ex. spécialiste) et choisissez <strong>1/2 sem. (A/B)</strong> pour les spécialistes aux 2 semaines (Sem. A dès la rentrée).</p>
        <div class="toolbar-actions">
          <button type="button" class="btn ${hasTpl ? 'btn-ghost' : 'btn-primary'} btn-sm" data-op="tpl-suggest">${icon('sparkles', 'ico ico-sm')}Suggérer un horaire-type</button>
          <button type="button" class="btn btn-ghost btn-sm" data-op="tpl-copy-mon" title="Copie les matières du lundi vers mardi–vendredi">${icon('copy', 'ico ico-sm')}Lundi → mar–ven</button>
        </div>
      </div>
      <div data-tt-hours-wrap>${templateHoursHtml(cat, w)}</div>
      <div class="table-scroll"><table class="tt-table">
        <colgroup><col class="tt-col-label"><col class="tt-col-time"><col><col><col><col><col><col class="tt-col-del"></colgroup>
        <thead><tr><th>Ligne</th><th>Horaire</th>${DAY_NAMES.map((d) => `<th>${d}</th>`).join('')}<th></th></tr></thead><tbody>
      ${w.timetable.periods.map((p, i) => {
        const label = p.type === 'periode' ? `P${++n}` : p.type === 'diner' ? 'Dîner' : 'Récré';
        const used = p.type === 'periode' && usedPeriods.has(p.id);
        return `<tr class="${p.type !== 'periode' ? 'pause' : ''}">
          <td><strong>${label}</strong></td>
          <td><div class="tt-time-stack">
            <input type="time" data-bind="timetable.periods.${i}.debut" value="${esc(p.debut)}" aria-label="${label} début">
            <input type="time" data-bind="timetable.periods.${i}.fin" value="${esc(p.fin)}" aria-label="${label} fin">
          </div></td>
          ${p.type === 'periode' ? [1, 2, 3, 4, 5].map((j) => {
            const k = `${j}-${p.id}`;
            const t = w.timetable.template[k] || {};
            const e = t.catalogId ? entryOf(cat, w, t.catalogId) : null;
            const tdCls = [e && 'has-subj', t.locked && 'is-locked'].filter(Boolean).join(' ');
            return `<td class="${tdCls}" ${e ? `style="--c:${esc(e.couleur)}"` : ''}><div class="tt-cell-stack">
              <div class="tt-cell-top">
                <select data-tpl="${k}" data-field="catalogId" aria-label="${DAY_NAMES[j - 1]} ${label}">${subjectOptions(cat, w, t.catalogId || '', { empty: '—' })}</select>
                <button type="button" class="tt-lock ${t.locked ? 'is-locked' : ''}" data-op="tpl-lock" data-v="${k}" aria-pressed="${!!t.locked}" title="${t.locked ? 'Bloc fixe verrouillé — cliquer pour déverrouiller' : 'Verrouiller cette case (bloc fixe)'}">${icon(t.locked ? 'lock' : 'unlock', 'ico ico-xs')}</button>
              </div>
              ${t.catalogId ? `<select class="tt-freq-sel" data-tpl="${k}" data-field="freq" aria-label="Fréquence ${DAY_NAMES[j - 1]} ${label}">
                <option value="weekly" ${t.freq !== 'biweekly_a' && t.freq !== 'biweekly_b' ? 'selected' : ''}>Chaque sem.</option>
                <option value="biweekly_a" ${t.freq === 'biweekly_a' ? 'selected' : ''}>1/2 sem. (A)</option>
                <option value="biweekly_b" ${t.freq === 'biweekly_b' ? 'selected' : ''}>1/2 sem. (B)</option>
              </select>` : ''}
              ${t.locked ? `<input class="tt-note-in" data-tpl="${k}" data-field="note" value="${esc(t.note || '')}" placeholder="Note fixe (ex. local 104)" aria-label="Note bloc fixe ${DAY_NAMES[j - 1]} ${label}">` : ''}
              ${multiGroup && !t.locked ? `<select class="tt-group-sel" data-tpl="${k}" data-field="groupId" aria-label="Groupe ${DAY_NAMES[j - 1]} ${label}"><option value="">Tous groupes</option>${w.groups.map((g) => `<option value="${esc(g.id)}" ${g.id === t.groupId ? 'selected' : ''}>${esc(g.nom || 'Groupe')}</option>`).join('')}</select>` : ''}
            </div></td>`;
          }).join('') : `<td colspan="5" class="hint" style="margin:0">Pause (toujours bloquée à la planification)</td>`}
          <td><button type="button" class="icon-btn btn-sm is-danger" data-op="period-del" data-i="${i}" title="${used ? 'Période utilisée par des séances ou routines' : 'Supprimer la ligne'}" aria-label="Supprimer la ligne">${icon('trash', 'ico ico-sm')}</button></td></tr>`;
      }).join('')}</tbody></table></div>
      <div class="toolbar-actions">
        <button type="button" class="btn btn-ghost btn-sm" data-op="period-add" data-v="periode" ${count >= MAX_PERIODS ? 'disabled' : ''}>${icon('plus', 'ico ico-sm')}Période</button>
        <button type="button" class="btn btn-ghost btn-sm" data-op="period-add" data-v="recreation">${icon('plus', 'ico ico-sm')}Récréation</button>
        <button type="button" class="btn btn-ghost btn-sm" data-op="period-add" data-v="diner">${icon('plus', 'ico ico-sm')}Dîner</button>
      </div>
      ${w.routines.length ? `<div class="section-card">
        <div class="ld-card-title">${icon('repeat', 'ico ico-sm')}Routines hebdomadaires actives (${w.routines.length})</div>
        <ul class="edit-list">${w.routines.map((rt) => {
          const occ = w.lessons.filter((l) => l.routineId === rt.id).length;
          const p = periodById(w, rt.slotId);
          const e = entryOf(cat, w, rt.model?.catalogId);
          return `<li>
            <span style="flex:1 1 200px"><strong>${esc(rt.model?.titre || e?.nom || 'Routine')}</strong> · ${esc(DAY_NAMES[rt.jour - 1] || '')} ${esc(p ? `${p.debut}–${p.fin}` : '')} <small class="hint">(${occ} séance(s))</small></span>
            <button type="button" class="btn btn-ghost btn-sm" data-op="rt-gen" data-v="${esc(rt.id)}">${icon('refresh', 'ico ico-xs')}Regénérer</button>
            <button type="button" class="icon-btn btn-sm is-danger" data-op="rt-stop" data-v="${esc(rt.id)}" title="Arrêter cette routine" aria-label="Arrêter la routine">${icon('trash', 'ico ico-sm')}</button>
          </li>`;
        }).join('')}</ul>
      </div>` : ''}`;
  }
  if (tab === 'conges') {
    const list = [...w.calendarExceptions].map((e, i) => ({ e, i })).sort((a, b) => a.e.date.localeCompare(b.e.date));
    const daysCount = schoolDayCount(w);
    const { fetes, relache } = holidayRanges(w.year.debut, w.year.fin);
    return `<div class="section-card">
        <div class="ld-card-title">${icon('calendar', 'ico ico-sm')}Ajouter une plage (Fêtes, relâche…) ou les fériés</div>
        <div class="range-box" data-no-enter>
          <label class="field">Du <input type="date" name="rangeFrom" min="${esc(w.year.debut)}" max="${esc(w.year.fin)}"></label>
          <label class="field">Au <input type="date" name="rangeTo" min="${esc(w.year.debut)}" max="${esc(w.year.fin)}"></label>
          <label class="field">Type <select name="rangeType"><option value="conge">Congé</option><option value="pedago">Pédagogique</option></select></label>
          <label class="field" style="flex:1 1 180px">Titre <input name="rangeTitle" placeholder="Ex. : Fêtes, Relâche…"></label>
          <button type="button" class="btn btn-primary btn-sm" data-op="ex-range">${icon('plus', 'ico ico-sm')}Ajouter la plage</button>
        </div>
        <div class="toolbar-actions">
          <button type="button" class="btn btn-ghost btn-sm" data-op="ex-add">${icon('plus', 'ico ico-sm')}Ajouter 1 journée</button>
          <button type="button" class="btn btn-ghost btn-sm" data-op="ex-qc">${icon('calendar', 'ico ico-sm')}Fériés québécois</button>
          ${fetes ? `<button type="button" class="btn btn-ghost btn-sm" data-op="ex-fetes">${icon('plus', 'ico ico-sm')}Congé des Fêtes</button>` : ''}
          ${relache ? `<button type="button" class="btn btn-ghost btn-sm" data-op="ex-relache">${icon('plus', 'ico ico-sm')}Semaine de relâche</button>` : ''}
        </div>
      </div>
      <div class="section-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:.5rem;flex-wrap:wrap">
          <div class="ld-card-title">${icon('flag', 'ico ico-sm')}Journées inscrites (${list.length})</div>
          <span class="school-days-pill num">${daysCount} jours de classe · repère 180 j.</span>
        </div>
        <ul class="edit-list">${list.map(({ e, i }) => `<li>
          <input type="date" data-bind="calendarExceptions.${i}.date" value="${esc(e.date)}" aria-label="Date">
          <select data-bind="calendarExceptions.${i}.type" aria-label="Type"><option value="pedago" ${e.type === 'pedago' ? 'selected' : ''}>Pédagogique</option><option value="conge" ${e.type === 'conge' ? 'selected' : ''}>Congé</option></select>
          <input data-bind="calendarExceptions.${i}.titre" value="${esc(e.titre)}" placeholder="Titre (facultatif)" aria-label="Titre">
          <button type="button" class="icon-btn btn-sm is-danger" data-op="ex-del" data-i="${i}" aria-label="Retirer">${icon('trash', 'ico ico-sm')}</button></li>`).join('') || '<li class="hint">Aucune journée pédagogique ou congé.</li>'}</ul>
      </div>`;
  }
  if (tab === 'perso') {
    const ids = [...new Set([...profileSubjectIds(cat, w), ...cat.subjects.filter((s) => s.niveaux.some((n) => w.profile.niveauIds.includes(n))).map((s) => s.id), ...cat.blocks.filter((b) => !b.separateur).map((b) => b.id)])];
    const otherBlocks = w.customBlocks.map((b, i) => ({ b, i })).filter(({ b }) => !b.specialist);
    return `<div class="section-card">
        <div class="ld-card-title">${icon('palette', 'ico ico-sm')}Couleurs par matière et bloc</div>
        <div class="color-grid">${ids.map((id) => { const e = entryOf(cat, w, id); return `<label class="color-item" style="--c:${esc(e.couleur)}"><input type="color" data-color="${esc(id)}" value="${esc(e.couleur)}"> <span>${esc(e.nom)}</span><span class="color-hex">${esc(e.couleur)}</span></label>`; }).join('')}</div>
        <div><button type="button" class="btn btn-ghost btn-sm" data-op="colors-reset">${icon('refresh', 'ico ico-sm')}Couleurs d'origine</button></div>
      </div>
      <div class="section-card">
        <div class="ld-card-title">${icon('grid', 'ico ico-sm')}Blocs personnalisés</div>
        <ul class="edit-list">${otherBlocks.map(({ b, i }) => `<li>
          <input type="color" data-bind="customBlocks.${i}.couleur" value="${esc(b.couleur)}" aria-label="Couleur">
          <input data-bind="customBlocks.${i}.nom" value="${esc(b.nom)}" placeholder="Nom du bloc" aria-label="Nom du bloc">
          <button type="button" class="icon-btn btn-sm is-danger" data-op="block-del" data-i="${i}" aria-label="Supprimer le bloc">${icon('trash', 'ico ico-sm')}</button></li>`).join('') || '<li class="hint">Aucun bloc personnalisé.</li>'}</ul>
        <div><button type="button" class="btn btn-ghost btn-sm" data-op="block-add">${icon('plus', 'ico ico-sm')}Ajouter un bloc perso</button></div>
        <p class="hint" style="margin:0">Les spécialistes hors tâche se gèrent dans l’onglet <strong>Profil et groupes</strong>.</p>
      </div>
      <div class="section-card">
        <div class="ld-card-title">${icon('tag', 'ico ico-sm')}Tags</div>
        <ul class="edit-list">${w.tagDefs.map((t, i) => `<li>
          <input type="color" data-bind="tagDefs.${i}.couleur" value="${esc(t.couleur)}" aria-label="Couleur">
          <input data-bind="tagDefs.${i}.label" value="${esc(t.label)}" placeholder="Libellé" aria-label="Libellé du tag">
          ${t.id === 'evaluation' ? '<small class="hint">compte dans les évaluations</small>' : `<button type="button" class="icon-btn btn-sm is-danger" data-op="tag-del" data-i="${i}" aria-label="Supprimer le tag">${icon('trash', 'ico ico-sm')}</button>`}</li>`).join('')}</ul>
        <div><button type="button" class="btn btn-ghost btn-sm" data-op="tag-add">${icon('plus', 'ico ico-sm')}Ajouter un tag</button></div>
      </div>`;
  }
  return `<div class="section-card">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:.5rem;flex-wrap:wrap">
      <div class="ld-card-title">${icon('print', 'ico ico-sm')}Bloc fixe de suppléance</div>
      <button type="button" class="btn btn-ghost btn-sm" data-op="sub-tpl">${icon('note', 'ico ico-sm')}Insérer un canevas type</button>
    </div>
    <label class="field">Texte imprimé en tête de chaque feuille de suppléance
      <textarea data-bind="substitutionBlock" rows="10" placeholder="Local, routines, départs / SDG, gestion de classe, plan B…">${esc(w.substitutionBlock)}</textarea>
    </label>
    <p class="hint" style="margin:0">Aucune donnée nominative d'élève. Les notes privées des séances ne sont jamais imprimées ni copiées.</p>
  </div>`;
}

export async function openSettings(ctx, startTab = 'annee', { onboarding = false } = {}) {
  const w = structuredClone(ctx.doc());
  const initialJson = JSON.stringify(w);
  let tab = startTab;
  const flowIdx = ONBOARD_FLOW.indexOf(startTab);
  const nextOnboardTab = onboarding && flowIdx >= 0 && flowIdx < ONBOARD_FLOW.length - 1 ? ONBOARD_FLOW[flowIdx + 1] : null;

  const render = (form) => {
    const body = $('.settings-body', form);
    const scroll = body.scrollTop;
    $('.tabs', form).innerHTML = TABS.map(([id, label, ico]) => `<button type="button" role="tab" class="tab" data-tab="${id}" aria-selected="${id === tab}">${icon(ico, 'ico ico-sm')}${label}</button>`).join('');
    body.innerHTML = tabHtml(ctx, w, tab);
    body.scrollTop = scroll;
  };

  const res = await formDialog({
    title: 'Paramètres',
    wide: true,
    className: 'settings-dialog',
    body: '<div class="tabs" role="tablist"></div><div class="settings-body"></div>',
    isDirty: () => JSON.stringify(w) !== initialJson,
    actions: [
      { label: 'Annuler', value: 'cancel' },
      ...(nextOnboardTab
        ? [
          { label: 'Enregistrer', value: 'ok', icon: icon('check', 'ico ico-sm') },
          { label: 'Enregistrer et suivant', value: 'next', primary: true, icon: icon('arrowRight', 'ico ico-sm') },
        ]
        : [{ label: 'Enregistrer', value: 'ok', primary: true, icon: icon('check', 'ico ico-sm') }]),
    ],
    onMount(form, _, showError) {
      render(form);
      const refreshHours = () => {
        if (tab !== 'horaire') return;
        const wrap = $('[data-tt-hours-wrap]', form);
        if (wrap) wrap.innerHTML = templateHoursHtml(ctx.cat, w);
      };
      form.addEventListener('input', (e) => {
        const t = e.target;
        showError('');
        if (t.dataset.bind) {
          const prev = t.dataset.bind === 'year.debut' ? w.year.debut : t.dataset.bind === 'year.fin' ? w.year.fin : null;
          setPath(w, t.dataset.bind, t.value);
          if (t.dataset.bind === 'year.debut' && w.year.terms[0] && w.year.terms[0].debut === prev) {
            w.year.terms[0].debut = t.value;
            const el = form.querySelector('[data-bind="year.terms.0.debut"]');
            if (el) el.value = t.value;
          }
          if (t.dataset.bind === 'year.fin' && w.year.terms[2] && w.year.terms[2].fin === prev) {
            w.year.terms[2].fin = t.value;
            const el = form.querySelector('[data-bind="year.terms.2.fin"]');
            if (el) el.value = t.value;
          }
          if (t.dataset.bind.startsWith('timetable.periods.')) refreshHours();
        }
        if (t.dataset.color) {
          w.colors[t.dataset.color] = t.value;
          const item = t.closest('.color-item');
          if (item) {
            item.style.setProperty('--c', t.value);
            const hx = item.querySelector('.color-hex');
            if (hx) hx.textContent = t.value;
          }
        }
        if (t.dataset.tpl) {
          const cell = w.timetable.template[t.dataset.tpl] || { catalogId: '', locked: false, groupId: '' };
          const prevCatalog = cell.catalogId;
          const val = t.type === 'checkbox' ? t.checked : t.value;
          if (t.dataset.field === 'freq') {
            if (val === 'weekly') delete cell.freq;
            else cell.freq = val;
          } else {
            cell[t.dataset.field] = val;
          }
          w.timetable.template[t.dataset.tpl] = cell;
          if (t.dataset.field === 'catalogId') {
            const eSub = cell.catalogId ? entryOf(ctx.cat, w, cell.catalogId) : null;
            if (eSub?.specialist && !cell.locked) cell.locked = true;
            if (Boolean(prevCatalog) !== Boolean(cell.catalogId) || eSub?.specialist) {
              const key = t.dataset.tpl;
              render(form);
              form.querySelector(`[data-tpl="${CSS.escape(key)}"][data-field="catalogId"]`)?.focus({ preventScroll: true });
              return;
            }
            const td = t.closest('td');
            if (td) {
              td.classList.toggle('has-subj', Boolean(eSub));
              if (eSub) td.style.setProperty('--c', eSub.couleur);
              else td.style.removeProperty('--c');
            }
          }
          refreshHours();
        }
      });
      form.addEventListener('change', (e) => {
        if (e.target.dataset.rerender !== undefined) {
          const role = roleOf(ctx.cat, w);
          w.profile.subjectIds = [];
          w.profile.niveauIds = w.profile.niveauIds.filter((n) => role.niveauxDisponibles.includes(n));
          if (!w.profile.niveauIds.length && role.niveauxDisponibles.length) w.profile.niveauIds = [role.niveauxDisponibles[0]];
          syncProfileGroups(w);
          render(form);
        }
      });
      form.addEventListener('click', async (e) => {
        const tb = e.target.closest('[data-tab]');
        if (tb) { tab = tb.dataset.tab; showError(''); render(form); $('.settings-body', form).scrollTop = 0; return; }
        const b = e.target.closest('[data-op]');
        if (!b) return;
        showError('');
        const i = Number(b.dataset.i);
        const v = b.dataset.v;
        const tog = (arr, x) => (arr.includes(x) ? arr.filter((y) => y !== x) : [...arr, x]);
        switch (b.dataset.op) {
          case 'profile-niveau':
            w.profile.niveauIds = tog(w.profile.niveauIds, v);
            syncProfileGroups(w);
            break;
          case 'profile-subject': {
            const cur = profileSubjectIds(ctx.cat, w);
            const next = tog(cur, v);
            if (!next.length) {
              showError('Gardez au moins une matière enseignée dans votre profil.');
              return;
            }
            w.profile.subjectIds = next;
            break;
          }
          case 'profile-subjects-reset':
            w.profile.subjectIds = [];
            break;
          case 'spec-preset':
            w.customBlocks.push({
              id: uid('spec'),
              nom: b.dataset.name || 'Spécialiste',
              couleur: b.dataset.col || '#ea580c',
              verrouillable: true,
              specialist: true,
            });
            break;
          case 'spec-add': {
            w.customBlocks.push({ id: uid('spec'), nom: '', couleur: '#ea580c', verrouillable: true, specialist: true });
            render(form);
            form.querySelector(`[data-bind="customBlocks.${w.customBlocks.length - 1}.nom"]`)?.focus();
            return;
          }
          case 'group-niveau': w.groups[i].niveauIds = tog(w.groups[i].niveauIds, v); break;
          case 'group-add': {
            w.groups.push({ id: uid('g'), nom: '', niveauIds: w.profile.niveauIds.length === 1 ? [...w.profile.niveauIds] : [] });
            render(form);
            form.querySelector(`[data-bind="groups.${w.groups.length - 1}.nom"]`)?.focus();
            return;
          }
          case 'group-del': {
            const gid = w.groups[i]?.id;
            if (gid && w.lessons.some((l) => l.groupId === gid)) {
              showError('Ce groupe est encore utilisé par des séances. Réassignez ou supprimez ces séances d’abord.');
              return;
            }
            w.groups.splice(i, 1);
            if (gid) {
              for (const cell of Object.values(w.timetable.template)) if (cell.groupId === gid) cell.groupId = '';
              w.annualTargets = w.annualTargets.filter((t) => t.groupId !== gid);
            }
            break;
          }
          case 'tpl-lock': {
            const cell = w.timetable.template[v] || { catalogId: '', locked: false, groupId: '' };
            cell.locked = !cell.locked;
            w.timetable.template[v] = cell;
            break;
          }
          case 'tpl-suggest': {
            const hasExisting = Object.values(w.timetable.template).some((t) => t?.catalogId);
            if (hasExisting) {
              const ok = await confirmDialog('Remplacer votre horaire-type actuel par un horaire de départ adapté à votre profil ?', {
                title: 'Suggérer un horaire-type', ok: 'Remplacer l’horaire-type',
                details: '<p class="hint">Vos séances déjà placées dans le calendrier ne sont pas touchées.</p>',
              });
              if (!ok) return;
            }
            w.timetable.template = suggestedTemplate(ctx.cat, w);
            ctx.toast('Horaire-type suggéré — ajustez-le selon votre école.');
            break;
          }
          case 'tpl-copy-mon': {
            const monEntries = w.timetable.periods
              .filter((p) => p.type === 'periode')
              .map((p) => ({ pid: p.id, cell: w.timetable.template[`1-${p.id}`] }))
              .filter((x) => x.cell?.catalogId);
            if (!monEntries.length) {
              showError('Remplissez d’abord au moins une case du lundi pour la copier.');
              return;
            }
            const overwrite = w.timetable.periods
              .filter((p) => p.type === 'periode')
              .some((p) => [2, 3, 4, 5].some((j) => w.timetable.template[`${j}-${p.id}`]?.catalogId));
            if (overwrite) {
              const ok = await confirmDialog('Écraser les cases déjà remplies du mardi au vendredi avec celles du lundi ?', {
                title: 'Copier lundi → mar–ven', ok: 'Copier sur mar–ven',
              });
              if (!ok) return;
            }
            for (const { pid, cell } of monEntries) {
              for (let j = 2; j <= 5; j++) {
                w.timetable.template[`${j}-${pid}`] = structuredClone(cell);
              }
            }
            ctx.toast('Lundi copié vers mardi à vendredi.');
            break;
          }
          case 'period-add': {
            const last = w.timetable.periods.at(-1);
            const debut = last?.fin || '08:00';
            const [h, m] = debut.split(':').map(Number);
            const mins = Math.min(23 * 60 + 59, h * 60 + m + (v === 'periode' ? 60 : v === 'diner' ? 60 : 20));
            w.timetable.periods.push({ id: uid('p'), type: v, debut, fin: `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`, locked: v !== 'periode' });
            break;
          }
          case 'period-del': {
            const p = w.timetable.periods[i];
            if (p && p.type === 'periode') {
              const lCount = w.lessons.filter((l) => l.slotId === p.id).length;
              const rCount = w.routines.filter((r) => r.slotId === p.id).length;
              if (lCount || rCount) {
                showError(`Impossible de supprimer cette période : elle est utilisée par ${lCount ? `${lCount} séance(s)` : ''}${lCount && rCount ? ' et ' : ''}${rCount ? `${rCount} routine(s)` : ''}.`);
                return;
              }
            }
            w.timetable.periods.splice(i, 1);
            break;
          }
          case 'rt-gen': {
            const rt = w.routines.find((x) => x.id === v);
            if (rt) {
              const r = generateRoutine(w, rt);
              ctx.toast(`Routine regénérée : ${r.created} séance(s) ajoutée(s)${r.skipped ? `, ${r.skipped} ignorée(s)` : ''}.`);
            }
            break;
          }
          case 'rt-stop':
            stopRoutine(w, v, w.year.debut);
            ctx.toast('Routine arrêtée (séances planifiées retirées).');
            break;
          case 'ex-add': w.calendarExceptions.push({ date: '', type: 'pedago', titre: '' }); break;
          case 'ex-range': {
            const from = form.rangeFrom?.value;
            const to = form.rangeTo?.value;
            const type = form.rangeType?.value === 'pedago' ? 'pedago' : 'conge';
            const titre = (form.rangeTitle?.value || '').trim();
            if (!isValidISO(from) || !isValidISO(to) || from > to) {
              showError('Choisissez une date de début et de fin valide pour la plage.');
              return;
            }
            const added = addExceptionRange(w, from, to, type, titre);
            ctx.toast(`${added} journée(s) ajoutée(s) (hors fins de semaine).`);
            break;
          }
          case 'ex-qc': {
            const hols = quebecHolidays(w.year.debut, w.year.fin);
            let added = 0;
            for (const h of hols) {
              if (!w.calendarExceptions.some((x) => x.date === h.date)) {
                w.calendarExceptions.push({ date: h.date, type: 'conge', titre: h.titre });
                added++;
              }
            }
            ctx.toast(added ? `${added} jour(s) férié(s) québécois ajouté(s).` : 'Les fériés québécois sont déjà inscrits.');
            break;
          }
          case 'ex-fetes': {
            const { fetes } = holidayRanges(w.year.debut, w.year.fin);
            if (fetes) {
              const added = addExceptionRange(w, fetes.from, fetes.to, 'conge', fetes.titre);
              ctx.toast(`Congé des Fêtes ajouté (${added} jours de semaine).`);
            }
            break;
          }
          case 'ex-relache': {
            const { relache } = holidayRanges(w.year.debut, w.year.fin);
            if (relache) {
              const added = addExceptionRange(w, relache.from, relache.to, 'conge', relache.titre);
              ctx.toast(`Semaine de relâche ajoutée (${added} jours).`);
            }
            break;
          }
          case 'ex-del': w.calendarExceptions.splice(i, 1); break;
          case 'colors-reset': w.colors = {}; break;
          case 'block-add': w.customBlocks.push({ id: uid('perso'), nom: '', couleur: '#64748b', verrouillable: true, specialist: false }); break;
          case 'block-del': w.customBlocks.splice(i, 1); break;
          case 'tag-add': w.tagDefs.push({ id: uid('tag'), label: '', couleur: '#64748b' }); break;
          case 'tag-del': w.tagDefs.splice(i, 1); break;
          case 'sub-tpl': {
            const tpl = substitutionTemplateFor(w.profile.roleId);
            w.substitutionBlock = w.substitutionBlock.trim() ? `${w.substitutionBlock.trim()}\n\n${tpl}` : tpl;
            break;
          }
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
      const rtOrphans = w.routines.filter((r) => !periodIds.has(r.slotId)).length;
      if (rtOrphans) return `${rtOrphans} routine(s) utilisent une période supprimée. Arrêtez-les d'abord dans l'onglet Horaire.`;
      const tagIds = new Set(w.tagDefs.map((t) => t.id));
      const blockIds = new Set(w.customBlocks.map((b) => b.id));
      const removedBlocks = ctx.doc().customBlocks.filter((b) => !blockIds.has(b.id)).map((b) => b.id);
      if (removedBlocks.length) {
        const usedInLessons = w.lessons.some((l) => removedBlocks.includes(l.catalogId) || l.linkedCatalogIds.some((x) => removedBlocks.includes(x)));
        const usedInTemplate = Object.values(w.timetable.template).some((t) => removedBlocks.includes(t.catalogId));
        const usedInRoutines = w.routines.some((r) => removedBlocks.includes(r.model?.catalogId));
        const usedInIdeas = w.ideas.some((x) => removedBlocks.includes(x.catalogId));
        if (usedInLessons || usedInTemplate || usedInRoutines || usedInIdeas) {
          return 'Un bloc perso supprimé est encore utilisé (séance, horaire-type, routine ou idée).';
        }
      }
      w.lessons.forEach((l) => { l.tagIds = l.tagIds.filter((t) => tagIds.has(t)); });
      const { doc, errors } = normalizeDoc(w, ctx.cat);
      if (errors.length) return errors.slice(0, 3).join(' ');
      const r = ctx.run(() => doc, { undoLabel: 'paramètres', replace: true, success: 'Paramètres enregistrés.' });
      return r.ok || r.error;
    },
  });

  if (res?.action === 'next' && nextOnboardTab) {
    await openSettings(ctx, nextOnboardTab, { onboarding: true });
  }
}
