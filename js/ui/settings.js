import { esc, uid } from '../util.js';
import { roleOf, shortNiveau, entryOf, profileSubjectIds, groupSubjectIds, selectableEntries } from '../catalog.js';
import {
  DAY_NAMES, isValidISO, addDays, weekday, periodMinutes, formatHours, formatDate,
  quebecHolidays, holidayRanges, schoolDayCount, periodById,
  mondayOf, todayISO, schoolDays, templateCellActiveOn, weekParity, firstWeekdayOnOrAfter,
} from '../calendar.js';
import { normalizeDoc, MAX_PERIODS, MIN_PERIODS, YEAR_TERM_COUNTS, setYearTermCount, substitutionTemplateFor } from '../storage.js';
import { generateRoutine, stopRoutine, suggestedTemplate } from '../moves.js';
import { formDialog, confirmDialog, $ } from './dom.js';
import { subjectOptions } from './render.js';
import { icon } from './icons.js';

const TABS = [
  ['profil', 'Ma classe', 'users'],
  ['calendrier', 'Calendrier', 'calendar'],
  ['horaire', 'Horaire', 'clock'],
  ['perso', 'Personnalisation', 'palette'],
  ['supp', 'Suppléance', 'print'],
];

const ONBOARD_FLOW = ['profil', 'calendrier', 'horaire'];

const SPECIALIST_PRESETS = [
  { nom: 'Éducation physique', couleur: '#ea580c' },
  { nom: 'Anglais', couleur: '#0ea5e9' },
  { nom: 'Musique', couleur: '#9333ea' },
  { nom: 'Arts plastiques', couleur: '#db2777' },
  { nom: 'Bibliothèque', couleur: '#0d9488' },
];

const shortDateLabel = (iso) => (isValidISO(iso) ? formatDate(iso, { day: 'numeric', month: 'short' }) : '');

function hasCustomRecurrence(t) {
  return Boolean(t && (t.freq === 'biweekly' || t.freq === 'biweekly_a' || t.freq === 'biweekly_b' || t.fromDate || t.toDate));
}

function recurrencePillInfo(t) {
  if (!t || !hasCustomRecurrence(t)) {
    return {
      label: 'Sem.',
      title: 'Chaque semaine — cliquer pour régler (1 sem. sur 2, dates de début/fin…)',
      custom: false,
    };
  }
  if (t.freq === 'biweekly') {
    const anchorTxt = shortDateLabel(t.anchorDate);
    const endTxt = t.toDate ? ` jusqu’au ${shortDateLabel(t.toDate)}` : '';
    if (t.beforeAnchor === 'weekly') {
      return {
        label: 'Sem. → 1/2',
        title: `Chaque semaine, puis 1 sem. sur 2 dès le ${anchorTxt || 'début'}${endTxt} — cliquer pour modifier`,
        custom: true,
      };
    }
    if (t.beforeAnchor === 'none') {
      return {
        label: anchorTxt ? `1/2 · ${anchorTxt}` : '1/2 sem.',
        title: `1 sem. sur 2 à partir du ${anchorTxt || 'début'}${endTxt} — cliquer pour modifier`,
        custom: true,
      };
    }
    return {
      label: '1/2 sem.',
      title: `1 sem. sur 2${anchorTxt ? ` (repère : ${anchorTxt})` : ''}${endTxt} — cliquer pour modifier`,
      custom: true,
    };
  }
  if (t.freq === 'biweekly_a' || t.freq === 'biweekly_b') {
    const ab = t.freq === 'biweekly_a' ? 'A' : 'B';
    return {
      label: `1/2 ${ab}`,
      title: `Semaines ${ab} seulement (1 sem. sur 2) — cliquer pour choisir une date repère`,
      custom: true,
    };
  }
  const fromTxt = shortDateLabel(t.fromDate);
  const toTxt = shortDateLabel(t.toDate);
  const label = fromTxt && toTxt ? 'Dates' : fromTxt ? `Dès ${fromTxt}` : `→ ${toTxt}`;
  const title = fromTxt && toTxt
    ? `Chaque semaine du ${fromTxt} au ${toTxt}`
    : fromTxt
      ? `Chaque semaine à partir du ${fromTxt}`
      : `Chaque semaine jusqu’au ${toTxt}`;
  return { label, title: `${title} — cliquer pour modifier`, custom: true };
}

