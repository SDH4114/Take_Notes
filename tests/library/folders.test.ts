import { describe, expect, it } from 'vitest';
import type { Clip } from '@/src/core/types';
import {
  baseName, childFolders, deleteFolder, folderList, folderPath, folderTree, isWithin, moveFolder, parentPath, renameFolder,
  segmentName, subtreeClips,
} from '@/src/library/folders';
import { buildGraph } from '@/src/library/graph';

const clip = (id: string, order: number, section?: string, projectId: string | null = 'p'): Clip => ({
  id, projectId, kind: 'page', title: id, html: '', markdown: '', tags: [], order, assetIds: [], section,
  source: { url: '', title: id, authors: [], accessed: '' }, createdAt: '', updatedAt: '',
});

describe('folder paths', () => {
  it('canonical path: trimmed segments, no empty ones, whitespace collapsed', () => {
    expect(folderPath(' A  x / / B ')).toBe('A x/B');
    expect(folderPath('a / b')).toBe('a/b'); // the old import format "a / b" reads as nested
    expect(folderPath(undefined)).toBe('');
    expect(folderPath(' / ')).toBe('');
  });
  it('parent, base name and containment (case-insensitive)', () => {
    expect(parentPath('A/B/C')).toBe('A/B');
    expect(parentPath('A')).toBeNull();
    expect(baseName('A/B/C')).toBe('C');
    expect(isWithin('a/b/c', 'A/B')).toBe(true);
    expect(isWithin('A/B', 'A/B')).toBe(true);
    expect(isWithin('A/Bc', 'A/B')).toBe(false);
  });
  it('a segment name cannot contain "/" and cannot be empty', () => {
    expect(segmentName(' a/b ')).toBe('a-b');
    expect(segmentName('   ')).toBeNull();
  });
});

describe('folderList', () => {
  const clips = [clip('a', 2, 'B'), clip('b', 0), clip('c', 1, ' a  x '), clip('d', 3, 'b')];
  it('stored order first, then folders only found on clips; case-insensitive, whitespace-normalized', () => {
    expect(folderList(['Empty', 'b'], clips)).toEqual(['Empty', 'b', 'a x']);
  });
  it('adds missing ancestors right before their first descendant', () => {
    expect(folderList(['X/Y/Z', 'A'], [clip('n', 0, 'Q/R')])).toEqual(['X', 'X/Y', 'X/Y/Z', 'A', 'Q', 'Q/R']);
  });
  it('direct children of a folder, in list order', () => {
    const list = ['A', 'A/B', 'A/B/C', 'A/D', 'E'];
    expect(childFolders(list, null)).toEqual(['A', 'E']);
    expect(childFolders(list, 'a')).toEqual(['A/B', 'A/D']);
    expect(childFolders(list, 'A/D')).toEqual([]);
  });
});

describe('folderTree', () => {
  it('nests folders and puts each note into its folder, by order; unknown sections stay at the root', () => {
    const clips = [clip('n1', 3, 'A/B'), clip('n2', 0), clip('n3', 1, 'a'), clip('n4', 2, 'A/B'), clip('n5', 4, 'gone')];
    const t = folderTree(clips, ['A', 'A/B', 'Empty']);
    expect(t.clips.map((c) => c.id)).toEqual(['n2', 'n5']);
    expect(t.children.map((f) => [f.path, f.name, f.clips.map((c) => c.id)])).toEqual([['A', 'A', ['n3']], ['Empty', 'Empty', []]]);
    const b = t.children[0]!.children[0]!;
    expect([b.path, b.name, b.clips.map((c) => c.id)]).toEqual(['A/B', 'B', ['n4', 'n1']]);
    expect(subtreeClips(t.children[0]!).map((c) => c.id)).toEqual(['n3', 'n4', 'n1']);
  });
});

