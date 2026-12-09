// Pure state of the Library workspace: note tabs in up to two side-by-side groups (split view), and pane sizes.
// Everything here is immutable and JSON-safe; App.tsx keeps it in localStorage so a reload restores the layout.

export interface TabGroup {
  /** Clip ids, left to right; pinned ones first. */
  tabs: string[];
  active: string | undefined;
  /** Pinned tabs are never replaced by opening another note. */
  pinned: string[];
}
export interface Workspace { groups: TabGroup[]; focus: number }

export const MAX_GROUPS = 2;
export const emptyWorkspace = (): Workspace => ({ groups: [{ tabs: [], active: undefined, pinned: [] }], focus: 0 });

export const activeOf = (w: Workspace): string | undefined => w.groups[w.focus]?.active;
const groupOf = (w: Workspace, id: string) => w.groups.findIndex((g) => g.tabs.includes(id));
const setGroup = (w: Workspace, i: number, g: TabGroup): Workspace => ({ ...w, groups: w.groups.map((x, j) => (j === i ? g : x)) });

/** Pinned tabs first, keeping the relative order inside both parts. */
const sortPinned = (g: TabGroup): TabGroup => ({
  ...g, tabs: [...g.tabs.filter((t) => g.pinned.includes(t)), ...g.tabs.filter((t) => !g.pinned.includes(t))],
});

/**
 * Show a note. Already open somewhere → activate it there. Otherwise in the focused group: replace the active tab
 * (like a preview tab), or add a tab after it with `newTab`, when the active tab is pinned, or when the group is empty.
 */
export function openTab(w: Workspace, id: string, opts: { newTab?: boolean } = {}): Workspace {
  const at = groupOf(w, id);
  if (at >= 0) return { ...setGroup(w, at, { ...w.groups[at]!, active: id }), focus: at };
  const g = w.groups[w.focus] ?? emptyWorkspace().groups[0]!;
  const i = g.active ? g.tabs.indexOf(g.active) : -1;
  if (i < 0) return setGroup(w, w.focus, { ...g, tabs: [...g.tabs, id], active: id });
  if (opts.newTab || g.pinned.includes(g.active!)) {
    return setGroup(w, w.focus, { ...g, tabs: [...g.tabs.slice(0, i + 1), id, ...g.tabs.slice(i + 1)], active: id });
  }
  return setGroup(w, w.focus, { ...g, tabs: g.tabs.map((t) => (t === g.active ? id : t)), active: id });
}

/** Close a tab; the active one hands over to its right neighbour, else the left one. An emptied extra group goes away. */
export function closeTab(w: Workspace, id: string): Workspace {
  const at = groupOf(w, id);
  if (at < 0) return w;
  const g = w.groups[at]!;
  const i = g.tabs.indexOf(id);
  const tabs = g.tabs.filter((t) => t !== id);
  const active = g.active === id ? (tabs[i] ?? tabs[i - 1]) : g.active;
  const next = { tabs, active, pinned: g.pinned.filter((t) => t !== id) };
  if (!tabs.length && w.groups.length > 1) {
    return { groups: w.groups.filter((_, j) => j !== at), focus: 0 };
  }
  return setGroup(w, at, next);
}

export function reorderTab(w: Workspace, id: string, index: number): Workspace {
  const at = groupOf(w, id);
  if (at < 0) return w;
  const g = w.groups[at]!;
  const rest = g.tabs.filter((t) => t !== id);
  const i = Math.max(0, Math.min(rest.length, index));
  return setGroup(w, at, sortPinned({ ...g, tabs: [...rest.slice(0, i), id, ...rest.slice(i)] }));
}

export function togglePin(w: Workspace, id: string): Workspace {
  const at = groupOf(w, id);
  if (at < 0) return w;
  const g = w.groups[at]!;
  const pinned = g.pinned.includes(id) ? g.pinned.filter((t) => t !== id) : [...g.pinned, id];
  return setGroup(w, at, sortPinned({ ...g, pinned }));
}

/**
 * Move a tab into group `to` (0 = left, 1 = right; 1 creates the split). The source group must keep a tab,
 * unless the tab joins an existing group (then an emptied source group goes away).
 */
export function moveTab(w: Workspace, id: string, to: number, index?: number): Workspace {
  const from = groupOf(w, id);
  if (from < 0 || from === to || to < 0 || to >= MAX_GROUPS) return w;
  const creates = to >= w.groups.length;
  if (creates && w.groups[from]!.tabs.length < 2) return w; // nothing would stay on the left
  let next = closeTab(w, id);
  const target = creates ? next.groups.length : (from < to && next.groups.length < w.groups.length ? to - 1 : to);
  const groups = creates ? [...next.groups, { tabs: [], active: undefined, pinned: [] }] : next.groups;
  const g = groups[target]!;
  const i = index ?? g.tabs.length;
  const tabs = [...g.tabs.slice(0, i), id, ...g.tabs.slice(i)];
  next = { groups: groups.map((x, j) => (j === target ? sortPinned({ ...x, tabs, active: id }) : x)), focus: target };
  return next;
}

