import { describe, expect, it } from 'vitest';
import type { Clip } from '@/src/core/types';
import { buildGraph, clipTags, initialPositions, neighbourhood, normTag, parseInlineTags, parseWikilinks, resolveWikilink, stepLayout, tagNodeId } from '@/src/library/graph';

const mk = (id: string, title: string, markdown = '', extra: Partial<Clip> = {}): Clip => ({
  id, title, markdown, projectId: 'p', kind: 'page', html: '', source: { url: `https://e.com/${id}`, title, authors: [], accessed: '' },
  tags: [], order: 0, assetIds: [], createdAt: '', updatedAt: '', ...extra,
});

describe('parseWikilinks', () => {
  it('alias, heading, block ref, whitespace; embeds are not links', () => {
    expect(parseWikilinks('[[A]] [[B|alias]] [[C#Head]] [[D^blk]] [[  E  ]] ![[Img.png]] [[F#h|al]]')).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
  });
  it('empty / malformed targets are ignored', () => {
    expect(parseWikilinks('[[]] [[ ]] [[|x]] [[#h]] [[unclosed] ]] [[a\nb]]')).toEqual([]);
  });
  it('Cyrillic targets and duplicates are kept as written', () => {
    expect(parseWikilinks('[[Заметка]] и [[Заметка]]')).toEqual(['Заметка', 'Заметка']);
  });
  it('links inside inline code are ignored', () => {
    expect(parseWikilinks('`[[Nope]]` [[Yes]]')).toEqual(['Yes']);
  });
  it('links inside a fenced code block are ignored, on every line of the block', () => {
    expect(parseWikilinks('```\nline one\n[[Nope]]\nmore\n```\n[[Yes]]')).toEqual(['Yes']);
  });
  it('links inside a ~~~ fenced block and an unterminated fence are ignored', () => {
    expect(parseWikilinks('~~~\nx\n[[Nope]]\n~~~\n[[Yes]]')).toEqual(['Yes']);
    expect(parseWikilinks('[[Yes]]\n```\nx\n[[Nope]]')).toEqual(['Yes']);
  });
  it('a link after the code block is kept even with a language tag on the fence', () => {
    expect(parseWikilinks('```ts\nconst a = 1;\nconst b = [[1]];\n```\n[[After]]')).toEqual(['After']);
  });
});

describe('parseInlineTags', () => {
  it('finds tags at start, after space and after "("; ignores headings, urls, mid-word, numbers-only', () => {
    expect(parseInlineTags('#one text #two (#three) word#no https://x.com/#frag # Heading ## H2 #123 #2024-plan')).toEqual(['one', 'two', 'three', '2024-plan']);
  });
  it('nested tags and Cyrillic', () => {
    expect(parseInlineTags('#проект/задача и #Ёж_1')).toEqual(['проект/задача', 'Ёж_1']);
  });
  it('tags inside code are ignored (inline and fenced, every line)', () => {
    expect(parseInlineTags('`#no` #yes\n```\nx\n#no2\n```')).toEqual(['yes']);
  });
});

describe('tags normalisation', () => {
  it('normTag strips #, collapses spaces, lowercases', () => {
    expect(normTag(' #My  Tag ')).toBe('my-tag');
    expect(normTag('#')).toBe('');
  });
  it('clipTags merges list and inline tags, dedupes case-insensitively, drops empty', () => {
    expect(clipTags(mk('a', 'A', 'text #Foo #bar', { tags: ['foo', '#BAR', '', 'baz qux'] }))).toEqual(['foo', 'bar', 'baz-qux']);
  });
});

describe('resolveWikilink', () => {
  const clips = [mk('1', 'Same', '', { projectId: 'p' }), mk('2', 'same', '', { projectId: 'q' }), mk('3', 'Inbox note', '', { projectId: null })];
  it('case/whitespace-insensitive; prefers the given project, else first', () => {
    expect(resolveWikilink(' SAME ', clips, 'q')!.id).toBe('2');
    expect(resolveWikilink('same', clips, 'p')!.id).toBe('1');
    expect(resolveWikilink('same', clips)!.id).toBe('1');
    expect(resolveWikilink('inbox   note', clips, null)!.id).toBe('3');
    expect(resolveWikilink('missing', clips)).toBeUndefined();
  });
});

