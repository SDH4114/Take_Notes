import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

vi.mock('@/src/core/dom', () => ({ dom: vi.fn(async (_op: string, a: { md: string }) => `<p>${a.md}</p>`) }));
import { broadcast } from '@/src/core/messages';
import { boards, clips, db, highlights, projects } from '@/src/core/storage';
import type { Clip, Highlight } from '@/src/core/types';
import { noteHighlightUrl } from '@/src/core/util';
import { setupSlateBackground } from '@/src/slate/background';
import type { SlateAnswer, SlateRound } from '@/src/slate/protocol';
import { apply, collect, exchange } from '@/src/slate/sync';

const T = '2026-01-01T00:00:00Z';
const clip = (id: string, projectId: string | null, extra: Partial<Clip> = {}): Clip => ({
  id, projectId, kind: 'page', title: id, html: '<p>old</p>', markdown: `text ${id}`,
  source: { url: `https://e.com/${id}`, title: id, authors: [], accessed: T }, tags: [], order: 0, assetIds: [], createdAt: T, updatedAt: T, ...extra,
});
const mark = (id: string, url: string, extra: Partial<Highlight> = {}): Highlight => ({
  id, url, color: '#facc15', anchor: { exact: id, prefix: '', suffix: '' }, text: id, source: { url, title: 'Page', authors: [], accessed: T },
  projectId: null, createdAt: T, updatedAt: T, ...extra,
});
const answer = (a: Partial<SlateAnswer> = {}): SlateAnswer => ({
  changes: '1', want: [], projects: [], columns: [], set: [], highlights: [], remove: [], conflicts: [], later: false, ...a,
});

beforeEach(async () => {
  fakeBrowser.reset();
  const d = await db();
  for (const s of ['projects', 'clips', 'kv', 'highlights', 'assets'] as const) await d.clear(s);
  await projects.put({ id: 'p1', name: 'Film', citationStyle: 'gost', createdAt: T, updatedAt: T });
});

describe('collect', () => {
  it('sends fields of everything and texts only when asked', async () => {
    await clips.put(clip('a', 'p1', { section: 'Act 1/Sea', tags: ['x'], note: 'n', source: { url: 'https://e.com/a', title: 'a', authors: ['Ann'], siteName: 'E', accessed: T } }));
    await clips.put(clip('b', null));
    const round = await collect(['b', 'ghost']);
    expect(round.projects.map((p) => [p.id, p.name])).toEqual([['', ''], ['p1', 'Film']]);
    expect(round.clips.find((c) => c.id === 'a')).toEqual({
      id: 'a', rev: T, title: 'a', project: 'p1', section: 'Act 1/Sea', tags: ['x'], status: '', note: 'n',
      source: { url: 'https://e.com/a', authors: ['Ann'], site: 'E', published: '', accessed: T },
    });
    expect(round.texts).toEqual({ b: 'text b' });
  });

  it('a board exists once it is used: stored columns, or default ones when a note has a status', async () => {
    await clips.put(clip('a', 'p1'));
    expect((await collect()).projects[1]!.columns).toEqual([]);
    await clips.put(clip('a', 'p1', { status: 'done' }));
    expect((await collect()).projects[1]!.columns.map((c) => [c.id, !!c.done])).toEqual([['todo', false], ['doing', false], ['done', true]]);
    await boards.set('p1', [{ id: 'x', name: 'X' }]);
    expect((await collect()).projects[1]!.columns).toEqual([{ id: 'x', name: 'X' }]);
  });

  it('a highlight goes to the note of its page, first of all in its own project', async () => {
    const source = { url: 'https://e.com/page', title: 'P', authors: [], accessed: T };
    await clips.put(clip('other', null, { source }));
    await clips.put(clip('part', 'p1', { source, kind: 'selection' }));
    await clips.put(clip('whole', 'p1', { source }));
    await clips.put(clip('own', 'p1', { source: { ...source, url: '' } }));
    await highlights.put(mark('h1', 'https://e.com/page', { projectId: 'p1' }));
    await highlights.put(mark('h2', noteHighlightUrl('own')));
    await highlights.put(mark('h3', 'https://e.com/unsaved'));
    const by = Object.fromEntries((await collect()).highlights.map((h) => [h.id, h.clip]));
    expect(by).toEqual({ h1: 'whole', h2: 'own', h3: '' });
  });
});

