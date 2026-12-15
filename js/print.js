// Printable projections. They are built from explicit field lists so private notes
// can never leak into a printed document or copied substitution email.
import { entryOf, niveauName, shortNiveau } from './catalog.js';
import {
  lessonsOn, lessonCells, periodById, formatDate, weekDates, isSchoolDay, exceptionOn,
  templateCellForDate, teachingPeriods, schoolDays, mondayOf, termWeekInfo,
} from './calendar.js';
import { esc, safeUrl } from './util.js';

function publicLesson(doc, cat, l) {
  const p = periodById(doc, l.slotId);
  const e = entryOf(cat, doc, l.catalogId);
  const tags = l.tagIds.map((id) => doc.tagDefs.find((t) => t.id === id)?.label).filter(Boolean);
  const matieresLiees = l.linkedCatalogIds.map((id) => entryOf(cat, doc, id)?.nom).filter(Boolean);
  const g = doc.groups.find((x) => x.id === l.groupId);
  const baseNiveaux = g?.niveauIds.length ? g.niveauIds : doc.profile.niveauIds;
  const subNiveaux = l.niveauIds.length && baseNiveaux.length > 1 && l.niveauIds.length < baseNiveaux.length
    ? l.niveauIds.map(shortNiveau)
    : [];
  return {
    heure: p ? `${p.debut}–${periodById(doc, lessonCells(doc, l).at(-1))?.fin || p.fin}` : '',
    matiere: e?.nom || '',
    matieresLiees,
    couleur: e?.couleur || '#94a3b8',
    titre: l.titre,
    groupe: g?.nom || '',
    niveaux: subNiveaux,
    notes: l.notes,
    materiel: [...l.materiel],
    liens: [...l.liens],
    tags,
    statut: l.statut,
  };
}

function classHeaderLabel(doc, cat, groupId = '') {
  const g = groupId ? doc.groups.find((x) => x.id === groupId) : (doc.groups.length === 1 ? doc.groups[0] : null);
  const nivs = (g?.niveauIds.length ? g.niveauIds : doc.profile.niveauIds).map((id) => niveauName(cat, id));
  const parts = [];
  if (g?.nom) parts.push(g.nom);
  if (nivs.length && (!g?.nom || !nivs.some((n) => g.nom.toLowerCase().includes(n.toLowerCase().slice(0, 3))))) {
    parts.push(nivs.join(' / '));
  }
  return parts.join(' · ');
}

export function projectSubstitution(doc, cat, date, { groupId = '', includeAll = false } = {}) {
  const fixed = teachingPeriods(doc)
    .map((p) => ({ p, t: templateCellForDate(doc, date, p.id) }))
    .filter(({ t }) => t && t.locked && t.catalogId)
    .map(({ p, t }) => ({ heure: `${p.debut}–${p.fin}`, matiere: entryOf(cat, doc, t.catalogId)?.nom || '', note: t.note || '', fixe: true }));
  const dayActive = lessonsOn(doc, date).filter((l) => l.statut !== 'annulee' && (!groupId || !l.groupId || l.groupId === groupId));
  const items = dayActive.filter((l) => includeAll || l.includeSubstitution).map((l) => publicLesson(doc, cat, l));
  const excluded = dayActive
    .filter((l) => !includeAll && !l.includeSubstitution)
    .map((l) => {
      const p = periodById(doc, l.slotId);
      const end = periodById(doc, lessonCells(doc, l).at(-1));
      return { heure: p ? `${p.debut}–${end?.fin || p.fin}` : '', excluded: true };
    });
  const materielJour = [...new Set(items.flatMap((i) => i.materiel).map((m) => m.trim()).filter(Boolean))];
  const monday = mondayOf(date);
  const weekMemo = doc.weekMemoInSub?.[monday] ? (doc.weekMemos?.[monday] || '') : '';
  return {
    date,
    titreDate: formatDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    classe: classHeaderLabel(doc, cat, groupId),
    exception: exceptionOn(doc, date),
    dayNote: doc.dayNotes?.[date] || '',
    weekMemo,
    bloc: doc.substitutionBlock,
    materielJour,
    pauses: doc.timetable.periods.filter((p) => p.type !== 'periode').map((p) => ({ heure: `${p.debut}–${p.fin}`, nom: p.type === 'diner' ? 'Dîner' : 'Récréation' })),
    fixes: fixed,
    excluded,
    items,
  };
}

export function projectWeek(doc, cat, monday, groupId = '') {
  return weekDates(monday).map((date) => ({
    date,
    label: formatDate(date, { weekday: 'long', day: 'numeric', month: 'short' }),
    dayNote: doc.dayNotes?.[date] || '',
    exception: exceptionOn(doc, date),
    school: isSchoolDay(doc, date),
    items: lessonsOn(doc, date)
      .filter((l) => !groupId || !l.groupId || l.groupId === groupId)
      .map((l) => ({ slotId: l.slotId, cells: lessonCells(doc, l), ...publicLesson(doc, cat, l) })),
  }));
}

