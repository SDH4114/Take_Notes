import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { browser } from 'wxt/browser';
import { highlights, projects, settings } from '@/src/core/storage';
import type { Highlight } from '@/src/core/types';
import { createHighlightHandlers } from '@/src/highlight/background';

const T = '2000-01-01T00:00:00.000Z';
const hl = (over: Partial<Highlight> = {}): Highlight => ({
  id: 'h1', url: 'https://a.example/p', color: '#facc15', anchor: { exact: 'x', prefix: '', suffix: '' }, text: 'x',
  source: { url: 'https://a.example/p', title: 'P', authors: [], accessed: T }, projectId: null, createdAt: T, updatedAt: T, ...over,
});
const ext = { url: browser.runtime.getURL('/library.html') } as never;
const page = (url: string, tabUrl = url) => ({ url, tab: { id: 1, url: tabUrl } }) as never;
const h = createHighlightHandlers();
const call = (k: keyof typeof h, p: unknown, from: unknown = ext) => (h[k] as (p: unknown, s: unknown) => Promise<any>)(p, from);

beforeEach(async () => {
  for (const x of await highlights.listAll()) await highlights.delete(x.id);
  for (const p of await projects.list()) await projects.delete(p.id);
  await settings.set({ defaultProjectId: null });
});

describe('page sender rules', () => {
  it('listForUrl from a web page ignores the requested url and returns only the sender page', async () => {
    await highlights.put(hl({ id: 'mine', url: 'https://a.example/p' }));
    await highlights.put(hl({ id: 'other', url: 'https://secret.example/x' }));
    const r = await call('highlight/listForUrl', { url: 'https://secret.example/x' }, page('https://a.example/p'));
    expect(r.map((x: Highlight) => x.id)).toEqual(['mine']);
  });
  it('sender page is taken from the tab url (top frame) and normalized (hash, utm)', async () => {
    await highlights.put(hl({ id: 'mine' }));
    const r = await call('highlight/listForUrl', { url: 'x' }, page('https://a.example/p#frag', 'https://a.example/p?utm_source=z#top'));
    expect(r.map((x: Highlight) => x.id)).toEqual(['mine']);
  });
  it('a page cannot create a highlight for another url, and cannot hijack an existing id of another page', async () => {
    await expect(call('highlight/save', hl({ url: 'https://evil.example/' }), page('https://a.example/p'))).rejects.toThrow();
    await highlights.put(hl({ id: 'victim', url: 'https://b.example/' }));
    await expect(call('highlight/save', hl({ id: 'victim', url: 'https://a.example/p', text: 'pwn' }), page('https://a.example/p'))).rejects.toThrow(/another page/);
    expect((await highlights.get('victim'))!.text).toBe('x');
  });
  it('an extension page cannot overwrite a highlight id belonging to another url either', async () => {
    await highlights.put(hl({ id: 'victim', url: 'https://b.example/' }));
    await expect(call('highlight/save', hl({ id: 'victim', url: 'https://a.example/p' }))).rejects.toThrow(/another page/);
  });
  it('a page-created highlight never carries a body, and its stale body never overwrites the stored one', async () => {
    await call('highlight/save', hl({ body: 'injected' }), page('https://a.example/p'));
    expect((await highlights.get('h1'))!.body).toBeUndefined();
    await highlights.put({ ...(await highlights.get('h1'))!, body: 'long note' });
    await call('highlight/save', hl({ body: 'stale', text: 'new' }), page('https://a.example/p'));
    expect(await highlights.get('h1')).toMatchObject({ body: 'long note', text: 'new' });
  });
  it('save of an existing highlight cannot move it to another project from the payload', async () => {
    await projects.put({ id: 'p1', name: 'p1', citationStyle: 'gost', createdAt: T, updatedAt: T });
    await call('highlight/save', hl({ projectId: 'p1' }));
    await call('highlight/save', hl({ projectId: null }));
    expect((await highlights.get('h1'))!.projectId).toBe('p1');
  });
  it('delete / recolor / setNote on another page or on a missing id are refused for pages', async () => {
    await highlights.put(hl({ id: 'b', url: 'https://b.example/' }));
    await expect(call('highlight/delete', { id: 'b' }, page('https://a.example/p'))).rejects.toThrow();
    await expect(call('highlight/delete', { id: 'ghost' }, page('https://a.example/p'))).rejects.toThrow();
    await expect(call('highlight/recolor', { id: 'b', color: '#000000' }, page('https://a.example/p'))).rejects.toThrow();
    await expect(call('highlight/setNote', { id: 'b', note: 'x' }, page('https://a.example/p'))).rejects.toThrow();
    expect(await highlights.get('b')).toBeDefined();
  });
  it('delete of a missing id from an extension page is a no-op', async () => {
    await expect(call('highlight/delete', { id: 'ghost' })).resolves.toBeUndefined();
  });
  it('move from a page is refused; unknown id throws', async () => {
    await highlights.put(hl());
    await expect(call('highlight/move', { id: 'h1', projectId: 'x' }, page('https://a.example/p'))).rejects.toThrow(/Not allowed/);
    await expect(call('highlight/move', { id: 'ghost', projectId: null })).rejects.toThrow();
  });
});

describe('field patches', () => {
  it('recolor sanitises hostile colors to a safe hex and stores lowercase', async () => {
    await highlights.put(hl());
    expect((await call('highlight/recolor', { id: 'h1', color: 'red;}</style>' })).color).toBe('#facc15');
    expect((await call('highlight/recolor', { id: 'h1', color: '#ABCDEF' })).color).toBe('#abcdef');
  });
  it('setNote: whitespace-only or undefined removes the key; real notes are stored verbatim (not trimmed)', async () => {
    await highlights.put(hl());
    expect(await call('highlight/setNote', { id: 'h1', note: ' keep spaces ' })).toMatchObject({ note: ' keep spaces ' });
    const cleared = await call('highlight/setNote', { id: 'h1', note: '   ' });
    expect(cleared).not.toHaveProperty('note');
    expect(await highlights.get('h1')).not.toHaveProperty('note');
    expect(await call('highlight/setNote', { id: 'h1', note: undefined })).not.toHaveProperty('note');
  });
  it('patches bump updatedAt but keep createdAt, text and anchor', async () => {
    await highlights.put(hl());
    const r = await call('highlight/recolor', { id: 'h1', color: '#111111' });
    expect(r.updatedAt).not.toBe(T);
    expect(r).toMatchObject({ createdAt: T, text: 'x', anchor: { exact: 'x', prefix: '', suffix: '' } });
  });
  it('palette: default color first, hex only', async () => {
    await settings.set({ highlightColor: 'pink', highlightPalette: ['#111111', 'green', 'bogus'] });
    const p = await call('highlight/palette', undefined);
    expect(p.defaultColor).toBe('#f472b6');
    expect(p.colors).toEqual(['#111111', '#4ade80']);
  });
  it('listAll with null selects Inbox highlights only', async () => {
    await highlights.put(hl({ id: 'a', projectId: null }));
    await highlights.put(hl({ id: 'b', projectId: 'p' }));
    expect((await call('highlight/listAll', { projectId: null })).map((x: Highlight) => x.id)).toEqual(['a']);
  });
});