describe('buildGraph', () => {
  it('links are undirected: A->B and B->A make one edge; self links and unresolved links make none; degree counts edges', () => {
    const g = buildGraph([mk('a', 'A', '[[B]] [[A]] [[Ghost]]'), mk('b', 'B', '[[A]]')], { withTags: false });
    expect(g.edges).toHaveLength(1);
    expect(g.nodes.map((n) => [n.id, n.degree])).toEqual([['a', 1], ['b', 1]]);
  });
  it('the same link repeated in a note creates one edge', () => {
    expect(buildGraph([mk('a', 'A', '[[B]] [[B|x]] [[b]]'), mk('b', 'B')], { withTags: false }).edges).toHaveLength(1);
  });
  it('tags create one shared node; notes without tags stay unconnected; withTags false hides them', () => {
    const clips = [mk('a', 'A', '#x'), mk('b', 'B', '', { tags: ['X'] }), mk('c', 'C')];
    const g = buildGraph(clips, { withTags: true });
    expect(g.nodes.filter((n) => n.kind === 'tag')).toHaveLength(1);
    expect(g.nodes.find((n) => n.id === tagNodeId('x'))!.degree).toBe(2);
    expect(g.nodes.find((n) => n.id === 'c')!.degree).toBe(0);
    expect(buildGraph(clips, { withTags: false }).nodes.some((n) => n.kind === 'tag')).toBe(false);
  });
  it('blank titles get a placeholder label; empty input gives an empty graph', () => {
    expect(buildGraph([mk('a', '   ')], { withTags: false }).nodes[0]!.label).toBe('…');
    expect(buildGraph([], { withTags: true })).toEqual({ nodes: [], edges: [] });
  });
  it('links resolve only inside the given clip set', () => {
    expect(buildGraph([mk('a', 'A', '[[B]]')], { withTags: false }).edges).toEqual([]);
  });
  it('a link inside a code block does not create an edge (multi-line block)', () => {
    const g = buildGraph([mk('a', 'A', '```\nx\n[[B]]\n```'), mk('b', 'B')], { withTags: false });
    expect(g.edges).toEqual([]);
  });
  it('neighbourhood includes the node itself and both edge directions', () => {
    const edges = [{ source: 'a', target: 'b', kind: 'link' as const }, { source: 'c', target: 'a', kind: 'link' as const }];
    expect([...neighbourhood('a', edges)].sort()).toEqual(['a', 'b', 'c']);
    expect([...neighbourhood('z', edges)]).toEqual(['z']);
  });
});

describe('force layout', () => {
  it('initialPositions is deterministic, reuses previous positions (copied) and gives distinct points', () => {
    const a = initialPositions(['a', 'b', 'c']);
    const b = initialPositions(['a', 'b', 'c']);
    expect([...a.entries()]).toEqual([...b.entries()]);
    const prev = new Map([['b', { x: 5, y: 6, vx: 1, vy: 1 }]]);
    const c = initialPositions(['a', 'b'], prev);
    expect(c.get('b')).toEqual({ x: 5, y: 6, vx: 1, vy: 1 });
    expect(c.get('b')).not.toBe(prev.get('b'));
    const pts = new Set([...a.values()].map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`));
    expect(pts.size).toBe(3);
  });
  it('coincident nodes are pushed apart without NaN', () => {
    const pos = new Map([['a', { x: 0, y: 0, vx: 0, vy: 0 }], ['b', { x: 0, y: 0, vx: 0, vy: 0 }]]);
    for (let i = 0; i < 5; i++) stepLayout(pos, []);
    for (const p of pos.values()) { expect(Number.isFinite(p.x)).toBe(true); expect(Number.isFinite(p.y)).toBe(true); }
    expect(pos.get('a')!.x).not.toBe(pos.get('b')!.x);
  });
  it('fixed nodes never move; edges to missing nodes are ignored', () => {
    const pos = new Map([['a', { x: 10, y: 10, vx: 0, vy: 0, fixed: true }], ['b', { x: 11, y: 10, vx: 0, vy: 0 }]]);
    stepLayout(pos, [{ source: 'a', target: 'ghost', kind: 'link' }]);
    expect(pos.get('a')).toMatchObject({ x: 10, y: 10 });
    expect(pos.get('b')!.x).not.toBe(11);
  });
  it('settles: movement decreases to a small value over many steps; connected nodes end near spring length', () => {
    const pos = initialPositions(['a', 'b']);
    let moved = Infinity;
    for (let i = 0; i < 400; i++) moved = stepLayout(pos, [{ source: 'a', target: 'b', kind: 'link' }], Math.max(0.05, 1 - i / 300));
    expect(moved).toBeLessThan(0.5);
    const a = pos.get('a')!, b = pos.get('b')!;
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    expect(d).toBeGreaterThan(20);
    expect(d).toBeLessThan(200);
  });
  it('empty position map returns 0', () => {
    expect(stepLayout(new Map(), [])).toBe(0);
  });
});
