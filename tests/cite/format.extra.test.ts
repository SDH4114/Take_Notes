import { describe, expect, it } from 'vitest';
import { formatBibliography, formatCitation } from '@/src/cite';
import type { SourceMeta } from '@/src/core/types';

const src = (o: Partial<SourceMeta> = {}): SourceMeta => ({
  url: 'https://example.com/a', title: 'Title', authors: [], accessed: '2026-11-05T12:00:00', ...o,
});

describe('GOST author handling', () => {
  it('3 authors listed in responsibility, head uses first', () => {
    const r = formatCitation(src({ title: 'T', authors: ['Иван Иванов', 'Пётр Петров', 'Анна Сидорова'] }), 'gost');
    expect(r.startsWith('Иванов, И. T / И. Иванов, П. Петров, А. Сидорова. — Текст')).toBe(true);
  });
  it('4+ authors: no head author, "[и др.]"', () => {
    const r = formatCitation(src({ title: 'T', authors: ['А Бб', 'В Гг', 'Д Ее', 'Ж Зз'] }), 'gost');
    expect(r.startsWith('T / А. Бб [и др.]. — Текст')).toBe(true);
  });
  it('"Last, First" input and hyphenated given names', () => {
    expect(formatCitation(src({ title: 'T', authors: ['Салтыков-Щедрин, Михаил Евграфович'] }), 'gost'))
      .toContain('Салтыков-Щедрин, М. Е. T / М. Е. Салтыков-Щедрин.');
    expect(formatCitation(src({ title: 'T', authors: ['Jean-Paul Sartre'] }), 'gost')).toContain('Sartre, J.-P. T / J.-P. Sartre.');
  });
  it('single-word author (mononym) has no initials and no stray comma', () => {
    const r = formatCitation(src({ title: 'T', authors: ['Madonna'] }), 'gost');
    expect(r.startsWith('Madonna T / Madonna. — Текст')).toBe(true);
  });
  it('initials already given are kept, not doubled', () => {
    expect(formatCitation(src({ title: 'T', authors: ['И.И. Иванов'] }), 'gost')).toContain('Иванов, И. И. T / И. И. Иванов.');
    expect(formatCitation(src({ title: 'T', authors: ['Smith, J. R.'] }), 'gost')).toContain('Smith, J. R. T');
  });
  it('blank author entries are ignored, not rendered as an empty author', () => {
    const r = formatCitation(src({ title: 'T', authors: ['', '  '] }), 'gost');
    expect(r.startsWith('T — Текст')).toBe(true);
  });
  it('empty title falls back to the URL', () => {
    expect(formatCitation(src({ title: '  ' }), 'gost').startsWith('https://example.com/a — Текст')).toBe(true);
  });
  it('accessed date-only string is taken literally; invalid falls back to a date (no NaN)', () => {
    expect(formatCitation(src({ accessed: '2026-01-02' }), 'gost')).toContain('(дата обращения: 02.01.2026)');
    expect(formatCitation(src({ accessed: 'garbage' }), 'gost')).not.toMatch(/NaN|undefined/);
  });
  it('published year only / year-month: only the year is printed', () => {
    expect(formatCitation(src({ published: '2020-03' }), 'gost')).toContain('. — 2020. — URL');
    expect(formatCitation(src({ published: 'junk' }), 'gost')).not.toContain('. — junk');
  });
});

describe('APA', () => {
  it('two authors with ampersand, 3 authors with serial comma', () => {
    expect(formatCitation(src({ authors: ['John Smith', 'Jane Doe'], published: '2023-05-04' }), 'apa'))
      .toBe('Smith, J., & Doe, J. (2023, May 4). Title. https://example.com/a');
    expect(formatCitation(src({ authors: ['A Aa', 'B Bb', 'C Cc'], published: '2023' }), 'apa'))
      .toBe('Aa, A., Bb, B., & Cc, C. (2023). Title. https://example.com/a');
  });
  it('more than 20 authors: first 19, ellipsis, last', () => {
    const authors = Array.from({ length: 22 }, (_, i) => `N${i} L${String.fromCharCode(65 + (i % 26))}${i}`);
    const r = formatCitation(src({ authors, published: '2023' }), 'apa');
    expect(r).toContain(', . . . LV21, N. (2023)');
    expect(r).toContain('LS18, N.,');
    expect(r).not.toContain('LT19');
    expect(r).not.toContain('&');
  });
  it('no author: title moves first; no date -> n.d. and Retrieved line', () => {
    expect(formatCitation(src({ siteName: 'Site' }), 'apa')).toBe('Title. (n.d.). Site. Retrieved November 5, 2026, from https://example.com/a');
  });
  it('title ending with ? or ! does not get an extra period', () => {
    expect(formatCitation(src({ title: 'Why?', authors: ['A Bb'], published: '2020' }), 'apa')).toContain('Why? https');
    expect(formatCitation(src({ title: 'Wow!', published: '2020' }), 'apa')).toContain('Wow! (2020).');
  });
  it('author whose last name ends with a period-initial does not double the period', () => {
    expect(formatCitation(src({ authors: ['Smith, J.'], published: '2020' }), 'apa')).toBe('Smith, J. (2020). Title. https://example.com/a');
  });
  it('month names in English even for Cyrillic content, year-month precision', () => {
    expect(formatCitation(src({ published: '2020-12' }), 'apa')).toContain('(2020, December)');
  });
  it('site name equal to the end of title is still appended (no silent drop)', () => {
    expect(formatCitation(src({ siteName: 'Site', published: '2020' }), 'apa')).toContain('Site. https');
  });
});

