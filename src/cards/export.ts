// All cards of a project as one Anki package: cards written in its notes, and its highlights.
import { dom } from '@/src/core/dom';
import type { Clip, Highlight } from '@/src/core/types';
import { localizeImages } from '@/src/export/images';
import { ankiSides, ankiTags } from '@/src/highlight/anki';
import { buildApkg, guidOf, type AnkiCard } from './apkg';
import { isCardsNote, readCards, withPictures } from './cards';

const EXTENSIONS: Record<string, string> = { jpeg: 'jpg', 'svg+xml': 'svg' };
const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const plain = (s: string) => escapeHtml(s.trim()).replace(/\r?\n/g, '<br>');

/** Rendered Markdown the way Anki wants it: MathJax brackets, and no paragraph around a single line. */
function forAnki(html: string): string {
  const math = html.replace(/<p class="math math-display">\$\$([\s\S]*?)\$\$<\/p>/g, '\\[$1\\]')
    .replace(/<span class="math">\$([\s\S]*?)\$<\/span>/g, '\\($1\\)').trim();
  const single = /^<p>([\s\S]*)<\/p>$/.exec(math)?.[1];
  return single !== undefined && !single.includes('<p>') ? single : math;
}

/** A page that was saved whole may hold ` :: ` of its own (Haskell, C++): only own notes are read. */
const hasCards = (c: Clip) => !c.source.url || isCardsNote(c.tags);

export async function buildCards(clips: readonly Clip[], highlights: readonly Highlight[], fetchFn?: typeof fetch) {
  const media: Record<string, Uint8Array> = {};
  const cards: AnkiCard[] = [];
  const seen = new Set<string>();
  const take = async (key: string, card: Omit<AnkiCard, 'guid'>) => {
    if (seen.has(key)) return;
    seen.add(key);
    cards.push({ guid: await guidOf(key), ...card });
  };

  /** Pictures inside the text become files of the package; their names are made of the content. */
  const outside = async (html: string): Promise<string> => {
    let out = '';
    let at = 0;
    for (const m of html.matchAll(/src="data:image\/([a-z.+-]+);base64,([A-Za-z0-9+/=]+)"/g)) {
      const name = `${await guidOf(m[2]!)}.${EXTENSIONS[m[1]!] ?? m[1]}`;
      media[name] ??= Uint8Array.from(atob(m[2]!), (c) => c.charCodeAt(0));
      out += `${html.slice(at, m.index)}src="${name}"`;
      at = m.index + m[0].length;
    }
    return out + html.slice(at);
  };

  const written = clips.filter(hasCards).flatMap((clip) => readCards(clip.markdown, clip.tags).map((card) => ({ clip, card })));
  const sides = written.flatMap(({ clip, card }) => [withPictures(card.front, clip.markdown), withPictures(card.back, clip.markdown)]);
  const local = await localizeImages(sides, { fetchFn });
  const html: string[] = [];
  for (const md of local.markdown) {
    html.push(await outside(forAnki(await dom('renderMarkdown', { md }))).then((h) => h.replace(/src="images\//g, 'src="')));
  }
  for (const [path, data] of Object.entries(local.files)) media[path.replace(/^images\//, '')] = data;
  for (const [i, { clip, card }] of written.entries()) {
    const tags = ['takenotes', ...clip.tags.filter((t) => !isCardsNote([t])).map((t) => t.trim().replace(/\s+/g, '-'))].filter(Boolean);
    // The label of a picture may change, the picture itself does not.
    await take(card.front.includes('][') ? html[2 * i]! : card.front, { front: html[2 * i]!, back: html[2 * i + 1]!, tags });
  }
  for (const h of highlights) {
    const [front, back] = ankiSides(h);
    await take(h.id, { front: plain(front), back: plain(back), tags: ankiTags(h) });
  }
  return { cards, media };
}

/** null: nothing to learn. */
export async function cardsPackage(project: string, clips: readonly Clip[], highlights: readonly Highlight[], fetchFn?: typeof fetch): Promise<Blob | null> {
  const { cards, media } = await buildCards(clips, highlights, fetchFn);
  return cards.length ? buildApkg(`TakeNotes::${project.replace(/::+/g, ':')}`, cards, media) : null;
}