function subRows(sub) {
  return [
    ...sub.items.map((i) => ({ ...i, sort: i.heure })),
    ...sub.fixes.map((f) => ({ ...f, sort: f.heure })),
    ...(sub.excluded || []).map((x) => ({ ...x, sort: x.heure })),
    ...sub.pauses.map((p) => ({ heure: p.heure, pause: p.nom, sort: p.heure })),
  ].sort((a, b) => a.sort.localeCompare(b.sort));
}

export function substitutionHtml(sub) {
  const rows = subRows(sub);
  return `<section class="print-sub">
    <div class="print-head-bar">
      <div>
        <h1>Feuille de suppléance${sub.classe ? ` — ${esc(sub.classe)}` : ''}</h1>
        <p class="print-date">${esc(sub.titreDate)}${sub.exception ? ` — ${esc(sub.exception.titre || 'Journée non scolaire')}` : ''}</p>
      </div>
    </div>
    ${sub.dayNote ? `<div class="print-day-note"><strong>Note du jour :</strong> ${esc(sub.dayNote).replace(/\n/g, '<br>')}</div>` : ''}
    ${sub.weekMemo ? `<div class="print-day-note"><strong>Mémo / Agenda de la semaine :</strong> ${esc(sub.weekMemo).replace(/\n/g, '<br>')}</div>` : ''}
    ${sub.bloc ? `<div class="print-fixed"><h2>Informations générales</h2><p>${esc(sub.bloc).replace(/\n/g, '<br>')}</p></div>` : ''}
    ${sub.materielJour?.length ? `<div class="print-mat-box"><strong>Matériel de la journée :</strong> ${sub.materielJour.map(esc).join(' · ')}</div>` : ''}
    <table class="print-table"><thead><tr><th>Heure</th><th>Matière / bloc</th><th>Déroulement</th><th>Matériel</th><th class="col-fait">Fait</th></tr></thead><tbody>
    ${rows.map((r) => r.pause
      ? `<tr class="pause"><td>${esc(r.heure)}</td><td colspan="4">${esc(r.pause)}</td></tr>`
      : r.fixe
        ? `<tr class="fixed-row"><td>${esc(r.heure)}</td><td><strong>${esc(r.matiere)}</strong></td><td colspan="2">${r.note ? esc(r.note) : 'Bloc fixe'}</td><td class="col-fait"></td></tr>`
        : r.excluded
          ? `<tr class="fixed-row"><td>${esc(r.heure)}</td><td><em>Période remplacée</em></td><td colspan="2">Plan B ou consignes des informations générales.</td><td class="col-fait">☐ Oui<br>☐ Suite</td></tr>`
          : `<tr><td>${esc(r.heure)}</td><td><span class="dot" style="background:${esc(r.couleur)}"></span>${esc(r.matiere)}${r.matieresLiees?.length ? `<br><small>+ ${esc(r.matieresLiees.join(', '))}</small>` : ''}${r.groupe ? `<br><small>${esc(r.groupe)}</small>` : ''}${r.niveaux?.length ? `<br><small>${esc(r.niveaux.join(', '))}</small>` : ''}</td>
            <td><strong>${esc(r.titre || r.matiere)}</strong>${r.tags?.length ? ` ${r.tags.map((t) => `<span class="print-tag">${esc(t)}</span>`).join('')}` : ''}${r.notes ? `<p>${esc(r.notes).replace(/\n/g, '<br>')}</p>` : ''}${r.liens.length ? `<p><small>${r.liens.map((u) => esc(safeUrl(u) || u)).join('<br>')}</small></p>` : ''}</td>
            <td>${r.materiel.map(esc).join('<br>')}</td>
            <td class="col-fait">☐ Oui<br>☐ Suite</td></tr>`).join('')}
    </tbody></table>
    ${sub.items.length ? '' : '<p>Aucune séance incluse pour cette journée.</p>'}
    <p class="print-foot">Retour de la personne suppléante <small>(séances complétées / à reprendre / remarques générales de groupe — sans nom d’élève)</small> :</p>
    <div class="print-lines"></div>
  </section>`;
}

