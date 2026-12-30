// Study cards are lines of a note, written the way the Slate app reads them (src-tauri/core/src/cards.rs there, keep both
// alike): `question :: answer`, `:::` asks both ways, a question and an answer with a line `?` between them, or
// ==hidden words== in a note with the tag #cards. Pure functions.

export interface Card { front: string; back: string }

/** Tags that turn ==marks== into cards. */
const TAGS = new Set(['cards', 'flashcards', 'anki', 'карточки', 'карточка']);
/** Tag of the note that collects the cards made on web pages. */
export const CARDS_TAG = 'cards';

export const isCardsNote = (tags: readonly string[]): boolean => tags.some((t) => TAGS.has(t.toLowerCase().replace(/^#/, '')));

const ITEM = /^\s*(?:>\s*)*(?:(?:[-*+]|\d+[.)])(?:\s+|$))?(?:\[[ xX]\]\s+)?/;
/** A line that may open or close a block of code, also inside a quote or a list item. */
const FENCE = /^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t][ \t>]*)*(`{3,}|~{3,})(.*)$/;
const HIDDEN = /==([^=\n]+)==/g;

export function readCards(markdown: string, tags: readonly string[] = []): Card[] {
  const hidden = isCardsNote(tags);
  const lines = markdown.split(/\r?\n/);
  const out: Card[] = [];
  const add = (front: string, back: string) => {
    if (front.trim() && back.trim()) out.push({ front: front.trim(), back: back.trim() });
  };
  const filled = (i: number) => !!lines[i]?.trim();
  let at = 0;
  if (lines[0]?.trimEnd() === '---') {
    const end = lines.findIndex((l, i) => i > 0 && l.trimEnd() === '---');
    if (end > 0) at = end + 1;
  }
  // A question of several lines does not reach above this one.
  let top = at;
  let fence = '';
  for (; at < lines.length; at++) {
    const line = lines[at]!;
    const [, mark = '', rest = ''] = FENCE.exec(line) ?? [];
    if (fence) {
      if (mark[0] === fence[0] && mark.length >= fence.length && !rest.trim()) fence = '';
      continue;
    }
    if (mark && !(mark[0] === '`' && rest.includes('`'))) {
      fence = mark;
      continue;
    }
    if (line.trim() === '?' && filled(at - 1) && filled(at + 1)) {
      let from = at - 1;
      while (from > top && filled(from - 1)) from--;
      let to = at + 1;
      while (filled(to + 1)) to++;
      add(lines.slice(from, at).join('\n'), lines.slice(at + 1, to + 1).join('\n'));
      at = to;
      top = to + 1;
      continue;
    }
    const words = line.replace(ITEM, '');
    // Signs inside `code` are an example, not a card.
    const open = words.replace(/`[^`\n]*`/g, (c) => 'x'.repeat(c.length));
    const both = open.indexOf(' ::: ');
    const one = open.indexOf(' :: ');
    if (both >= 0) {
      const [a, b] = [words.slice(0, both), words.slice(both + 5)];
      add(a, b);
      add(b, a);
      top = at + 1;
    } else if (one >= 0) {
      add(words.slice(0, one), words.slice(one + 4));
      top = at + 1;
    } else if (hidden) {
      const plain = (s: string) => s.replace(HIDDEN, '$1');
      for (const m of open.matchAll(HIDDEN)) add(`${plain(words.slice(0, m.index))}[…]${plain(words.slice(m.index + m[0].length))}`, plain(words));
    }
  }
  return out;
}

/** `<` from a page is text, not a tag; code keeps it as it is. */
const plainAngles = (s: string) => s.split(/(`[^`\n]*`)/).map((p, i) => (i % 2 ? p : p.replace(/</g, '\\<'))).join('');
const tidy = (s: string) => s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  // A lonely `?`, a fence or a `::` inside a side would end the card or begin another.
  .map((l) => (l === '?' ? '\\?' : l.replace(/^(```|~~~)/, '\\$1').replace(/(^|\s)::/g, '$1\\::'))).join('\n');

/** The lines of a new card. A side may already hold a picture (`![][img-1]`). */
export function cardText(front: string, back: string): string {
  const [a, b] = [tidy(plainAngles(front)), tidy(plainAngles(back))];
  const oneLine = !`${a}${b}`.includes('\n') && !ITEM.exec(a)?.[0];
  return oneLine ? `${a} :: ${b}` : `${a}\n?\n${b}`;
}

// ---------------------------------------------------------------- pictures: `![alt][img-1]` + `[img-1]: <data:…>` at the end

const DEFINITION = /^\[([^\]\n]+)\]:[ \t]*<?(data:image\/[^>\s]+)>?[ \t]*$/;

/** The text and the block of picture definitions that ends it. */
function parts(markdown: string): { body: string; tail: string[] } {
  const lines = markdown.trimEnd().split('\n');
  let from = lines.length;
  while (from > 0 && (DEFINITION.test(lines[from - 1]!) || !lines[from - 1]!.trim())) from--;
  return { body: lines.slice(0, from).join('\n'), tail: lines.slice(from).filter((l) => l.trim()) };
}

const joined = (body: string, tail: readonly string[]) => `${[body.trimEnd(), tail.join('\n')].filter(Boolean).join('\n\n')}\n`;

/** Put a paragraph at the end of the text, above the pictures. */
export function appendText(markdown: string, text: string): string {
  const { body, tail } = parts(markdown);
  return joined(body.trim() ? `${body.trimEnd()}\n\n${text}` : text, tail);
}

/** Keep a picture inside the note. The same picture is kept once. */
export function addPicture(markdown: string, dataUrl: string): { markdown: string; label: string } {
  let taken = 0;
  for (const line of markdown.split('\n')) {
    const m = DEFINITION.exec(line);
    if (m && m[2] === dataUrl) return { markdown, label: m[1]! };
    taken = Math.max(taken, Number(/^\[img-(\d+)\]:/.exec(line)?.[1] ?? 0));
  }
  const label = `img-${taken + 1}`;
  const { body, tail } = parts(markdown);
  return { markdown: joined(body, [...tail, `[${label}]: <${dataUrl}>`]), label };
}

/** One side of a card with the definitions it uses, so that it can be rendered on its own. */
export function withPictures(side: string, markdown: string): string {
  const used = new Set([...side.matchAll(/\]\[([^\]\n]+)\]/g)].map((m) => m[1]!.toLowerCase()));
  if (!used.size) return side;
  const lines = markdown.split('\n').filter((l) => used.has(DEFINITION.exec(l)?.[1]?.toLowerCase() ?? ''));
  return lines.length ? `${side}\n\n${lines.join('\n')}` : side;
}

/** Heading over the cards of one page. `::` in it would make it a card. */
export function pageHeading(title: string, url: string): string {
  const name = title.replace(/\s+/g, ' ').replace(/::+/g, ':').replace(/[\\[\]<>`]/g, '\\$&').trim() || url;
  return url ? `## [${name}](<${url.replace(/[<>\s]/g, encodeURIComponent)}>)` : `## ${name}`;
}

/** The note with a card added under the heading of its page. */
export function addCard(markdown: string, heading: string, card: string): string {
  const last = parts(markdown).body.split('\n').findLast((l) => l.startsWith('## '));
  return appendText(markdown, last === heading ? card : `${heading}\n\n${card}`);
}
