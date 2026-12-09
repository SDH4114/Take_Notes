import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { INBOX_KEY, boards, books, clips, db, highlights, projects } from '@/src/core/storage';
import type { Clip, Highlight } from '@/src/core/types';
import { fromKey, highlightsRef, loadBoard, loadHighlights, loadPrintDoc, printPath, projectKey, projectName } from '@/src/export/data';

const T = '2026-01-01T00:00:00Z';
const mkClip = (id: string, projectId: string | null, order = 0, extra: Partial<Clip> = {}): Clip => ({
  id, projectId, kind: 'page', title: id, html: '<p>x</p>', markdown: 'x', source: { url: `https://e.com/${id}`, title: id, authors: [], accessed: T },
  tags: [], order, assetIds: [], createdAt: T, updatedAt: T, ...extra,
});
const mkHl = (id: string, url: string, projectId: string | null, title = 'Page'): Highlight => ({
  id, url, color: '#facc15', anchor: { exact: 'a', prefix: '', suffix: '' }, text: 'a', source: { url, title, authors: [], accessed: T }, projectId, createdAt: T, updatedAt: T,
});

beforeEach(async () => { const d = await db(); for (const s of ['projects', 'clips', 'assets', 'highlights', 'books', 'kv'] as const) await d.clear(s); });

describe('refs and keys', () => {
  it('highlightsRef: url is normalized, "" falls through, null project is the Inbox key, nothing -> all', () => {
    expect(highlightsRef({ url: 'https://e.com/a?utm_x=1#h' })).toBe('url:https://e.com/a');
    expect(highlightsRef({ url: '', projectId: 'p' })).toBe('project:p');
    expect(highlightsRef({ projectId: null })).toBe(`project:${INBOX_KEY}`);
    expect(highlightsRef({})).toBe('all');
    expect(highlightsRef({ url: 'https://e.com/a', projectId: 'p' })).toBe('url:https://e.com/a');
  });
  it('projectKey / fromKey round-trip including null', () => {
    for (const id of [null, 'abc', '']) expect(fromKey(projectKey(id))).toBe(id === '' ? '' : id);
    expect(projectKey(null)).toBe(INBOX_KEY);
  });
  it('printPath encodes ids (Cyrillic, &, #, spaces)', () => {
    const p = printPath('clip', 'a&b#c ы');
    expect(p).toBe('/print.html?kind=clip&id=a%26b%23c%20%D1%8B');
    expect(new URL(`https://x${p}`).searchParams.get('id')).toBe('a&b#c ы');
  });
});

describe('loadBoard', () => {
  it('saved columns win over defaults; default board has a done column; cards grouped by status', async () => {
    await clips.put(mkClip('a', 'p', 0, { status: 'x' }));
    await clips.put(mkClip('b', 'p', 1, { status: 'ghost' }));
    await boards.set('p', [{ id: 'y', name: 'Y' }, { id: 'x', name: 'X' }]);
    const saved = await loadBoard('p');
    expect(saved.columns.map((c) => c.id)).toEqual(['y', 'x']);
    expect(saved.cards.get('x')!.map((c) => c.id)).toEqual(['a']);
    expect(saved.cards.get('y')!.map((c) => c.id)).toEqual(['b']);
    const def = await loadBoard('nope');
    expect(def.columns).toHaveLength(3);
    expect(def.columns.some((c) => c.done)).toBe(true);
  });
  it('uses the provided clip list instead of reading storage', async () => {
    await clips.put(mkClip('stored', 'p'));
    const b = await loadBoard('p', [mkClip('given', 'p')]);
    expect([...b.cards.values()].flat().map((c) => c.id)).toEqual(['given']);
  });
});

describe('projectName / loadHighlights', () => {
  it('projectName: Inbox for null and for a deleted project, language specific', async () => {
    await projects.put({ id: 'p', name: 'Курсовая', citationStyle: 'gost', createdAt: T, updatedAt: T });
    expect(await projectName('p', 'en')).toBe('Курсовая');
    expect(await projectName(null, 'en')).toBe(await projectName('gone', 'en'));
    expect(await projectName(null, 'ru')).not.toBe(await projectName(null, 'en'));
  });
  it('by url: exact page, name = first title or the url when the title is empty', async () => {
    await highlights.put(mkHl('1', 'https://e.com/a', null, 'Title A'));
    await highlights.put(mkHl('2', 'https://e.com/b', null, ''));
    expect((await loadHighlights('url:https://e.com/a', 'en')).name).toBe('Title A');
    expect((await loadHighlights('url:https://e.com/b', 'en')).name).toBe('https://e.com/b');
    expect(await loadHighlights('url:https://e.com/none', 'en')).toEqual({ items: [], name: 'https://e.com/none' });
  });
  it('by project: Inbox key selects null-project highlights; deleted project still yields a name', async () => {
    await highlights.put(mkHl('1', 'https://e.com/a', null));
    await highlights.put(mkHl('2', 'https://e.com/b', 'p'));
    expect((await loadHighlights(`project:${INBOX_KEY}`, 'en')).items.map((h) => h.id)).toEqual(['1']);
    const gone = await loadHighlights('project:p', 'en');
    expect(gone.items.map((h) => h.id)).toEqual(['2']);
    expect(gone.name).toBeTruthy();
  });
  it('anything else means all highlights', async () => {
    await highlights.put(mkHl('1', 'https://e.com/a', null));
    await highlights.put(mkHl('2', 'https://e.com/b', 'p'));
    expect((await loadHighlights('all', 'en')).items).toHaveLength(2);
    expect((await loadHighlights('garbage', 'en')).items).toHaveLength(2);
  });
});

describe('loadPrintDoc', () => {
  it('missing clip / book / project reject with a localized error', async () => {
    await expect(loadPrintDoc('clip', 'ghost', 'en')).rejects.toThrow('Clip not found');
    await expect(loadPrintDoc('book', 'ghost', 'en')).rejects.toThrow(/not found/i);
    await expect(loadPrintDoc('project', 'ghost', 'en')).rejects.toThrow(/not found/i);
    await expect(loadPrintDoc('clip', 'ghost', 'ru')).rejects.toThrow('Заметка не найдена');
  });
  it('Inbox project and board print docs build for an empty database', async () => {
    const inbox = await loadPrintDoc('project', INBOX_KEY, 'en');
    expect(inbox.title).toBeTruthy();
    const board = await loadPrintDoc('board', INBOX_KEY, 'en');
    expect(board.title).toContain(':');
  });
  it('highlights doc for an empty selection does not throw', async () => {
    await expect(loadPrintDoc('highlights', 'all', 'en')).resolves.toBeTruthy();
  });
  it('a book prints', async () => {
    await books.put({ id: 'b', title: 'Книга', rootUrl: 'https://e.com', source: { url: 'https://e.com', title: 'Книга', authors: [], accessed: T }, chapters: [], createdAt: T });
    expect((await loadPrintDoc('book', 'b', 'ru')).title).toContain('Книга');
  });
});
