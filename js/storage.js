import { isValidISO, isValidTime, quebecSchoolYear, splitLastTerm, lessonCells, weekday, addYears } from './calendar.js';
import { resolveCompetenceId } from './catalog.js';
import { uid } from './util.js';

export const STORAGE_KEY = 'maplanif.v1';
export const SCHEMA_VERSION = 1;
export const STATUTS = ['planifiee', 'faite', 'annulee'];
export const MIN_PERIODS = 2;
export const MAX_PERIODS = 8;
export const YEAR_TERM_COUNTS = [3, 4];

export const DEFAULT_TAGS = [
  { id: 'evaluation', label: 'Évaluation (bulletin)', couleur: '#dc2626' },
  { id: 'formatif', label: 'Observation / Formatif', couleur: '#0284c7' },
  { id: 'magistral', label: 'Enseignement explicite', couleur: '#2563eb' },
  { id: 'sae', label: 'SAÉ / Projet', couleur: '#7c3aed' },
  { id: 'sous_groupes', label: 'Sous-groupes / Différenciation', couleur: '#d97706' },
  { id: 'ateliers', label: 'Ateliers / Centres', couleur: '#059669' },
];
export const EVAL_TAG = 'evaluation';

const SUB_TEMPLATES = {
  titulaire: [
    'Local : [n° du local] · Collègue-ressource : [local voisin]',
    'Accueil & routines : [ex. lecture silencieuse 10 min, prise des présences au secrétariat]',
    'Gestion de classe : [ex. signal de retour au calme, système d’émulation de groupe]',
    'Surveillances : [ex. récréation du mardi matin, corridor dîner — voir horaire affiché]',
    'Documents sur le bureau : plan de classe, liste des allergies et procédures d’urgence.',
    'Déplacements / spécialistes : [ex. conduire le groupe en anglais / musique au local indiqué]',
    'Départs / Transport / SDG : [emplacement de la liste papier autobus / marcheurs / service de garde — aucune donnée nominative ici]',
    'Plan B (si une activité se termine tôt) : [ex. lecture autonome, plan de travail, bac de défis math]',
  ].join('\n'),
  prescolaire: [
    'Local : [n° du local] · Collègue / TES-intervenante : [local voisin / horaire]',
    'Accueil, vestiaire & habillage : [routines d’arrivée, casiers, bottes/manteaux]',
    'Routines de jeu libre & rangement : [signal sonore de rangement, règles des coins de jeu]',
    'Collation, hygiène & détente : [heures de collation, lavage des mains, coin détente/albums]',
    'Documents sur le bureau : plan de classe, liste des allergies et procédures d’urgence.',
    'Départs / Transport / Service de garde (SDG) : [emplacement de la liste papier et point de rencontre de sortie]',
    'Plan B : [albums jeunesse sur le bureau, comptines, pâte à modeler / dessin libre]',
  ].join('\n'),
  specialiste: [
    'Local spécialisé / Chariot : [n° du local ou emplacement du chariot et des clés]',
    'Transition entre les groupes : [où récupérer et reconduire les groupes, signal de début/fin]',
    'Gestion de classe & rangement : [signal de retour au calme, consignes de rangement du matériel]',
    'Documents disponibles : horaires des groupes, listes d’allergies et procédures d’urgence (au bureau).',
    'Plan B (si une activité se termine tôt) : [activité courte réutilisable avec tous les groupes]',
  ].join('\n'),
};

export function substitutionTemplateFor(roleId = 'titulaire') {
  if (roleId === 'prescolaire') return SUB_TEMPLATES.prescolaire;
  if (roleId && roleId.startsWith('specialiste')) return SUB_TEMPLATES.specialiste;
  return SUB_TEMPLATES.titulaire;
}

export const SUBSTITUTION_TEMPLATE = SUB_TEMPLATES.titulaire;

export function defaultPeriods() {
  return [
    { id: 'p1', type: 'periode', debut: '08:00', fin: '09:00', locked: false },
    { id: 'p2', type: 'periode', debut: '09:00', fin: '10:00', locked: false },
    { id: 'r1', type: 'recreation', debut: '10:00', fin: '10:20', locked: true },
    { id: 'p3', type: 'periode', debut: '10:20', fin: '11:20', locked: false },
    { id: 'd1', type: 'diner', debut: '11:20', fin: '12:40', locked: true },
    { id: 'p4', type: 'periode', debut: '12:40', fin: '13:40', locked: false },
    { id: 'r2', type: 'recreation', debut: '13:40', fin: '14:00', locked: true },
    { id: 'p5', type: 'periode', debut: '14:00', fin: '15:00', locked: false },
  ];
}

