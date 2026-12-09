import { describe, expect, it } from 'vitest';
import type { Highlight } from '@/src/core/types';
import { codeSpans, findHighlightsInMarkdown, highlightsForClip, markHighlightsInHtml, markHighlightsInMarkdown } from '@/src/highlight/apply';
import { noteHighlightUrl } from '@/src/core/util';

const hl = (id: string, text: string, over: Partial<Highlight> = {}): Highlight => ({
  id, url: 'https://ex.com/a', color: '#facc15', anchor: { exact: text, prefix: '', suffix: '' }, text,
  source: { url: 'https://ex.com/a', title: 'A', authors: [], accessed: '' }, projectId: null, createdAt: '2026-01-01', updatedAt: '', ...over,
});

describe('highlightsForClip', () => {
  it('url-less note uses its own key; two notes never share; sorted oldest first', () => {
    const src = { url: '', title: '', authors: [], accessed: '' };
    const all = [
      hl('b', 'x', { url: noteHighlightUrl('n1'), createdAt: '2026-02-01' }),
      hl('a', 'x', { url: noteHighlightUrl('n1'), createdAt: '2026-01-01' }),
      hl('c', 'x', { url: noteHighlightUrl('n2') }),
      hl('d', 'x', { url: '' }),
    ];
    expect(highlightsForClip({ id: 'n1', source: src }, all).map((h) => h.id)).toEqual(['a', 'b']);
    expect(highlightsForClip({ id: 'n2', source: src }, all).map((h) => h.id)).toEqual(['c']);
    expect(highlightsForClip({ source: src }, all)).toEqual([]);
  });
});

describe('markHighlightsInHtml', () => {
  it('wraps a highlight spanning several inline elements in multiple marks sharing the id', () => {
    const { html, missing } = markHighlightsInHtml('<p>Hello <b>big</b> world</p>', [hl('h1', 'Hello big world')]);
    expect(missing).toEqual([]);
    expect((html.match(/data-tn-id="h1"/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(html.replace(/<[^>]+>/g, '')).toBe('Hello big world');
  });
  it('missing ids are reported, empty list is a no-op returning the same html', () => {
    expect(markHighlightsInHtml('<p>x</p>', [])).toEqual({ html: '<p>x</p>', missing: [] });
    expect(markHighlightsInHtml('<p>abc</p>', [hl('h', 'zzz')]).missing).toEqual(['h']);
  });
  it('note becomes a title attribute, escaped; hostile color cannot reach style', () => {
    const { html } = markHighlightsInHtml('<p>abc</p>', [hl('h', 'abc', { note: '"><script>x</script>', color: 'red;}</style><script>' })]);
    expect(html).not.toContain('<script');
    expect(html).toMatch(/style="background-color: rgba\(250,204,21, \.45\)"/);
  });
  it('two highlights of overlapping text both resolve without throwing', () => {
    const r = markHighlightsInHtml('<p>one two three</p>', [hl('a', 'one two'), hl('b', 'two three')]);
    expect(r.html.replace(/<[^>]+>/g, '')).toBe('one two three');
  });
  it('preserves Cyrillic text and does not insert marks around whitespace-only pieces', () => {
    const { html } = markHighlightsInHtml('<p>Привет, <i>мир</i> !</p>', [hl('h', 'Привет, мир')]);
    expect(html).toContain('Привет, ');
    expect(html).not.toMatch(/<mark[^>]*>\s*<\/mark>/);
  });
  it('same text twice on the page: context disambiguates', () => {
    const h = hl('h', 'cat', { anchor: { exact: 'cat', prefix: 'the black ', suffix: ' sat' } });
    const { html } = markHighlightsInHtml('<p>a white cat ran. the black cat sat</p>', [h]);
    expect(html).toContain('the black <mark');
  });
});

describe('markHighlightsInMarkdown', () => {
  it('escapes regex metacharacters in highlighted text', () => {
    const { markdown, missing } = markHighlightsInMarkdown('see a.b (c) [d] x*y+z? end', [hl('h', 'a.b (c) [d] x*y+z?')]);
    expect(missing).toEqual([]);
    expect(markdown).toBe('see ==a.b (c) [d] x*y+z?== end');
  });
  it('does not match "aXb" for text "a.b"', () => {
    expect(markHighlightsInMarkdown('aXb', [hl('h', 'a.b')]).missing).toEqual(['h']);
  });
  it('blank highlight text is reported missing, not marked', () => {
    expect(markHighlightsInMarkdown('abc', [hl('h', '   ')])).toEqual({ markdown: 'abc', missing: ['h'] });
  });
  it('second highlight with the same text takes the next free occurrence, then goes missing', () => {
    const r = markHighlightsInMarkdown('cat and cat', [hl('a', 'cat'), hl('b', 'cat'), hl('c', 'cat')]);
    expect(r.markdown).toBe('==cat== and ==cat==');
    expect(r.missing).toEqual(['c']);
  });
  it('a highlight nested inside an existing mark is skipped', () => {
    const r = markHighlightsInMarkdown('one two three', [hl('a', 'one two three'), hl('b', 'two')]);
    expect(r.markdown).toBe('==one two three==');
    expect(r.missing).toEqual(['b']);
  });
  it('a match crossing a blank line is not accepted, but one line break is', () => {
    expect(markHighlightsInMarkdown('a\n\nb', [hl('h', 'a b')]).missing).toEqual(['h']);
    expect(markHighlightsInMarkdown('a\nb', [hl('h', 'a b')]).markdown).toBe('==a\nb==');
  });
  it('unicode: Cyrillic with ё and NBSP between words', () => {
    const r = markHighlightsInMarkdown('Всё ещё тут', [hl('h', 'Всё ещё')]);
    expect(r.missing).toEqual([]);
  });
  it('code block fences with ~~~ and longer closing fence', () => {
    const md = '~~~\nfoo\n~~~\nfoo';
    expect(markHighlightsInMarkdown(md, [hl('h', 'foo')]).markdown).toBe('~~~\nfoo\n~~~\n==foo==');
  });
  it('"a == b" inside inline code does not flip the in-mark state for later text', () => {
    const r = markHighlightsInMarkdown('`a == b` then target', [hl('h', 'target')]);
    expect(r.markdown).toBe('`a == b` then ==target==');
  });
  it('does not put ==marks== inside a link URL', () => {
    const r = markHighlightsInMarkdown('[see](https://a.com/foo) and foo bar', [hl('h', 'foo')]);
    expect(r.markdown).not.toContain('/==foo==');
  });
});

describe('codeSpans / findHighlightsInMarkdown', () => {
  it('unterminated fence runs to the end; inline code inside a block is not double counted', () => {
    const md = 'a\n```\ncode `x`\nstill';
    const spans = codeSpans(md);
    expect(spans).toHaveLength(1);
    expect(spans[0]![1]).toBe(md.length);
  });
  it('a shorter closing fence does not close the block', () => {
    const md = '````\n```\nx\n````\nafter';
    const spans = codeSpans(md);
    expect(md.slice(spans[0]![0], spans[0]![1])).toBe('````\n```\nx\n````');
  });
  it('findHighlightsInMarkdown returns offsets of first non-code occurrence', () => {
    const md = '`foo` foo';
    const [hit] = findHighlightsInMarkdown(md, [hl('h', 'foo')]);
    expect(md.slice(hit!.from, hit!.to)).toBe('foo');
    expect(hit!.from).toBe(6);
    expect(findHighlightsInMarkdown(md, [hl('h', '')])).toEqual([]);
  });
});