async function openCellRecurrenceDialog(w, key, entry, periodLabel) {
  const jour = Number(key.split('-')[0]) || 1;
  const dayName = DAY_NAMES[jour - 1] || 'Jour';
  const cur = w.timetable.template[key] || { catalogId: '', locked: false, groupId: '' };
  const yearStart = w.year.debut;
  const yearEnd = w.year.fin;
  const today = todayISO();
  const baseDate = today >= yearStart && today <= yearEnd ? today : yearStart;
  const defaultAnchor = firstWeekdayOnOrAfter(baseDate, jour);

  let initFreq = 'weekly';
  let initAnchor = defaultAnchor;
  let initBefore = 'biweekly';
  if (cur.freq === 'biweekly') {
    initFreq = 'biweekly';
    if (isValidISO(cur.anchorDate)) initAnchor = cur.anchorDate;
    initBefore = cur.beforeAnchor === 'weekly' || cur.beforeAnchor === 'none' ? cur.beforeAnchor : 'biweekly';
  } else if (cur.freq === 'biweekly_a' || cur.freq === 'biweekly_b') {
    initFreq = 'biweekly';
    const want = cur.freq === 'biweekly_a' ? 'A' : 'B';
    let cand = firstWeekdayOnOrAfter(yearStart, jour);
    if (weekParity(w, cand) !== want) cand = addDays(cand, 7);
    initAnchor = cand;
    initBefore = 'biweekly';
  }

  const draft = {
    freq: initFreq,
    anchorDate: initAnchor,
    beforeAnchor: initBefore,
    fromDate: isValidISO(cur.fromDate) ? cur.fromDate : '',
    toDate: isValidISO(cur.toDate) ? cur.toDate : '',
  };

  const toDraftCell = () => ({
    catalogId: cur.catalogId,
    locked: cur.locked,
    groupId: cur.groupId,
    freq: draft.freq === 'biweekly' ? 'biweekly' : undefined,
    ...(draft.freq === 'biweekly' && isValidISO(draft.anchorDate) ? { anchorDate: draft.anchorDate } : {}),
    ...(draft.freq === 'biweekly' && draft.beforeAnchor !== 'biweekly' ? { beforeAnchor: draft.beforeAnchor } : {}),
    ...(draft.freq === 'weekly' && isValidISO(draft.fromDate) ? { fromDate: draft.fromDate } : {}),
    ...(isValidISO(draft.toDate) ? { toDate: draft.toDate } : {}),
  });

  const renderBody = () => {
    const draftCell = toDraftCell();
    const allDays = schoolDays(w).filter((d) => weekday(d) === jour && templateCellActiveOn(w, draftCell, d));
    const anchorValid = isValidISO(draft.anchorDate);
    const anchorMon = anchorValid ? mondayOf(draft.anchorDate) : '';
    const alignedDay = anchorValid ? firstWeekdayOnOrAfter(anchorMon, jour) : '';
    const showAlignedNote = anchorValid && weekday(draft.anchorDate) !== jour && alignedDay;

    let previewHtml = '';
    if (!allDays.length) {
      previewHtml = '<p class="hint" style="margin:0">Aucune journée de classe ne correspond à cette plage.</p>';
    } else if (draft.freq === 'biweekly' && draft.beforeAnchor === 'weekly' && anchorMon) {
      const beforeList = allDays.filter((d) => d < anchorMon);
      const biList = allDays.filter((d) => d >= anchorMon);
      previewHtml = `
        <div class="tt-recur-summary">
          <strong>${allDays.length}</strong> ${dayName.toLowerCase()}${allDays.length > 1 ? 's' : ''} actif${allDays.length > 1 ? 's' : ''} :
          <span>${beforeList.length} chaque semaine avant, puis <strong>${biList.length}</strong> en 1 sem. sur 2</span>
        </div>
        ${biList.length ? `<div class="tt-recur-chips" aria-label="Dates 1 semaine sur 2">${biList.map((d) => `<span class="tt-recur-chip${mondayOf(d) === anchorMon ? ' is-anchor' : ''}">${esc(shortDateLabel(d))}</span>`).join('')}</div>` : ''}`;
    } else {
      const modeText = draft.freq === 'biweekly' ? ' (1 sem. sur 2)' : (draft.fromDate || draft.toDate ? ' sur la plage choisie' : ' toute l’année');
      previewHtml = `
        <div class="tt-recur-summary">
          <strong>${allDays.length}</strong> ${dayName.toLowerCase()}${allDays.length > 1 ? 's' : ''}${modeText}
        </div>
        <div class="tt-recur-chips" aria-label="Dates prévues">${allDays.map((d) => `<span class="tt-recur-chip${anchorMon && draft.freq === 'biweekly' && mondayOf(d) === anchorMon ? ' is-anchor' : ''}">${esc(shortDateLabel(d))}</span>`).join('')}</div>`;
    }

    return `<div class="tt-recur-body">
      <div class="tt-recur-target">
        ${entry ? `<span class="chip-dot" style="--c:${esc(entry.couleur)}"></span><strong>${esc(entry.nom)}</strong>` : '<strong>Période</strong>'}
        <span class="hint" style="margin:0">· ${esc(dayName)} (${esc(periodLabel)})</span>
      </div>
      <div class="field">
        <span class="tt-recur-label">Rythme</span>
        <div class="seg tt-recur-seg" role="radiogroup" aria-label="Rythme de la période">
          <button type="button" role="radio" aria-checked="${draft.freq === 'weekly'}" data-rfreq="weekly">Chaque semaine</button>
          <button type="button" role="radio" aria-checked="${draft.freq === 'biweekly'}" data-rfreq="biweekly">1 semaine sur 2</button>
        </div>
      </div>
      ${draft.freq === 'biweekly' ? `
        <div class="field">
          <label for="ttRecurAnchor">Date repère (1 semaine où elle a lieu)</label>
          <div class="tt-recur-anchor-row" data-no-enter>
            <input id="ttRecurAnchor" type="date" name="anchorDate" value="${esc(draft.anchorDate)}" min="${esc(yearStart)}" max="${esc(yearEnd)}">
            <button type="button" class="btn btn-ghost btn-sm" data-rshift="-7" title="Décaler à la semaine précédente">−1 sem.</button>
            <button type="button" class="btn btn-ghost btn-sm" data-rshift="7" title="Décaler à la semaine suivante">+1 sem.</button>
          </div>
          <small class="hint">${showAlignedNote ? `Semaine du ${esc(shortDateLabel(anchorMon))} → ${esc(dayName.toLowerCase())} ${esc(shortDateLabel(alignedDay))}. ` : ''}Choisissez une date où cette période a lieu : plus besoin de deviner Semaine A ou B.</small>
        </div>
        <div class="field">
          <span class="tt-recur-label">Avant cette date</span>
          <div class="tt-recur-before" role="radiogroup" aria-label="Comportement avant la date repère">
            <label class="tt-recur-opt"><input type="radio" name="beforeAnchor" value="biweekly" ${draft.beforeAnchor === 'biweekly' ? 'checked' : ''}><span><strong>Aussi 1 sem. sur 2</strong><small>Toute l’année en alternance</small></span></label>
            <label class="tt-recur-opt"><input type="radio" name="beforeAnchor" value="weekly" ${draft.beforeAnchor === 'weekly' ? 'checked' : ''}><span><strong>Chaque semaine</strong><small>Puis 1 sem. sur 2 dès cette date</small></span></label>
            <label class="tt-recur-opt"><input type="radio" name="beforeAnchor" value="none" ${draft.beforeAnchor === 'none' ? 'checked' : ''}><span><strong>Ne commence qu’à cette date</strong><small>Rien avant</small></span></label>
          </div>
        </div>
        <div class="field">
          <label for="ttRecurTo">Jusqu’au (facultatif)</label>
          <div class="tt-recur-end-row" data-no-enter>
            <input id="ttRecurTo" type="date" name="toDate" value="${esc(draft.toDate)}" min="${esc(yearStart)}" max="${esc(yearEnd)}">
            ${draft.toDate ? '<button type="button" class="btn btn-ghost btn-sm" data-rclear="toDate">Effacer</button>' : ''}
          </div>
        </div>
      ` : `
        <div class="tt-recur-dates">
          <label class="field">À partir du (facultatif)
            <input type="date" name="fromDate" value="${esc(draft.fromDate)}" min="${esc(yearStart)}" max="${esc(yearEnd)}">
          </label>
          <label class="field">Jusqu’au (facultatif)
            <input type="date" name="toDate" value="${esc(draft.toDate)}" min="${esc(yearStart)}" max="${esc(yearEnd)}">
          </label>
        </div>
        <p class="hint" style="margin:-.25rem 0 0">Laissez vide pour répéter toute l’année scolaire.</p>
      `}
      <div class="tt-recur-preview">${previewHtml}</div>
    </div>`;
  };

  const res = await formDialog({
    title: 'Récurrence de la période',
    className: 'tt-recur-dialog',
    body: '<div data-recur-host></div>',
    actions: [
      { label: 'Annuler', value: 'cancel' },
      { label: 'Appliquer', value: 'ok', primary: true, icon: icon('check', 'ico ico-sm') },
    ],
    onMount(form, _dlg, showError) {
      const host = $('[data-recur-host]', form);
      const repaint = (focusSel) => {
        host.innerHTML = renderBody();
        if (focusSel) form.querySelector(focusSel)?.focus({ preventScroll: true });
      };
      repaint();
      form.addEventListener('click', (e) => {
        const rb = e.target.closest('[data-rfreq]');
        if (rb) {
          showError('');
          draft.freq = rb.dataset.rfreq === 'biweekly' ? 'biweekly' : 'weekly';
          if (draft.freq === 'biweekly' && !isValidISO(draft.anchorDate)) draft.anchorDate = defaultAnchor;
          repaint(`[data-rfreq="${draft.freq}"]`);
          return;
        }
        const sb = e.target.closest('[data-rshift]');
        if (sb) {
          showError('');
          const curA = isValidISO(draft.anchorDate) ? draft.anchorDate : defaultAnchor;
          let nextA = addDays(curA, Number(sb.dataset.rshift));
          if (nextA < yearStart) nextA = firstWeekdayOnOrAfter(yearStart, jour);
          if (nextA > yearEnd) nextA = curA;
          draft.anchorDate = nextA;
          repaint();
          return;
        }
        const cb = e.target.closest('[data-rclear]');
        if (cb) {
          showError('');
          draft[cb.dataset.rclear] = '';
          repaint();
        }
      });
      form.addEventListener('change', (e) => {
        const t = e.target;
        showError('');
        if (t.name === 'beforeAnchor') {
          draft.beforeAnchor = t.value;
          repaint(`input[name="beforeAnchor"][value="${t.value}"]`);
        } else if (t.name === 'anchorDate') {
          draft.anchorDate = t.value;
          repaint('#ttRecurAnchor');
        } else if (t.name === 'fromDate') {
          draft.fromDate = t.value;
          repaint('input[name="fromDate"]');
        } else if (t.name === 'toDate') {
          draft.toDate = t.value;
          repaint('input[name="toDate"]');
        }
      });
    },
    onSubmit() {
      if (draft.freq === 'biweekly' && !isValidISO(draft.anchorDate)) {
        return 'Choisissez une date repère valide.';
      }
      if (draft.toDate) {
        if (!isValidISO(draft.toDate)) return 'Choisissez une date de fin valide.';
        if (draft.freq === 'biweekly' && draft.beforeAnchor === 'none' && draft.toDate < mondayOf(draft.anchorDate)) {
          return 'La date de fin doit être postérieure à la date repère.';
        }
        if (draft.freq === 'weekly' && draft.fromDate && isValidISO(draft.fromDate) && draft.toDate < draft.fromDate) {
          return 'La date de fin doit être postérieure ou égale à la date de début.';
        }
      }
      if (draft.fromDate && !isValidISO(draft.fromDate)) return 'Choisissez une date de début valide.';
      return true;
    },
  });

  if (res?.action !== 'ok') return false;
  const cell = w.timetable.template[key] || { catalogId: '', locked: false, groupId: '' };
  delete cell.freq;
  delete cell.anchorDate;
  delete cell.beforeAnchor;
  delete cell.fromDate;
  delete cell.toDate;
  if (draft.freq === 'biweekly') {
    cell.freq = 'biweekly';
    cell.anchorDate = draft.anchorDate;
    if (draft.beforeAnchor === 'weekly' || draft.beforeAnchor === 'none') cell.beforeAnchor = draft.beforeAnchor;
    if (isValidISO(draft.toDate)) cell.toDate = draft.toDate;
  } else {
    if (isValidISO(draft.fromDate)) cell.fromDate = draft.fromDate;
    if (isValidISO(draft.toDate)) cell.toDate = draft.toDate;
  }
  w.timetable.template[key] = cell;
  return true;
}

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
      const isHalf = t.freq === 'biweekly_a' || t.freq === 'biweekly_b' || (t.freq === 'biweekly' && t.beforeAnchor !== 'weekly');
      const effMins = Math.round(mins * (isHalf ? 0.5 : 1));
      if (t.locked) { fixedMins += effMins; continue; }
      plannedMins += effMins;
      totals.set(t.catalogId, (totals.get(t.catalogId) || 0) + effMins);
      if (w.groups.length > 1 && t.groupId) {
        groupTotals.set(t.groupId, (groupTotals.get(t.groupId) || 0) + effMins);
      }
    }
  }
  const totalAll = plannedMins + fixedMins;
  if (!totalAll) return '';
  const items = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  const groupLine = groupTotals.size
    ? `<div class="tt-hours-groups">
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
  </div>`;
}