export function defaultYear(today) {
  const [y, m] = today.split('-').map(Number);
  const start = m >= 7 ? y : y - 1;
  return quebecSchoolYear(start);
}

export function defaultDoc(cat, today, roleId = 'titulaire') {
  const role = cat.roles.find((r) => r.id === roleId) || cat.roles[0];
  const niveau = role?.niveauxDisponibles?.[0];
  return {
    schemaVersion: SCHEMA_VERSION,
    catalogVersion: cat.version,
    preferences: { theme: 'light', view: 'week', density: 'confort', panelOpen: true, lastExportAt: null },
    year: defaultYear(today),
    profile: { roleId: role?.id || '', niveauIds: niveau ? [niveau] : [] },
    groups: [{ id: 'g1', nom: 'Mon groupe', niveauIds: niveau ? [niveau] : [] }],
    customBlocks: [],
    colors: {},
    tagDefs: DEFAULT_TAGS.map((t) => ({ ...t })),
    timetable: { periods: defaultPeriods(), template: {} },
    routines: [],
    calendarExceptions: [],
    annualTargets: [],
    annualThemes: [],
    notionMastery: [],
    ideas: [],
    prepDone: [],
    prepCustom: {},
    weekMemos: {},
    weekMemoInSub: {},
    dayNotes: {},
    substitutionBlock: '',
    lessons: [],
  };
}

const str = (v, d = '') => (typeof v === 'string' ? v : v == null ? d : String(v));
const strArr = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x) : []);
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const strMap = (v) => (isObj(v) ? Object.fromEntries(Object.entries(v).filter(([k, val]) => isValidISO(k) && typeof val === 'string' && val.trim()).map(([k, val]) => [k, val])) : {});
const boolMap = (v) => (isObj(v) ? Object.fromEntries(Object.entries(v).filter(([k, val]) => isValidISO(k) && val === true).map(([k]) => [k, true])) : {});

export function normalizeLesson(raw = {}) {
  return {
    id: str(raw.id) || uid('s'),
    date: str(raw.date),
    slotId: str(raw.slotId),
    span: raw.span === 2 ? 2 : 1,
    locked: !!raw.locked,
    catalogId: str(raw.catalogId),
    linkedCatalogIds: strArr(raw.linkedCatalogIds),
    titre: str(raw.titre),
    groupId: str(raw.groupId),
    niveauIds: strArr(raw.niveauIds),
    notes: str(raw.notes),
    privateNotes: str(raw.privateNotes),
    competenceIds: strArr(raw.competenceIds),
    notionIds: strArr(raw.notionIds),
    materiel: strArr(raw.materiel),
    liens: strArr(raw.liens),
    tagIds: strArr(raw.tagIds),
    statut: STATUTS.includes(raw.statut) ? raw.statut : 'planifiee',
    coverageAction: raw.coverageAction === 'reinvesti' ? 'reinvesti' : 'vu',
    includeSubstitution: raw.includeSubstitution !== false,
    routineId: str(raw.routineId),
  };
}

function lessonModel(raw = {}) {
  const l = normalizeLesson(raw);
  const { id, date, slotId, statut, routineId, privateNotes, ...model } = l;
  return { ...model, privateNotes };
}

export function routineModel(lesson) {
  return lessonModel(lesson);
}

/**
 * Validates and fills a user document. Errors block an import; warnings are reported.
 */
