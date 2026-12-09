import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  assets, boards, books, clips, db, folders, highlights, INBOX_KEY, projects, settings, changedSettings, activeProjectId,
} from '@/src/core/storage';
import { DEFAULT_SETTINGS, type Clip, type Highlight } from '@/src/core/types';
import { noteHighlightUrl } from '@/src/core/util';

const T = '2026-01-01T00:00:00Z';
const mkClip = (id: string, projectId: string | null, extra: Partial<Clip> = {}): Clip => ({
  id, projectId, kind: 'page', title: id, html: '', markdown: '',
  source: { url: `https://e.com/${id}`, title: id, authors: [], accessed: T },
  tags: [], order: 0, assetIds: [], createdAt: T, updatedAt: T, ...extra,
});
const mkHl = (id: string, url: string, projectId: string | null): Highlight => ({
  id, url, color: 'yellow', anchor: { exact: 'a', prefix: '', suffix: '' }, text: 'a',
  source: { url, title: 't', authors: [], accessed: T }, projectId, createdAt: T, updatedAt: T,
});
const mkAsset = (id: string, url = `https://e.com/${id}.png`) => ({ id, url, mime: 'image/png', filename: `images/${id}.png`, data: new Blob(['x']) });
const mkProject = (id: string, name = id) => ({ id, name, citationStyle: 'gost' as const, createdAt: T, updatedAt: T });

beforeEach(async () => {
  const d = await db();
  for (const s of ['projects', 'clips', 'assets', 'highlights', 'books', 'kv'] as const) await d.clear(s);
});

describe('clips storage', () => {
  it('never leaks the internal _project field and keeps Inbox separate from projects', async () => {
    await clips.put(mkClip('a', null));
    await clips.put(mkClip('b', 'p'));
    const inbox = await clips.listByProject(null);
    expect(inbox.map((c) => c.id)).toEqual(['a']);
    expect(inbox[0]).not.toHaveProperty('_project');
    expect(await clips.get('a')).not.toHaveProperty('_project');
    expect(inbox[0]!.projectId).toBeNull();
  });
  it('listByProject sorts by order, equal orders keep stable result set', async () => {
    await clips.put(mkClip('c', 'p', { order: 2 }));
    await clips.put(mkClip('a', 'p', { order: 0 }));
    await clips.put(mkClip('b', 'p', { order: 1 }));
    expect((await clips.listByProject('p')).map((c) => c.id)).toEqual(['a', 'b', 'c']);
  });
  it('nextOrder: empty -> 0, after gaps / negative orders -> max + 1', async () => {
    expect(await clips.nextOrder('p')).toBe(0);
    await clips.put(mkClip('a', 'p', { order: 5 }));
    await clips.put(mkClip('b', 'p', { order: 2 }));
    expect(await clips.nextOrder('p')).toBe(6);
    await clips.put(mkClip('n', 'q', { order: -3 }));
    expect(await clips.nextOrder('q')).toBe(-2);
  });
  it('put moves a clip between projects (index follows)', async () => {
    await clips.put(mkClip('a', 'p'));
    await clips.put(mkClip('a', 'q'));
    expect(await clips.listByProject('p')).toEqual([]);
    expect((await clips.listByProject('q')).map((c) => c.id)).toEqual(['a']);
  });
  it('delete of a missing id does not throw', async () => {
    await expect(clips.delete('ghost')).resolves.toBeUndefined();
  });
});

