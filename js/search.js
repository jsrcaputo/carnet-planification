import { normalizeText } from './util.js';
import { entryOf, roleOf, shortNiveau } from './catalog.js';
import { formatDate, todayISO, diffDays } from './calendar.js';

/**
 * Grouped instant search over lessons (sorted by proximity to today), ideas and PDA notions.
 * Private notes are searched for on-screen results only.
 */
export function search(doc, cat, query, limit = 25, refDate = todayISO()) {
  const terms = normalizeText(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const hit = (text) => {
    const t = normalizeText(text);
    return terms.every((w) => t.includes(w));
  };
  const tagLabel = (id) => doc.tagDefs.find((t) => t.id === id)?.label || '';
  const multiGroup = doc.groups.length > 1;
  const groupName = (id) => (multiGroup ? doc.groups.find((g) => g.id === id)?.nom || '' : '');

  const lessons = [];
  for (const l of doc.lessons) {
    const subject = entryOf(cat, doc, l.catalogId);
    const notionNames = l.notionIds.map((id) => cat.notionById.get(id)?.titre || '').join(' ');
    const gName = groupName(l.groupId);
    const hay = [l.titre, subject?.nom, gName, l.notes, l.privateNotes, l.materiel.join(' '), l.liens.join(' '), l.tagIds.map(tagLabel).join(' '), notionNames].join(' \n ');
    if (hit(hay)) {
      const dist = Math.abs(diffDays(refDate, l.date));
      const upcomingBias = l.date >= refDate ? 0 : 1;
      lessons.push({
        score: dist * 2 + upcomingBias,
        item: {
          kind: 'lesson',
          group: 'Séances',
          id: l.id,
          date: l.date,
          title: l.titre || subject?.nom || 'Séance',
          subtitle: [formatDate(l.date, { weekday: 'short', day: 'numeric', month: 'short' }), subject?.nom, gName].filter(Boolean).join(' · '),
          color: subject?.couleur,
        },
      });
    }
  }
  lessons.sort((a, b) => a.score - b.score);

  const ideas = [];
  for (const i of doc.ideas) {
    const e = i.catalogId ? entryOf(cat, doc, i.catalogId) : null;
    if (hit(`${i.titre} ${i.notes} ${e?.nom || ''}`)) {
      ideas.push({
        kind: 'idea',
        group: 'Bac à idées',
        id: i.id,
        title: i.titre || 'Idée',
        subtitle: `Bac à idées${e ? ` · ${e.nom}` : ''}`,
        color: e?.couleur,
      });
    }
  }

  const activeNiveaux = new Set(doc.profile.niveauIds.length ? doc.profile.niveauIds : roleOf(cat, doc)?.niveauxDisponibles || []);
  const activeSubjects = new Set(roleOf(cat, doc)?.matieresParDefaut || []);
  const notions = [];
  for (const n of cat.notionById.values()) {
    const norm = n._norm || normalizeText(n.titre);
    if (!terms.every((w) => norm.includes(w))) continue;
    const inLevel = !activeNiveaux.size || n.niveaux.some((nv) => activeNiveaux.has(nv));
    const inSubject = activeSubjects.has(n.matiereId);
    const subj = entryOf(cat, doc, n.matiereId);
    const nvLabel = n.niveaux.map(shortNiveau).join(', ');
    notions.push({
      rank: (inLevel ? 2 : 0) + (inSubject ? 1 : 0),
      item: {
        kind: 'notion',
        group: 'Notions PDA',
        id: n.id,
        title: n.titre,
        subtitle: `PDA · ${subj?.nom || ''}${nvLabel ? ` · ${nvLabel}` : ''}`,
        color: subj?.couleur,
      },
    });
  }
  notions.sort((a, b) => b.rank - a.rank);

  // Balanced quotas so past lessons never crowd out ideas or PDA notions.
  const maxLessons = Math.min(lessons.length, 10);
  const maxIdeas = Math.min(ideas.length, 5);
  const maxNotions = Math.min(notions.length, Math.max(8, limit - maxLessons - maxIdeas));
  return [
    ...lessons.slice(0, maxLessons).map((x) => x.item),
    ...ideas.slice(0, maxIdeas),
    ...notions.slice(0, maxNotions).map((x) => x.item),
  ].slice(0, limit);
}
