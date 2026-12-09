import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  normalizeUrl, slugifyFilename, newId, clipHighlightUrl, noteHighlightUrl, isNoteHighlightUrl,
  noteIdOfHighlightUrl, isPageHighlightUrl, sameOrigin, isHttpUrl, readBodyCapped,
} from '@/src/core/util';

afterEach(() => vi.unstubAllGlobals());

describe('normalizeUrl edge cases', () => {
  it('drops every tracking family but keeps real params and their order', () => {
    expect(normalizeUrl('https://a.com/p?b=2&utm_medium=x&fbclid=1&gclid=2&yclid=3&mc_cid=4&_hsenc=5&ref=6&a=1'))
      .toBe('https://a.com/p?b=2&a=1');
  });
  it('removes the trailing "?" when only tracking params existed', () => {
    expect(normalizeUrl('https://a.com/p?utm_source=x#h')).toBe('https://a.com/p');
  });
  it('does not strip params that merely contain a tracking word', () => {
    expect(normalizeUrl('https://a.com/p?reference=1&preferred=2&refx=3')).toBe('https://a.com/p?reference=1&preferred=2&refx=3');
  });
  it('is idempotent', () => {
    const u = 'https://ru.wikipedia.org/wiki/Привет?utm_x=1&a=б#h';
    expect(normalizeUrl(normalizeUrl(u))).toBe(normalizeUrl(u));
  });
  it('returns invalid input as is, and "" as ""', () => {
    expect(normalizeUrl('not a url')).toBe('not a url');
    expect(normalizeUrl('')).toBe('');
  });
  it('treats url differing only in hash as the same', () => {
    expect(normalizeUrl('https://a.com/x#a')).toBe(normalizeUrl('https://a.com/x#b'));
  });
});

describe('slugifyFilename edge cases', () => {
  it('empty / only illegal characters -> untitled', () => {
    expect(slugifyFilename('')).toBe('untitled');
    expect(slugifyFilename('???///')).toBe('untitled');
    expect(slugifyFilename('   ')).toBe('untitled');
  });
  it('strips control characters', () => {
    expect(slugifyFilename('a\u0000b\nc\td')).toBe('a b c d');
  });
  it('truncates to max and does not leave a trailing dot/space after the cut', () => {
    const s = slugifyFilename('abcde. fgh', 6);
    expect(s).toBe('abcde');
    expect(slugifyFilename('x'.repeat(200)).length).toBe(80);
  });
  it('does not cut a character in half for BMP Cyrillic', () => {
    expect(slugifyFilename('Привет'.repeat(30), 10)).toHaveLength(10);
  });
  it('reserved name check is case-insensitive and applies after cleanup', () => {
    expect(slugifyFilename('Aux')).toBe('Aux_');
    expect(slugifyFilename('COM9.md')).toBe('COM9_.md');
    expect(slugifyFilename('com0')).toBe('com0');
    expect(slugifyFilename('connect')).toBe('connect');
  });
  it('reserved name hidden behind max cut', () => {
    expect(slugifyFilename('nul.........', 80)).toBe('nul_');
  });
});

describe('newId', () => {
  it('fallback produces valid v4 UUIDs and is unique', () => {
    vi.stubGlobal('crypto', { getRandomValues: (a: Uint8Array) => { for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256); return a; } });
    const ids = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const id = newId();
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      ids.add(id);
    }
    expect(ids.size).toBe(200);
  });
  it('fallback masks version/variant even for all-ones and all-zero bytes', () => {
    for (const fill of [0x00, 0xff]) {
      vi.stubGlobal('crypto', { getRandomValues: (a: Uint8Array) => a.fill(fill) });
      expect(newId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
  });
});

describe('note highlight urls', () => {
  it('round trip', () => {
    const u = noteHighlightUrl('abc');
    expect(isNoteHighlightUrl(u)).toBe(true);
    expect(noteIdOfHighlightUrl(u)).toBe('abc');
    expect(isPageHighlightUrl(u)).toBe(false);
  });
  it('empty clip id in key -> null, page urls -> null', () => {
    expect(noteIdOfHighlightUrl('takenotes-note:')).toBeNull();
    expect(noteIdOfHighlightUrl('https://a.com')).toBeNull();
    expect(isPageHighlightUrl('')).toBe(false);
    expect(isPageHighlightUrl('https://a.com')).toBe(true);
  });
  it('clipHighlightUrl: normalized url, or per-note key for url-less notes', () => {
    expect(clipHighlightUrl({ id: '1', source: { url: 'https://a.com/x?utm_a=1#h' } })).toBe('https://a.com/x');
    expect(clipHighlightUrl({ id: '1', source: { url: '' } })).not.toBe(clipHighlightUrl({ id: '2', source: { url: '' } }));
  });
});

describe('url helpers', () => {
  it('sameOrigin: ports, schemes, invalid', () => {
    expect(sameOrigin('https://a.com/x', 'https://a.com/y')).toBe(true);
    expect(sameOrigin('https://a.com', 'http://a.com')).toBe(false);
    expect(sameOrigin('https://a.com:8080', 'https://a.com')).toBe(false);
    expect(sameOrigin('https://a.com', 'https://sub.a.com')).toBe(false);
    expect(sameOrigin('junk', 'https://a.com')).toBe(false);
    expect(sameOrigin('junk', 'junk')).toBe(false);
  });
  it('isHttpUrl', () => {
    expect(isHttpUrl('HTTPS://a.com')).toBe(true);
    expect(isHttpUrl('ftp://a.com')).toBe(false);
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl(' https://a.com')).toBe(false);
  });
});

describe('readBodyCapped', () => {
  const stream = (chunks: Uint8Array[]) => new ReadableStream<Uint8Array>({
    start(c) { chunks.forEach((x) => c.enqueue(x)); c.close(); },
  });
  it('reads a body of exactly maxBytes', async () => {
    const res = new Response(stream([new Uint8Array(5), new Uint8Array(5)]));
    expect((await readBodyCapped(res, 10)).byteLength).toBe(10);
  });
  it('rejects at maxBytes + 1 across chunks', async () => {
    const res = new Response(stream([new Uint8Array(5), new Uint8Array(6)]));
    await expect(readBodyCapped(res, 10)).rejects.toThrow(/too large/);
  });
  it('rejects early on declared content-length', async () => {
    const res = new Response('x', { headers: { 'content-length': '999' } });
    await expect(readBodyCapped(res, 10)).rejects.toThrow(/999/);
  });
  it('concatenates chunks in order', async () => {
    const res = new Response(stream([new Uint8Array([1, 2]), new Uint8Array([3])]));
    expect([...(await readBodyCapped(res, 10))]).toEqual([1, 2, 3]);
  });
  it('empty body', async () => {
    expect((await readBodyCapped(new Response(''), 10)).byteLength).toBe(0);
  });
});