describe('cascades', () => {
  it('clips.delete removes owned assets, keeps shared web highlights, drops url-less note highlights', async () => {
    await assets.put(mkAsset('pdf'));
    await assets.put(mkAsset('other'));
    await clips.put(mkClip('note', 'p', { source: { url: '', title: '', authors: [], accessed: T }, assetIds: ['pdf'] }));
    await highlights.put(mkHl('h1', noteHighlightUrl('note'), 'p'));
    await highlights.put(mkHl('h2', noteHighlightUrl('note2'), 'p'));
    await clips.put(mkClip('page', 'p'));
    await highlights.put(mkHl('h3', 'https://e.com/page', 'p'));

    await clips.delete('note');
    expect(await assets.get('pdf')).toBeUndefined();
    expect(await assets.get('other')).toBeDefined();
    expect(await highlights.get('h1')).toBeUndefined();
    expect(await highlights.get('h2')).toBeDefined();

    await clips.delete('page');
    expect(await highlights.get('h3')).toBeDefined();
  });
  it('clips.delete tolerates dangling assetIds', async () => {
    await clips.put(mkClip('a', 'p', { assetIds: ['nope'] }));
    await expect(clips.delete('a')).resolves.toBeUndefined();
    expect(await clips.get('a')).toBeUndefined();
  });
  it('projects.delete removes clips, board, folders, owned assets and note highlights; moves page highlights to Inbox', async () => {
    await projects.put(mkProject('p'));
    await projects.put(mkProject('keep'));
    await assets.put(mkAsset('pdf'));
    await clips.put(mkClip('note', 'p', { source: { url: '', title: '', authors: [], accessed: T }, assetIds: ['pdf'] }));
    await clips.put(mkClip('page', 'p'));
    await clips.put(mkClip('other', 'keep'));
    await highlights.put(mkHl('hn', noteHighlightUrl('note'), 'p'));
    await highlights.put(mkHl('hp', 'https://e.com/page', 'p'));
    await highlights.put(mkHl('hk', 'https://e.com/other', 'keep'));
    await boards.set('p', [{ id: 'x', name: 'X' }]);
    await folders.set('p', ['F']);
    await boards.set('keep', [{ id: 'y', name: 'Y' }]);

    await projects.delete('p');

    expect(await projects.get('p')).toBeUndefined();
    expect(await clips.listByProject('p')).toEqual([]);
    expect(await clips.get('other')).toBeDefined();
    expect(await assets.get('pdf')).toBeUndefined();
    expect(await highlights.get('hn')).toBeUndefined();
    expect(await highlights.get('hp')).toMatchObject({ projectId: null });
    expect((await highlights.listByProject(null)).map((h) => h.id)).toEqual(['hp']);
    expect(await highlights.get('hk')).toMatchObject({ projectId: 'keep' });
    expect(await boards.get('p')).toBeNull();
    expect(await folders.get('p')).toEqual([]);
    expect(await boards.get('keep')).not.toBeNull();
  });
  it('deleting an empty/unknown project is harmless', async () => {
    await expect(projects.delete('ghost')).resolves.toBeUndefined();
  });
  it('url-less note moved to another project takes its highlights along; page clip does not', async () => {
    const note = mkClip('n', 'p', { source: { url: '', title: '', authors: [], accessed: T } });
    await clips.put(note);
    await highlights.put(mkHl('hn', noteHighlightUrl('n'), 'p'));
    await clips.put({ ...note, projectId: 'q' });
    expect((await highlights.listByProject('q')).map((h) => h.id)).toEqual(['hn']);
    expect(await highlights.listByProject('p')).toEqual([]);

    const page = mkClip('pg', 'p');
    await clips.put(page);
    await highlights.put(mkHl('hp', 'https://e.com/pg', 'p'));
    await clips.put({ ...page, projectId: 'q' });
    expect((await highlights.get('hp'))!.projectId).toBe('p');
  });
  it('url-less note moved to Inbox (null) takes highlights to Inbox', async () => {
    const note = mkClip('n', 'p', { source: { url: '', title: '', authors: [], accessed: T } });
    await clips.put(note);
    await highlights.put(mkHl('hn', noteHighlightUrl('n'), 'p'));
    await clips.put({ ...note, projectId: null });
    expect((await highlights.listByProject(null)).map((h) => h.id)).toEqual(['hn']);
  });
});

