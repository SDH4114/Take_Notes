import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Book, Clip, Highlight, Project } from '@/src/core/types';
import { DEFAULT_SETTINGS } from '@/src/core/types';
import { readText, unzipBlob } from './helpers';

vi.mock('@/src/cite', () => ({ formatBibliography: (sources: { title: string }[]) => sources.map((s) => s.title) }));
import { buildBookArtifact, buildBoardArtifact, buildClipArtifact, buildHighlightsArtifact, buildProjectArtifact } from '@/src/export/build';
import { exportFilename } from '@/src/export/download';
import { db } from '@/src/core/storage';

beforeEach(async () => { await (await db()).clear('assets'); });

const PNG = new Uint8Array([137, 80, 78, 71]);
const okFetch = (log: string[] = []) => (async (u: RequestInfo | URL) => { log.push(String(u)); return new Response(PNG, { headers: { 'content-type': 'image/png' } }); }) as typeof fetch;
const failFetch = (async () => { throw new Error('offline'); }) as typeof fetch;
const source = { url: 'https://ex.com/p', title: 'Src', authors: [], accessed: '2025-01-02T00:00:00Z' };
const clip = (id: string, over: Partial<Clip> = {}): Clip => ({
  id, projectId: null, kind: 'page', title: id, html: '', source: { ...source, url: `https://ex.com/${id}` }, markdown: `text ${id}`,
  tags: [], order: 0, assetIds: [], createdAt: '', updatedAt: '', ...over,
});
const settings = { ...DEFAULT_SETTINGS, obsidian: { frontmatter: false, wikilinks: false } };
const proj = (name: string): Project => ({ id: 'p', name, citationStyle: 'gost', createdAt: '', updatedAt: '' });
const hl = (id: string): Highlight => ({ id, url: 'https://ex.com/a', color: '#facc15', anchor: { exact: 'q', prefix: '', suffix: '' }, text: 'q', source, projectId: null, createdAt: '', updatedAt: '' });

describe('unsupported formats', () => {
  it('clip rejects pdf/pdf-zip/anki-tsv/md-folder-zip and names the format in the error', async () => {
    for (const f of ['pdf', 'pdf-zip', 'anki-tsv', 'md-folder-zip'] as const) {
      await expect(buildClipArtifact(clip('a'), f, settings, { lang: 'en' })).rejects.toThrow(f);
    }
  });
  it('project rejects anki-tsv and pdf; book rejects anki-tsv; highlights reject md-zip', async () => {
    await expect(buildProjectArtifact(proj('P'), [], 'anki-tsv', settings, { lang: 'en' })).rejects.toThrow('anki-tsv');
    await expect(buildProjectArtifact(proj('P'), [], 'pdf', settings, { lang: 'en' })).rejects.toThrow('pdf');
    await expect(buildBookArtifact({ id: 'b', title: 'B', rootUrl: '', source, chapters: [], createdAt: '' }, 'anki-tsv', settings, { lang: 'en' })).rejects.toThrow('anki-tsv');
    await expect(buildHighlightsArtifact([hl('1')], 'n', 'md-zip', settings, { lang: 'en' })).rejects.toThrow('md-zip');
  });
  it('error messages follow the requested language', async () => {
    await expect(buildClipArtifact(clip('a'), 'pdf', settings, { lang: 'ru' })).rejects.toThrow(/Формат/);
  });
});

describe('highlights artifacts', () => {
  it('empty selection is an error for both formats (checked after the format)', async () => {
    await expect(buildHighlightsArtifact([], 'n', 'md', settings, { lang: 'en' })).rejects.toThrow(/No highlights/);
    await expect(buildHighlightsArtifact([], 'n', 'anki-tsv', settings, { lang: 'en' })).rejects.toThrow(/No highlights/);
  });
  it('filenames and mime types; name with illegal characters is slugified', async () => {
    const md = await buildHighlightsArtifact([hl('1')], 'Выделения: сайт/раздел?', 'md', settings, { lang: 'en' });
    expect(md.filename).toBe('Выделения сайт раздел.md');
    const tsv = await buildHighlightsArtifact([hl('1')], 'x', 'anki-tsv', settings, { lang: 'en' });
    expect(tsv.filename).toBe('x.tsv');
    expect((await readText(tsv.blob)).startsWith('#separator:tab')).toBe(true);
  });
});