/** Split: the focused group's active tab moves into a new right group. Needs a tab to stay behind. */
export function splitRight(w: Workspace): Workspace {
  const g = w.groups[w.focus];
  if (w.groups.length >= MAX_GROUPS || !g?.active || g.tabs.length < 2) return w;
  return moveTab(w, g.active, w.groups.length);
}

/** Show a note in the right group (creating the split). A note open on the left moves over if a tab stays behind. */
export function openRight(w: Workspace, id: string): Workspace {
  const at = groupOf(w, id);
  if (at === 1) return { ...setGroup(w, 1, { ...w.groups[1]!, active: id }), focus: 1 };
  if (at === 0) return moveTab(w, id, 1);
  if (w.groups.length < MAX_GROUPS) return { groups: [...w.groups, { tabs: [id], active: id, pinned: [] }], focus: w.groups.length };
  return openTab({ ...w, focus: 1 }, id, { newTab: true });
}

/** Drop tabs of notes that no longer exist. Same object back when nothing changed. */
export function pruneTabs(w: Workspace, existing: ReadonlySet<string>): Workspace {
  if (w.groups.every((g) => g.tabs.every((t) => existing.has(t)))) return w;
  let groups = w.groups.map((g) => {
    const tabs = g.tabs.filter((t) => existing.has(t));
    const i = g.active ? g.tabs.indexOf(g.active) : -1;
    const active = g.active && existing.has(g.active) ? g.active : (g.tabs.slice(i + 1).find((t) => existing.has(t)) ?? tabs.at(-1));
    return { tabs, active, pinned: g.pinned.filter((t) => existing.has(t)) };
  });
  if (groups.length > 1) groups = groups.filter((g) => g.tabs.length);
  if (!groups.length) groups = emptyWorkspace().groups;
  return { groups, focus: Math.min(w.focus, groups.length - 1) };
}

export function parseWorkspace(raw: string | null): Workspace {
  try {
    const v = JSON.parse(raw ?? '') as { groups?: unknown; focus?: unknown };
    const groups = (Array.isArray(v.groups) ? v.groups : []).slice(0, MAX_GROUPS).map((x): TabGroup => {
      const g = (x ?? {}) as { tabs?: unknown; active?: unknown; pinned?: unknown };
      const tabs = [...new Set((Array.isArray(g.tabs) ? g.tabs : []).filter((t): t is string => typeof t === 'string'))];
      const active = typeof g.active === 'string' && tabs.includes(g.active) ? g.active : tabs[0];
      const pinned = (Array.isArray(g.pinned) ? g.pinned : []).filter((t): t is string => typeof t === 'string' && tabs.includes(t));
      return sortPinned({ tabs, active, pinned });
    }).filter((g, i, all) => g.tabs.length || all.length === 1);
    if (!groups.length) return emptyWorkspace();
    const focus = typeof v.focus === 'number' && v.focus >= 0 && v.focus < groups.length ? v.focus : 0;
    return { groups, focus };
  } catch {
    return emptyWorkspace();
  }
}

// ---------- pane sizes

export interface PaneLayout {
  navWidth: number; listWidth: number;
  navCollapsed: boolean; listCollapsed: boolean;
  /** Left group's share of the editor area in split view. */
  split: number;
}
export const DEFAULT_LAYOUT: PaneLayout = { navWidth: 240, listWidth: 340, navCollapsed: false, listCollapsed: false, split: 0.5 };
export const NAV_MIN = 160, NAV_MAX = 420, LIST_MIN = 220, LIST_MAX = 640, SPLIT_MIN = 0.2, SPLIT_MAX = 0.8;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v * 1000) / 1000));
export const clampLayout = (l: PaneLayout): PaneLayout => ({
  ...l, navWidth: clamp(l.navWidth, NAV_MIN, NAV_MAX), listWidth: clamp(l.listWidth, LIST_MIN, LIST_MAX), split: clamp(l.split, SPLIT_MIN, SPLIT_MAX),
});

export function parseLayout(raw: string | null): PaneLayout {
  let v: Record<string, unknown> = {};
  try { v = (JSON.parse(raw ?? '') ?? {}) as Record<string, unknown>; } catch { /* defaults */ }
  const num = (k: keyof PaneLayout) => (typeof v[k] === 'number' && Number.isFinite(v[k]) ? (v[k] as number) : (DEFAULT_LAYOUT[k] as number));
  const bool = (k: keyof PaneLayout) => (typeof v[k] === 'boolean' ? (v[k] as boolean) : (DEFAULT_LAYOUT[k] as boolean));
  return clampLayout({
    navWidth: num('navWidth'), listWidth: num('listWidth'), split: num('split'),
    navCollapsed: bool('navCollapsed'), listCollapsed: bool('listCollapsed'),
  });
}
