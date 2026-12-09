import { describe, expect, it, vi } from 'vitest';
import { flattenRgba, imagePixelWidth, prepareForPdf } from '@/src/export/pdfgen';

const noFetch = vi.fn(async () => { throw new Error('offline'); }) as unknown as typeof fetch;
const serve = (b: Uint8Array, type: string) => vi.fn(async () => new Response(b as BodyInit, { headers: { 'content-type': type } })) as unknown as typeof fetch;
const png = (w: number) => {
  const b = new Uint8Array(24);
  b.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  new DataView(b.buffer).setUint32(16, w);
  return b;
};
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));

describe('flattenRgba', () => {
  it.each([
    ['rgba(0,0,0,0)', '#ffffff'], ['rgba(0,0,0,1)', '#000000'], ['rgba(0,0,0,2)', '#000000'], ['rgba(255, 0, 0, .5)', '#ff8080'],
    ['rgb(10,20,30)', '#0a141e'], ['RGBA(1,2,3,0.5)', null], ['rgba(250,204,21,0.45)', '#fde896'],
  ])('%s -> %s', (css, out) => expect(flattenRgba(css)).toBe(out));
  it('output is always a 7-char hex for in-range channels', () => {
    for (const a of [0, 0.1, 0.33, 0.5, 0.99, 1]) expect(flattenRgba(`rgba(1,2,3,${a})`)).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('imagePixelWidth', () => {
  it('PNG width, also from a subarray view (byteOffset != 0)', () => {
    expect(imagePixelWidth(png(321))).toBe(321);
    const padded = new Uint8Array(40);
    padded.set(png(77), 10);
    expect(imagePixelWidth(padded.subarray(10))).toBe(77);
  });
  it('JPEG: skips APPn and DHT segments, reads SOF2 (progressive) too', () => {
    const jpeg = (sof: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 6, 1, 2, 3, 4, 0xff, 0xc4, 0, 4, 9, 9, 0xff, sof, 0, 11, 8, 0, 10, 1, 0x2c, 1, 1, 0x11, 0]);
    expect(imagePixelWidth(jpeg(0xc0))).toBe(300);
    expect(imagePixelWidth(jpeg(0xc2))).toBe(300);
  });
  it('garbage, empty, truncated, non-image -> undefined, never throws', () => {
    expect(imagePixelWidth(new Uint8Array(0))).toBeUndefined();
    expect(imagePixelWidth(new Uint8Array([1, 2, 3]))).toBeUndefined();
    expect(imagePixelWidth(new Uint8Array([0x89, 0x50, 1, 2]))).toBeUndefined();
    expect(imagePixelWidth(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0]))).toBeUndefined();
    expect(imagePixelWidth(new Uint8Array([0xff, 0xd8, 0x00, 0x00, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeUndefined();
  });
  it('a zero-length JPEG segment does not loop forever', () => {
    const b = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0xff, 0xe0, 0, 0, 0xff, 0xe0, 0, 0, 0, 0]);
    expect(() => imagePixelWidth(b)).not.toThrow();
  });
});

describe('prepareForPdf', () => {
  it('mark without a parseable style falls back to the default highlight color; note title is dropped safely', async () => {
    const out = await prepareForPdf('<mark>a</mark><mark style="color:red" title="n">b</mark>', noFetch);
    expect(out).toBe('<span style="background-color: #fde68a">a</span><span style="background-color: #fde68a">b</span>');
  });
  it('nested marks / blockquote inside blockquote are all converted', async () => {
    const out = await prepareForPdf('<blockquote><blockquote><mark style="background-color: rgba(0,0,0,0)">x</mark></blockquote></blockquote>', noFetch);
    expect(out).not.toMatch(/<(blockquote|mark)/);
    expect(out).toContain('#ffffff');
  });
  it('code inside pre is untouched, inline code anywhere else (also inside links) is shaded', async () => {
    const out = await prepareForPdf('<pre><code>a</code></pre><a href="/x"><code>b</code></a>', noFetch);
    expect(out).toContain('<pre><code>a</code></pre>');
    expect(out).toContain('<a href="/x"><span style="background-color: #f0f0f2">b</span></a>');
  });
  it('semantic wrappers become plain divs and keep their children', async () => {
    const out = await prepareForPdf('<figure><img src="x.svg" alt="A"><figcaption>cap</figcaption></figure><details><summary>s</summary>d</details>', noFetch);
    expect(out).not.toMatch(/<(figure|figcaption|details|summary)/);
    expect(out).toContain('cap');
    expect(out).toContain('[A]');
  });
  it('remote jpeg/png are fetched without credentials; svg, gif, webp, html responses fall back to alt', async () => {
    const f = serve(png(10), 'image/svg+xml');
    expect(await prepareForPdf('<img src="https://a.test/i.svg" alt="S">', f)).toBe('[S]');
    expect(f).toHaveBeenCalledWith('https://a.test/i.svg', { credentials: 'omit' });
    expect(await prepareForPdf('<img src="https://a.test/i.gif" alt="G">', serve(png(10), 'image/gif'))).toBe('[G]');
    expect(await prepareForPdf('<img src="https://a.test/i.png" alt="H">', serve(png(10), 'text/html'))).toBe('[H]');
  });
  it('HTTP 404 with an image content-type is not embedded', async () => {
    const f = vi.fn(async () => new Response(png(10) as BodyInit, { status: 404, headers: { 'content-type': 'image/png' } })) as unknown as typeof fetch;
    expect(await prepareForPdf('<img src="https://a.test/i.png" alt="X">', f)).toBe('[X]');
  });
  it('non-http sources are never fetched (file:, javascript:, ftp:, blob:, relative)', async () => {
    const f = serve(png(10), 'image/png');
    for (const src of ['file:///etc/passwd', 'javascript:1', 'ftp://x/i.png', 'blob:https://x/1', '/rel.png', '']) {
      await prepareForPdf(`<img src="${src}" alt="a">`, f);
    }
    expect(f).not.toHaveBeenCalled();
  });
  it('image without alt vanishes; alt is trimmed; whitespace-only alt vanishes', async () => {
    expect(await prepareForPdf('<p>a<img src="x.gif">b<img src="y.gif" alt="  ">c<img src="z.gif" alt="  Z  "></p>', noFetch)).toBe('<p>abc[Z]</p>');
  });
  it('an existing data:image/png is kept (no fetch) and sized from its header; width/height attributes are replaced by a style', async () => {
    const f = serve(png(1), 'image/png');
    const out = await prepareForPdf(`<img src="data:image/png;base64,${b64(png(400))}" width="9" height="9">`, f);
    expect(f).not.toHaveBeenCalled();
    expect(out).toContain('width: 300px');
    expect(out).not.toMatch(/ (width|height)="/);
  });
  it('tiny images are at least 1px wide', async () => {
    expect(await prepareForPdf('<img src="https://a.test/i.png">', serve(png(1), 'image/png'))).toContain('width: 1px');
  });
  it('data:image/svg+xml and data:image/gif become alt text', async () => {
    expect(await prepareForPdf('<img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" alt="S"><img src="data:image/gif;base64,R0lGOD" alt="G">', noFetch)).toBe('[S][G]');
  });
  it('an oversized remote image (declared > 5 MB) falls back to alt without failing the document', async () => {
    const f = vi.fn(async () => new Response('x', { headers: { 'content-type': 'image/png', 'content-length': String(6 * 1024 * 1024) } })) as unknown as typeof fetch;
    expect(await prepareForPdf('<p>t</p><img src="https://a.test/big.png" alt="Big">', f)).toBe('<p>t</p>[Big]');
  });
  it('alt text with HTML metacharacters stays text, not markup', async () => {
    const out = await prepareForPdf('<img src="x.gif" alt="&lt;b&gt;x&lt;/b&gt;">', noFetch);
    expect(out).toBe('[&lt;b&gt;x&lt;/b&gt;]');
  });
  it('a malformed base64 data:image/png must degrade to alt text instead of rejecting', async () => {
    await expect(prepareForPdf('<p>keep</p><img src="data:image/png;base64,@@@not-base64@@@" alt="Bad">', noFetch)).resolves.toContain('keep');
  });
  it('empty html -> empty string', async () => {
    expect(await prepareForPdf('', noFetch)).toBe('');
  });
});