export function normalizeDoc(raw, cat) {
  const errors = [];
  const warnings = [];
  if (!isObj(raw)) return { doc: null, errors: ['Le fichier ne contient pas un document « Ma planif » valide.'], warnings };
  if (typeof raw.schemaVersion === 'number' && raw.schemaVersion > SCHEMA_VERSION) {
    errors.push(`Version de document ${raw.schemaVersion} plus récente que celle de l'application (${SCHEMA_VERSION}).`);
  }
  if (raw.catalogVersion && raw.catalogVersion !== cat.version) {
    warnings.push(`Document créé avec la banque PDA ${raw.catalogVersion} (actuelle : ${cat.version}).`);
  }
  const base = defaultDoc(cat, isValidISO(raw?.year?.debut) ? raw.year.debut : '2026-09-01', raw?.profile?.roleId);
  const p = isObj(raw.preferences) ? raw.preferences : {};
  const y = isObj(raw.year) ? raw.year : {};
  const tagDefs = Array.isArray(raw.tagDefs)
    ? raw.tagDefs.filter(isObj).map((t) => ({ id: str(t.id) || uid('tag'), label: str(t.label), couleur: str(t.couleur, '#64748b') }))
    : base.tagDefs;
  if (!tagDefs.some((t) => t.id === EVAL_TAG)) {
    tagDefs.unshift({ ...DEFAULT_TAGS[0] });
  }
  const rawPrepCustom = isObj(raw.prepCustom) ? raw.prepCustom : {};
  const prepCustom = {};
  for (const [wk, arr] of Object.entries(rawPrepCustom)) {
    if (!isValidISO(wk) || !Array.isArray(arr)) continue;
    const clean = arr.filter(isObj).map((x) => {
      if (x.dueDate && !isValidISO(x.dueDate)) warnings.push('Une échéance de rappel invalide a été retirée.');
      return {
        id: str(x.id) || uid('pr'), text: str(x.text).trim(), done: !!x.done,
        ...(x.priority === true ? { priority: true } : {}),
        ...(isValidISO(x.dueDate) ? { dueDate: x.dueDate } : {}),
      };
    }).filter((x) => x.text);
    if (clean.length) prepCustom[wk] = clean;
  }

  const resolveCompList = (arr) => [...new Set(strArr(arr).map((id) => resolveCompetenceId(cat, id)))];

  const doc = {
    schemaVersion: SCHEMA_VERSION,
    catalogVersion: cat.version,
    preferences: {
      theme: p.theme === 'dark' ? 'dark' : 'light',
      view: ['dashboard', 'year', 'month', 'week', 'day'].includes(p.view) ? p.view : 'week',
      density: p.density === 'compact' ? 'compact' : 'confort',
      panelOpen: p.panelOpen !== false,
      lastExportAt: typeof p.lastExportAt === 'string' ? p.lastExportAt : null,
    },
    year: {
      id: str(y.id) || base.year.id,
      libelle: str(y.libelle) || base.year.libelle,
      debut: str(y.debut) || base.year.debut,
      fin: str(y.fin) || base.year.fin,
      terms: Array.isArray(y.terms) ? y.terms.map((t, i) => ({ id: str(t?.id) || `e${i + 1}`, debut: str(t?.debut), fin: str(t?.fin) })) : base.year.terms,
    },
    profile: {
      roleId: str(raw.profile?.roleId) || base.profile.roleId,
      niveauIds: raw.profile ? strArr(raw.profile.niveauIds) : base.profile.niveauIds,
    },
    groups: Array.isArray(raw.groups)
      ? raw.groups.filter(isObj).map((g) => ({
          id: str(g.id) || uid('g'),
          nom: str(g.nom),
          niveauIds: strArr(g.niveauIds),
          subjectIds: Array.isArray(g.subjectIds) ? strArr(g.subjectIds) : [],
          subjectIdsConfigured: g.subjectIdsConfigured !== false && Array.isArray(g.subjectIds),
        }))
      : base.groups,
    customBlocks: Array.isArray(raw.customBlocks)
      ? raw.customBlocks.filter(isObj).map((b) => ({
          id: str(b.id) || uid('perso'),
          nom: str(b.nom),
          couleur: str(b.couleur, '#64748b'),
          verrouillable: !!b.verrouillable,
          specialist: !!b.specialist,
        }))
      : [],
    colors: isObj(raw.colors) ? Object.fromEntries(Object.entries(raw.colors).filter(([, v]) => typeof v === 'string')) : {},
    tagDefs,
    timetable: {
      periods: Array.isArray(raw.timetable?.periods)
        ? raw.timetable.periods.filter(isObj).map((x) => ({
            id: str(x.id) || uid('p'),
            type: ['periode', 'recreation', 'diner'].includes(x.type) ? x.type : 'periode',
            debut: str(x.debut),
            fin: str(x.fin),
            locked: x.type === 'periode' ? false : x.locked !== false,
          })).sort((a, b) => a.debut.localeCompare(b.debut))
        : base.timetable.periods,
      template: isObj(raw.timetable?.template)
        ? Object.fromEntries(
            Object.entries(raw.timetable.template)
              .filter(([, v]) => isObj(v))
              .map(([k, v]) => {
                const freq = v.freq === 'biweekly' || v.freq === 'biweekly_a' || v.freq === 'biweekly_b' ? v.freq : '';
                return [k, {
                  catalogId: str(v.catalogId),
                  locked: !!v.locked,
                  groupId: str(v.groupId),
                  ...(freq ? { freq } : {}),
                  ...(freq === 'biweekly' && isValidISO(v.anchorDate) ? { anchorDate: v.anchorDate } : {}),
                  ...(freq === 'biweekly' && (v.beforeAnchor === 'weekly' || v.beforeAnchor === 'none') ? { beforeAnchor: v.beforeAnchor } : {}),
                  ...(isValidISO(v.fromDate) ? { fromDate: v.fromDate } : {}),
                  ...(isValidISO(v.toDate) ? { toDate: v.toDate } : {}),
                  ...(str(v.note).trim() ? { note: str(v.note).trim() } : {}),
                }];
              }),
          )
        : {},
    },
    routines: Array.isArray(raw.routines)
      ? raw.routines.filter(isObj).map((r) => ({ id: str(r.id) || uid('rt'), jour: Number(r.jour) || 1, slotId: str(r.slotId), debut: str(r.debut), model: lessonModel(r.model) }))
      : [],
    calendarExceptions: Array.isArray(raw.calendarExceptions)
      ? raw.calendarExceptions.filter(isObj).map((e) => ({ date: str(e.date), type: e.type === 'conge' ? 'conge' : 'pedago', titre: str(e.titre) }))
      : [],
    annualTargets: Array.isArray(raw.annualTargets)
      ? raw.annualTargets.filter(isObj).map((t) => ({
          id: str(t.id) || uid('obj'),
          termId: str(t.termId),
          groupId: str(t.groupId),
          niveauId: str(t.niveauId),
          notionIds: strArr(t.notionIds),
          evalCompetenceIds: resolveCompList(t.evalCompetenceIds),
          ...(str(t.note).trim() ? { note: str(t.note).trim() } : {}),
        }))
      : [],
    annualThemes: Array.isArray(raw.annualThemes)
      ? raw.annualThemes.filter(isObj).map((th) => ({
          id: str(th.id) || uid('thm'),
          termId: str(th.termId) || 'e1',
          groupId: str(th.groupId),
          niveauId: str(th.niveauId),
          titre: str(th.titre).trim(),
          periode: str(th.periode).trim(),
          note: str(th.note).trim(),
          couleur: str(th.couleur, '#4338ca'),
          notionIds: [...new Set(strArr(th.notionIds))],
        })).filter((th) => th.titre || th.notionIds.length)
      : [],
    notionMastery: [],
    ideas: Array.isArray(raw.ideas)
      ? raw.ideas.filter(isObj).map((i) => ({ id: str(i.id) || uid('idee'), titre: str(i.titre), catalogId: str(i.catalogId), notes: str(i.notes) }))
      : [],
    prepDone: [...new Set(strArr(raw.prepDone))],
    prepCustom,
    weekMemos: strMap(raw.weekMemos),
    weekMemoInSub: boolMap(raw.weekMemoInSub),
    dayNotes: strMap(raw.dayNotes),
    substitutionBlock: str(raw.substitutionBlock),
    lessons: Array.isArray(raw.lessons)
      ? raw.lessons.filter(isObj).map((l) => {
          const nl = normalizeLesson(l);
          nl.competenceIds = resolveCompList(nl.competenceIds);
          return nl;
        })
      : [],
  };

  errors.push(...validateYear(doc.year));
  errors.push(...validatePeriods(doc.timetable.periods));

  for (const e of doc.calendarExceptions) if (!isValidISO(e.date)) errors.push(`Date de pédago/congé invalide : « ${e.date} ».`);
  const known = (id) => !id || cat.subjectById.has(id) || cat.blockById.has(id) || doc.customBlocks.some((b) => b.id === id);
  const periodIds = new Set(doc.timetable.periods.map((x) => x.id));
  const teaching = new Set(doc.timetable.periods.filter((x) => x.type === 'periode').map((x) => x.id));
  const unknownRefs = new Set();
  const masteryKeys = new Set();
  let invalidMastery = 0;
  for (const mark of Array.isArray(raw.notionMastery) ? raw.notionMastery : []) {
    const { groupId, niveauId, notionId } = isObj(mark) ? mark : {};
    if (!doc.groups.some((g) => g.id === groupId) || !cat.niveaux.some((n) => n.id === niveauId) || typeof notionId !== 'string' || !notionId) {
      invalidMastery++;
      continue;
    }
    const key = JSON.stringify([groupId, niveauId, notionId]);
    if (masteryKeys.has(key)) continue;
    masteryKeys.add(key);
    doc.notionMastery.push({ groupId, niveauId, notionId });
    if (!cat.notionById.has(notionId)) unknownRefs.add(notionId);
  }
  if (invalidMastery) warnings.push(`${invalidMastery} statut(s) « Acquis » ignoré(s) : notion, groupe ou niveau absent ou invalide.`);
  const occupancy = new Map();
  const validPrepKeys = new Set();
  for (const l of doc.lessons) {
    if (!isValidISO(l.date)) { errors.push(`Séance « ${l.titre || l.id} » : date invalide.`); continue; }
    if (!teaching.has(l.slotId)) { errors.push(`Séance « ${l.titre || l.id} » (${l.date}) : période inconnue.`); continue; }
    if (weekday(l.date) > 5) errors.push(`Séance « ${l.titre || l.id} » placée un ${l.date} hors lundi-vendredi.`);
    if (l.date < doc.year.debut || l.date > doc.year.fin) warnings.push(`Séance « ${l.titre || l.id} » (${l.date}) hors de l'année scolaire.`);
    if (l.span === 2 && lessonCells(doc, l).length < 2) {
      l.span = 1;
      warnings.push(`Bloc double « ${l.titre || l.id} » réduit à une période (pas de période adjacente).`);
    }
    for (const cell of lessonCells(doc, l)) {
      const key = `${l.date}|${cell}`;
      if (occupancy.has(key)) errors.push(`Collision le ${l.date} : deux séances dans la même période.`);
      occupancy.set(key, l.id);
    }
    for (const m of l.materiel) validPrepKeys.add(`${l.id}|${m}`);
    [l.catalogId, ...l.linkedCatalogIds].filter((id) => !known(id)).forEach((id) => unknownRefs.add(id));
    l.notionIds.filter((id) => !cat.notionById.has(id)).forEach((id) => unknownRefs.add(id));
    l.competenceIds.filter((id) => !cat.competenceById.has(id)).forEach((id) => unknownRefs.add(id));
  }
  doc.prepDone = doc.prepDone.filter((k) => validPrepKeys.has(k));
  for (const k of Object.keys(doc.timetable.template)) {
    const pid = k.slice(k.indexOf('-') + 1);
    if (!periodIds.has(pid)) delete doc.timetable.template[k];
  }
  if (unknownRefs.size) {
    warnings.push(`${unknownRefs.size} référence(s) PDA inconnue(s) conservée(s) telles quelles : ${[...unknownRefs].slice(0, 6).join(', ')}${unknownRefs.size > 6 ? '…' : ''}`);
  }
  return { doc, errors: [...new Set(errors)], warnings };
}

