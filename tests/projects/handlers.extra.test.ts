import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/src/core/messages', async (orig) => ({ ...(await orig<typeof import('@/src/core/messages')>()), broadcast: vi.fn() }));
vi.mock('@/src/core/dom', () => ({ dom: vi.fn(async (_op: string, a: { md: string }) => `<p>${a.md}</p>`) }));
import { clips, db, highlights, projects, settings } from '@/src/core/storage';
import type { Clip } from '@/src/core/types';
import { setupProjectsBackground } from '@/src/projects/background';

const h = setupProjectsBackground();
const call = (k: keyof typeof h, p?: unknown) => (h[k] as (p: unknown, s: unknown) => Promise<any>)(p, { url: 'chrome-extension://x/x.html' });
const T = '2026-01-01T00:00:00Z';
const mk = (id: string, projectId: string | null, order: number, extra: Partial<Clip> = {}): Clip => ({
  id, projectId, kind: 'page', title: id, html: '<p>old</p>', markdown: 'old',
  source: { url: `https://e.com/${id}`, title: id, authors: [], accessed: T }, tags: [], order, assetIds: [], createdAt: T, updatedAt: T, ...extra,
});

beforeEach(async () => {
  const d = await db();
  for (const s of ['projects', 'clips', 'kv', 'highlights'] as const) await d.clear(s);
});

describe('project handlers', () => {
  it('project/update keeps createdAt, trims name, rejects empty and unknown', async () => {
    const p = await call('project/create', { name: 'A' });
    const u = await call('project/update', { ...p, name: '  B  ', createdAt: '1999-01-01' });
    expect(u.name).toBe('B');
    expect(u.createdAt).toBe(p.createdAt);
    await expect(call('project/update', { ...p, name: ' ' })).rejects.toThrow();
    await expect(call('project/update', { ...p, id: 'ghost' })).rejects.toThrow(/not found/i);
    expect((await projects.get(p.id))!.name).toBe('B');
  });
  it('project/create: whitespace-only description becomes undefined', async () => {
    expect((await call('project/create', { name: 'A', description: '   ' })).description).toBeUndefined();
  });
  it('project/delete resets defaultProjectId only when it pointed at the deleted project', async () => {
    const a = await call('project/create', { name: 'A' });
    const b = await call('project/create', { name: 'B' });
    await settings.set({ defaultProjectId: b.id });
    await call('project/delete', { id: a.id });
    expect((await settings.get()).defaultProjectId).toBe(b.id);
    await call('project/delete', { id: b.id });
    expect((await settings.get()).defaultProjectId).toBeNull();
  });
});

