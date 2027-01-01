import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { saveCard, setupCardsBackground } from '@/src/cards/background';
import { findCards } from '@/src/cards/cards';
import { clips, db, projects } from '@/src/core/storage';
import type { Clip } from '@/src/core/types';
import { setupDeskBackground } from '@/src/desk/background';
import { setupSlateBackground } from '@/src/slate/background';

vi.mock('@/src/slate/consent', async (real) => ({ ...(await real<object>()), hasConsent: async () => true }));

const T = '2026-01-01T00:00:00Z';
const me = {} as never;
const clip = (id: string, projectId: string | null, tags: string[], markdown: string): Clip => ({ id, projectId, kind: 'page', title: id, html: '', markdown, source: { url: '', title: id, authors: [], accessed: T }, tags, order: 0, assetIds: [], createdAt: T, updatedAt: T });

beforeEach(async () => {
  fakeBrowser.reset();
  Object.assign(fakeBrowser, { contextMenus: { onClicked: { addListener: () => {} } }, commands: { onCommand: { addListener: () => {} } } });
  const d = await db();
  for (const s of ['projects', 'clips', 'kv'] as const) await d.clear(s);
  await projects.put({ id: 'p1', name: 'P', citationStyle: 'gost', createdAt: T, updatedAt: T });
});

describe('tags and quick notes', () => {
  it('a tag is renamed in every project, the inbox too', async () => {
    const desk = setupDeskBackground();
    await clips.put(clip('a', null, ['x/y'], 'a'));
    await clips.put(clip('b', 'p1', [], 'text #x'));
    await clips.put(clip('c', 'p1', ['other'], 'c'));
    expect(await desk['tag/rename']!({ from: 'x', to: '#z/' }, me)).toBe(2);
    expect((await clips.get('a'))!.tags).toEqual(['z/y']);
    expect((await clips.get('b'))!.markdown).toBe('text #z');
    expect(await desk['tag/list']!(undefined, me)).toEqual([{ tag: 'other', n: 1 }, { tag: 'z', n: 2 }, { tag: 'z/y', n: 1 }]);
    await expect(Promise.resolve(desk['tag/rename']!({ from: 'z', to: '#' }, me))).resolves.toBe(0);
  });
  it('a name keeps only what a tag in the text may have', async () => {
    const desk = setupDeskBackground();
    await clips.put(clip('a', null, [], 'see #cpp now'));
    await desk['tag/rename']!({ from: 'cpp', to: 'c++ (new)' }, me);
    expect((await clips.get('a'))!.markdown).toBe('see #c-new now');
    expect(await desk['tag/list']!(undefined, me)).toEqual([{ tag: 'c-new', n: 1 }]);
  });
  it('thoughts sent together land in one note', async () => {
    const desk = setupDeskBackground();
    await Promise.all(['1', '2', '3'].map((text) => desk['thought/add']!({ text, projectId: 'p1' }, me)));
    const all = await clips.listByProject('p1');
    expect(all).toHaveLength(1);
    expect(all[0]!.markdown.match(/^- \d\d:\d\d \d$/gm)).toHaveLength(3);
    await expect(desk['thought/add']!({ text: '  ', projectId: null }, me)).rejects.toThrow();
  });
});

describe('cards', () => {
  it('a sentence with hidden words is saved, changed cards are written, a missing one is said', async () => {
    const made = await saveCard({ front: 'The ==light== turns', back: '', cloze: true }, { url: 'https://e.com', title: 'E' });
    expect(made.markdown).toContain('The ==light== turns');
    await expect(saveCard({ front: 'nothing hidden', back: '', cloze: true }, { url: 'https://e.com', title: 'E' })).rejects.toThrow();
    const cards = setupCardsBackground();
    await clips.put(clip('n', null, [], 'a :: b'));
    const card = findCards('a :: b')[0]!;
    await cards['card/change']!({ clip: 'n', card, next: { front: 'a', back: 'c' } }, me);
    expect((await clips.get('n'))!.markdown).toBe('a :: c');
    await expect(Promise.resolve(cards['card/change']!({ clip: 'n', card, next: null }, me))).rejects.toThrow();
  });
});

describe('what Slate lends', () => {
  const link = async () => { await (await db()).put('kv', { token: 't', vault: 'V' }, 'slate'); };
  const answer = (status: number, body: unknown = {}) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));
  const plan = (act?: never) => Promise.resolve(setupSlateBackground()['slate/plan']!({ until: '2027-01-31', act }, me));

  it('nothing is asked without a connection', async () => {
    answer(200);
    await expect(plan()).rejects.toThrow('unlinked');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('an older app is named, and the last tasks are shown while it is closed, not after a change', async () => {
    await link();
    answer(404);
    await expect(plan()).rejects.toThrow('old');
    answer(200, { tasks: [{ plain: 'x' }] });
    expect(await plan()).toEqual({ tasks: [{ plain: 'x' }] });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    expect(await plan()).toEqual({ tasks: [{ plain: 'x' }], stale: true });
    await expect(plan({ do: 'add', text: 'y', date: null, time: null } as never)).rejects.toThrow('offline');
  });
});