export function validateYear(year) {
  const errors = [];
  if (!isValidISO(year.debut) || !isValidISO(year.fin) || year.debut >= year.fin) {
    errors.push("Les dates de début et de fin de l'année sont invalides.");
    return errors;
  }
  if (!YEAR_TERM_COUNTS.includes(year.terms.length)) {
    errors.push("L'année doit compter 3 ou 4 étapes.");
    return errors;
  }
  let prevEnd = null;
  year.terms.forEach((t, i) => {
    if (!isValidISO(t.debut) || !isValidISO(t.fin) || t.debut > t.fin) errors.push(`Étape ${i + 1} : dates invalides.`);
    else {
      if (t.debut < year.debut || t.fin > year.fin) errors.push(`Étape ${i + 1} : hors de l'année scolaire.`);
      if (prevEnd && t.debut <= prevEnd) errors.push(`Étape ${i + 1} : chevauche l'étape précédente.`);
      prevEnd = t.fin;
    }
  });
  return errors;
}

export function setYearTermCount(doc, count) {
  const { year, annualTargets, annualThemes } = doc;
  if (!YEAR_TERM_COUNTS.includes(count)) return 'Choisissez 3 ou 4 étapes.';
  if (count === year.terms.length) return '';
  if (count === 4) {
    const terms = splitLastTerm(year.terms);
    if (!terms) return 'Ajustez les dates de la dernière étape pour pouvoir la diviser.';
    year.terms = terms;
  } else {
    const last = year.terms.at(-1);
    const isLast = (item) => item.termId === last.id;
    if (annualThemes.some(isLast) || annualTargets.some((t) => isLast(t) && (t.notionIds.length || t.evalCompetenceIds.length || t.note))) {
      return 'Déplacez les thèmes et les notions, puis retirez les objectifs de bulletin ou de portrait de l’étape 4 avant de revenir à 3 étapes.';
    }
    year.terms = year.terms.slice(0, -1);
    year.terms.at(-1).fin = last.fin;
    doc.annualTargets = annualTargets.filter((t) => !isLast(t));
  }
  return '';
}

