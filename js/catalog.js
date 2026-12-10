// Read-only index over pda.json; user data only stores the ids referenced here.
import { normalizeText } from './util.js';

const asArray = (v) => (Array.isArray(v) ? v : []);

export function cycleOfNiveau(nv) {
  if (nv === '1' || nv === '2') return 'c1';
  if (nv === '3' || nv === '4') return 'c2';
  if (nv === '5' || nv === '6') return 'c3';
  if (nv === 'sec1' || nv === 'sec2') return 'sec_c1';
  if (nv === 'sec3' || nv === 'sec4' || nv === 'sec5') return 'sec_c2';
  if (nv === 'presco4' || nv === 'presco5') return 'presco';
  return '';
}

export function buildCatalog(pda) {
  const meta = pda.meta || {};
  const cat = {
    version: meta.version || '0',
    legend: meta.progressionLegende || {},
    references: meta.references || {},
    ponderationEtapes: meta.ponderationEtapes || {},
    grilleMatieresIndicative: meta.grilleMatieresIndicative || {},
    statuts: asArray(meta.statutsPlanif).length ? meta.statutsPlanif : ['a_voir', 'planifie', 'vu', 'reinvesti'],
    roles: asArray(pda.roles),
    niveaux: asArray(pda.niveaux),
    subjects: [],
    blocks: asArray(pda.blocsHorsMatieres),
    subjectById: new Map(),
    blockById: new Map(),
    competenceById: new Map(),
    competenceAlias: new Map(),
    notionById: new Map(),
  };
  for (const raw of asArray(pda.matieres)) {
    const subject = { ...raw, niveaux: asArray(raw.niveaux), competences: [] };
    for (const c of asArray(raw.competences)) {
      const notions = asArray(c.notions).map((n) => ({
        ...n,
        niveaux: asArray(n.niveaux),
        progression: n.progression && typeof n.progression === 'object' ? n.progression : {},
        portee: n.portee && typeof n.portee === 'object' ? n.portee : null,
        competenceId: c.id,
        matiereId: subject.id,
        _norm: normalizeText(n.titre),
        _searchNorm: normalizeText([n.titre, n.categorie, c.nom, subject.nom, ...Object.values(n.portee || {})].filter(Boolean).join(' ')),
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
      for (const alias of asArray(c.aliasCompetenceIds)) {
        cat.competenceAlias.set(alias, competence.id);
      }
      for (const n of notions) cat.notionById.set(n.id, n);
    }
    cat.subjects.push(subject);
    cat.subjectById.set(subject.id, subject);
  }
  for (const b of cat.blocks) cat.blockById.set(b.id, b);
  return cat;
}

/** Resolves legacy competence aliases (e.g. mat_c2_arith → mat_c2). */
export function resolveCompetenceId(cat, id) {
  return cat.competenceAlias?.get(id) || id;
}

/** Resolves the report-card competence ID (follows aliases AND rattachBulletinId, e.g. fra_langue → fra_ecrire). */
export function bulletinCompetenceId(cat, id) {
  const canonical = resolveCompetenceId(cat, id);
  const comp = cat.competenceById.get(canonical);
  if (comp?.rattachBulletinId) return resolveCompetenceId(cat, comp.rattachBulletinId);
  return canonical;
}

export function niveauName(cat, id) {
  return cat.niveaux.find((n) => n.id === id)?.nom || id;
}
export function shortNiveau(id) {
  if (id === 'presco4') return 'M4';
  if (id === 'presco5') return 'M5';
  if (id.startsWith('sec')) return `S${id.slice(3)}`;
  return `${id}e`;
}

export function roleOf(cat, doc) {
  return cat.roles.find((r) => r.id === doc.profile.roleId) || cat.roles[0];
}

function defaultProfileSubjectIds(cat, doc, niveauIds) {
  const role = roleOf(cat, doc);
  if (role?.multiGroupes || role?.modeSuivi === 'prescolaire') return role.matieresParDefaut || [];
  const levels = new Set(niveauIds.length ? niveauIds : role?.niveauxDisponibles || []);
  return cat.subjects.filter((s) => subjectFits(s, role, levels)).map((s) => s.id);
}

export function groupSubjectIds(cat, doc, group) {
  if (group?.subjectIdsConfigured && Array.isArray(group.subjectIds)) {
    return group.subjectIds.filter((id) => cat.subjectById.has(id));
  }
  return defaultProfileSubjectIds(cat, doc, group?.niveauIds.length ? group.niveauIds : doc.profile.niveauIds);
}

export function profileSubjectIds(cat, doc) {
  if (!doc.groups.length) return defaultProfileSubjectIds(cat, doc, doc.profile.niveauIds);
  return [...new Set(doc.groups.flatMap((group) => groupSubjectIds(cat, doc, group)))];
}

function subjectFits(s, role, levels) {
  return (!s.modeSuivi || s.modeSuivi === role?.modeSuivi) && s.niveaux.some((level) => levels.has(level));
}

export function isPrescolaire(cat, doc) {
  if (roleOf(cat, doc)?.modeSuivi === 'prescolaire') return true;
  return doc.profile.niveauIds.length > 0 && doc.profile.niveauIds.every((nv) => nv.startsWith('presco'));
}

export function isBulletinEvaluable(cat, competence, niveauId = '') {
  if (!competence) return false;
  if (competence.estVoletConnaissances || competence.bulletin?.evaluable === false) return false;
  const subj = cat.subjectById.get(competence.matiereId);
  if (niveauId && subj?.bulletin?.nonEvalueNiveaux?.includes(niveauId)) return false;
  if (niveauId && niveauId.startsWith('presco') && subj?.bulletin?.prescoEveil) return false;
  return true;
}

export function competenceWeightLabel(cat, competence, niveauId = '') {
  if (!competence || !niveauId || niveauId.startsWith('presco')) return '';
  if (!isBulletinEvaluable(cat, competence, niveauId)) return '';
  const cyc = cycleOfNiveau(niveauId);
  const pct = competence.bulletin?.ponderation?.[cyc];
  if (pct) return `${pct} %`;
  if (competence.bulletin?.resultatUnique) return 'Note unique';
  return '';
}

export function hasEpreuveMEQ(competence, niveauId = '') {
  return Boolean(niveauId && competence?.bulletin?.epreuveMEQ?.includes(niveauId));
}

/** Subject, PDA block or custom block, with user color override. */
export function entryOf(cat, doc, id) {
  if (!id) return null;
  const s = cat.subjectById.get(id);
  if (s) return { id, nom: s.nom, couleur: doc.colors[id] || s.couleur, kind: 'matiere' };
  const b = cat.blockById.get(id);
  if (b) return { id, nom: b.nom, couleur: doc.colors[id] || b.couleur, kind: 'bloc', verrouillable: !!b.verrouillable };
  const c = doc.customBlocks.find((x) => x.id === id);
  if (c) {
    return {
      id,
      nom: c.nom || (c.specialist ? 'Spécialiste' : 'Bloc perso'),
      couleur: doc.colors[id] || c.couleur || '#64748b',
      kind: 'perso',
      verrouillable: !!c.verrouillable,
      specialist: !!c.specialist,
    };
  }
  return { id, nom: 'Référence inconnue', couleur: '#94a3b8', kind: 'inconnu' };
}
export function colorOf(cat, doc, id) {
  return entryOf(cat, doc, id)?.couleur || '#94a3b8';
}

const DAY_ONLY = (b) => b.journeeEntiere || b.separateur;

/** Options for the subject/block picker, grouped. */
export function selectableEntries(cat, doc, { onlySubjects = false } = {}) {
  const role = roleOf(cat, doc);
  const allowed = new Set(doc.profile.niveauIds.length ? doc.profile.niveauIds : role?.niveauxDisponibles || []);
  const defaults = new Set(profileSubjectIds(cat, doc));
  const profile = cat.subjects.filter((s) => defaults.has(s.id));
  const others = cat.subjects.filter((s) => !defaults.has(s.id) && subjectFits(s, role, allowed));
  const groups = [
    { label: 'Matières du profil', items: profile.map((s) => entryOf(cat, doc, s.id)) },
    { label: 'Autres matières', items: others.map((s) => entryOf(cat, doc, s.id)) },
  ];
  if (!onlySubjects) {
    groups.push(
      { label: 'Blocs', items: cat.blocks.filter((b) => !DAY_ONLY(b)).map((b) => entryOf(cat, doc, b.id)) },
      { label: 'Spécialistes (hors tâche)', items: doc.customBlocks.filter((b) => b.specialist).map((b) => entryOf(cat, doc, b.id)) },
      { label: 'Blocs perso', items: doc.customBlocks.filter((b) => !b.specialist).map((b) => entryOf(cat, doc, b.id)) },
    );
  }
  return groups.filter((g) => g.items.length);
}

/** Subjects relevant for coverage: profile subjects + any subject used in planning (plus optional extraId). */
export function trackedSubjects(cat, doc, extraId = '', groupId = '') {
  const group = doc.groups.find((g) => g.id === groupId);
  const ids = new Set(group ? groupSubjectIds(cat, doc, group) : profileSubjectIds(cat, doc));
  for (const l of doc.lessons) {
    if (group && l.groupId && l.groupId !== group.id) continue;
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
  const singleCycle = niveauIds.length === 1 ? cycleOfNiveau(niveauIds[0]) : '';
  return s.competences
    .filter((c) => match(c.niveaux))
    .map((c) => ({
      ...c,
      nom: (singleCycle && c.nomParCycle?.[singleCycle]) || c.nom,
      notions: c.notions.filter((n) => match(n.niveaux)),
    }));
}

/** Indicative starter bulletin competence selection per term for primary grades 1-6 (never Prescolaire). */
export function suggestedBulletinCompetences(cat, doc, niveauId, groupId = '') {
  if (!/^[1-6]$/.test(niveauId) || roleOf(cat, doc)?.modeSuivi === 'accueil') return [[], [], []];
  const subjects = trackedSubjects(cat, doc, '', groupId);
  const perTerm = [[], [], []];
  for (const s of subjects) {
    const comps = competencesFor(cat, s.id, [niveauId]).filter((c) => isBulletinEvaluable(cat, c, niveauId));
    for (const c of comps) {
      if (c.id === 'mat_c1') {
        // C1 Math is typically evaluated in terms 2 and 3 in Quebec primary schools.
        perTerm[1].push(c.id);
        perTerm[2].push(c.id);
      } else if (c.id === 'fra_oral') {
        perTerm[0].push(c.id);
        perTerm[2].push(c.id);
      } else if (c.bulletin?.resultatUnique && !['us_c1', 'sci_demarche', 'ccq_c1', 'ap_c1', 'mus_c2', 'ad_c2', 'dan_c2', 'als_c1_cycle1'].includes(c.id)) {
        // For single-grade subjects with multiple competences (e.g. US C2/C3, Arts C2/C3), avoid duplicating all 3 on every term.
        perTerm[2].push(c.id);
      } else {
        perTerm[0].push(c.id);
        perTerm[1].push(c.id);
        perTerm[2].push(c.id);
      }
    }
  }
  return perTerm;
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
    .filter((nv) => !nv.startsWith('presco') && notion.progression[nv])
    .map((nv) => {
      const key = notion.progression[nv];
      const leg = cat.legend[key] || {};
      return { niveau: nv, key, symbole: leg.symbole || '•', label: leg.label || key, couleur: leg.couleur || '#64748b' };
    });
}

export const STATUT_LABELS = { a_voir: 'À voir', planifie: 'Planifié', vu: 'Vu', reinvesti: 'Réinvesti' };
