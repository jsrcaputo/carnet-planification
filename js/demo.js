// Fictitious demo data, kept in memory only (never written to localStorage).
import { defaultDoc, normalizeLesson } from './storage.js';
import { addDays, mondayOf, isSchoolDay, termOf, weekday, inYear } from './calendar.js';
import { competencesFor, profileSubjectIds } from './catalog.js';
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
  doc.groups = [{ id: 'g1', nom: '3e année — groupe 301', niveauIds: ['3'], subjectIds: profileSubjectIds(cat, doc), subjectIdsConfigured: true }];
  doc.substitutionBlock = [
    'Local : 301 · Collègue-ressource : classe 302 (voisine)',
    'Accueil : causerie de 10 minutes au tapis, puis lecture silencieuse.',
    'Gestion de classe : signal sonore (carillon) pour retour au calme.',
    'Documents sur le bureau : plan de classe, liste des allergies et procédures d’urgence.',
    'Départs / Transport / SDG : la liste papier autobus / marcheurs / service de garde est dans le cartable rouge sur le bureau.',
  ].join('\n');
  doc.ideas = [
    { id: uid('idee'), titre: 'Rallye-lecture en équipes', catalogId: 'francais', notes: 'Trois stations, 15 min chacune.' },
    { id: uid('idee'), titre: 'Défi des fractions avec des pizzas en carton', catalogId: 'mathematique', notes: '' },
    { id: uid('idee'), titre: 'Sortie au parc : observation des arbres', catalogId: 'science', notes: 'Prévoir loupes.' },
  ];
  const plan = {
    1: ['francais', 'mathematique', 'francais', 'science', 'arts_plastiques'],
    2: ['mathematique', 'francais', 'univers_social', 'ccq', 'als'],
    3: ['francais', 'mathematique', 'biblio_info', 'science', 'plan_travail'],
    4: ['mathematique', 'francais', 'francais', 'univers_social', 'musique'],
    5: ['francais', 'mathematique', 'plan_travail', 'ccq', 'tampon'],
  };
  const fixedNotes = {
    '2-p5': 'Spécialiste anglais — local 204',
    '3-p3': 'Conduire le groupe à la bibliothèque',
    '4-p5': 'Spécialiste musique — local 108',
  };
  const ids = doc.timetable.periods.filter((p) => p.type === 'periode').map((p) => p.id);
  for (let j = 1; j <= 5; j++) {
    ids.forEach((pid, i) => {
      const k = `${j}-${pid}`;
      const note = fixedNotes[k];
      doc.timetable.template[k] = {
        catalogId: plan[j][i],
        locked: Boolean(note),
        groupId: 'g1',
        ...(note ? { note } : {}),
      };
    });
  }

  const anchor = inYear(doc, today) ? today : doc.year.debut;
  const monday = mondayOf(anchor);
  doc.weekMemos[monday] = 'Étude : mots de la semaine 12 et tables de 3–4. Penser aux feuilles d’autorisation pour la sortie au parc.';
  doc.weekMemoInSub[monday] = true;
  if (isSchoolDay(doc, anchor)) doc.dayNotes[anchor] = 'Récréation : surveillance cour arrière (10 h – 10 h 20).';
  applyTemplate(doc, addDays(monday, -7), addDays(monday, 11));

  const fra = competencesFor(cat, 'francais', ['3']);
  const mat = competencesFor(cat, 'mathematique', ['3']);
  const us = competencesFor(cat, 'univers_social', ['3']);
  const nf = fra.flatMap((c) => c.notions);
  const nm = mat.flatMap((c) => c.notions);
  const nu = us.flatMap((c) => c.notions);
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
    const isInter = d === 8 && nu[0];
    enrich(date, first, {
      titre: isInter ? 'Lecture informative — Iroquoiens vers 1500' : (fr ? fr.titre.split('(')[0].trim() : 'Lecture'),
      linkedCatalogIds: isInter ? ['univers_social'] : [],
      notes: 'Modelage puis pratique guidée en dyades.',
      notionIds: isInter ? [fr.id, nu[0].id] : (fr ? [fr.id] : []),
      competenceIds: fr ? [fr.competenceId] : [],
      materiel: ['Album jeunesse', 'Cahier de lecture'],
      tagIds: d === 4 ? ['formatif'] : d % 3 === 0 ? ['magistral'] : ['sous_groupes'],
      statut: past ? 'faite' : 'planifiee',
      privateNotes: 'Surveiller la compréhension de l’équipe bleue.',
    });
    enrich(date, second, {
      titre: ma ? ma.titre.split('(')[0].trim() : 'Mathématique',
      notes: 'Manipulation, puis exercices au cahier.',
      notionIds: ma ? [ma.id] : [],
      competenceIds: ma ? [ma.competenceId] : [],
      materiel: d % 2 ? ['Blocs base 10'] : ['Réglettes', 'Feuille d’exercices'],
      tagIds: d === 9 ? ['evaluation'] : ['ateliers'],
      statut: past ? 'faite' : 'planifiee',
      coverageAction: d > 5 ? 'reinvesti' : 'vu',
    });
  }
  const sci = competencesFor(cat, 'science', ['3']).flatMap((c) => c.notions);
  const ccq = competencesFor(cat, 'ccq', ['3']).flatMap((c) => c.notions);
  const arts = competencesFor(cat, 'arts_plastiques', ['3']).flatMap((c) => c.notions);
  const pickIds = (arr, start, count) => arr.slice(start, start + count).map((n) => n.id);

  const e1Notions = [...new Set([
    ...pickIds(nf, 0, 4),
    ...pickIds(nm, 0, 3),
    ...pickIds(nu, 0, 2),
    ...pickIds(sci, 0, 2),
    ...pickIds(arts, 0, 1),
  ])];
  const e2Notions = [...new Set([
    ...pickIds(nf, 2, 5), // includes spiral overlap from e1
    ...pickIds(nm, 3, 4),
    ...pickIds(nu, 1, 2),
    ...pickIds(sci, 2, 2),
    ...(ccq[0] ? [ccq[0].id] : []),
  ])];
  const e3Notions = [...new Set([
    ...pickIds(nf, 6, 4),
    ...pickIds(nm, 6, 4),
    ...pickIds(nu, 3, 2),
    ...pickIds(sci, 4, 2),
    ...pickIds(ccq, 2, 1),
    ...pickIds(arts, 1, 1),
  ])];

  doc.annualTargets = [
    {
      id: uid('obj'),
      termId: 'e1',
      groupId: 'g1',
      niveauId: '3',
      notionIds: e1Notions,
      evalCompetenceIds: ['fra_lire', 'fra_ecrire', 'mat_c2', 'us_c1'],
    },
    {
      id: uid('obj'),
      termId: 'e2',
      groupId: 'g1',
      niveauId: '3',
      notionIds: e2Notions,
      evalCompetenceIds: ['fra_lire', 'fra_ecrire', 'mat_c1', 'mat_c2', 'sci_demarche'],
    },
    {
      id: uid('obj'),
      termId: 'e3',
      groupId: 'g1',
      niveauId: '3',
      notionIds: e3Notions,
      evalCompetenceIds: ['fra_lire', 'fra_ecrire', 'fra_oral', 'mat_c1', 'mat_c2', 'us_c1', 'sci_demarche', 'ccq_c1', 'ap_c1'],
    },
  ];

  doc.annualThemes = [
    {
      id: uid('thm'),
      termId: 'e1',
      groupId: 'g1',
      niveauId: '3',
      titre: 'La rentrée et mon milieu',
      periode: 'Sept–Oct',
      note: 'Album de rentrée · Sortie au parc du quartier',
      couleur: '#2563eb',
      notionIds: [...pickIds(nf, 0, 2), ...pickIds(nu, 0, 1)].filter(Boolean),
    },
    {
      id: uid('thm'),
      termId: 'e2',
      groupId: 'g1',
      niveauId: '3',
      titre: 'Iroquoiens vers 1500 & récits',
      periode: 'Nov–Déc',
      note: 'SAÉ interdisciplinaire Français + Univers social · Maquette maison longue',
      couleur: '#d97706',
      notionIds: [...pickIds(nf, 2, 2), ...pickIds(nu, 1, 2)].filter(Boolean),
    },
    {
      id: uid('thm'),
      termId: 'e2',
      groupId: 'g1',
      niveauId: '3',
      titre: 'Fractions et expériences d’hiver',
      periode: 'Jan–Fév',
      note: 'Ateliers de manipulation · Expériences états de la matière',
      couleur: '#059669',
      notionIds: [...pickIds(nm, 3, 2), ...pickIds(sci, 2, 1)].filter(Boolean),
    },
    {
      id: uid('thm'),
      termId: 'e3',
      groupId: 'g1',
      niveauId: '3',
      titre: 'Récits d’aventure & découvertes',
      periode: 'Mar–Avr',
      note: 'Cercle de lecture · Projet scientifique',
      couleur: '#7c3aed',
      notionIds: [...pickIds(nf, 6, 2), ...pickIds(sci, 4, 2)].filter(Boolean),
    },
    {
      id: uid('thm'),
      termId: 'e3',
      groupId: 'g1',
      niveauId: '3',
      titre: 'Vivre ensemble & bilan de fin d’année',
      periode: 'Mai–Juin',
      note: 'Exposition des projets · Activités de clôture',
      couleur: '#0284c7',
      notionIds: [...pickIds(ccq, 2, 1), ...pickIds(arts, 1, 1)],
    },
  ];
  return doc;
}