export function validatePeriods(periods) {
  const errors = [];
  const count = periods.filter((p) => p.type === 'periode').length;
  if (count < MIN_PERIODS || count > MAX_PERIODS) errors.push(`L'horaire doit compter de ${MIN_PERIODS} à ${MAX_PERIODS} périodes (actuellement ${count}).`);
  let prev = null;
  for (const p of periods) {
    if (!isValidTime(p.debut) || !isValidTime(p.fin) || p.debut >= p.fin) {
      errors.push(`Heures invalides pour une ligne de l'horaire (${p.debut || '?'}–${p.fin || '?'}).`);
      continue;
    }
    if (prev && p.debut < prev.fin) errors.push(`Chevauchement d'horaire entre ${prev.debut}–${prev.fin} et ${p.debut}–${p.fin}.`);
    prev = p;
  }
  return errors;
}

/** New school year: keeps structure and preferences; optionally preserves annual planner targets & themes. */
export function cloneForNewYear(doc, { keepAnnualTargets = false } = {}) {
  const m = /^(\d{4})\s*-\s*(\d{4})$/.exec(doc.year.libelle || '');
  const nextStart = m ? +m[1] + 1 : Number(String(doc.year.debut).slice(0, 4)) + 1;
  const computed = quebecSchoolYear(nextStart);
  const year = {
    ...computed,
    id: `annee_${uid('y').slice(2, 8)}`,
    libelle: nextLabel(doc.year.libelle, doc.year.debut),
  };
  if (doc.year.terms.length === 4) year.terms = splitLastTerm(year.terms);
  const tpl = structuredClone(doc.timetable?.template || {});
  for (const cell of Object.values(tpl)) {
    if (!cell) continue;
    if (isValidISO(cell.anchorDate)) cell.anchorDate = addYears(cell.anchorDate, 1);
    if (isValidISO(cell.fromDate)) cell.fromDate = addYears(cell.fromDate, 1);
    if (isValidISO(cell.toDate)) cell.toDate = addYears(cell.toDate, 1);
  }
  return {
    ...structuredClone(doc),
    preferences: { ...doc.preferences, lastExportAt: null },
    year,
    timetable: { ...structuredClone(doc.timetable), template: tpl },
    routines: doc.routines.map((r) => ({ ...structuredClone(r), debut: year.debut })),
    calendarExceptions: [],
    annualTargets: keepAnnualTargets ? structuredClone(doc.annualTargets || []) : [],
    annualThemes: keepAnnualTargets ? structuredClone(doc.annualThemes || []) : [],
    notionMastery: [],
    prepDone: [],
    prepCustom: {},
    weekMemos: {},
    weekMemoInSub: {},
    dayNotes: {},
    lessons: [],
  };
}