describe('project artifacts', () => {
  it('null project exports as Inbox; md-zip contains a single md and one copy of an image used by two clips', async () => {
    const log: string[] = [];
    const a = clip('a', { markdown: '![i](https://ex.com/i.png)' });
    const b = clip('b', { markdown: '![j](https://ex.com/i.png)' });
    const art = await buildProjectArtifact(null, [a, b], 'md-zip', settings, { fetchFn: okFetch(log), lang: 'en' });
    expect(art.filename).toBe('Inbox.zip');
    expect(log).toHaveLength(1);
    const files = await unzipBlob(art.blob);
    expect(Object.keys(files).filter((p) => p.startsWith('images/'))).toHaveLength(1);
    const md = new TextDecoder().decode(files['Inbox.md']);
    const imgPath = Object.keys(files).find((p) => p.startsWith('images/'))!;
    expect(md.split(imgPath).length - 1).toBe(2);
  });
  it('when every image fails the zip still builds with remote links intact', async () => {
    const art = await buildProjectArtifact(proj('P'), [clip('a', { markdown: '![i](https://ex.com/i.png)' })], 'md-zip', settings, { fetchFn: failFetch, lang: 'en' });
    const files = await unzipBlob(art.blob);
    expect(Object.keys(files)).toEqual(['P.md']);
    expect(new TextDecoder().decode(files['P.md'])).toContain('https://ex.com/i.png');
  });
  it('downloadImages=false never calls fetch', async () => {
    const log: string[] = [];
    await buildProjectArtifact(proj('P'), [clip('a', { markdown: '![i](https://ex.com/i.png)' })], 'md-zip', { ...settings, downloadImages: false }, { fetchFn: okFetch(log), lang: 'en' });
    expect(log).toEqual([]);
  });
  it('project name with path separators cannot escape the archive (md file name is slugified)', async () => {
    const art = await buildProjectArtifact(proj('../../evil/name'), [clip('a')], 'md-zip', settings, { fetchFn: okFetch(), lang: 'en' });
    expect(art.filename).not.toMatch(/[\\/]/);
    for (const p of Object.keys(await unzipBlob(art.blob))) expect(p.split('/')).not.toContain('..');
  });
  it('an empty project still exports', async () => {
    const art = await buildProjectArtifact(proj('Empty'), [], 'md', settings, { lang: 'en' });
    expect(await readText(art.blob)).toContain('Empty');
  });
});

describe('book artifacts', () => {
  const book = (title: string): Book => ({
    id: 'b', title, rootUrl: 'https://ex.com', source, createdAt: '',
    chapters: [{ url: 'https://ex.com/1', title: 'Глава 1', level: 0, html: '', markdown: '![i](https://ex.com/i.png)', assetIds: [] }],
  });
  it('md-folder-zip puts everything under one slugified folder, images included', async () => {
    const art = await buildBookArtifact(book('Rust: Book/2'), 'md-folder-zip', settings, { fetchFn: okFetch(), lang: 'en' });
    const paths = Object.keys(await unzipBlob(art.blob));
    expect(paths.length).toBeGreaterThan(1);
    expect(paths.every((p) => p.startsWith('Rust Book 2/'))).toBe(true);
    expect(paths.some((p) => /images\/[0-9a-f]+\.png$/.test(p))).toBe(true);
  });
  it('book with no chapters exports an md without throwing', async () => {
    const art = await buildBookArtifact({ ...book('Empty'), chapters: [] }, 'md', settings, { lang: 'en' });
    expect(art.filename).toBe('Empty.md');
  });
  it('md-zip of a book keeps chapter order and rewrites images', async () => {
    const art = await buildBookArtifact(book('B'), 'md-zip', settings, { fetchFn: okFetch(), lang: 'en' });
    const files = await unzipBlob(art.blob);
    const md = new TextDecoder().decode(files['B.md']);
    expect(md).toContain('Глава 1');
    expect(md).toMatch(/!\[i\]\(images\/[0-9a-f]+\.png\)/);
  });
});

describe('clip artifacts and board', () => {
  it('clip md filename uses the slugified title; zip entry names match', async () => {
    const art = await buildClipArtifact(clip('a', { title: 'CON' }), 'md-zip', settings, { lang: 'en', fetchFn: okFetch() });
    expect(art.filename).toBe('CON_.zip');
    expect(Object.keys(await unzipBlob(art.blob))).toContain('CON_.md');
  });
  it('highlights passed through io are marked in the exported note', async () => {
    const art = await buildClipArtifact(clip('a', { markdown: 'before q after', source: { ...source, url: 'https://ex.com/a' } }), 'md', settings, { lang: 'en', highlights: [hl('1')] });
    expect(await readText(art.blob)).toContain('==q==');
  });
  it('buildBoardArtifact: empty board still yields a file', async () => {
    const a = buildBoardArtifact('Доска', { columns: [{ id: 'x', name: 'X' }], cards: new Map() }, settings);
    expect(a.filename).toBe('Доска.md');
    expect(await readText(a.blob)).toContain('X');
  });
  it('exportFilename never truncates the extension, even for very long titles', () => {
    const n = exportFilename('я'.repeat(300), 'zip');
    expect(n.endsWith('.zip')).toBe(true);
    expect(n.length).toBeLessThanOrEqual(84);
  });
});
