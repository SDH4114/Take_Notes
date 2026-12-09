import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { assets, db } from '@/src/core/storage';
import { collectImageUrls, localizeImages } from '@/src/export/images';

const bytes = (n: number) => new Uint8Array(n).fill(7);
const fetchOf = (map: Record<string, { mime?: string; body?: Uint8Array; status?: number; headers?: Record<string, string> }>, log: Array<{ url: string; init?: RequestInit }> = []) =>
  (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = String(input);
    log.push({ url: u, init });
    const m = map[u];
    if (!m) return new Response('', { status: 404 });
    return new Response((m.body ?? bytes(4)) as BodyInit, { status: m.status ?? 200, headers: { 'content-type': m.mime ?? 'image/png', ...m.headers } });
  }) as typeof fetch;

beforeEach(async () => { await (await db()).clear('assets'); });

describe('collectImageUrls edge cases', () => {
  it('ignores relative paths, ftp, protocol-relative; is case-insensitive on scheme; keeps linked images', () => {
    const md = '![a](img/a.png) ![b](ftp://x/b.png) ![c](//x.com/c.png) ![d](HTTPS://x.com/d.png) [![e](https://x.com/e.png)](https://x.com/page)';
    expect(collectImageUrls(md)).toEqual(['HTTPS://x.com/d.png', 'https://x.com/e.png']);
  });
  it('empty alt, title with spaces, angle-bracket URLs', () => {
    expect(collectImageUrls('![](https://x.com/a.png "my  title")')).toEqual(['https://x.com/a.png']);
    expect(collectImageUrls('![](<https://x.com/a.png>)')).toEqual(['https://x.com/a.png']);
  });
  it('plain links and empty markdown yield nothing', () => {
    expect(collectImageUrls('[a](https://x.com/a.png)')).toEqual([]);
    expect(collectImageUrls('')).toEqual([]);
  });
});