/** Plain-text substitution summary ready to paste in an email (never includes privateNotes or excluded lesson details). */
export function substitutionText(sub) {
  const out = [];
  out.push(`FEUILLE DE SUPPLÉANCE${sub.classe ? ` — ${sub.classe}` : ''}`);
  out.push(sub.titreDate.charAt(0).toUpperCase() + sub.titreDate.slice(1));
  if (sub.dayNote) out.push('', `NOTE DU JOUR : ${sub.dayNote}`);
  if (sub.weekMemo) out.push('', `MÉMO / AGENDA DE LA SEMAINE : ${sub.weekMemo}`);
  if (sub.bloc) out.push('', 'INFORMATIONS GÉNÉRALES :', sub.bloc);
  if (sub.materielJour?.length) out.push('', `MATÉRIEL DE LA JOURNÉE : ${sub.materielJour.join(', ')}`);
  out.push('', 'HORAIRE DE LA JOURNÉE :');
  for (const r of subRows(sub)) {
    if (r.pause) out.push(`- ${r.heure} | ${r.pause}`);
    else if (r.fixe) out.push(`- ${r.heure} | ${r.matiere}${r.note ? ` — ${r.note}` : ' (bloc fixe)'}`);
    else if (r.excluded) out.push(`- ${r.heure} | Période remplacée / Plan B (voir informations générales)`);
    else {
      const subj = r.matieresLiees?.length ? `${r.matiere} + ${r.matieresLiees.join(', ')}` : r.matiere;
      const tags = r.tags?.length ? ` [${r.tags.join(', ')}]` : '';
      const head = `- ${r.heure} | ${subj}${r.groupe ? ` (${r.groupe})` : ''}${r.niveaux?.length ? ` [${r.niveaux.join(', ')}]` : ''} : ${r.titre || r.matiere}${tags}`;
      out.push(head);
      if (r.notes) out.push(`  Déroulement : ${r.notes.replace(/\n/g, ' / ')}`);
      if (r.materiel.length) out.push(`  Matériel : ${r.materiel.join(', ')}`);
      if (r.liens.length) out.push(`  Liens : ${r.liens.join(' · ')}`);
    }
  }
  return out.join('\n');
}

export function multiSubstitutionHtml(doc, cat, fromDate, toDate, opts = {}) {
  const days = schoolDays(doc, fromDate, toDate);
  if (!days.length) return substitutionHtml(projectSubstitution(doc, cat, fromDate, opts));
  return days.map((d) => substitutionHtml(projectSubstitution(doc, cat, d, opts))).join('');
}

export function weekHtml(doc, cat, days, title, memo = '', { groupId = '' } = {}) {
  const rows = doc.timetable.periods;
  const classe = classHeaderLabel(doc, cat, groupId);
  const info = days[0]?.date ? termWeekInfo(doc, days[0].date) : null;
  const subMeta = [classe, info ? `Étape ${info.termIndex} — Sem. ${info.week}/${info.total}` : ''].filter(Boolean).join(' · ');
  return `<section class="print-week">
    <div class="print-head-bar">
      <h1>${esc(title)}</h1>
      ${subMeta ? `<p class="print-date">${esc(subMeta)}</p>` : ''}
    </div>
    ${memo ? `<div class="print-day-note"><strong>Mémo de la semaine :</strong> ${esc(memo).replace(/\n/g, '<br>')}</div>` : ''}
    <table class="print-table week"><thead><tr><th></th>${days.map((d) => `<th>${esc(d.label)}${d.dayNote ? `<div class="print-th-note">${esc(d.dayNote)}</div>` : ''}</th>`).join('')}</tr></thead><tbody>
    ${rows.map((p) => p.type !== 'periode'
      ? `<tr class="pause"><td>${p.debut}</td><td colspan="5">${p.type === 'diner' ? 'Dîner' : 'Récréation'}</td></tr>`
      : `<tr><td>${p.debut}<br>${p.fin}</td>${days.map((d) => {
          if (!d.school) return `<td class="off">${d.exception ? esc(d.exception.titre || (d.exception.type === 'conge' ? 'Congé' : 'Pédago')) : ''}</td>`;
          const i = d.items.find((x) => x.cells.includes(p.id));
          const t = templateCellForDate(doc, d.date, p.id);
          if (!i) return `<td>${t && t.locked && t.catalogId ? `${esc(entryOf(cat, doc, t.catalogId)?.nom)}${t.note ? `<br><small>${esc(t.note)}</small>` : ''}` : ''}</td>`;
          if (i.slotId !== p.id) return `<td class="${i.statut === 'annulee' ? 'is-cancelled' : ''}" style="border-left:4px solid ${esc(i.couleur)}"><small>↳ suite : ${esc(i.titre || i.matiere)}</small></td>`;
          const tags = i.tags?.length ? `<div>${i.tags.map((tg) => `<span class="print-tag">${esc(tg)}</span>`).join('')}</div>` : '';
          const niv = i.niveaux?.length ? ` <span class="print-tag">${esc(i.niveaux.join(', '))}</span>` : '';
          const linked = i.matieresLiees?.length ? ` <small>+ ${esc(i.matieresLiees.join(', '))}</small>` : '';
          const mat = i.materiel?.length ? `<span class="print-mat">Mat. : ${esc(i.materiel.join(', '))}</span>` : '';
          const cancelBadge = i.statut === 'annulee' ? ' <span class="print-tag">Annulée</span>' : '';
          return `<td class="${i.statut === 'annulee' ? 'is-cancelled' : ''}" style="border-left:4px solid ${esc(i.couleur)}"><small>${esc(i.matiere)}</small>${linked}${niv}${cancelBadge}<br><strong>${esc(i.titre || '—')}</strong>${tags}${i.notes ? `<br><span class="clip">${esc(i.notes)}</span>` : ''}${mat}</td>`;
        }).join('')}</tr>`).join('')}
    </tbody></table></section>`;
}

export function printHtml(kind, html) {
  const root = document.getElementById('print-root');
  root.innerHTML = html;
  document.body.dataset.print = kind;
  const cleanup = () => {
    delete document.body.dataset.print;
    root.innerHTML = '';
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
}
