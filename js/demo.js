// Fictitious demo data, kept in memory only (never written to localStorage).
import { defaultDoc, normalizeLesson } from './storage.js';
import { addDays, mondayOf, isSchoolDay, termOf, weekday, inYear } from './calendar.js';
import { competencesFor } from './catalog.js';
import { applyTemplate } from './moves.js';
import { uid } from './util.js';

export function buildDemoDoc(cat, today) {
  const doc = defaultDoc(cat, '2026-09-01', 'titulaire');
  doc.year.terms = [
    { id: 'e1', debut: '2026-08-27', fin: '2026-10-30' },
    { id: 'e2', debut: '2026-11-02', fin: '2027-02-12' },
    { id: 'e3', debut: '2027-02-15', fin: '2027-06-22' },
  ];
  doc.calendarExceptions = [
    ...[
      ['2026-09-07', 'Fête du Travail'],
      ['2026-10-12', 'Action de grâce'],
      ['2027-03-26', 'Vendredi saint'],
      ['2027-03-29', 'Lundi de Pâques'],
      ['2027-05-24', 'Journée nationale des patriotes'],
    ].map(([date, titre]) => ({ date, type: 'conge', titre })),
    ...['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25',
      '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01']
      .map((date) => ({ date, type: 'conge', titre: 'Congé des Fêtes' })),
    ...['2027-03-01', '2027-03-02', '2027-03-03', '2027-03-04', '2027-03-05']
      .map((date) => ({ date, type: 'conge', titre: 'Semaine de relâche' })),
    ...['2026-09-25', '2026-10-05', '2026-11-04', '2026-11-20', '2026-12-04',
      '2027-01-04', '2027-01-21', '2027-02-05', '2027-02-26', '2027-04-22', '2027-05-11']
      .map((date) => ({ date, type: 'pedago', titre: 'Journée pédagogique' })),
  ];
  doc.profile.niveauIds = ['3'];
  doc.groups = [{ id: 'g1', nom: '3e année — groupe 301', niveauIds: ['3'] }];
  doc.substitutionBlock = 'Accueil : causerie de 10 minutes au tapis.\nRetour au calme : lecture silencieuse.\nEn cas de besoin : enseignante de la classe 302 (voisine).\nLe plan de classe et la liste des allergies sont sur le bureau.';
  doc.ideas = [
    { id: uid('idee'), titre: 'Rallye-lecture en équipes', catalogId: 'francais', notes: 'Trois stations, 15 min chacune.' },
    { id: uid('idee'), titre: 'Défi des fractions avec des pizzas en carton', catalogId: 'mathematique', notes: '' },
    { id: uid('idee'), titre: 'Sortie au parc : observation des arbres', catalogId: 'science', notes: 'Prévoir loupes.' },
  ];
  const plan = { 1: ['francais', 'mathematique', 'francais', 'science', 'arts_plastiques'], 2: ['mathematique', 'francais', 'univers_social', 'mathematique', 'ccq'], 3: ['francais', 'mathematique', 'biblio_info', 'science', 'tampon'], 4: ['mathematique', 'francais', 'francais', 'univers_social', 'arts_plastiques'], 5: ['francais', 'mathematique', 'routine', 'ccq', 'temps_libre_eleves'] };
  const ids = doc.timetable.periods.filter((p) => p.type === 'periode').map((p) => p.id);
  for (let j = 1; j <= 5; j++) {
    ids.forEach((pid, i) => {
      const isBiblio = j === 3 && pid === 'p3';
      doc.timetable.template[`${j}-${pid}`] = {
        catalogId: plan[j][i],
        locked: isBiblio,
        groupId: 'g1',
        ...(isBiblio ? { note: 'Conduire le groupe à la bibliothèque' } : {}),
      };
    });
  }

  const anchor = inYear(doc, today) ? today : doc.year.debut;
  const monday = mondayOf(anchor);
  doc.weekMemos[monday] = 'Photocopies d’évaluation math prêtes pour jeudi. Penser aux feuilles d’autorisation pour la sortie au parc.';
  if (isSchoolDay(doc, anchor)) doc.dayNotes[anchor] = 'Récréation : surveillance cour arrière (10 h – 10 h 20).';
  applyTemplate(doc, addDays(monday, -7), addDays(monday, 11));

  const fra = competencesFor(cat, 'francais', ['3']);
  const mat = competencesFor(cat, 'mathematique', ['3']);
  const nf = fra.flatMap((c) => c.notions);
  const nm = mat.flatMap((c) => c.notions);
  const enrich = (date, slotId, fields) => {
    const l = doc.lessons.find((x) => x.date === date && x.slotId === slotId);
    if (l) Object.assign(l, normalizeLesson({ ...l, ...fields }));
  };
  for (let d = 0; d < 12; d++) {
    const date = addDays(addDays(monday, -7), d);
    if (!isSchoolDay(doc, date)) continue;
    const past = date < anchor;
    const fr = nf[d % nf.length];
    const ma = nm[d % nm.length];
    const first = plan[weekday(date)][0] === 'francais' ? 'p1' : 'p2';
    const second = first === 'p1' ? 'p2' : 'p1';
    enrich(date, first, { titre: fr ? fr.titre.split('(')[0].trim() : 'Lecture', notes: 'Modelage puis pratique guidée en dyades.', notionIds: fr ? [fr.id] : [], competenceIds: fr ? [fr.competenceId] : [], materiel: ['Album jeunesse', 'Cahier de lecture'], tagIds: d % 3 === 0 ? ['magistral'] : ['sous_groupes'], statut: past ? 'faite' : 'planifiee', privateNotes: 'Surveiller la compréhension de l’équipe bleue.' });
    enrich(date, second, { titre: ma ? ma.titre.split('(')[0].trim() : 'Mathématique', notes: 'Manipulation, puis exercices au cahier.', notionIds: ma ? [ma.id] : [], competenceIds: ma ? [ma.competenceId] : [], materiel: d % 2 ? ['Blocs base 10'] : ['Réglettes', 'Feuille d’exercices'], tagIds: d === 9 ? ['evaluation'] : ['ateliers'], statut: past ? 'faite' : 'planifiee', coverageAction: d > 5 ? 'reinvesti' : 'vu' });
  }
  const term = termOf(doc, anchor);
  if (term) {
    doc.annualTargets.push({ id: uid('obj'), termId: term.id, groupId: 'g1', niveauId: '3', notionIds: nf.slice(0, 6).map((n) => n.id), evalCompetenceIds: fra.slice(0, 2).map((c) => c.id) });
  }
  return doc;
}