describe('clip handlers', () => {
  it('clip/create: empty title -> Untitled, nextOrder, status kept, no source url', async () => {
    await clips.put(mk('a', 'p', 4));
    const c = await call('clip/create', { projectId: 'p', title: '   ', markdown: 'hi', status: 'doing' });
    expect(c.title).toBe('Untitled');
    expect(c.order).toBe(5);
    expect(c.status).toBe('doing');
    expect(c.source.url).toBe('');
    expect(c.html).toBe('<p>hi</p>');
    expect(c).not.toHaveProperty('_project');
  });
  it('clip/update re-renders html only when markdown changed', async () => {
    await clips.put(mk('a', 'p', 0));
    const same = await call('clip/update', { ...mk('a', 'p', 0), title: 'T2', html: '<p>keep</p>' });
    expect(same.html).toBe('<p>keep</p>');
    const changed = await call('clip/update', { ...mk('a', 'p', 0), markdown: 'new' });
    expect(changed.html).toBe('<p>new</p>');
  });
  it('clip/update of a missing clip rejects and does not create it', async () => {
    await expect(call('clip/update', mk('ghost', 'p', 0))).rejects.toThrow(/not found/i);
    expect(await clips.get('ghost')).toBeUndefined();
  });
  it('clip/patch: empty-string / null section & status delete the field; absent key is untouched', async () => {
    await clips.put(mk('a', 'p', 0, { section: 'S', status: 'doing' }));
    await call('clip/patch', { id: 'a', patch: { section: '' } });
    expect(await clips.get('a')).toMatchObject({ status: 'doing' });
    expect(await clips.get('a')).not.toHaveProperty('section');
    await call('clip/patch', { id: 'a', patch: { status: null } });
    expect(await clips.get('a')).not.toHaveProperty('status');
  });
  it('clip/patch with projectId appends at end of target and Inbox (null) works', async () => {
    await clips.put(mk('a', 'p', 0));
    await clips.put(mk('b', 'q', 7));
    await call('clip/patch', { id: 'a', patch: { projectId: 'q' } });
    expect((await clips.get('a'))!.order).toBe(8);
    await call('clip/patch', { id: 'a', patch: { projectId: null } });
    expect((await clips.listByProject(null)).map((c) => c.id)).toEqual(['a']);
  });
  it('clip/patch to the same project does not change order', async () => {
    await clips.put(mk('a', 'p', 3));
    await clips.put(mk('b', 'p', 9));
    await call('clip/patch', { id: 'a', patch: { projectId: 'p' } });
    expect((await clips.get('a'))!.order).toBe(3);
  });
  it('clip/patch does not overwrite stored markdown changes made after a stale read (serialised)', async () => {
    await clips.put(mk('a', 'p', 0));
    const slow = call('clip/update', { ...mk('a', 'p', 0), markdown: 'edited', title: 'edited' });
    const patch = call('clip/patch', { id: 'a', patch: { status: 'done' } });
    await Promise.all([slow, patch]);
    expect(await clips.get('a')).toMatchObject({ markdown: 'edited', title: 'edited', status: 'done' });
  });
  it('a failing queued op does not block the following ones', async () => {
    await clips.put(mk('a', 'p', 0));
    const bad = call('clip/patch', { id: 'ghost', patch: { status: 'x' } });
    const good = call('clip/patch', { id: 'a', patch: { status: 'x' } });
    await expect(bad).rejects.toThrow();
    await expect(good).resolves.toMatchObject({ status: 'x' });
  });
  it('clip/reorder: unlisted clips keep relative order after listed; unknown ids ignored; duplicates ignored', async () => {
    for (const [i, id] of ['a', 'b', 'c', 'd'].entries()) await clips.put(mk(id, 'p', i * 10));
    await call('clip/reorder', { projectId: 'p', ids: ['c', 'ghost', 'c', 'a'] });
    const list = await clips.listByProject('p');
    expect(list.map((c) => c.id)).toEqual(['c', 'a', 'b', 'd']);
    expect(list.map((c) => c.order)).toEqual([0, 1, 2, 3]);
  });
  it('clip/reorder only rewrites clips whose order changed', async () => {
    await clips.put(mk('a', 'p', 0, { updatedAt: T }));
    await clips.put(mk('b', 'p', 1, { updatedAt: T }));
    await call('clip/reorder', { projectId: 'p', ids: ['a', 'b'] });
    expect((await clips.get('a'))!.updatedAt).toBe(T);
  });
  it('clip/reorder does not touch other projects', async () => {
    await clips.put(mk('a', 'p', 0));
    await clips.put(mk('x', 'q', 0));
    await call('clip/reorder', { projectId: 'p', ids: ['x', 'a'] });
    expect((await clips.get('x'))!.projectId).toBe('q');
  });
  it('clip/delete of a url-less note removes its highlights', async () => {
    const note = mk('n', 'p', 0, { source: { url: '', title: '', authors: [], accessed: T } });
    await clips.put(note);
    await highlights.put({ id: 'h', url: 'takenotes-note:n', color: 'yellow', anchor: { exact: 'a', prefix: '', suffix: '' }, text: 'a', source: note.source, projectId: 'p', createdAt: T, updatedAt: T });
    await call('clip/delete', { id: 'n' });
    expect(await highlights.get('h')).toBeUndefined();
  });
});