describe('localizeImages edge cases', () => {
  it('enabled:false returns the very same docs and fetches nothing', async () => {
    const docs = ['![](https://x.com/a.png)'];
    const log: Array<{ url: string }> = [];
    const r = await localizeImages(docs, { enabled: false, fetchFn: fetchOf({}, log) });
    expect(r.markdown).toBe(docs);
    expect(log).toEqual([]);
  });
  it('sends requests without credentials', async () => {
    const log: Array<{ url: string; init?: RequestInit }> = [];
    await localizeImages(['![](https://x.com/a.png)'], { fetchFn: fetchOf({ 'https://x.com/a.png': {} }, log) });
    expect(log[0]!.init).toMatchObject({ credentials: 'omit' });
  });
  it('extension: mime first, then URL, then bin; mime parameters and case ignored', async () => {
    const urls = ['https://x.com/a', 'https://x.com/b.JPEG?v=1', 'https://x.com/c.svg', 'https://x.com/d'];
    const r = await localizeImages([urls.map((u) => `![](${u})`).join(' ')], {
      fetchFn: fetchOf({
        [urls[0]!]: { mime: 'IMAGE/WEBP; charset=x' },
        [urls[1]!]: { mime: 'image/x-weird' },
        [urls[2]!]: { mime: 'image/svg+xml' },
        [urls[3]!]: { mime: 'image/x-weird' },
      }),
    });
    const exts = Object.keys(r.files).map((p) => p.split('.').pop()).sort();
    expect(exts).toEqual(['bin', 'jpg', 'svg', 'webp']);
  });
  it('total size cap: later images stay remote and are reported failed; earlier ones kept', async () => {
    const fetchFn = fetchOf({ 'https://x.com/1.png': { body: bytes(6) }, 'https://x.com/2.png': { body: bytes(6) }, 'https://x.com/3.png': { body: bytes(1) } });
    const md = '![](https://x.com/1.png) ![](https://x.com/2.png) ![](https://x.com/3.png)';
    const r = await localizeImages([md], { fetchFn, maxTotalBytes: 10, concurrency: 1 });
    expect(r.failed).toContain('https://x.com/2.png');
    expect(r.markdown[0]).toContain('![](https://x.com/2.png)');
    expect(r.markdown[0]).not.toContain('![](https://x.com/1.png)');
    const total = Object.values(r.files).reduce((n, b) => n + b.byteLength, 0);
    expect(total).toBeLessThanOrEqual(10);
  });
  it('total size cap is never exceeded even when downloads run concurrently', async () => {
    const map: Record<string, { body: Uint8Array }> = {};
    const urls = Array.from({ length: 8 }, (_, i) => `https://x.com/${i}.png`);
    for (const u of urls) map[u] = { body: bytes(40) };
    const r = await localizeImages([urls.map((u) => `![](${u})`).join(' ')], { fetchFn: fetchOf(map), maxTotalBytes: 100, concurrency: 8 });
    const total = Object.values(r.files).reduce((n, b) => n + b.byteLength, 0);
    expect(total).toBeLessThanOrEqual(100);
    expect(Object.keys(r.files).length + r.failed.length).toBe(8);
  });
  it('declared oversize Content-Length counts as failure, not a crash', async () => {
    const r = await localizeImages(['![](https://x.com/a.png)'], { fetchFn: fetchOf({ 'https://x.com/a.png': { headers: { 'content-length': String(999 * 1024 * 1024) } } }) });
    expect(r.failed).toEqual(['https://x.com/a.png']);
  });
  it('the same remote URL used in many docs is downloaded once and rewritten everywhere, incl. angle-bracket form', async () => {
    const log: Array<{ url: string }> = [];
    const r = await localizeImages(['![](https://x.com/a.png)', '![x](<https://x.com/a.png> "t")'], { fetchFn: fetchOf({ 'https://x.com/a.png': {} }, log) });
    expect(log).toHaveLength(1);
    const p = Object.keys(r.files)[0]!;
    expect(r.markdown).toEqual([`![](${p})`, `![x](${p} "t")`]);
  });
  it('distinct URLs get distinct file names; same URL always the same name (stable hash)', async () => {
    const a = await localizeImages(['![](https://x.com/a.png) ![](https://x.com/b.png)'], { fetchFn: fetchOf({ 'https://x.com/a.png': {}, 'https://x.com/b.png': {} }) });
    expect(Object.keys(a.files)).toHaveLength(2);
    await (await db()).clear('assets');
    const b = await localizeImages(['![](https://x.com/a.png)'], { fetchFn: fetchOf({ 'https://x.com/a.png': {} }) });
    expect(Object.keys(a.files)).toContain(Object.keys(b.files)[0]);
  });
  it('a cached asset is used without a request', async () => {
    await assets.put({ id: 'c', url: 'https://x.com/cached.png', mime: 'image/png', filename: 'images/cached.png', data: new Blob([new Uint8Array([1, 2, 3])]) });
    const log: Array<{ url: string }> = [];
    const r = await localizeImages(['![](https://x.com/cached.png)'], { fetchFn: fetchOf({}, log) });
    expect(log).toEqual([]);
    expect(r.markdown[0]).toBe('![](images/cached.png)');
  });
  it('failed downloads are not stored as assets', async () => {
    await localizeImages(['![](https://x.com/missing.png)'], { fetchFn: fetchOf({}) });
    expect(await assets.findByUrl('https://x.com/missing.png')).toBeUndefined();
  });
  it('non-image content-type with 200 status fails', async () => {
    const r = await localizeImages(['![](https://x.com/a.png)'], { fetchFn: fetchOf({ 'https://x.com/a.png': { mime: 'text/html' } }) });
    expect(r.failed).toEqual(['https://x.com/a.png']);
  });
  it('markdown without images is returned unchanged', async () => {
    expect((await localizeImages(['just text'], { fetchFn: fetchOf({}) })).markdown).toEqual(['just text']);
  });
});
