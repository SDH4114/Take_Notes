import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { unzipSync } from 'fflate';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { saveCard, savePicture, setupCardsBackground } from '@/src/cards/background';
import { allCards } from '@/src/desk/CardsView';
import { buildCards, cardsPackage } from '@/src/cards/export';
import { clips, db, projects, settings } from '@/src/core/storage';
import type { Clip, Highlight } from '@/src/core/types';

const T = '2026-01-01T00:00:00Z';
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const page = { url: 'https://e.com/light', title: 'Свет' };
const give = (body: BodyInit | null, type: string, status = 200) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status, headers: { 'content-type': type } })));

beforeEach(async () => {
  fakeBrowser.reset();
  const d = await db();
  for (const s of ['projects', 'clips', 'kv', 'highlights', 'assets'] as const) await d.clear(s);
  await projects.put({ id: 'p1', name: 'Физика', citationStyle: 'gost', createdAt: T, updatedAt: T });
  await settings.set({ defaultProjectId: 'p1' });
  give(PNG, 'image/png');
});

describe('cards written in the Library', () => {
  beforeEach(() => {
    vi.spyOn(fakeBrowser.contextMenus.onClicked, 'addListener').mockImplementation(() => {});
    vi.spyOn(fakeBrowser.commands.onCommand, 'addListener').mockImplementation(() => {});
  });
  it('go to the chosen project, and do not seem to come from a page', async () => {
    const add = setupCardsBackground()['card/add']!;
    await saveCard({ front: 'a', back: 'b' }, page, null);
    await add({ front: 'Свет?', back: 'волна', own: { projectId: null } }, { url: fakeBrowser.runtime.getURL('/library.html' as never) } as never);
    expect(await clips.listByProject('p1')).toHaveLength(0);
    const [note] = await clips.listByProject(null);
    const found = allCards([note!]);
    expect(found.map((f) => [f.card.front, f.url])).toEqual([['a', 'https://e.com/light'], ['Свет?', '']]);
  });
  it('a web page cannot choose the project', async () => {
    await setupCardsBackground()['card/add']!({ front: 'x', back: 'y', own: { projectId: null } }, { url: 'https://e.com/', tab: { url: 'https://e.com/', title: 'E' } } as never);
    expect(await clips.listByProject(null)).toHaveLength(0);
    expect((await clips.listByProject('p1'))[0]!.markdown).toContain('(<https://e.com/>)');
  });
});

