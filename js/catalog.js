// Read-only index over pda.json; user data only stores the ids referenced here.
import { normalizeText } from './util.js';

const asArray = (v) => (Array.isArray(v) ? v : []);

export function buildCatalog(pda) {
  const meta = pda.meta || {};
  const cat = {
    version: meta.version || '0',
    legend: meta.progressionLegende || {},
    statuts: asArray(meta.statutsPlanif).length ? meta.statutsPlanif : ['a_voir', 'planifie', 'vu', 'reinvesti'],
    roles: asArray(pda.roles),
    niveaux: asArray(pda.niveaux),
    subjects: [],
    blocks: asArray(pda.blocsHorsMatieres),
    subjectById: new Map(),
    blockById: new Map(),
    competenceById: new Map(),
    notionById: new Map(),
  };
  for (const raw of asArray(pda.matieres)) {
    const subject = { ...raw, niveaux: asArray(raw.niveaux), competences: [] };
    for (const c of asArray(raw.competences)) {
      const notions = asArray(c.notions).map((n) => ({
        ...n,
        niveaux: asArray(n.niveaux),
        progression: n.progression && typeof n.progression === 'object' ? n.progression : {},
        competenceId: c.id,
        matiereId: subject.id,
        _norm: normalizeText(n.titre),
      }));
      const niv = new Set(notions.flatMap((n) => n.niveaux));
      const competence = {
        ...c,
        notions,
        niveaux: niv.size ? [...niv] : subject.niveaux,
        matiereId: subject.id,
      };
      subject.competences.push(competence);
      cat.competenceById.set(competence.id, competence);
      for (const n of notions) cat.notionById.set(n.id, n);
    }
    cat.subjects.push(subject);
    cat.subjectById.set(subject.id, subject);
  }
  for (const b of cat.blocks) cat.blockById.set(b.id, b);
  return cat;
}

export function niveauName(cat, id) {
  return cat.niveaux.find((n) => n.id === id)?.nom || id;
}
export function shortNiveau(id) {
  if (id === 'presco4') return 'M4';
  if (id === 'presco5') return 'M5';
  return `${id}e`;
}

export function roleOf(cat, doc) {
  return cat.roles.find((r) => r.id === doc.profile.roleId) || cat.roles[0];
}

/** Subject, PDA block or custom block, with user color override. */
export function entryOf(cat, doc, id) {
  if (!id) return null;
  const s = cat.subjectById.get(id);
  if (s) return { id, nom: s.nom, couleur: doc.colors[id] || s.couleur, kind: 'matiere' };
  const b = cat.blockById.get(id);
  if (b) return { id, nom: b.nom, couleur: doc.colors[id] || b.couleur, kind: 'bloc', verrouillable: !!b.verrouillable };
  const c = doc.customBlocks.find((x) => x.id === id);
  if (c) return { id, nom: c.nom || 'Bloc perso', couleur: doc.colors[id] || c.couleur || '#64748b', kind: 'perso', verrouillable: !!c.verrouillable };
  return { id, nom: 'Référence inconnue', couleur: '#94a3b8', kind: 'inconnu' };
}
export function colorOf(cat, doc, id) {
  return entryOf(cat, doc, id)?.couleur || '#94a3b8';
}

const DAY_ONLY = (b) => b.journeeEntiere || b.separateur;

/** Options for the subject/block picker, grouped. */
export function selectableEntries(cat, doc) {
  const role = roleOf(cat, doc);
  const allowed = new Set(doc.profile.niveauIds.length ? doc.profile.niveauIds : role?.niveauxDisponibles || []);
  const defaults = new Set(role?.matieresParDefaut || []);
  const profile = cat.subjects.filter((s) => defaults.has(s.id));
  const others = cat.subjects.filter((s) => !defaults.has(s.id) && s.niveaux.some((n) => allowed.has(n)));
  return [
    { label: 'Matières du profil', items: profile.map((s) => entryOf(cat, doc, s.id)) },
    { label: 'Autres matières', items: others.map((s) => entryOf(cat, doc, s.id)) },
    { label: 'Blocs', items: cat.blocks.filter((b) => !DAY_ONLY(b)).map((b) => entryOf(cat, doc, b.id)) },
    { label: 'Blocs perso', items: doc.customBlocks.map((b) => entryOf(cat, doc, b.id)) },
  ].filter((g) => g.items.length);
}

/** Subjects relevant for coverage: profile defaults + any subject used in planning (plus optional extraId). */
export function trackedSubjects(cat, doc, extraId = '') {
  const ids = new Set(roleOf(cat, doc)?.matieresParDefaut || []);
  for (const l of doc.lessons) {
    for (const id of [l.catalogId, ...l.linkedCatalogIds]) if (cat.subjectById.has(id)) ids.add(id);
  }
  if (extraId && cat.subjectById.has(extraId)) ids.add(extraId);
  return cat.subjects.filter((s) => ids.has(s.id));
}

/** Competences of a subject with notions filtered to the given levels (all if none). */
export function competencesFor(cat, subjectId, niveauIds = []) {
  const s = cat.subjectById.get(subjectId);
  if (!s) return [];
  const want = new Set(niveauIds);
  const match = (list) => !want.size || list.some((n) => want.has(n));
  return s.competences
    .filter((c) => match(c.niveaux))
    .map((c) => ({ ...c, notions: c.notions.filter((n) => match(n.niveaux)) }));
}

/** Notions grouped by logical category (first-appearance order); uncategorized notions share an empty label. */
export function groupByCategory(notions) {
  const groups = new Map();
  for (const n of notions) {
    const key = n.categorie || '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(n);
  }
  return [...groups].map(([categorie, list]) => ({ categorie, notions: list }));
}

export function progressionBadges(cat, notion, niveauIds) {
  return niveauIds
    .filter((nv) => notion.progression[nv])
    .map((nv) => {
      const key = notion.progression[nv];
      const leg = cat.legend[key] || {};
      return { niveau: nv, key, symbole: leg.symbole || '•', label: leg.label || key, couleur: leg.couleur || '#64748b' };
    });
}

export const STATUT_LABELS = { a_voir: 'À voir', planifie: 'Planifié', vu: 'Vu', reinvesti: 'Réinvesti' };
