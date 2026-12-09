import { describe, expect, it } from 'vitest';
import { detectToc, entriesFromContainer, inScope, scopePrefix } from '@/src/crawl/toc';

const parse = (body: string, head = '') => new DOMParser().parseFromString(`<html><head>${head}</head><body>${body}</body></html>`, 'text/html');

describe('scopePrefix', () => {
  it.each([
    ['https://a.com/docs/page.html', 'https://a.com/docs/'],
    ['https://a.com/docs/', 'https://a.com/docs/'],
    ['https://a.com/docs', 'https://a.com/'],
    ['https://a.com/', 'https://a.com/'],
    ['https://a.com', 'https://a.com/'],
    ['https://a.com/rust/tutorial/', 'https://a.com/rust/'],
    ['https://a.com/rust/tutorials/intro.html', 'https://a.com/rust/'],
    ['https://a.com/tutorial/x.html', 'https://a.com/tutorial/'],
    ['https://docs.python.org/3/tutorial/index.html', 'https://docs.python.org/3/tutorial/'],
    ['https://a.com/en/tutorial/x.html', 'https://a.com/en/tutorial/'],
    ['https://a.com/a/b/c/d.html?x=1#h', 'https://a.com/a/b/c/'],
    ['https://a.com:8080/a/b.html', 'https://a.com:8080/a/'],
  ])('%s -> %s', (url, out) => expect(scopePrefix(url)).toBe(out));
});

describe('inScope', () => {
  it('requires the same origin and a path-segment boundary', () => {
    expect(inScope('https://a.com/docs/x', 'https://a.com/docs/')).toBe(true);
    expect(inScope('https://a.com/docs2/x', 'https://a.com/docs/')).toBe(false);
    expect(inScope('https://a.com/doc/', 'https://a.com/docs/')).toBe(false);
    expect(inScope('http://a.com/docs/x', 'https://a.com/docs/')).toBe(false);
    expect(inScope('https://b.a.com/docs/x', 'https://a.com/docs/')).toBe(false);
    expect(inScope('not a url', 'https://a.com/')).toBe(false);
  });
});

describe('detectToc', () => {
  const nav = (items: string) => `<nav><ul>${items}</ul></nav><main><p>Text <a href="/docs/stray.html">stray</a></p></main>`;
  it('picks the menu, drops hash-only links, non-HTML files, mailto/js, other origins and out-of-scope paths', () => {
    const d = parse(nav(`
      <li><a href="/docs/a.html">A</a></li>
      <li><a href="/docs/b.html#sec">B</a></li>
      <li><a href="#top">Top</a></li>
      <li><a href="/docs/file.pdf">PDF</a></li>
      <li><a href="mailto:x@y.z">Mail</a></li>
      <li><a href="javascript:void(0)">JS</a></li>
      <li><a href="https://other.com/docs/o.html">Other</a></li>
      <li><a href="/blog/x.html">Blog</a></li>
      <li><a href="/docs/c.html">C</a></li>`));
    const toc = detectToc(d, 'https://s.io/docs/a.html');
    expect(toc.map((e) => e.url)).toEqual(['https://s.io/docs/a.html', 'https://s.io/docs/b.html', 'https://s.io/docs/c.html']);
  });
  it('dedupes links, normalises whitespace in titles, falls back to aria-label/title, skips untitled', () => {
    const d = parse(nav(`
      <li><a href="/docs/a.html">  Intro\n   to   Rust </a></li>
      <li><a href="/docs/a.html">Duplicate</a></li>
      <li><a href="/docs/b.html" aria-label="Labelled"></a></li>
      <li><a href="/docs/c.html" title="Titled"></a></li>
      <li><a href="/docs/d.html"></a></li>`));
    expect(detectToc(d, 'https://s.io/docs/a.html').map((e) => e.title)).toEqual(['Intro to Rust', 'Labelled', 'Titled']);
  });
  it('levels come from list nesting, normalised so the shallowest is 0', () => {
    const d = parse(`<nav><ul><li><a href="/d/1.html">One</a><ul><li><a href="/d/1a.html">One A</a><ul><li><a href="/d/1a1.html">Deep</a></li></ul></li></ul></li><li><a href="/d/2.html">Two</a></li></ul></nav>`);
    expect(detectToc(d, 'https://s.io/d/1.html').map((e) => [e.title, e.level])).toEqual([['One', 0], ['One A', 1], ['Deep', 2], ['Two', 0]]);
  });
  it('respects <base href> for relative links', () => {
    const d = parse(nav('<li><a href="a.html">A</a></li><li><a href="b.html">B</a></li>'), '<base href="https://s.io/docs/">');
    expect(detectToc(d, 'https://s.io/docs/a.html').map((e) => e.url)).toEqual(['https://s.io/docs/a.html', 'https://s.io/docs/b.html']);
  });
  it('a broken <base href> falls back to the page url', () => {
    const d = parse(nav('<li><a href="a.html">A</a></li><li><a href="b.html">B</a></li>'), '<base href="http://[bad">');
    expect(detectToc(d, 'https://s.io/docs/x.html').map((e) => e.url)).toEqual(['https://s.io/docs/a.html', 'https://s.io/docs/b.html']);
  });
  it('a single link is not a TOC; no candidates -> []', () => {
    expect(detectToc(parse(nav('<li><a href="/docs/a.html">A</a></li>')), 'https://s.io/docs/a.html')).toEqual([]);
    expect(detectToc(parse('<p>nothing</p>'), 'https://s.io/')).toEqual([]);
  });
  it('Cyrillic titles and percent-encoded URLs are preserved', () => {
    const d = parse(nav('<li><a href="/docs/%D0%BF.html">Привет</a></li><li><a href="/docs/b.html">Мир</a></li>'));
    const toc = detectToc(d, 'https://s.io/docs/b.html');
    expect(toc[0]).toMatchObject({ title: 'Привет', url: 'https://s.io/docs/%D0%BF.html' });
  });
  it('extension check ignores the query string and is case-insensitive', () => {
    const d = parse(nav('<li><a href="/docs/a.PDF">P</a></li><li><a href="/docs/b.html?file=x.pdf">B</a></li><li><a href="/docs/c.html">C</a></li>'));
    expect(detectToc(d, 'https://s.io/docs/c.html').map((e) => e.title)).toEqual(['B', 'C']);
  });
});

describe('entriesFromContainer', () => {
  it('has no path-prefix restriction but keeps same-origin and html-only', () => {
    const d = parse('<div id="c"><a href="/a/1.html">1</a><a href="/b/2.html">2</a><a href="https://x.com/3.html">3</a><a href="/4.zip">4</a></div>');
    const r = entriesFromContainer(d.getElementById('c')!, 'https://s.io/a/1.html');
    expect(r.map((e) => e.url)).toEqual(['https://s.io/a/1.html', 'https://s.io/b/2.html']);
    expect(r.every((e) => e.level === 0)).toBe(true);
  });
});
