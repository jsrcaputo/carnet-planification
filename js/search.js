import { normalizeText } from './util.js';
import { entryOf, roleOf, shortNiveau, resolveCompetenceId, STATUT_LABELS, profileSubjectIds, groupSubjectIds } from './catalog.js';
import { formatDate, todayISO, diffDays } from './calendar.js';
import { notionStatuses, statusOf, targetNotionSet } from './coverage.js';
import { EVAL_TAG } from './storage.js';

/**
 * Grouped instant search over lessons, ideas, memos/day notes, and PDA notions.
 * Private notes are searched for on-screen results only.
 */
export function search(doc, cat, query, limit = 25, refDate = todayISO(), opts = {}) {
  if (typeof limit === 'object' && limit !== null) {
    opts = limit;
    limit = opts.limit ?? 25;
    refDate = opts.refDate || todayISO();
  }
  const { groupId = '', niveauId = '', expanded = false } = opts || {};
  const terms = normalizeText(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const hit = (text) => {
    const t = normalizeText(text);
    return terms.every((w) => t.includes(w));
  };
  const tagLabel = (id) => doc.tagDefs.find((t) => t.id === id)?.label || '';
  const multiGroup = doc.groups.length > 1;
  const groupName = (id) => doc.groups.find((g) => g.id === id)?.nom || '';

  const lessons = [];
  for (const l of doc.lessons) {
    const subject = entryOf(cat, doc, l.catalogId);
    const linkedNames = l.linkedCatalogIds.map((id) => entryOf(cat, doc, id)?.nom || '').filter(Boolean);
    const notionNames = l.notionIds.map((id) => cat.notionById.get(id)?._searchNorm || '').join(' ');
    const compNames = l.competenceIds.map((id) => cat.competenceById.get(resolveCompetenceId(cat, id))?.nom || '').join(' ');
    const gName = groupName(l.groupId);
    const hay = [
      l.titre, subject?.nom, linkedNames.join(' '), gName, l.notes, l.privateNotes,
      l.materiel.join(' '), l.liens.join(' '), l.tagIds.map(tagLabel).join(' '), notionNames, compNames,
    ].join(' \n ');
    if (hit(hay)) {
      const dist = Math.abs(diffDays(refDate, l.date));
      const upcomingBias = l.date >= refDate ? 0 : 1;
      const groupBias = groupId && l.groupId && l.groupId !== groupId ? 200 : 0;
      const statusTxt = l.statut === 'faite' ? 'Faite' : l.statut === 'annulee' ? 'Annulée' : '';
      const evalTxt = l.tagIds.includes(EVAL_TAG) ? 'Éval.' : '';
      const subjPart = linkedNames.length ? `${subject?.nom || ''} + ${linkedNames.join(', ')}` : subject?.nom;
      lessons.push({
        titleMatch: hit(l.titre),
        score: groupBias + dist * 2 + upcomingBias,
        item: {
          kind: 'lesson',
          group: 'Séances',
          id: l.id,
          date: l.date,
          title: l.titre || subject?.nom || 'Séance',
          subtitle: [formatDate(l.date, { weekday: 'short', day: 'numeric', month: 'short' }), subjPart, multiGroup && gName, evalTxt, statusTxt].filter(Boolean).join(' · '),
          color: subject?.couleur,
        },
      });
    }
  }
  lessons.sort((a, b) => Number(b.titleMatch) - Number(a.titleMatch) || a.score - b.score);

  const ideas = [];
  for (const i of doc.ideas) {
    const e = i.catalogId ? entryOf(cat, doc, i.catalogId) : null;
    if (hit(`${i.titre} ${i.notes} ${e?.nom || ''}`)) {
      ideas.push({
        titleMatch: hit(i.titre),
        item: {
          kind: 'idea',
          group: 'Bac à idées',
          id: i.id,
          title: i.titre || 'Idée',
          subtitle: `Bac à idées${e ? ` · ${e.nom}` : ''}`,
          color: e?.couleur,
        },
      });
    }
    ideas.sort((a, b) => Number(b.titleMatch) - Number(a.titleMatch));
  }

  const notes = [];
  for (const [monday, txt] of Object.entries(doc.weekMemos || {})) {
    if (!txt || !hit(txt)) continue;
    notes.push({
      score: Math.abs(diffDays(refDate, monday)),
      item: {
        kind: 'memo',
        group: 'Mémos et notes',
        id: monday,
        date: monday,
        title: txt.length > 64 ? `${txt.slice(0, 64)}…` : txt,
        subtitle: `Mémo — sem. du ${formatDate(monday, { day: 'numeric', month: 'short' })}`,
        color: '#2563eb',
      },
    });
  }
  for (const [date, txt] of Object.entries(doc.dayNotes || {})) {
    if (!txt || !hit(txt)) continue;
    notes.push({
      score: Math.abs(diffDays(refDate, date)),
      item: {
        kind: 'dayNote',
        group: 'Mémos et notes',
        id: date,
        date,
        title: txt.length > 64 ? `${txt.slice(0, 64)}…` : txt,
        subtitle: `Note du jour — ${formatDate(date, { weekday: 'short', day: 'numeric', month: 'short' })}`,
        color: '#0d9488',
      },
    });
  }
  notes.sort((a, b) => a.score - b.score);

  const activeNiveaux = new Set(doc.profile.niveauIds.length ? doc.profile.niveauIds : roleOf(cat, doc)?.niveauxDisponibles || []);
  const activeGroup = doc.groups.find((g) => g.id === groupId);
  const activeSubjects = new Set(activeGroup ? groupSubjectIds(cat, doc, activeGroup) : profileSubjectIds(cat, doc));
  const covMap = notionStatuses(doc, { groupId, niveauId });
  const targetSet = targetNotionSet(doc, { groupId, niveauId });
  const notions = [];
  for (const n of cat.notionById.values()) {
    const norm = n._searchNorm || n._norm || normalizeText(n.titre);
    if (!terms.every((w) => norm.includes(w))) continue;
    const inLevel = !activeNiveaux.size || n.niveaux.some((nv) => activeNiveaux.has(nv));
    const inSubject = activeSubjects.has(n.matiereId);
    const subj = entryOf(cat, doc, n.matiereId);
    const nvLabel = n.niveaux.map(shortNiveau).join(', ');
    const st = statusOf(covMap, n.id);
    const objLabel = targetSet.has(n.id) ? 'Objectif' : '';
    notions.push({
      titleMatch: hit(n.titre),
      categoryMatch: hit(n.categorie),
      activeLevel: niveauId ? n.niveaux.includes(niveauId) : inLevel,
      rank: (inLevel ? 2 : 0) + (inSubject ? 1 : 0),
      item: {
        kind: 'notion',
        group: 'Notions PDA',
        id: n.id,
        title: n.titre,
        subtitle: [subj?.nom, nvLabel, STATUT_LABELS[st], objLabel].filter(Boolean).join(' · '),
        color: subj?.couleur,
      },
    });
  }
  notions.sort((a, b) => Number(b.titleMatch) - Number(a.titleMatch)
    || Number(b.activeLevel) - Number(a.activeLevel)
    || Number(b.categoryMatch) - Number(a.categoryMatch)
    || b.rank - a.rank);

  const maxLessons = expanded ? lessons.length : Math.min(lessons.length, 9);
  const maxIdeas = expanded ? ideas.length : Math.min(ideas.length, 4);
  const maxNotes = expanded ? notes.length : Math.min(notes.length, 4);
  const maxNotions = expanded ? notions.length : Math.min(notions.length, Math.max(8, limit - maxLessons - maxIdeas - maxNotes));
  return [
    ...lessons.slice(0, maxLessons).map((x) => x.item),
    ...ideas.slice(0, maxIdeas).map((x) => x.item),
    ...notes.slice(0, maxNotes).map((x) => x.item),
    ...notions.slice(0, maxNotions).map((x) => x.item),
  ].slice(0, expanded ? undefined : limit);
}