function syncProfileGroups(cat, w, resetSubjects = false) {
  const allowed = new Set(w.profile.niveauIds);
  if (w.groups.length === 1) {
    w.groups[0].niveauIds = [...w.profile.niveauIds];
  } else if (allowed.size) {
    for (const g of w.groups) g.niveauIds = g.niveauIds.filter((n) => allowed.has(n));
  }
  if (resetSubjects) {
    const role = roleOf(cat, w);
    const candidateIds = selectableEntries(cat, w, { onlySubjects: true }).flatMap((g) => g.items.map((item) => item.id));
    const defaults = role?.matieresParDefaut?.filter((id) => candidateIds.includes(id))
      || (candidateIds.length ? candidateIds : []);
    for (const g of w.groups) {
      g.subjectIds = [...defaults];
      g.subjectIdsConfigured = true;
    }
  }
}

function hasRangeDays(exceptions, from, to) {
  let d = from;
  while (d <= to) {
    if (weekday(d) <= 5 && !exceptions.some((x) => x.date === d)) return false;
    d = addDays(d, 1);
  }
  return true;
}

function tabHtml(ctx, w, tab, uiState) {
  const { cat } = ctx;

  if (tab === 'profil') {
    const role = roleOf(cat, w);
    const singleGroup = w.groups.length === 1 && !role?.multiGroupes;
    const candidateSubjIds = selectableEntries(cat, w, { onlySubjects: true }).flatMap((g) => g.items.map((item) => item.id));
    const specialists = w.customBlocks.map((b, i) => ({ b, i })).filter(({ b }) => b.specialist);
    const existingSpecNames = new Set(w.customBlocks.map((b) => b.nom.trim().toLowerCase()));
    const availPresets = SPECIALIST_PRESETS.filter((p) => !existingSpecNames.has(p.nom.toLowerCase()));

    return `<section class="st-section">
      <div class="st-section-head"><h3>${icon('users', 'ico ico-sm')}Profil et classe</h3></div>
      ${singleGroup ? `<div class="st-profile-row">
        <label class="field">Profil
          <select data-bind="profile.roleId" data-rerender>${cat.roles.map((r) => `<option value="${esc(r.id)}" ${r.id === w.profile.roleId ? 'selected' : ''}>${esc(r.nom)}</option>`).join('')}</select>
        </label>
        <div class="field">
          <span class="st-field-head">
            <span>Classe / local</span>
            <button type="button" class="link-btn" data-op="group-add">+ Ajouter un autre groupe</button>
          </span>
          <input data-bind="groups.0.nom" value="${esc(w.groups[0].nom)}" placeholder="Ex. : 3e année — local 301" aria-label="Nom de la classe ou du local">
        </div>
      </div>` : `<label class="field">Profil
        <select data-bind="profile.roleId" data-rerender>${cat.roles.map((r) => `<option value="${esc(r.id)}" ${r.id === w.profile.roleId ? 'selected' : ''}>${esc(r.nom)}</option>`).join('')}</select>
      </label>`}
      <fieldset class="field"><legend>Niveau(x) enseigné(s)</legend><div class="chips">
        ${(role?.niveauxDisponibles || []).map((nv) => `<button type="button" class="chip" data-op="profile-niveau" data-v="${esc(nv)}" aria-pressed="${w.profile.niveauIds.includes(nv)}">${esc(cat.niveaux.find((n) => n.id === nv)?.nom || nv)}</button>`).join('')}
      </div></fieldset>
      ${singleGroup ? `<div class="field">
        <strong>${role?.modeSuivi === 'prescolaire' ? 'Domaines de développement' : 'Matières enseignées'}</strong>
        <div class="chips">
          ${candidateSubjIds.map((id) => {
            const e = entryOf(cat, w, id);
            const selected = groupSubjectIds(cat, w, w.groups[0]).includes(id);
            return `<button type="button" class="chip" data-op="profile-subject" data-v="${esc(id)}" aria-pressed="${selected}" style="--c:${esc(e.couleur)}"><span class="chip-dot"></span><span>${esc(e.nom)}</span></button>`;
          }).join('')}
        </div>
        <small class="hint">Ajoutez ou retirez les matières enseignées dans ce groupe.</small>
      </div>` : ''}
    </section>

    <section class="st-section">
      <div class="st-section-head"><h3>${icon('lock', 'ico ico-sm')}Périodes avec spécialistes</h3></div>
      <p class="hint" style="margin:0">Ajoutez les périodes où un autre enseignant prend votre classe (Éduc. phys., Anglais, Musique…), avec leur couleur. Placez-les ensuite dans l’onglet <strong>Horaire</strong>.</p>
      ${availPresets.length ? `<div class="chips">${availPresets.map((p) => `<button type="button" class="chip" data-op="spec-preset" data-name="${esc(p.nom)}" data-col="${esc(p.couleur)}" style="--c:${esc(p.couleur)}"><span class="chip-dot"></span><span>+ ${esc(p.nom)}</span></button>`).join('')}</div>` : ''}
      ${specialists.length ? `<ul class="edit-list">${specialists.map(({ b, i }) => `<li>
        <input type="color" class="st-swatch-in" data-bind="customBlocks.${i}.couleur" value="${esc(b.couleur)}" aria-label="Couleur du spécialiste">
        <input data-bind="customBlocks.${i}.nom" value="${esc(b.nom)}" placeholder="Ex. : Éducation physique, Anglais…" aria-label="Nom du spécialiste">
        <button type="button" class="icon-btn btn-sm is-danger" data-op="block-del" data-i="${i}" aria-label="Supprimer le spécialiste">${icon('trash', 'ico ico-sm')}</button></li>`).join('')}</ul>` : ''}
      <div><button type="button" class="btn btn-ghost btn-sm" data-op="spec-add">${icon('plus', 'ico ico-sm')}Ajouter un spécialiste</button></div>
    </section>

    ${!singleGroup ? `<section class="st-section">
      <div class="st-section-head">
        <h3>${icon('users', 'ico ico-sm')}Groupes ${role?.multiGroupes ? '<small class="hint" style="font-weight:500">(1 groupe par classe visitée)</small>' : ''}</h3>
        <button type="button" class="btn btn-ghost btn-sm" data-op="group-add">${icon('plus', 'ico ico-sm')}Ajouter un groupe</button>
      </div>
      <ul class="edit-list">${w.groups.map((g, i) => `<li>
        <input data-bind="groups.${i}.nom" value="${esc(g.nom)}" placeholder="Nom du groupe (ex. 5e — 501)" aria-label="Nom du groupe">
        <span class="chips">${(w.profile.niveauIds.length ? w.profile.niveauIds : role?.niveauxDisponibles || []).map((nv) => `<button type="button" class="chip" data-op="group-niveau" data-i="${i}" data-v="${esc(nv)}" aria-pressed="${g.niveauIds.includes(nv)}">${esc(shortNiveau(nv))}</button>`).join('')}</span>
        <span class="chips">${candidateSubjIds.map((id) => {
          const e = entryOf(cat, w, id);
          const selected = groupSubjectIds(cat, w, g).includes(id);
          return `<button type="button" class="chip" data-op="group-subject" data-i="${i}" data-v="${esc(id)}" aria-pressed="${selected}" style="--c:${esc(e.couleur)}"><span class="chip-dot"></span><span>${esc(e.nom)}</span></button>`;
        }).join('')}</span>
        ${w.groups.length > 1 ? `<button type="button" class="icon-btn btn-sm is-danger" data-op="group-del" data-i="${i}" aria-label="Supprimer le groupe">${icon('trash', 'ico ico-sm')}</button>` : ''}</li>`).join('')}</ul>
      <p class="hint" style="margin:0">Aucune donnée d’élève : seulement un nom de groupe ou numéro de local.</p>
    </section>` : ''}`;
  }

  if (tab === 'calendrier') {
    const list = [...w.calendarExceptions].map((e, i) => ({ e, i })).sort((a, b) => a.e.date.localeCompare(b.e.date));
    const daysCount = schoolDayCount(w);
    const hols = quebecHolidays(w.year.debut, w.year.fin);
    const hasQc = hols.length > 0 && hols.every((h) => w.calendarExceptions.some((x) => x.date === h.date));
    const { fetes, relache } = holidayRanges(w.year.debut, w.year.fin);
    const hasFetes = Boolean(fetes && hasRangeDays(w.calendarExceptions, fetes.from, fetes.to));
    const hasRelache = Boolean(relache && hasRangeDays(w.calendarExceptions, relache.from, relache.to));

    return `<section class="st-section">
      <details class="st-year-details" data-year-details ${uiState.yearOpen ? 'open' : ''}>
        <summary class="st-year-summary">
          <span class="st-year-summary-copy">
            ${icon('calendar', 'ico ico-sm')}
            <strong>Année ${esc(w.year.libelle)}</strong>
            <span class="hint num" style="margin:0">${esc(formatDate(w.year.debut, { day: 'numeric', month: 'short' }))} → ${esc(formatDate(w.year.fin, { day: 'numeric', month: 'short' }))} · ${w.year.terms.length} étapes</span>
          </span>
          <span class="st-year-edit">Modifier ${icon('chevronDown', 'ico ico-xs')}</span>
        </summary>
        <div class="st-year-body">
          <div class="st-year-grid">
            <label class="field">Libellé <input data-bind="year.libelle" value="${esc(w.year.libelle)}" placeholder="Ex. : 2026-2027"></label>
            <label class="field">Début de l’année <input type="date" data-bind="year.debut" value="${esc(w.year.debut)}"></label>
            <label class="field">Fin de l’année <input type="date" data-bind="year.fin" value="${esc(w.year.fin)}"></label>
            <label class="field">Nombre d’étapes
              <select name="yearTermCount">${YEAR_TERM_COUNTS.map((count) => `<option value="${count}" ${w.year.terms.length === count ? 'selected' : ''}>${count}</option>`).join('')}</select>
            </label>
          </div>
          <div class="st-terms-list">
            ${w.year.terms.map((t, i) => `<div class="st-term-row">
              <strong>Étape ${i + 1}</strong>
              <input type="date" data-bind="year.terms.${i}.debut" value="${esc(t.debut)}" aria-label="Étape ${i + 1} début">
              <span class="hint" style="margin:0">→</span>
              <input type="date" data-bind="year.terms.${i}.fin" value="${esc(t.fin)}" aria-label="Étape ${i + 1} fin">
            </div>`).join('')}
          </div>
          <p class="hint" style="margin:0">Les étapes se suivent sans chevauchement. Modifier les bornes de l’année ajuste celles des première et dernière étapes si elles coïncidaient. En mode 4 étapes, la dernière étape est divisée en deux au départ ; les pondérations du bulletin ne sont pas appliquées.</p>
        </div>
      </details>
    </section>

    <section class="st-section">
      <div class="st-section-head">
        <h3>${icon('flag', 'ico ico-sm')}Pédagos et congés <small class="hint num">(${list.length})</small></h3>
        <span class="school-days-pill num">${daysCount} j. de classe · repère 180 j.</span>
      </div>
      <div class="toolbar-actions">
        <button type="button" class="btn btn-ghost btn-sm ${hasQc ? 'is-applied' : ''}" data-op="ex-qc">${icon(hasQc ? 'check' : 'calendar', 'ico ico-xs')}Fériés du Québec</button>
        ${fetes ? `<button type="button" class="btn btn-ghost btn-sm ${hasFetes ? 'is-applied' : ''}" data-op="ex-fetes">${icon(hasFetes ? 'check' : 'plus', 'ico ico-xs')}Congé des Fêtes</button>` : ''}
        ${relache ? `<button type="button" class="btn btn-ghost btn-sm ${hasRelache ? 'is-applied' : ''}" data-op="ex-relache">${icon(hasRelache ? 'check' : 'plus', 'ico ico-xs')}Semaine de relâche</button>` : ''}
      </div>
      <div class="st-ex-add" data-no-enter>
        <input type="date" name="exFrom" value="${esc(uiState.exDraftFrom)}" min="${esc(w.year.debut)}" max="${esc(w.year.fin)}" aria-label="Date de début">
        ${uiState.exIsRange ? `<span class="hint" style="margin:0">au</span><input type="date" name="exTo" value="${esc(uiState.exDraftTo)}" min="${esc(w.year.debut)}" max="${esc(w.year.fin)}" aria-label="Date de fin">` : ''}
        <select name="exType" aria-label="Type de journée">
          <option value="pedago" ${uiState.exDraftType === 'pedago' ? 'selected' : ''}>Pédagogique</option>
          <option value="conge" ${uiState.exDraftType === 'conge' ? 'selected' : ''}>Congé</option>
        </select>
        <input name="exTitle" class="st-ex-title" value="${esc(uiState.exDraftTitle)}" placeholder="Titre (facultatif)…" aria-label="Titre">
        <label class="st-range-toggle" title="Cocher pour ajouter plusieurs jours d’un coup">
          <input type="checkbox" name="exIsRange" ${uiState.exIsRange ? 'checked' : ''}>
          <span>Plage</span>
        </label>
        <button type="button" class="btn btn-primary btn-sm" data-op="ex-quick-add">${icon('plus', 'ico ico-sm')}Ajouter</button>
      </div>
      <div class="st-ex-list">
        <ul class="edit-list">${list.map(({ e, i }) => `<li>
          <input type="date" data-bind="calendarExceptions.${i}.date" value="${esc(e.date)}" aria-label="Date">
          <select data-bind="calendarExceptions.${i}.type" aria-label="Type"><option value="pedago" ${e.type === 'pedago' ? 'selected' : ''}>Pédagogique</option><option value="conge" ${e.type === 'conge' ? 'selected' : ''}>Congé</option></select>
          <input data-bind="calendarExceptions.${i}.titre" value="${esc(e.titre)}" placeholder="Titre (facultatif)" aria-label="Titre">
          <button type="button" class="icon-btn btn-sm is-danger" data-op="ex-del" data-i="${i}" aria-label="Retirer">${icon('trash', 'ico ico-sm')}</button></li>`).join('') || '<li class="hint">Aucune journée pédagogique ou congé inscrit pour le moment.</li>'}</ul>
      </div>
    </section>`;
  }

  if (tab === 'horaire') {
    const count = w.timetable.periods.filter((p) => p.type === 'periode').length;
    const emptyTplCount = w.timetable.periods
      .filter((p) => p.type === 'periode')
      .reduce((acc, p) => acc + [1, 2, 3, 4, 5].filter((j) => {
        const cell = w.timetable.template[`${j}-${p.id}`];
        return !cell?.catalogId && !cell?.locked;
      }).length, 0);
    const multiGroup = w.groups.length > 1;
    const hasTpl = Object.values(w.timetable.template).some((t) => t?.catalogId);
    const monHasAny = w.timetable.periods.some((p) => p.type === 'periode' && w.timetable.template[`1-${p.id}`]?.catalogId);
    const usedPeriods = new Set([...w.lessons.map((l) => l.slotId), ...w.routines.map((r) => r.slotId)]);
    let n = 0;

    return `<section class="st-section">
      <div class="st-section-head">
        <div>
          <h3>${icon('clock', 'ico ico-sm')}Horaire-type et périodes <small class="hint num">(${count}/${MAX_PERIODS})</small></h3>
          <p class="hint" style="margin:.18rem 0 0">Complète les cases vides selon vos matières enseignées (proportions du Régime pédagogique) sans toucher aux périodes déjà placées ni aux spécialistes verrouillés.</p>
        </div>
        <div class="toolbar-actions">
          <button type="button" class="btn ${hasTpl ? 'btn-ghost' : 'btn-primary'} btn-sm" data-op="tpl-suggest" ${emptyTplCount === 0 ? 'disabled title="Toutes les cases de l’horaire sont déjà remplies"' : 'title="Complète uniquement les cases vides selon vos matières enseignées et votre cycle (sans toucher aux cases déjà remplies ni aux spécialistes verrouillés)"'}>${icon('sparkles', 'ico ico-sm')}Compléter automatiquement</button>
          <button type="button" class="btn btn-ghost btn-sm" data-op="tpl-copy-mon" ${monHasAny ? 'title="Copie les matières du lundi vers mardi–vendredi"' : 'disabled title="Remplissez d’abord au moins une case du lundi"'}>${icon('copy', 'ico ico-sm')}Lundi → mar–ven</button>
        </div>
      </div>
      <div data-tt-hours-wrap>${templateHoursHtml(cat, w)}</div>
      <p class="hint" style="margin:0">Survolez une case pour la <strong>verrouiller</strong> (cadenas) ou régler sa <strong>récurrence</strong> (1 sem. sur 2, date de début/fin).</p>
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
            const recur = recurrencePillInfo(t);
            const e = t.catalogId ? entryOf(cat, w, t.catalogId) : null;
            const tdCls = [e && 'has-subj', t.locked && 'is-locked'].filter(Boolean).join(' ');
            const toolsActive = Boolean(t.locked || recur.custom);
            return `<td class="${tdCls}" ${e ? `style="--c:${esc(e.couleur)}"` : ''}><div class="tt-cell-stack">
              <div class="tt-cell-top">
                <select data-tpl="${k}" data-field="catalogId" aria-label="${DAY_NAMES[j - 1]} ${label}">${subjectOptions(cat, w, t.catalogId || '', { empty: '—' })}</select>
              </div>
              <div class="tt-cell-tools ${toolsActive ? 'is-active' : ''}">
                <button type="button" class="tt-lock ${t.locked ? 'is-locked' : ''}" data-op="tpl-lock" data-v="${k}" aria-pressed="${!!t.locked}" title="${t.locked ? 'Bloc fixe verrouillé — cliquer pour déverrouiller' : 'Verrouiller cette case (bloc fixe)'}">${icon(t.locked ? 'lock' : 'unlock', 'ico ico-xs')}</button>
                ${t.catalogId ? `<button type="button" class="tt-freq-pill" data-op="tpl-freq" data-v="${k}" data-period="${esc(label)}" data-custom="${recur.custom ? '1' : '0'}" title="${esc(recur.title)}">${esc(recur.label)}</button>` : ''}
              </div>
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
    </section>
    ${w.routines.length ? `<section class="st-section">
      <div class="st-section-head"><h3>${icon('repeat', 'ico ico-sm')}Routines hebdomadaires actives (${w.routines.length})</h3></div>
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
    </section>` : ''}`;
  }

  if (tab === 'perso') {
    const ids = [...selectableEntries(cat, w, { onlySubjects: true }).flatMap((g) => g.items.map((s) => s.id)),
      ...cat.blocks.filter((b) => !b.separateur).map((b) => b.id)];
    const otherBlocks = w.customBlocks.map((b, i) => ({ b, i })).filter(({ b }) => !b.specialist);
    return `<section class="st-section">
      <div class="st-section-head">
        <h3>${icon('palette', 'ico ico-sm')}Couleurs par matière et bloc</h3>
        <button type="button" class="btn btn-ghost btn-sm" data-op="colors-reset">${icon('refresh', 'ico ico-sm')}Couleurs d’origine</button>
      </div>
      <div class="color-grid is-clean">${ids.map((id) => {
        const e = entryOf(cat, w, id);
        return `<label class="color-item is-clean" style="--c:${esc(e.couleur)}"><input type="color" class="st-swatch-in" data-color="${esc(id)}" value="${esc(e.couleur)}"> <span>${esc(e.nom)}</span></label>`;
      }).join('')}</div>
    </section>

    <div class="st-perso-split">
      <section class="st-section">
        <div class="st-section-head">
          <h3>${icon('grid', 'ico ico-sm')}Blocs personnalisés</h3>
          <button type="button" class="btn btn-ghost btn-sm" data-op="block-add">${icon('plus', 'ico ico-sm')}Ajouter</button>
        </div>
        <ul class="edit-list">${otherBlocks.map(({ b, i }) => `<li>
          <input type="color" class="st-swatch-in" data-bind="customBlocks.${i}.couleur" value="${esc(b.couleur)}" aria-label="Couleur">
          <input data-bind="customBlocks.${i}.nom" value="${esc(b.nom)}" placeholder="Nom du bloc" aria-label="Nom du bloc">
          <button type="button" class="icon-btn btn-sm is-danger" data-op="block-del" data-i="${i}" aria-label="Supprimer le bloc">${icon('trash', 'ico ico-sm')}</button></li>`).join('') || '<li class="hint">Aucun bloc personnalisé.</li>'}</ul>
        <p class="hint" style="margin:0">Les spécialistes se gèrent dans <strong>Ma classe</strong>.</p>
      </section>

      <section class="st-section">
        <div class="st-section-head">
          <h3>${icon('tag', 'ico ico-sm')}Tags</h3>
          <button type="button" class="btn btn-ghost btn-sm" data-op="tag-add">${icon('plus', 'ico ico-sm')}Ajouter</button>
        </div>
        <ul class="edit-list">${w.tagDefs.map((t, i) => `<li>
          <input type="color" class="st-swatch-in" data-bind="tagDefs.${i}.couleur" value="${esc(t.couleur)}" aria-label="Couleur">
          <input data-bind="tagDefs.${i}.label" value="${esc(t.label)}" placeholder="Libellé" aria-label="Libellé du tag">
          ${t.id === 'evaluation' ? '<small class="hint">bulletin</small>' : `<button type="button" class="icon-btn btn-sm is-danger" data-op="tag-del" data-i="${i}" aria-label="Supprimer le tag">${icon('trash', 'ico ico-sm')}</button>`}</li>`).join('')}</ul>
      </section>
    </div>`;
  }

  return `<section class="st-section">
    <div class="st-section-head">
      <h3>${icon('print', 'ico ico-sm')}Bloc fixe de suppléance</h3>
      <button type="button" class="btn btn-ghost btn-sm" data-op="sub-tpl">${icon('note', 'ico ico-sm')}Insérer un modèle</button>
    </div>
    <label class="field">Texte imprimé en tête de chaque feuille de suppléance
      <textarea data-bind="substitutionBlock" rows="11" placeholder="Local, routines, départs / SDG, gestion de classe, plan B…">${esc(w.substitutionBlock)}</textarea>
    </label>
    <p class="hint" style="margin:0">Rappel : aucun nom d’élève. Les notes privées des séances ne sont jamais imprimées ni copiées.</p>
  </section>`;
}

export async function openSettings(ctx, startTab = 'profil', { onboarding = false } = {}) {
  const w = structuredClone(ctx.doc());
  const initialJson = JSON.stringify(w);
  let tab = startTab === 'annee' || startTab === 'conges'
    ? 'calendrier'
    : TABS.some(([id]) => id === startTab)
      ? startTab
      : 'profil';
  const uiState = {
    yearOpen: startTab === 'annee',
    exIsRange: false,
    exDraftType: 'pedago',
    exDraftFrom: '',
    exDraftTo: '',
    exDraftTitle: '',
  };

  const flowIdx = ONBOARD_FLOW.indexOf(tab);
  const headerHtml = `<h2>${onboarding ? 'Configurer ma planification' : 'Paramètres'}</h2>${onboarding ? `<span class="dialog-head-pill">${flowIdx >= 0 ? `Étape ${flowIdx + 1}/${ONBOARD_FLOW.length}` : ''}</span>` : ''}`;

  const render = (form) => {
    const body = $('.settings-body', form);
    const scroll = body.scrollTop;
    $('.settings-nav', form).innerHTML = TABS.map(([id, label, ico]) => {
      const obIndex = ONBOARD_FLOW.indexOf(id);
      const badge = onboarding
        ? obIndex >= 0
          ? `<span class="st-nav-step num">${obIndex + 1}</span>`
          : '<small class="st-nav-later">plus tard</small>'
        : '';
      return `<button type="button" role="tab" class="tab" data-tab="${id}" aria-selected="${id === tab}">${icon(ico, 'ico ico-sm')}<span>${label}</span>${badge}</button>`;
    }).join('');
    body.innerHTML = tabHtml(ctx, w, tab, uiState);
    body.scrollTop = scroll;
    if (onboarding) {
      const current = ONBOARD_FLOW.indexOf(tab);
      $('.dialog-head-pill', form).textContent = current >= 0 ? `Étape ${current + 1}/${ONBOARD_FLOW.length}` : '';
      $('[data-action="next"]', form).textContent = current >= 0 && current < ONBOARD_FLOW.length - 1 ? 'Enregistrer et suivant' : 'Terminer';
    }
  };

  const res = await formDialog({
    title: 'Paramètres',
    headerHtml,
    footHint: 'Tous les onglets s’enregistrent ensemble.',
    wide: true,
    className: 'settings-dialog',
    body: '<nav class="settings-nav" role="tablist" aria-label="Sections des paramètres"></nav><div class="settings-body"></div>',
    isDirty: () => JSON.stringify(w) !== initialJson,
    actions: [
      { label: 'Annuler', value: 'cancel' },
      ...(onboarding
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
      form.addEventListener('toggle', (e) => {
        if (e.target.matches('[data-year-details]')) {
          uiState.yearOpen = e.target.open;
        }
      }, true);
      form.addEventListener('input', (e) => {
        const t = e.target;
        showError('');
        if (t.name === 'exFrom') { uiState.exDraftFrom = t.value; return; }
        if (t.name === 'exTo') { uiState.exDraftTo = t.value; return; }
        if (t.name === 'exType') { uiState.exDraftType = t.value === 'conge' ? 'conge' : 'pedago'; return; }
        if (t.name === 'exTitle') { uiState.exDraftTitle = t.value; return; }
        if (t.dataset.bind) {
          const prev = t.dataset.bind === 'year.debut' ? w.year.debut : t.dataset.bind === 'year.fin' ? w.year.fin : null;
          setPath(w, t.dataset.bind, t.value);
          if (t.dataset.bind === 'year.debut' && w.year.terms[0] && w.year.terms[0].debut === prev) {
            w.year.terms[0].debut = t.value;
            const el = form.querySelector('[data-bind="year.terms.0.debut"]');
            if (el) el.value = t.value;
          }
          const lastIndex = w.year.terms.length - 1;
          if (t.dataset.bind === 'year.fin' && w.year.terms[lastIndex]?.fin === prev) {
            w.year.terms[lastIndex].fin = t.value;
            const el = form.querySelector(`[data-bind="year.terms.${lastIndex}.fin"]`);
            if (el) el.value = t.value;
          }
          if (t.dataset.bind.startsWith('timetable.periods.')) refreshHours();
        }
        if (t.dataset.color) {
          w.colors[t.dataset.color] = t.value;
          const item = t.closest('.color-item');
          if (item) item.style.setProperty('--c', t.value);
        }
        if (t.dataset.tpl) {
          const cell = w.timetable.template[t.dataset.tpl] || { catalogId: '', locked: false, groupId: '' };
          const prevCatalog = cell.catalogId;
          cell[t.dataset.field] = t.type === 'checkbox' ? t.checked : t.value;
          w.timetable.template[t.dataset.tpl] = cell;
          if (t.dataset.field === 'catalogId') {
            const eSub = cell.catalogId ? entryOf(ctx.cat, w, cell.catalogId) : null;
            if (eSub?.specialist && !cell.locked) cell.locked = true;
            if (!cell.catalogId) {
              delete cell.freq;
              delete cell.anchorDate;
              delete cell.beforeAnchor;
              delete cell.fromDate;
              delete cell.toDate;
            }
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
        if (e.target.name === 'yearTermCount') {
          const error = setYearTermCount(w, Number(e.target.value));
          if (error) {
            e.target.value = String(w.year.terms.length);
            showError(error);
          } else {
            uiState.yearOpen = true;
            render(form);
            form.elements.yearTermCount.focus();
          }
          return;
        }
        if (e.target.name === 'exIsRange') {
          uiState.exIsRange = e.target.checked;
          if (uiState.exIsRange && uiState.exDraftFrom && !uiState.exDraftTo) uiState.exDraftTo = uiState.exDraftFrom;
          render(form);
          return;
        }
        if (e.target.dataset.rerender !== undefined) {
          const role = roleOf(ctx.cat, w);
          w.profile.niveauIds = w.profile.niveauIds.filter((n) => role.niveauxDisponibles.includes(n));
          if (!w.profile.niveauIds.length && role.niveauxDisponibles.length) w.profile.niveauIds = [role.niveauxDisponibles[0]];
          syncProfileGroups(ctx.cat, w, true);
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
            syncProfileGroups(ctx.cat, w);
            break;
          case 'profile-subject': {
            const g = w.groups[0];
            if (!g) break;
            if (!g.subjectIdsConfigured) g.subjectIds = [...groupSubjectIds(ctx.cat, w, g)];
            g.subjectIds = tog(g.subjectIds || [], v);
            g.subjectIdsConfigured = true;
            break;
          }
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
          case 'group-subject': {
            const g = w.groups[i];
            if (!g.subjectIdsConfigured) g.subjectIds = [...groupSubjectIds(ctx.cat, w, g)];
            g.subjectIds = tog(g.subjectIds || [], v);
            g.subjectIdsConfigured = true;
            break;
          }
          case 'group-add': {
            w.groups.push({
              id: uid('g'),
              nom: '',
              niveauIds: w.profile.niveauIds.length === 1 ? [...w.profile.niveauIds] : [],
              subjectIds: [...profileSubjectIds(ctx.cat, w)],
              subjectIdsConfigured: true,
            });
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
              w.notionMastery = w.notionMastery.filter((m) => m.groupId !== gid);
            }
            break;
          }
          case 'tpl-lock': {
            const cell = w.timetable.template[v] || { catalogId: '', locked: false, groupId: '' };
            cell.locked = !cell.locked;
            w.timetable.template[v] = cell;
            render(form);
            form.querySelector(`[data-op="tpl-lock"][data-v="${CSS.escape(v)}"]`)?.focus({ preventScroll: true });
            return;
          }
          case 'tpl-freq': {
            const cell = w.timetable.template[v] || { catalogId: '', locked: false, groupId: '' };
            const changed = await openCellRecurrenceDialog(w, v, cell.catalogId ? entryOf(ctx.cat, w, cell.catalogId) : null, b.dataset.period || 'Période');
            if (!changed) return;
            render(form);
            form.querySelector(`[data-op="tpl-freq"][data-v="${CSS.escape(v)}"]`)?.focus({ preventScroll: true });
            return;
          }
          case 'tpl-suggest': {
            const countFilled = () => w.timetable.periods
              .filter((p) => p.type === 'periode')
              .reduce((acc, p) => acc + [1, 2, 3, 4, 5].filter((j) => {
                const cell = w.timetable.template[`${j}-${p.id}`];
                return cell?.catalogId || cell?.locked;
              }).length, 0);
            const beforeFilled = countFilled();
            w.timetable.template = suggestedTemplate(ctx.cat, w);
            const added = countFilled() - beforeFilled;
            ctx.toast(added > 0
              ? `${added} case(s) vide(s) complétée(s) selon vos matières (cases déjà remplies et spécialistes conservés).`
              : 'Toutes les cases de l’horaire sont déjà remplies.');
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
          case 'ex-quick-add': {
            const from = form.exFrom?.value || '';
            const to = form.exTo?.value || from;
            const type = form.exType?.value === 'conge' ? 'conge' : 'pedago';
            const titre = (form.exTitle?.value || '').trim();
            uiState.exDraftType = type;
            if (!isValidISO(from)) {
              showError('Choisissez une date valide.');
              form.exFrom?.focus();
              return;
            }
            if (uiState.exIsRange) {
              if (!isValidISO(to) || from > to) {
                showError('Choisissez une plage de dates valide.');
                form.exTo?.focus();
                return;
              }
              const added = addExceptionRange(w, from, to, type, titre);
              ctx.toast(`${added} journée(s) ajoutée(s) (hors fins de semaine).`);
            } else {
              w.calendarExceptions = w.calendarExceptions.filter((x) => x.date !== from);
              w.calendarExceptions.push({ date: from, type, titre });
            }
            uiState.exDraftFrom = '';
            uiState.exDraftTo = '';
            uiState.exDraftTitle = '';
            render(form);
            form.exFrom?.focus();
            return;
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

  const currentFlowIdx = ONBOARD_FLOW.indexOf(tab);
  if (res?.action === 'next' && currentFlowIdx >= 0 && currentFlowIdx < ONBOARD_FLOW.length - 1) {
    await openSettings(ctx, ONBOARD_FLOW[currentFlowIdx + 1], { onboarding: true });
  }
}
