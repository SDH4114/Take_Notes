import { describe, expect, it } from 'vitest';
import { extractSourceMeta } from '@/src/cite';

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const U = 'https://example.com/post';
const ex = (html: string, url = U) => extractSourceMeta(parse(html), url);
const ld = (o: unknown) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;

describe('date normalization', () => {
  const pub = (v: string) => ex(`<meta name="citation_publication_date" content="${v}">`).published;
  it.each([
    ['2023/05/04', '2023-05-04'], ['2023.5.4', '2023-05-04'], ['2023-05', '2023-05'], ['2023', '2023'],
    ['2023-13-01', '2023'], ['2023-02-45', '2023'], ['2023-00-10', '2023'], ['2023-13', '2023'],
    ['2023-05-04T23:59:59Z', '2023-05-04'],
  ])('%s -> %s', (raw, out) => expect(pub(raw)).toBe(out));
  it('unparseable / empty -> undefined', () => {
    expect(pub('not a date')).toBeUndefined();
    expect(pub('   ')).toBeUndefined();
  });
  it('free-form "March 5, 2024" keeps the local day (not shifted by UTC)', () => {
    expect(pub('March 5, 2024')).toBe('2024-03-05');
  });
  it('falls back to <time datetime> when nothing else exists', () => {
    expect(ex('<time datetime="2022-02-03T10:00:00+03:00">x</time>').published).toBe('2022-02-03');
  });
});

describe('authors', () => {
  it('drops URLs and collective authors (RU + EN), keeps real ones, dedupes across sources', () => {
    const m = ex(`<meta name="author" content="https://facebook.com/x">
      <meta name="author" content="Администратор">
      <meta name="author" content="Wikipedia contributors">
      <meta name="author" content="Иван Петров">
      <meta property="article:author" content="Иван Петров">
      <meta name="citation_author" content="Иван Петров">`);
    expect(m.authors).toEqual(['Иван Петров']);
  });
  it('meta key matching is case-insensitive', () => {
    expect(ex('<meta name="Author" content="A B">').authors).toEqual(['A B']);
  });
  it('collapses whitespace in names', () => {
    expect(ex('<meta name="author" content="  Ivan\n   Petrov ">').authors).toEqual(['Ivan Petrov']);
  });
  it('JSON-LD: array of authors, @graph, organization author goes to publisher not authors', () => {
    const m = ex(ld({ '@graph': [{ '@type': 'NewsArticle', headline: 'H', datePublished: '2021-01-02', author: [{ '@type': 'Person', name: 'A One' }, { '@type': 'Organization', name: 'Org Inc' }, 'B Two'] }] }));
    expect(m.authors).toEqual(['A One', 'B Two']);
    expect(m.publisher).toBe('Org Inc');
    expect(m.title).toBe('H');
    expect(m.published).toBe('2021-01-02');
  });
  it('JSON-LD organization @type given as an array', () => {
    const m = ex(ld({ author: { '@type': ['Thing', 'Organization'], name: 'Corp' } }));
    expect(m.authors).toEqual([]);
    expect(m.publisher).toBe('Corp');
  });
  it('broken JSON-LD block is skipped, the next one still read', () => {
    const m = ex(`<script type="application/ld+json">{bad</script>${ld({ headline: 'OK' })}`);
    expect(m.title).toBe('OK');
  });
  it('JSON-LD null / number / nested junk does not throw', () => {
    expect(() => ex(`${ld(null)}${ld(5)}${ld([null, 1, { author: null, publisher: 5 }])}`)).not.toThrow();
  });
});

describe('titles', () => {
  it('strips known site suffix only when it matches the site, host or Wikipedia', () => {
    expect(ex('<title>Rust — Википедия</title>').title).toBe('Rust');
    expect(ex('<meta property="og:site_name" content="Habr"><meta property="og:title" content="Post | Habr">').title).toBe('Post');
    expect(ex('<title>Post - example</title>', 'https://www.example.com/x').title).toBe('Post');
    expect(ex('<title>Rust - the language</title>').title).toBe('Rust - the language');
  });
  it('hyphen inside a title word is not a separator', () => {
    expect(ex('<title>Jean-Paul — Example</title>', 'https://example.com/').title).toBe('Jean-Paul');
    expect(ex('<title>Тёмно-синий</title>').title).toBe('Тёмно-синий');
  });
  it('nothing but a URL -> title is the URL', () => {
    expect(ex('<body></body>').title).toBe(U);
  });
  it('citation_title is kept untouched even with a site-like suffix', () => {
    expect(ex('<meta name="citation_title" content="A — Example"><meta property="og:site_name" content="Example">').title).toBe('A — Example');
  });
  it('empty meta content is ignored, falling through to the next source', () => {
    expect(ex('<meta property="og:title" content="  "><title>Real</title>').title).toBe('Real');
  });
});

describe('misc', () => {
  it('lang empty attribute -> undefined', () => {
    expect(extractSourceMeta(parse('<html lang=""><body></body></html>'), U).lang).toBeUndefined();
  });
  it('og:site_name vs Wikipedia suffix precedence', () => {
    const m = ex('<title>X — Википедия</title><meta property="og:site_name" content="Wikimedia">');
    expect(m.siteName).toBe('Wikimedia');
  });
});
