import { describe, expect, it } from 'vitest';
import type { Highlight } from '@/src/core/types';
import { highlightsToAnkiTsv } from '@/src/highlight/anki';
import { highlightsToMarkdown } from '@/src/highlight/markdown';
import { noteHighlightUrl } from '@/src/core/util';

const hl = (id: string, text: string, over: Partial<Highlight> = {}, src: Partial<Highlight['source']> = {}): Highlight => ({
  id, url: 'https://www.Example.com/a', color: '#facc15', anchor: { exact: text, prefix: '', suffix: '' }, text,
  source: { url: 'https://www.Example.com/a', title: 'Page', authors: [], accessed: '', ...src }, projectId: null, createdAt: '', updatedAt: '', ...over,
});

describe('anki tsv', () => {
  const rows = (items: Highlight[]) => highlightsToAnkiTsv(items).split('\n').slice(3, -1);
  it('headers + trailing newline, empty list still valid', () => {
    expect(highlightsToAnkiTsv([])).toBe('#separator:tab\n#html:false\n#tags column:3\n');
  });
  it('every row has exactly 3 tab-separated columns even when text has tabs/newlines', () => {
    const [r] = rows([hl('a', 'line1\n\tline2\r\nline3', { note: 'n\tote\nx' })]);
    expect(r!.split('\t')).toHaveLength(3);
    expect(r).not.toMatch(/[\r]/);
  });
  it('note present -> front = note, back = text; otherwise front = text, back = title + url', () => {
    expect(rows([hl('a', 'quote', { note: 'Question?' })])[0]!.split('\t').slice(0, 2)).toEqual(['"Question?"'.replace(/"/g, ''), 'quote']);
    expect(rows([hl('a', 'quote')])[0]!.split('\t')[1]).toBe('Page https://www.Example.com/a');
  });
  it('quotes fields with " (doubling) or leading #', () => {
    expect(rows([hl('a', 'say "hi"')])[0]!.split('\t')[0]).toBe('"say ""hi"""');
    expect(rows([hl('a', '# heading')])[0]!.split('\t')[0]).toBe('"# heading"');
    expect(rows([hl('a', 'c# is fine')])[0]!.split('\t')[0]).toBe('c# is fine');
  });
  it('whitespace-only note counts as no note', () => {
    expect(rows([hl('a', 'quote', { note: '   ' })])[0]!.split('\t')[0]).toBe('quote');
  });
  it('tags: domain without www, lowercased, Cyrillic host kept; url-less gets only takenotes', () => {
    expect(rows([hl('a', 'q')])[0]!.split('\t')[2]).toBe('example-com takenotes');
    expect(rows([hl('a', 'q', {}, { url: 'https://Пример.рф/x' })])[0]!.split('\t')[2]).toMatch(/takenotes$/);
    expect(rows([hl('a', 'q', { url: noteHighlightUrl('n') }, { url: '' })])[0]!.split('\t')[2]).toBe('takenotes');
  });
  it('a note starting with "#" and a quote with a tab together stay one valid row', () => {
    const [r] = rows([hl('a', 't\tab', { note: '#tag' })]);
    expect(r!.split('\t')).toHaveLength(3);
    expect(r!.startsWith('"#tag"')).toBe(true);
  });
});

describe('highlights markdown', () => {
  it('groups by page in first-appearance order even when interleaved', () => {
    const md = highlightsToMarkdown([
      hl('1', 'a', {}, { url: 'https://x.com/1', title: 'X' }),
      hl('2', 'b', {}, { url: 'https://y.com/2', title: 'Y' }),
      hl('3', 'c', {}, { url: 'https://x.com/1', title: 'X' }),
    ]);
    expect(md.match(/^## /gm)).toHaveLength(2);
    expect(md.indexOf('> a')).toBeLessThan(md.indexOf('> c'));
    expect(md.indexOf('> c')).toBeLessThan(md.indexOf('## [Y]'));
  });
  it('escapes brackets in titles and collapses whitespace', () => {
    expect(highlightsToMarkdown([hl('1', 'a', {}, { title: 'A [b]\n  c' })])).toContain('## [A \\[b\\] c](https://www.Example.com/a)');
  });
  it('multiline quotes keep > on every line; legacy color label only on the last line', () => {
    const md = highlightsToMarkdown([hl('1', 'l1\nl2', { color: 'pink' })]);
    expect(md).toContain('> l1\n> l2 (pink)');
    expect(highlightsToMarkdown([hl('1', 'x', { color: 'yellow' })])).not.toContain('(yellow)');
    expect(highlightsToMarkdown([hl('1', 'x', { color: '#112233' })])).not.toContain('#112233');
  });
  it('CRLF quotes are split cleanly', () => {
    expect(highlightsToMarkdown([hl('1', 'a\r\nb')])).toContain('> a\n> b');
  });
  it('note and body are both emitted, trimmed; empty ones skipped', () => {
    const md = highlightsToMarkdown([hl('1', 'q', { note: '  short ', body: '\n long \n' })]);
    expect(md).toContain('> q\n\nshort\n\nlong\n');
    expect(highlightsToMarkdown([hl('1', 'q', { note: ' ', body: '' })])).toBe('## [Page](https://www.Example.com/a)\n\n> q\n');
  });
  it('url-less notes group per note, not under one empty heading, and have no link', () => {
    const src = { url: '', title: 'N1' };
    const md = highlightsToMarkdown([
      hl('1', 'a', { url: noteHighlightUrl('n1') }, src),
      hl('2', 'b', { url: noteHighlightUrl('n2') }, { url: '', title: 'N2' }),
      hl('3', 'c', { url: noteHighlightUrl('n1') }, src),
    ]);
    expect(md.match(/^## /gm)).toHaveLength(2);
    expect(md).toContain('## N1\n');
    expect(md).not.toContain('](');
  });
  it('empty input -> empty string', () => {
    expect(highlightsToMarkdown([])).toBe('');
  });
});
