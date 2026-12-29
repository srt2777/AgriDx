import type { DiagnosticReply } from '../../../shared/diagnosis';
import { dimensionBooks, dimensionCitation } from '../../../shared/deere-6m-dimensions';
import { chinese, english, exhibitDimensions, type DeviceId } from '../../../shared/equipment-reference';

interface Link { title: string; href: string; source: string; page?: number }

/** Exhibition evidence has no archive entry ID. Resolve a saved, exact
 * bibliographic line to a bundled link, never a URL supplied by a message. */
export function exhibitReferences(reply?: Pick<DiagnosticReply, 'topic' | 'supportLevel' | 'sourceNote'>) {
  if (reply?.supportLevel !== 'reference_only' || !reply.sourceNote) return;
  const links: Link[] = [];
  if (reply.topic === '6M-2104 · 外形尺寸') {
    const notes: string[] = [];
    for (const line of reply.sourceNote.split('\n')) {
      const book = dimensionBooks.find(b => line === dimensionCitation(b) + ' · ' + b.source);
      if (!book) notes.push(line);
      else links.push({ title: book.book + ' · ' + book.print, href: book.href,
        source: book.source, page: book.page });
    }
    if (links.length) return { links, note: notes.join('\n') };
    return;
  }
  for (const id of Object.keys(exhibitDimensions) as DeviceId[]) {
    const layout = exhibitDimensions[id]!;
    const lang = reply.topic === chinese[id] ? 0 : reply.topic === english[id] ? 1 : -1;
    if (lang === -1) continue;
    const source = layout.source[lang];
    if (reply.sourceNote !== source + ' · ' + layout.links.map(link => link.title).join(' / ')) continue;
    return { links: layout.links.map<Link>(link => ({ ...link, source })), note: '' };
  }
}