describe('apply', () => {
  it('creates projects and notes under the ids of the app, once', async () => {
    const a = answer({
      projects: [{ id: 'p2', name: 'Physics' }, { id: 'p1', name: 'Movie' }],
      set: [{ id: 'n1', rev: null, title: 'Optics', markdown: 'lens', tags: ['t'], project: 'p2', section: 'A/B', note: '', source: { url: 'https://s.org', authors: ['B'], site: '', published: '', accessed: '' } }],
    });
    expect(await apply(a)).toBe(true);
    await clips.put({ ...(await clips.get('n1'))!, title: 'Renamed since' });
    await apply(a);
    expect((await projects.list()).map((p) => p.name)).toEqual(['Movie', 'Physics']);
    expect(await clips.get('n1')).toMatchObject({ title: 'Renamed since', projectId: 'p2', section: 'A/B', markdown: 'lens', html: '<p>lens</p>', source: { url: 'https://s.org', authors: ['B'] } });
  });

  it('changes only the named fields, and only of the version the app saw', async () => {
    await clips.put(clip('a', 'p1', { section: 'S', note: 'n', status: 'todo' }));
    await apply(answer({ set: [{ id: 'a', rev: 'older', title: 'lost' }] }));
    expect((await clips.get('a'))!.title).toBe('a');
    await apply(answer({ set: [{ id: 'a', rev: T, markdown: 'new', section: '', note: '', project: '' }] }));
    const next = (await clips.get('a'))!;
    expect(next).toMatchObject({ title: 'a', markdown: 'new', html: '<p>new</p>', projectId: null, status: 'todo' });
    expect('section' in next || 'note' in next).toBe(false);
    expect(next.updatedAt).not.toBe(T);
  });

  it('takes over columns and short notes, deletes what the user decided to delete', async () => {
    await clips.put(clip('a', 'p1'));
    await highlights.put(mark('h1', 'https://e.com/a', { body: 'long' }));
    await apply(answer({ columns: [{ project: 'p1', columns: [{ id: 'x', name: 'X', done: true }] }], highlights: [{ id: 'h1', note: 'short' }], remove: ['a', 'ghost'] }));
    expect(await boards.get('p1')).toEqual([{ id: 'x', name: 'X', done: true }]);
    expect(await highlights.get('h1')).toMatchObject({ note: 'short', body: 'long' });
    expect(await clips.get('a')).toBeUndefined();
    expect(await apply(answer())).toBe(false);
  });
});

describe('exchange', () => {
  it('sends the asked texts and stops when nothing is left', async () => {
    await clips.put(clip('a', 'p1'));
    const sent: SlateRound[] = [];
    const answers = [answer({ want: ['a'] }), answer({ changes: '7', later: true })];
    expect(await exchange(async (r) => { sent.push(r); return answers.shift()!; })).toEqual({ changes: '7', later: true });
    expect(sent.map((r) => Object.keys(r.texts))).toEqual([[], ['a']]);
  });

  it('does not repeat an answer that cannot be carried out', async () => {
    const post = vi.fn(async () => answer({ want: ['ghost'] }));
    await exchange(post);
    expect(post).toHaveBeenCalledTimes(2);
  });
});

describe('connection', () => {
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

  it('pairs with a code, then asks cheaply and exchanges only after changes', async () => {
    const calls: string[] = [];
    let changes = '1';
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      calls.push(path);
      if (path === '/pair') return JSON.parse(init.body as string).code === '123456' ? reply(200, { token: 'secret', device: 'd' }) : reply(403, { error: 'code' });
      expect((init.headers as Record<string, string>).authorization).toBe('Bearer secret');
      return path === '/check' ? reply(200, { changes }) : reply(200, answer({ changes }));
    }));
    const h = setupSlateBackground();
    const call = (k: keyof typeof h, p?: unknown) => (h[k] as (p: unknown, s: unknown) => Promise<unknown>)(p, {});

    expect(await call('slate/state')).toEqual({ linked: false });
    await call('slate/sync');
    expect(calls).toEqual([]); // silent until connected
    await expect(call('slate/pair', { code: '000 000' })).rejects.toThrow('code');
    expect(await call('slate/pair', { code: '123 456' })).toMatchObject({ linked: true, syncedAt: expect.any(String) });
    expect(JSON.stringify(await fakeBrowser.storage.local.get(null))).not.toContain('secret'); // content scripts read that storage

    calls.length = 0;
    await call('slate/sync');
    changes = '2';
    await call('slate/sync');
    expect(calls).toEqual(['/check', '/check', '/sync']);

    calls.length = 0;
    broadcast('data/changed', { kind: 'clip' }); // from this very context
    await vi.waitFor(async () => expect(await fakeBrowser.storage.local.get('tn-slate-clean')).toEqual({}));
    await call('slate/sync');
    expect(calls).toEqual(['/sync']);

    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('NetworkError'); }));
    broadcast('data/changed', { kind: 'clip' });
    await vi.waitFor(async () => expect(await fakeBrowser.storage.local.get('tn-slate-clean')).toEqual({}));
    expect(await call('slate/sync')).toMatchObject({ linked: true, error: 'offline', syncedAt: expect.any(String) });
    vi.stubGlobal('fetch', vi.fn(async () => reply(401, { error: 'unknown' })));
    expect(await call('slate/sync')).toMatchObject({ linked: true, error: 'refused' });
    expect(await call('slate/unlink')).toEqual({ linked: false });
    vi.unstubAllGlobals();
  });

  it('says when it is the browser that keeps TakeNotes from the app, not a closed app', async () => {
    await (await db()).put('kv', { token: 'secret' }, 'slate');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    // Site access of the extension set to "on click" (Chrome) or taken away (Firefox).
    const contains = vi.spyOn(fakeBrowser.permissions, 'contains').mockImplementation(async () => false);
    const h = setupSlateBackground();
    const sync = () => (h['slate/sync'] as (p: unknown, s: unknown) => Promise<unknown>)(undefined, {});
    expect(await sync()).toMatchObject({ linked: true, error: 'blocked' });
    expect(contains).toHaveBeenCalledWith({ origins: ['http://127.0.0.1/*'] });
    contains.mockImplementation(async () => true);
    expect(await sync()).toMatchObject({ linked: true, error: 'offline' });
    contains.mockRestore();
    vi.unstubAllGlobals();
  });
});
