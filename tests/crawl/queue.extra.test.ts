import { describe, expect, it } from 'vitest';
import type { CrawlProgress, ExtractResult, TocEntry } from '@/src/core/types';
import { Crawler, decodeHtml, parseHtml, toChapter, type CrawlerDeps } from '@/src/crawl/queue';

const entry = (n: number | string): TocEntry => ({ url: `https://s.io/d/${n}.html`, title: `Ch ${n}`, level: 0 });
const page = (body = '<h1>x</h1>') => `<html><head><meta charset="utf-8"></head><body>${body}</body></html>`;
function resp(body: string | Uint8Array, init: { status?: number; headers?: Record<string, string | null>; url?: string } = {}): Response {
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
  const headers: Record<string, string> = { 'content-type': 'text/html; charset=utf-8' };
  for (const [k, v] of Object.entries(init.headers ?? {})) { if (v === null) delete headers[k]; else headers[k] = v; }
  const r = new Response(bytes as BodyInit, { status: init.status ?? 200, headers });
  if (init.url) Object.defineProperty(r, 'url', { value: init.url });
  return r;
}
const extract = (doc: Document, url: string): ExtractResult => ({
  title: doc.title, html: doc.body.innerHTML, markdown: doc.body.textContent ?? '',
  source: { url, title: doc.title, authors: [], accessed: '2026-01-01T00:00:00.000Z' }, imageUrls: [],
});
function setup(fetchFn: (url: string, n: number) => Promise<Response>, opts: { maxPages?: number; rootUrl?: string; sleepHook?: (ms: number) => void } = {}) {
  const sleeps: number[] = [];
  const calls: Record<string, number> = {};
  const progress: CrawlProgress[] = [];
  const deps: CrawlerDeps = {
    fetchFn: (u) => { calls[u] = (calls[u] ?? 0) + 1; return fetchFn(u, calls[u]!); },
    sleep: async (ms) => { sleeps.push(ms); opts.sleepHook?.(ms); },
    extract,
  };
  const crawler = new Crawler(deps, { delayMs: 500, maxPages: opts.maxPages ?? 50, rootUrl: opts.rootUrl, onProgress: (p) => progress.push(structuredClone(p)) });
  return { crawler, sleeps, calls, progress };
}

describe('Crawler limits and states', () => {
  it.each([0, -5, Number.NaN])('maxPages=%s fetches nothing and finishes as done', async (maxPages) => {
    const s = setup(async () => resp(page()), { maxPages });
    const r = await s.crawler.run([entry(1)]);
    expect(r).toMatchObject({ state: 'done', pages: [] });
    expect(s.calls).toEqual({});
  });
  it('maxPages cuts the entry list', async () => {
    const s = setup(async () => resp(page()), { maxPages: 2 });
    expect((await s.crawler.run([entry(1), entry(2), entry(3)])).pages).toHaveLength(2);
  });
  it('empty entries -> done with no sleeps', async () => {
    const s = setup(async () => resp(page()));
    expect(await s.crawler.run([])).toMatchObject({ state: 'done', pages: [], errors: [] });
    expect(s.sleeps).toEqual([]);
  });
  it('all pages failing -> error; one page ok -> done with errors listed', async () => {
    const bad = setup(async () => resp('x', { status: 404 }));
    expect((await bad.crawler.run([entry(1), entry(2)])).state).toBe('error');
    const mixed = setup(async (u) => (u.includes('/1.') ? resp('x', { status: 404 }) : resp(page())));
    const r = await mixed.crawler.run([entry(1), entry(2)]);
    expect(r.state).toBe('done');
    expect(r.errors).toEqual([{ url: entry(1).url, message: 'HTTP 404' }]);
  });
  it('the crawler can be run twice: errors and seen-set are reset', async () => {
    const s = setup(async () => resp(page()));
    await s.crawler.run([entry(1)]);
    const r = await s.crawler.run([entry(1)]);
    expect(r.pages).toHaveLength(1);
    expect(r.errors).toEqual([]);
  });
});

