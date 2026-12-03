import { normalizeText } from './util.js';
import { entryOf } from './catalog.js';
import { formatDate } from './calendar.js';

/** Instant search over lessons, ideas and PDA notions. Private notes are searched for on-screen results only. */
export function search(doc, cat, query, limit = 25) {
  const terms = normalizeText(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const hit = (text) => {
    const t = normalizeText(text);
    return terms.every((w) => t.includes(w));
  };
  const tagLabel = (id) => doc.tagDefs.find((t) => t.id === id)?.label || '';
  const out = [];
  const lessons = [...doc.lessons].sort((a, b) => (a.date < b.date ? -1 : 1));
  for (const l of lessons) {
    const subject = entryOf(cat, doc, l.catalogId);
    const notionNames = l.notionIds.map((id) => cat.notionById.get(id)?.titre || '').join(' ');
    const hay = [l.titre, subject?.nom, l.notes, l.privateNotes, l.materiel.join(' '), l.liens.join(' '), l.tagIds.map(tagLabel).join(' '), notionNames].join(' \n ');
    if (hit(hay)) {
      out.push({ kind: 'lesson', id: l.id, date: l.date, title: l.titre || subject?.nom || 'Séance', subtitle: `${formatDate(l.date, { weekday: 'short', day: 'numeric', month: 'short' })} · ${subject?.nom || ''}`, color: subject?.couleur });
    }
  }
  for (const i of doc.ideas) {
    if (hit(`${i.titre} ${i.notes} ${entryOf(cat, doc, i.catalogId)?.nom || ''}`)) {
      out.push({ kind: 'idea', id: i.id, title: i.titre || 'Idée', subtitle: 'Bac à idées' });
    }
  }
  for (const n of cat.notionById.values()) {
    if (hit(n.titre)) out.push({ kind: 'notion', id: n.id, title: n.titre, subtitle: `PDA · ${cat.subjectById.get(n.matiereId)?.nom || ''}` });
  }
  return out.slice(0, limit);
}
