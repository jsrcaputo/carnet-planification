// Printable projections. They are built from explicit field lists so private notes
// can never leak into a printed document.
import { entryOf } from './catalog.js';
import { lessonsOn, lessonCells, periodById, formatDate, weekDates, isSchoolDay, exceptionOn, templateCell, weekday, teachingPeriods } from './calendar.js';
import { esc, safeUrl } from './util.js';

function publicLesson(doc, cat, l) {
  const p = periodById(doc, l.slotId);
  const e = entryOf(cat, doc, l.catalogId);
  return {
    heure: p ? `${p.debut}–${periodById(doc, lessonCells(doc, l).at(-1))?.fin || p.fin}` : '',
    matiere: e?.nom || '',
    couleur: e?.couleur || '#94a3b8',
    titre: l.titre,
    groupe: doc.groups.find((g) => g.id === l.groupId)?.nom || '',
    notes: l.notes,
    materiel: [...l.materiel],
    liens: [...l.liens],
    statut: l.statut,
  };
}

export function projectSubstitution(doc, cat, date) {
  const fixed = teachingPeriods(doc)
    .map((p) => ({ p, t: templateCell(doc, weekday(date), p.id) }))
    .filter(({ t }) => t && t.locked && t.catalogId)
    .map(({ p, t }) => ({ heure: `${p.debut}–${p.fin}`, matiere: entryOf(cat, doc, t.catalogId)?.nom || '', fixe: true }));
  return {
    date,
    titreDate: formatDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    exception: exceptionOn(doc, date),
    bloc: doc.substitutionBlock,
    pauses: doc.timetable.periods.filter((p) => p.type !== 'periode').map((p) => ({ heure: `${p.debut}–${p.fin}`, nom: p.type === 'diner' ? 'Dîner' : 'Récréation' })),
    fixes: fixed,
    items: lessonsOn(doc, date).filter((l) => l.includeSubstitution && l.statut !== 'annulee').map((l) => publicLesson(doc, cat, l)),
  };
}

export function projectWeek(doc, cat, monday, groupId = '') {
  return weekDates(monday).map((date) => ({
    date,
    label: formatDate(date, { weekday: 'long', day: 'numeric', month: 'short' }),
    exception: exceptionOn(doc, date),
    school: isSchoolDay(doc, date),
    items: lessonsOn(doc, date)
      .filter((l) => !groupId || !l.groupId || l.groupId === groupId)
      .map((l) => ({ slotId: l.slotId, cells: lessonCells(doc, l), ...publicLesson(doc, cat, l) })),
  }));
}

export function substitutionHtml(sub) {
  const rows = [
    ...sub.items.map((i) => ({ ...i, sort: i.heure })),
    ...sub.fixes.map((f) => ({ ...f, sort: f.heure })),
    ...sub.pauses.map((p) => ({ heure: p.heure, pause: p.nom, sort: p.heure })),
  ].sort((a, b) => a.sort.localeCompare(b.sort));
  return `<section class="print-sub">
    <h1>Feuille de suppléance</h1>
    <p class="print-date">${esc(sub.titreDate)}${sub.exception ? ` — ${esc(sub.exception.titre || 'Journée non scolaire')}` : ''}</p>
    ${sub.bloc ? `<div class="print-fixed"><h2>Informations générales</h2><p>${esc(sub.bloc).replace(/\n/g, '<br>')}</p></div>` : ''}
    <table class="print-table"><thead><tr><th>Heure</th><th>Matière / bloc</th><th>Déroulement</th><th>Matériel</th></tr></thead><tbody>
    ${rows.map((r) => r.pause
      ? `<tr class="pause"><td>${esc(r.heure)}</td><td colspan="3">${esc(r.pause)}</td></tr>`
      : r.fixe
        ? `<tr><td>${esc(r.heure)}</td><td colspan="3">${esc(r.matiere)}</td></tr>`
        : `<tr><td>${esc(r.heure)}</td><td><span class="dot" style="background:${esc(r.couleur)}"></span>${esc(r.matiere)}${r.groupe ? `<br><small>${esc(r.groupe)}</small>` : ''}</td>
          <td><strong>${esc(r.titre)}</strong>${r.notes ? `<p>${esc(r.notes).replace(/\n/g, '<br>')}</p>` : ''}${r.liens.length ? `<p><small>${r.liens.map((u) => esc(safeUrl(u) || u)).join('<br>')}</small></p>` : ''}</td>
          <td>${r.materiel.map(esc).join('<br>')}</td></tr>`).join('')}
    </tbody></table>
    ${sub.items.length ? '' : '<p>Aucune séance incluse pour cette journée.</p>'}
    <p class="print-foot">Notes pour la personne suppléante :</p><div class="print-lines"></div>
  </section>`;
}

export function weekHtml(doc, cat, days, title) {
  const rows = doc.timetable.periods;
  return `<section class="print-week">
    <h1>${esc(title)}</h1>
    <table class="print-table week"><thead><tr><th></th>${days.map((d) => `<th>${esc(d.label)}</th>`).join('')}</tr></thead><tbody>
    ${rows.map((p) => p.type !== 'periode'
      ? `<tr class="pause"><td>${p.debut}</td><td colspan="5">${p.type === 'diner' ? 'Dîner' : 'Récréation'}</td></tr>`
      : `<tr><td>${p.debut}<br>${p.fin}</td>${days.map((d) => {
          if (!d.school) return `<td class="off">${d.exception ? esc(d.exception.titre || (d.exception.type === 'conge' ? 'Congé' : 'Pédago')) : ''}</td>`;
          const i = d.items.find((x) => x.cells.includes(p.id));
          const t = templateCell(doc, weekday(d.date), p.id);
          if (!i) return `<td>${t && t.locked && t.catalogId ? esc(entryOf(cat, doc, t.catalogId)?.nom) : ''}</td>`;
          if (i.slotId !== p.id) return `<td style="border-left:4px solid ${esc(i.couleur)}"><small>↳ suite : ${esc(i.titre || i.matiere)}</small></td>`;
          return `<td style="border-left:4px solid ${esc(i.couleur)}"><small>${esc(i.matiere)}</small><br><strong>${esc(i.titre)}</strong>${i.notes ? `<br><span class="clip">${esc(i.notes)}</span>` : ''}</td>`;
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
