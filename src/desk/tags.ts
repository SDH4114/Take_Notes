// Tags of all notes as a tree (`кино/свет` lies in `кино`), and their new names. Pure functions.
import type { Clip } from '@/src/core/types';
import { clipTags, normTag } from '@/src/library/graph';

export interface TagNode { tag: string; /** Its last part. */ name: string; depth: number; /** Notes with it or with one nested in it. */ n: number }

/** `кино` holds `кино/свет`. */
export const tagHolds = (tag: string, other: string): boolean => other === tag || other.startsWith(`${tag}/`);

export function tagTree(clips: readonly Clip[]): TagNode[] {
  const count = new Map<string, number>();
  for (const c of clips) {
    const all = new Set<string>();
    for (const tag of clipTags(c)) {
      const parts = tag.split('/').filter(Boolean);
      parts.forEach((_, i) => all.add(parts.slice(0, i + 1).join('/')));
    }
    for (const tag of all) count.set(tag, (count.get(tag) ?? 0) + 1);
  }
  // By parts: `кино/свет` goes before `кино-2`.
  const key = (t: string) => t.split('/');
  const sorted = [...count.keys()].sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i]!.localeCompare(y[i]!);
    return x.length - y.length;
  });
  return sorted.map((tag) => ({ tag, name: key(tag).at(-1)!, depth: key(tag).length - 1, n: count.get(tag)! }));
}

/** A name typed by a person, with only what a `#tag` in the text may have. */
export const tagName = (typed: string): string => normTag(typed).replace(/[^\p{L}\p{N}_\-/]+/gu, '-').replace(/-{2,}/g, '-').replace(/^[-/]+|[-/]+$/g, '');

/** What `tag` is called after the change; undefined: it has nothing to do with it, null: it goes. */
function renamed(tag: string, from: string, to: string | null): string | null | undefined {
  const plain = normTag(tag);
  if (!tagHolds(from, plain)) return undefined;
  return to === null ? null : to + plain.slice(from.length);
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** Tags inside the text, but not inside code. A tag that goes leaves its word. */
export function renameInText(markdown: string, from: string, to: string | null): string {
  let fence = '';
  return markdown.split('\n').map((line) => {
    const mark = FENCE.exec(line)?.[1];
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && !line.trim().slice(mark.length).trim()) fence = '';
      return line;
    }
    if (mark) { fence = mark; return line; }
    return line.split(/(`[^`\n]+`)/).map((part, i) => (i % 2 ? part : part.replace(/(^|[\s(])#([\p{L}\p{N}_\-/]+)/gu, (all, before: string, tag: string) => {
      const next = /\D/.test(tag) ? renamed(tag, from, to) : undefined;
      return next === undefined ? all : `${before}${next === null ? tag : `#${next}`}`;
    }))).join('');
  }).join('\n');
}

/** The note after the change; null: nothing to change. */
export function renameTag(clip: Clip, from: string, to: string | null): Clip | null {
  const tags = [...new Set(clip.tags.flatMap((t) => { const next = renamed(t, from, to); return next === undefined ? [t] : next === null ? [] : [next]; }))];
  const markdown = renameInText(clip.markdown, from, to);
  return markdown === clip.markdown && tags.join('\n') === clip.tags.join('\n') ? null : { ...clip, tags, markdown };
}