function nextLabel(label, debut) {
  const m = /^(\d{4})\s*-\s*(\d{4})$/.exec(label || '');
  if (m) return `${+m[1] + 1}-${+m[2] + 1}`;
  const y = Number(String(debut).slice(0, 4)) + 1;
  return `${y}-${y + 1}`;
}

export function hasUserData(doc) {
  return doc.lessons.length > 0 || doc.ideas.length > 0 || doc.annualTargets.length > 0 || (doc.annualThemes?.length || 0) > 0 || (doc.notionMastery?.length || 0) > 0;
}

export function exportFilename(doc, today) {
  return `ma-planif_${(doc.year.libelle || 'annee').replace(/[^\w-]+/g, '_')}_${today}.json`;
}

export function loadDoc(storage, cat) {
  let text;
  try {
    text = storage.getItem(STORAGE_KEY);
  } catch (e) {
    return { doc: null, errors: [`Lecture du stockage local impossible : ${e.message}`], warnings: [] };
  }
  if (!text) return { doc: null, errors: [], warnings: [] };
  try {
    return normalizeDoc(JSON.parse(text), cat);
  } catch {
    return { doc: null, errors: ['Les données locales sont illisibles (JSON corrompu).'], warnings: [], raw: text };
  }
}

/** Throws on quota/permission errors so callers can keep the last valid state. */
export function saveDoc(storage, doc) {
  storage.setItem(STORAGE_KEY, JSON.stringify(doc));
}
