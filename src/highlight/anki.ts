// Anki export. Owner: agent C.
import type { Highlight } from '@/src/core/types';

const HEADERS = ['#separator:tab', '#html:false', '#tags column:3'];

/**
 * html:false + tab separator: tabs and line breaks must not survive inside a field. Anki reads the file as CSV,
 * so a field with `"` is quoted (inner quotes doubled), and a leading `#` too, or the row may be taken as a comment.
 */
const field = (s: string) => {
  const v = s.replace(/[\t\r\n]+/g, ' ').trim();
  return /"|^#/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
};

function domainTag(url: string): string | null {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
    const slug = host.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
    return slug || null;
  } catch {
    return null;
  }
}

/** Question and answer of a highlight: its note asks about its text; without a note the source is the answer. */
export const ankiSides = (h: Highlight): [string, string] =>
  h.note?.trim() ? [h.note, h.text] : [h.text, `${h.source.title} ${h.source.url}`];
export const ankiTags = (h: Highlight): string[] => [domainTag(h.source.url), 'takenotes'].filter((t): t is string => !!t);

/** Build a TSV importable by Anki (front<TAB>back<TAB>tags), with "#separator:tab" headers. */
export function highlightsToAnkiTsv(items: Highlight[]): string {
  const rows = items.map((h) => {
    const [front, back] = ankiSides(h);
    return `${field(front)}\t${field(back)}\t${ankiTags(h).join(' ')}`;
  });
  return [...HEADERS, ...rows].join('\n') + '\n';
}