describe('Crawler retry policy', () => {
  it('404 / 403 are not retried', async () => {
    const s = setup(async () => resp('', { status: 403 }));
    await s.crawler.run([entry(1)]);
    expect(s.calls[entry(1).url]).toBe(1);
    expect(s.sleeps).toEqual([]);
  });
  it('5xx retried exactly once then reported with the second status', async () => {
    const s = setup(async (_u, n) => resp('', { status: n === 1 ? 503 : 502 }));
    const r = await s.crawler.run([entry(1)]);
    expect(s.calls[entry(1).url]).toBe(2);
    expect(r.errors[0]!.message).toBe('HTTP 502');
  });
  it('network error then success recovers; two network errors report the error and continue with the next entry', async () => {
    const s = setup(async (u, n) => {
      if (u.includes('/1.')) throw new TypeError('net down');
      if (u.includes('/2.') && n === 1) throw new TypeError('blip');
      return resp(page());
    });
    const r = await s.crawler.run([entry(1), entry(2), entry(3)]);
    expect(r.pages.map((p) => p.entry.title)).toEqual(['Ch 2', 'Ch 3']);
    expect(r.errors).toEqual([{ url: entry(1).url, message: 'net down' }]);
  });
  it('a non-Error rejection is stringified', async () => {
    const s = setup(async () => { throw 'plain'; });
    expect((await s.crawler.run([entry(1)])).errors[0]!.message).toBe('plain');
  });
  it.each([
    ['120', 60_000], ['3', 3000], ['0', 0], ['-4', 0], ['garbage', 2000], ['', 2000],
  ])('Retry-After "%s" -> wait %i ms', async (value, wait) => {
    const s = setup(async (_u, n) => (n === 1 ? resp('', { status: 429, headers: value ? { 'retry-after': value } : {} }) : resp(page())));
    await s.crawler.run([entry(1)]);
    expect(s.sleeps).toEqual([wait]);
  });
  it('Retry-After as an HTTP date in the past waits 0, far future is capped', async () => {
    const past = setup(async (_u, n) => (n === 1 ? resp('', { status: 429, headers: { 'retry-after': 'Wed, 21 Oct 2015 07:28:00 GMT' } }) : resp(page())));
    await past.crawler.run([entry(1)]);
    expect(past.sleeps).toEqual([0]);
    const far = setup(async (_u, n) => (n === 1 ? resp('', { status: 503, headers: { 'retry-after': 'Wed, 21 Oct 2999 07:28:00 GMT' } }) : resp(page())));
    await far.crawler.run([entry(1)]);
    expect(far.sleeps).toEqual([60_000]);
  });
});

describe('Crawler content rules', () => {
  it('skips non-HTML but accepts a missing content-type and xhtml', async () => {
    const s = setup(async (u) => {
      if (u.includes('/1.')) return resp('{}', { headers: { 'content-type': 'application/json' } });
      if (u.includes('/2.')) return resp(page(), { headers: { 'content-type': null } });
      return resp(page(), { headers: { 'content-type': 'application/xhtml+xml' } });
    });
    const r = await s.crawler.run([entry(1), entry(2), entry(3)]);
    expect(r.pages).toHaveLength(2);
    expect(r.errors[0]!.message).toMatch(/not HTML/);
  });
  it('duplicate final URLs (/a and /a/?utm=1#x via redirect) produce one chapter and no error', async () => {
    const s = setup(async (u) => resp(page(), { url: u.includes('/2.') ? entry(1).url + '?utm_source=z#top' : u }));
    const r = await s.crawler.run([entry(1), entry(2)]);
    expect(r.pages).toHaveLength(1);
    expect(r.errors).toEqual([]);
    expect(s.progress.at(-1)).toMatchObject({ state: 'done', done: 2, total: 2 });
  });
  it('redirect off-site is rejected when rootUrl is set, allowed otherwise; sub-domain is off-site', async () => {
    const run = (rootUrl?: string) => setup(async () => resp(page(), { url: 'https://evil.io/x' }), { rootUrl }).crawler.run([entry(1)]);
    expect((await run('https://s.io/')).errors[0]!.message).toMatch(/redirected off-site/);
    expect((await run()).pages).toHaveLength(1);
    const sub = await setup(async () => resp(page(), { url: 'https://docs.s.io/x' }), { rootUrl: 'https://s.io/' }).crawler.run([entry(1)]);
    expect(sub.state).toBe('error');
  });
  it('oversized Content-Length is rejected without reading the body', async () => {
    const s = setup(async () => resp('x', { headers: { 'content-length': String(9 * 1024 * 1024) } }));
    expect((await s.crawler.run([entry(1)])).errors[0]!.message).toMatch(/too large/);
  });
  it('extractHtml dep (Chrome offscreen) is preferred over extract', async () => {
    const calls: string[] = [];
    const crawler = new Crawler({
      fetchFn: async () => resp(page()), sleep: async () => {}, extract: () => { throw new Error('should not run'); },
      extractHtml: async (_h, url) => { calls.push(url); return extract(parseHtml(page(), url), url); },
    }, { delayMs: 0, maxPages: 5 });
    expect((await crawler.run([entry(1)])).pages).toHaveLength(1);
    expect(calls).toEqual([entry(1).url]);
  });
  it('an extract exception is recorded as a page error and the crawl continues', async () => {
    const crawler = new Crawler({
      fetchFn: async () => resp(page()), sleep: async () => {},
      extract: (d, u) => { if (u.includes('/1.')) throw new Error('extract failed'); return extract(d, u); },
    }, { delayMs: 0, maxPages: 5 });
    const r = await crawler.run([entry(1), entry(2)]);
    expect(r.pages).toHaveLength(1);
    expect(r.errors[0]).toMatchObject({ message: 'extract failed' });
  });
});

