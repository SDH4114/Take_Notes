// Pure helpers for folders inside a project. A note's folder is its `section`, a path like "Rust/Ownership"
// (any depth). The stored list keeps folder order and empty folders; it holds full paths.
import type { Clip } from '@/src/core/types';

export const SEP = '/';

/** One folder name: trimmed, inner whitespace collapsed. */
export const folderName = (s: string | undefined | null): string => (s ?? '').trim().replace(/\s+/g, ' ');

/** Canonical folder path: segments trimmed, empty ones dropped. "A / B" (old import format) → "A/B". */
export const folderPath = (s: string | undefined | null): string =>
  (s ?? '').split(SEP).map(folderName).filter(Boolean).join(SEP);

const key = (p: string | null | undefined) => folderPath(p).toLowerCase();

export const parentPath = (p: string): string | null => {
  const parts = folderPath(p).split(SEP);
  return parts.length > 1 ? parts.slice(0, -1).join(SEP) : null;
};
export const baseName = (p: string): string => folderPath(p).split(SEP).pop() ?? '';
export const joinPath = (parent: string | null, name: string): string => (parent ? `${folderPath(parent)}${SEP}${name}` : name);
/** `p` is `ancestor` itself or inside it (case-insensitive). */
export const isWithin = (p: string, ancestor: string): boolean => {
  const [a, b] = [key(p), key(ancestor)];
  return a === b || a.startsWith(b + SEP);
};
export const samePath = (a: string | null | undefined, b: string | null | undefined): boolean => key(a) === key(b);

/** A name for one folder level; "/" would create a level, so it becomes "-". Null when empty. */
export const segmentName = (s: string): string | null => folderName(s.replace(/\//g, '-')) || null;

/** Stored folders (their order) plus folders only found on notes (sorted), every ancestor right before its children. */
export function folderList(stored: readonly string[], clips: readonly Clip[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string) => {
    const parts = folderPath(raw).split(SEP).filter(Boolean);
    for (let i = 1; i <= parts.length; i++) {
      const p = parts.slice(0, i).join(SEP);
      if (!seen.has(p.toLowerCase())) { seen.add(p.toLowerCase()); out.push(p); }
    }
  };
  stored.forEach(push);
  [...new Set(clips.map((c) => folderPath(c.section)).filter(Boolean))].sort((a, b) => a.localeCompare(b)).forEach(push);
  return out;
}

/** Direct subfolders of `parent` (null = project root), in list order. */
export function childFolders(list: readonly string[], parent: string | null): string[] {
  return list.filter((p) => samePath(parentPath(p), parent));
}

export interface FolderNode { path: string; name: string; children: FolderNode[]; clips: Clip[] }
export interface FolderRoot { clips: Clip[]; children: FolderNode[] }

/** Folder tree of a project: each note in its folder (by order); a note whose folder is not listed stays at the root. */
export function folderTree(clips: readonly Clip[], list: readonly string[]): FolderRoot {
  const sorted = [...clips].sort((a, b) => a.order - b.order);
  const known = new Set(list.map(key));
  const node = (path: string): FolderNode => ({
    path, name: baseName(path), children: childFolders(list, path).map(node),
    clips: sorted.filter((c) => known.has(key(c.section)) && samePath(c.section, path)),
  });
  return {
    clips: sorted.filter((c) => !known.has(key(c.section))),
    children: childFolders(list, null).map(node),
  };
}

/** Notes in a folder and all its subfolders. */
export const subtreeClips = (n: FolderNode): Clip[] => [...n.clips, ...n.children.flatMap(subtreeClips)];

/** A folder edit: the new stored list and how a note's `section` changes ('' = project root). */
export interface FolderEdit { list: string[]; rename: (section: string) => string }

/** Move everything under `from` to `to` (paths inside keep their tail). */
function relocate(list: readonly string[], from: string, to: string): FolderEdit {
  const n = folderPath(from).length;
  const move = (s: string) => {
    const p = folderPath(s);
    return isWithin(p, from) ? folderPath(`${to}${SEP}${p.slice(n)}`) : p;
  };
  return withSpelling(folderList(list.map(move), []), move);
}

/** Notes follow the list's spelling of a path ("a/b" on a note, "A/B" in the list → "A/B"). */
function withSpelling(list: string[], move: (s: string) => string): FolderEdit {
  const byKey = new Map(list.map((p) => [p.toLowerCase(), p]));
  return { list, rename: (s) => { const p = move(s); return byKey.get(p.toLowerCase()) ?? p; } };
}

/** Clash: another folder (not inside `from`) already has the path `to`. */
const clashes = (list: readonly string[], from: string, to: string) => list.some((p) => samePath(p, to) && !isWithin(p, from));

export function renameFolder(list: readonly string[], from: string, newName: string): FolderEdit | null {
  const name = segmentName(newName);
  if (!name) return null;
  const to = joinPath(parentPath(from), name);
  if (clashes(list, from, to)) return null;
  return relocate(list, from, to);
}

/** Put `from` (with its subfolders) into `toParent` (null = project root). */
export function moveFolder(list: readonly string[], from: string, toParent: string | null): FolderEdit | null {
  if (toParent !== null && isWithin(toParent, from)) return null; // into itself / its own subfolder
  if (samePath(parentPath(from), toParent)) return null;
  const to = joinPath(toParent, baseName(from));
  if (clashes(list, from, to)) return null;
  return relocate(list, from, to);
}

/**
 * Remove a folder. 'lift': its notes and subfolders move one level up (merging with folders of the same name).
 * 'all': the folder and its subfolders go away; the caller deletes the notes inside (rename leaves other notes alone).
 */
export function deleteFolder(list: readonly string[], path: string, mode: 'lift' | 'all'): FolderEdit {
  if (mode === 'all') {
    return { list: list.filter((p) => !isWithin(p, path)), rename: (s) => folderPath(s) };
  }
  const parent = parentPath(path) ?? '';
  const n = folderPath(path).length;
  const move = (s: string) => {
    const p = folderPath(s);
    return isWithin(p, path) ? folderPath(`${parent}${SEP}${p.slice(n)}`) : p;
  };
  return withSpelling(folderList(list.filter((p) => !samePath(p, path)).map(move), []), move);
}