describe('MLA', () => {
  it('one author, two authors, three+ authors', () => {
    expect(formatCitation(src({ authors: ['John Smith'] }), 'mla')).toMatch(/^Smith, John\. "Title\."/);
    expect(formatCitation(src({ authors: ['John Smith', 'Jane Doe'] }), 'mla')).toMatch(/^Smith, John, and Jane Doe\. "Title\."/);
    expect(formatCitation(src({ authors: ['John Smith', 'Jane Doe', 'Al Roe'] }), 'mla')).toMatch(/^Smith, John, et al\. "Title\."/);
  });
  it('date precision and abbreviated months', () => {
    expect(formatCitation(src({ published: '2020-09-03' }), 'mla')).toContain('3 Sept. 2020');
    expect(formatCitation(src({ published: '2020-05-03' }), 'mla')).toContain('3 May 2020');
    expect(formatCitation(src({ published: '2020-06' }), 'mla')).toContain('June 2020');
    expect(formatCitation(src({ published: '2020' }), 'mla')).toContain('"Title." 2020, https');
  });
  it('title that already ends with punctuation keeps it inside the quotes', () => {
    expect(formatCitation(src({ title: 'Really?' }), 'mla')).toContain('"Really?"');
    expect(formatCitation(src({ title: 'Plain' }), 'mla')).toContain('"Plain."');
  });
  it('accessed date uses local day for instants', () => {
    expect(formatCitation(src({ accessed: '2026-03-04T12:00:00' }), 'mla')).toMatch(/Accessed 4 Mar\. 2026\.$/);
  });
  it('no site and no date: container is just the URL', () => {
    expect(formatCitation(src(), 'mla')).toBe('"Title." https://example.com/a. Accessed 5 Nov. 2026.');
  });
});

describe('formatBibliography', () => {
  it('dedupes by normalized URL (hash/utm), keeps the first; drops url-less sources', () => {
    const list = formatBibliography([
      src({ url: 'https://e.com/a?utm_source=x#top', title: 'First' }),
      src({ url: 'https://e.com/a', title: 'Second' }),
      src({ url: '', title: 'Own note' }),
    ], 'apa');
    expect(list).toHaveLength(1);
    expect(list[0]).toContain('First');
  });
  it('GOST: Cyrillic entries come before Latin, each alphabetically', () => {
    const list = formatBibliography([
      src({ url: 'https://e.com/1', title: 'Zed', authors: ['Anna Zimmer'] }),
      src({ url: 'https://e.com/2', title: 'Б', authors: ['Борис Яковлев'] }),
      src({ url: 'https://e.com/3', title: 'А', authors: ['Анна Абрамова'] }),
      src({ url: 'https://e.com/4', title: 'Abe', authors: ['Ann Abe'] }),
    ], 'gost');
    expect(list.map((e) => e.split(' ')[0])).toEqual(['Абрамова,', 'Яковлев,', 'Abe,', 'Zimmer,']);
  });
  it('APA: sorts by last name then given name; sources without author sort by title and ignore leading quotes', () => {
    const list = formatBibliography([
      src({ url: 'https://e.com/1', title: 'T1', authors: ['Bob Smith'] }),
      src({ url: 'https://e.com/2', title: 'T2', authors: ['Al Smith'] }),
      src({ url: 'https://e.com/3', title: '"Aardvark"' }),
    ], 'apa');
    expect(list[0]).toContain('Aardvark');
    expect(list[1]).toContain('Smith, A.');
    expect(list[2]).toContain('Smith, B.');
  });
  it('empty input -> empty list; does not mutate input order', () => {
    expect(formatBibliography([], 'gost')).toEqual([]);
    const input = [src({ url: 'https://e.com/b', title: 'B' }), src({ url: 'https://e.com/a', title: 'A' })];
    formatBibliography(input, 'mla');
    expect(input.map((s) => s.title)).toEqual(['B', 'A']);
  });
  it('ё is ordered as е at the primary level (Ёлкин < Еремин by the next letter)', () => {
    const list = formatBibliography([
      src({ url: 'https://e.com/1', title: 't', authors: ['Иван Ёлкин'] }),
      src({ url: 'https://e.com/2', title: 't', authors: ['Иван Жуков'] }),
      src({ url: 'https://e.com/3', title: 't', authors: ['Иван Еремин'] }),
    ], 'gost');
    expect(list.map((e) => e.split(' ')[0])).toEqual(['Ёлкин,', 'Еремин,', 'Жуков,']);
  });
});