describe('Crawler stop()', () => {
  it('stop during the inter-page delay: remaining pages not fetched, state stopped, done counts processed', async () => {
    let crawler!: Crawler;
    const s = setup(async () => resp(page()), { sleepHook: () => crawler.stop() });
    crawler = s.crawler;
    const r = await crawler.run([entry(1), entry(2), entry(3)]);
    expect(r.state).toBe('stopped');
    expect(r.pages).toHaveLength(1);
    expect(Object.keys(s.calls)).toEqual([entry(1).url]);
    expect(s.progress.at(-1)).toMatchObject({ state: 'stopped', done: 1, total: 3 });
  });
  it('stop during a retry backoff aborts quietly (no error entry for it)', async () => {
    let crawler!: Crawler;
    const s = setup(async () => resp('', { status: 503 }), { sleepHook: () => crawler.stop() });
    crawler = s.crawler;
    const r = await crawler.run([entry(1), entry(2)]);
    expect(r.state).toBe('stopped');
    expect(r.errors).toEqual([]);
    expect(s.calls[entry(1).url]).toBe(1);
  });
  it('progress errors are snapshots, not live references', async () => {
    const s = setup(async () => resp('', { status: 404 }));
    await s.crawler.run([entry(1), entry(2)]);
    expect(s.progress[1]!.errors).toHaveLength(1);
    expect(s.progress.at(-1)!.errors).toHaveLength(2);
  });
});

describe('decodeHtml / parseHtml / toChapter', () => {
  const win1251 = Uint8Array.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]); // "Привет"
  it('windows-1251 from the header, from <meta>, and unknown labels fall back to UTF-8', () => {
    expect(decodeHtml(win1251, 'text/html; charset=windows-1251')).toBe('Привет');
    const meta = new Uint8Array([...new TextEncoder().encode('<meta charset="windows-1251">'), ...win1251]);
    expect(decodeHtml(meta, 'text/html')).toContain('Привет');
    expect(decodeHtml(new TextEncoder().encode('Привет'), 'text/html; charset=nonsense-9')).toBe('Привет');
  });
  it('header charset wins over meta; quoted charset accepted', () => {
    const body = new Uint8Array([...new TextEncoder().encode('<meta charset="koi8-r">'), ...win1251]);
    expect(decodeHtml(body, 'text/html; charset="windows-1251"')).toContain('Привет');
  });
  it('parseHtml replaces any <base> with the final URL so relative links resolve', () => {
    const d = parseHtml('<base href="https://other.com/"><a href="x.html">x</a>', 'https://s.io/a/b.html');
    expect(d.querySelectorAll('base')).toHaveLength(1);
    expect(d.querySelector('a')!.href).toBe('https://s.io/a/x.html');
  });
  it('toChapter copies entry fields and starts with no assets', () => {
    const ch = toChapter({ entry: { url: 'u', title: 't', level: 2 }, result: { ...extract(parseHtml(page('<p>a</p>'), 'https://s.io/'), 'https://s.io/') } });
    expect(ch).toMatchObject({ url: 'u', title: 't', level: 2, assetIds: [], markdown: 'a' });
  });
});