describe('highlights, boards, folders, books', () => {
  it('listByUrl is exact (no prefix matches) and untagged', async () => {
    await highlights.put(mkHl('a', 'https://e.com/x', null));
    await highlights.put(mkHl('b', 'https://e.com/x2', null));
    const r = await highlights.listByUrl('https://e.com/x');
    expect(r.map((h) => h.id)).toEqual(['a']);
    expect(r[0]).not.toHaveProperty('_project');
    expect(await highlights.listAll()).toHaveLength(2);
  });
  it('boards.get: missing or empty list -> null; set/get round trip incl. Inbox', async () => {
    expect(await boards.get(null)).toBeNull();
    await boards.set(null, []);
    expect(await boards.get(null)).toBeNull();
    await boards.set(null, [{ id: 'a', name: 'A', done: true }]);
    expect(await boards.get(null)).toEqual([{ id: 'a', name: 'A', done: true }]);
    expect(await boards.get('p')).toBeNull();
  });
  it('folders.get filters blank/non-string entries and keeps order', async () => {
    const d = await db();
    await d.put('kv', ['B', '  ', 'А', 5, null, ''], `folders:${INBOX_KEY}`);
    expect(await folders.get(null)).toEqual(['B', 'А']);
    await d.put('kv', 'garbage', 'folders:p');
    expect(await folders.get('p')).toEqual([]);
  });
  it('assets.findByUrl / getMany skip missing ids', async () => {
    await assets.put(mkAsset('a', 'https://e.com/i.png'));
    expect((await assets.findByUrl('https://e.com/i.png'))!.id).toBe('a');
    expect(await assets.findByUrl('https://e.com/none')).toBeUndefined();
    expect((await assets.getMany(['a', 'zz'])).map((x) => x.id)).toEqual(['a']);
  });
  it('projects.list sorts by name (locale aware, Cyrillic)', async () => {
    for (const n of ['Яблоко', 'Арбуз', 'Банан']) await projects.put(mkProject(n, n));
    expect((await projects.list()).map((p) => p.name)).toEqual(['Арбуз', 'Банан', 'Яблоко']);
  });
  it('books round trip and delete', async () => {
    const b = { id: 'b', title: 'B', rootUrl: 'https://e.com', source: { url: 'https://e.com', title: 'B', authors: [], accessed: T }, chapters: [], createdAt: T };
    await books.put(b);
    expect(await books.get('b')).toEqual(b);
    await books.delete('b');
    expect(await books.list()).toEqual([]);
  });
});

describe('settings', () => {
  it('get fills defaults for partial stored settings, merging nested objects', async () => {
    const d = await db();
    await d.put('kv', { crawl: { delayMs: 5000 }, obsidian: {} }, 'settings');
    const s = await settings.get();
    expect(s.crawl).toEqual({ ...DEFAULT_SETTINGS.crawl, delayMs: 5000 });
    expect(s.obsidian).toEqual(DEFAULT_SETTINGS.obsidian);
  });
  it('legacy color names and junk palette are normalized on read', async () => {
    const d = await db();
    await d.put('kv', { highlightColor: 'pink', highlightPalette: ['green', 'x;', '#ABCDEF'] }, 'settings');
    const s = await settings.get();
    expect(s.highlightColor).toBe('#f472b6');
    expect(s.highlightPalette).toEqual(['#4ade80', '#abcdef']);
  });
  it('set returns the merged settings and many concurrent patches all survive', async () => {
    const patches = Array.from({ length: 20 }, (_, i) => settings.set({ defaultProjectId: `p${i}` }));
    await Promise.all([...patches, settings.set({ citationStyle: 'mla' })]);
    const s = await settings.get();
    expect(s.citationStyle).toBe('mla');
    expect(s.defaultProjectId).toMatch(/^p\d+$/);
  });
  it('changedSettings: nothing changed -> {}; removed keys are ignored; array order matters', () => {
    expect(changedSettings(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS })).toEqual({});
    const a = { ...DEFAULT_SETTINGS, highlightPalette: ['#111111', '#222222'] };
    const b = { ...a, highlightPalette: ['#222222', '#111111'] };
    expect(changedSettings(a, b)).toEqual({ highlightPalette: ['#222222', '#111111'] });
  });
  it('changedSettings detects nested changes only in changed group', () => {
    const next = { ...DEFAULT_SETTINGS, crawl: { ...DEFAULT_SETTINGS.crawl, delayMs: 9999 } };
    expect(Object.keys(changedSettings(DEFAULT_SETTINGS, next))).toEqual(['crawl']);
  });
  it('activeProjectId: empty-string id is Inbox', async () => {
    await settings.set({ defaultProjectId: '' as unknown as string });
    expect(await activeProjectId()).toBeNull();
  });
});