describe('folder edits', () => {
  const list = ['A', 'A/B', 'A/B/C', 'D'];
  it('rename changes the folder and everything inside it', () => {
    const r = renameFolder(list, 'A/B', ' New ')!;
    expect(r.list).toEqual(['A', 'A/New', 'A/New/C', 'D']);
    expect(r.rename('a/b/c')).toBe('A/New/C');
    expect(r.rename('A/B')).toBe('A/New');
    expect(r.rename('D')).toBe('D');
  });
  it('rename refuses empty names and a sibling that already has the name; a case-only change is fine', () => {
    expect(renameFolder(['A', 'B'], 'A', 'b')).toBeNull();
    expect(renameFolder(['A', 'B'], 'A', '  ')).toBeNull();
    expect(renameFolder(['A', 'B'], 'A', 'a')!.list).toEqual(['a', 'B']);
    expect(renameFolder(['A', 'B'], 'A', ' C ')!.list).toEqual(['C', 'B']);
    expect(renameFolder(['X', 'X/A', 'Y', 'Y/A'], 'X/A', 'B')!.list).toEqual(['X', 'X/B', 'Y', 'Y/A']);
  });
  it('move puts a folder (with its subfolders) into another one or the root', () => {
    const r = moveFolder(list, 'A/B', 'D')!;
    expect(r.list).toEqual(['A', 'D', 'D/B', 'D/B/C']);
    expect(r.rename('A/B/C')).toBe('D/B/C');
    expect(moveFolder(list, 'A/B', null)!.list).toEqual(['A', 'B', 'B/C', 'D']);
  });
  it('move refuses a folder into itself or its own subfolder, a name clash, and a no-op', () => {
    expect(moveFolder(list, 'A', 'A/B/C')).toBeNull();
    expect(moveFolder(list, 'A', 'A')).toBeNull();
    expect(moveFolder(['A', 'A/D', 'D'], 'A/D', null)).toBeNull(); // root already has D
    expect(moveFolder(list, 'A/B', 'A')).toBeNull();
  });
  it('delete (lift): notes and subfolders move one level up, merging with same-named folders', () => {
    const r = deleteFolder(['A', 'A/B', 'A/B/C', 'A/C'], 'A/B', 'lift');
    expect(r.list).toEqual(['A', 'A/C']);
    expect(r.rename('A/B')).toBe('A');
    expect(r.rename('A/B/C')).toBe('A/C');
    expect(deleteFolder(['A', 'A/B'], 'A', 'lift').rename('A')).toBe('');
  });
  it('delete (all): the folder and its subfolders disappear; rename leaves other paths alone', () => {
    const r = deleteFolder(list, 'A', 'all');
    expect(r.list).toEqual(['D']);
    expect(r.rename('D')).toBe('D');
  });
});

describe('graph folders', () => {
  it('links notes of a folder through a folder node, separately per project', () => {
    const g = buildGraph([clip('a', 0, 'F'), clip('b', 1, 'f'), clip('c', 2, 'F', 'other')], { withTags: false, withFolders: true });
    const folders = g.nodes.filter((n) => n.kind === 'folder');
    expect(folders.map((n) => [n.label, n.degree])).toEqual([['F', 2], ['F', 1]]);
    expect(buildGraph([clip('a', 0, 'F')], { withTags: false }).nodes).toHaveLength(1);
  });
  it('a subfolder node is labelled with its own name and linked to its parent folder', () => {
    const g = buildGraph([clip('a', 0, 'F/G'), clip('b', 1, 'F')], { withTags: false, withFolders: true });
    const folders = g.nodes.filter((n) => n.kind === 'folder');
    expect(folders.map((n) => n.label).sort()).toEqual(['F', 'G']);
    const [f, gNode] = [folders.find((n) => n.label === 'F')!, folders.find((n) => n.label === 'G')!];
    expect(g.edges.some((e) => (e.source === gNode.id && e.target === f.id) || (e.source === f.id && e.target === gNode.id))).toBe(true);
  });
});