describe('cards from a page', () => {
  it('collect in one note of the active project', async () => {
    const first = await saveCard({ front: 'Скорость?', back: '$c$' }, page);
    const second = await saveCard({ front: '', back: 'линза', picture: 'https://e.com/lens.png' }, page);
    expect(second.id).toBe(first.id);
    expect(second).toMatchObject({ projectId: 'p1', tags: ['cards'], source: { url: '' } });
    expect(second.markdown).toMatch(/^## \[Свет\]\(<https:\/\/e\.com\/light>\)\n\nСкорость\? :: \$c\$\n\n!\[\]\[img-1\] :: линза\n\n\[img-1\]: <data:image\/png;base64,[^>]+>\n$/);
    expect(vi.mocked(fetch)).toHaveBeenCalledWith('https://e.com/lens.png', { credentials: 'omit' });
  });

  it('two at once do not lose each other', async () => {
    await Promise.all(['1', '2', '3'].map((n) => saveCard({ front: n, back: 'x' }, page)));
    const all = await clips.listByProject('p1');
    expect(all).toHaveLength(1);
    expect(all[0]!.markdown.match(/ :: x/g)).toHaveLength(3);
  });

  it('nothing is written without a side, or when the picture does not come', async () => {
    await expect(saveCard({ front: ' ', back: 'x' }, page)).rejects.toThrow();
    await expect(saveCard({ front: 'x', back: '', picture: 'https://e.com/a.png', pictureOn: 'front' }, page)).rejects.toThrow();
    for (const [body, type, status] of [[null, 'image/png', 404], ['<html>', 'text/html', 200]] as const) {
      give(body, type, status);
      await expect(saveCard({ front: '', back: 'x', picture: 'https://e.com/a.png' }, page)).rejects.toThrow();
    }
    await expect(saveCard({ front: '', back: 'x', picture: 'file:///etc/passwd' }, page)).rejects.toThrow();
    expect(await clips.listByProject('p1')).toEqual([]);
  });
});

describe('a picture of a page', () => {
  const source = { url: 'https://e.com/light?utm_source=x', title: 'Свет', authors: ['Ann'], accessed: T };
  it('goes to the note of that page, or makes one', async () => {
    const made = await savePicture('https://e.com/a.png', source);
    expect(made).toMatchObject({ title: 'Свет', projectId: 'p1', source: { authors: ['Ann'] } });
    const again = await savePicture('https://e.com/a.png', { ...source, url: 'https://e.com/light' });
    expect(again.id).toBe(made.id);
    expect(again.markdown.match(/!\[\]\[img-1\]/g)).toHaveLength(2);
    expect(again.markdown.match(/data:image/g)).toHaveLength(1);
  });
});

describe('the package for Anki', () => {
  const clip = (markdown: string, extra: Partial<Clip> = {}): Clip => ({
    id: 'c', projectId: 'p1', kind: 'selection', title: 'c', html: '', markdown, source: { url: '', title: 'c', authors: [], accessed: T },
    tags: ['cards', 'моя тема'], order: 0, assetIds: [], createdAt: T, updatedAt: T, ...extra,
  });
  const mark: Highlight = {
    id: 'h1', url: 'https://e.com/', color: '#facc15', anchor: { exact: 'a', prefix: '', suffix: '' }, text: 'Vec<T>\nдва', note: 'Что это?',
    source: { url: 'https://e.com/', title: 'E', authors: [], accessed: T }, projectId: 'p1', createdAt: T, updatedAt: T,
  };

  it('has cards of notes with pictures and formulas, and highlights', async () => {
    const note = await saveCard({ front: 'Линза', back: 'вот', picture: 'https://e.com/lens.png' }, page);
    const { cards, media } = await buildCards([note, clip('$x^2$ :: **да**\n\n![](https://e.com/b.png) :: б\n\nx\\<T> :: y')], [mark]);
    const names = Object.keys(media);
    expect(names).toHaveLength(2);
    expect(cards.map((c) => [c.front, c.back])).toEqual([
      [expect.stringMatching(/^<img (alt="" )?src="tn[0-9a-f]+\.png"( alt="")?> Линза$/), 'вот'],
      ['\\(x^2\\)', '<strong>да</strong>'],
      [expect.stringMatching(/^<img [^>]*src="[0-9a-f]+\.png"/), 'б'],
      ['x&lt;T&gt;', 'y'],
      ['Что это?', 'Vec&lt;T&gt;<br>два'],
    ]);
    for (const n of names) expect(cards.some((c) => c.front.includes(`src="${n}"`))).toBe(true);
    expect(cards[1]!.tags).toEqual(['takenotes', 'моя-тема']);
  });

  it('ids stay when a card moves or its answer changes; a page saved whole is not read', async () => {
    const id = async (md: string) => (await buildCards([clip(md)], [])).cards.at(-1)!.guid;
    expect(await id('a :: b')).toBe(await id('z :: z\n\na :: c'));
    expect((await buildCards([clip('f :: Int', { source: { url: 'https://h.org', title: '', authors: [], accessed: T }, tags: [] })], [])).cards).toEqual([]);
  });

  it('is a zip with a collection and numbered pictures', async () => {
    expect(await cardsPackage('X', [], [])).toBeNull();
    const note = await saveCard({ front: 'Линза', back: 'вот', picture: 'https://e.com/lens.png' }, page);
    const blob = await cardsPackage('Физика :: свет', [note], [mark]);
    const files = unzipSync(new Uint8Array(await blob!.arrayBuffer()));
    expect(Object.keys(files).sort()).toEqual(['0', 'collection.anki2', 'media']);
    expect(files['0']).toEqual(PNG);
    if (process.env.APKG_OUT) (await import('node:fs')).writeFileSync(process.env.APKG_OUT, new Uint8Array(await blob!.arrayBuffer()));
  });
});
