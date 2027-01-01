// Library workspace: nav | list | editor groups. Panes resize and collapse, notes open in tabs, two groups side by
// side (split view). All data comes through messages; broadcasts refresh it live. Layout lives in localStorage.
import type { ComponentChildren } from 'preact';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { onBroadcast, send } from '@/src/core/messages';
import { books as bookStore, folders as folderStore } from '@/src/core/storage';
import {
  baseName, deleteFolder as deleteInList, folderList, isWithin, joinPath, moveFolder as moveInList, parentPath, renameFolder as renameInList,
  samePath, segmentName, type FolderEdit,
} from './folders';
import type { Clip, Highlight, Project } from '@/src/core/types';
import { Empty, errText, ExportMenu, IconButton, INBOX, useUi } from '@/src/ui/components';
import { Icon, type IconName } from '@/src/ui/icons';
import { ut } from '@/src/ui/strings';
import { ClipPane } from './ClipPane';
import { BookList, ClipList, DRAG_CLIP, HighlightList, type BookSummary } from './Lists';
import {
  buildParams, filterClips, filterHighlights, isWideView, parseParams, type LibraryState, type LibraryView, DESK, isDesk,
} from './logic';
import { CardsView } from '@/src/desk/CardsView';
import { PlanView } from '@/src/desk/PlanView';
import { StudyView } from '@/src/desk/StudyView';
import { TagsView } from '@/src/desk/TagsView';
import { t as dt } from '@/src/desk/strings';
import { tagTree } from '@/src/desk/tags';
import { GraphView } from './GraphView';
import { BoardView } from './BoardView';
import { resolveWikilink } from './graph';
import { Nav } from './Nav';
import { highlightsForClip } from '@/src/highlight/apply';
import { clipHighlightUrl } from '@/src/core/util';
import { BookReader, HighlightPane } from './Panes';
import { lt } from './strings';
import {
  activeOf, clampLayout, closeTab, DEFAULT_LAYOUT, LIST_MAX, LIST_MIN, moveTab, NAV_MAX, NAV_MIN, openRight, openTab,
  parseLayout, parseWorkspace, pruneTabs, reorderTab, SPLIT_MAX, SPLIT_MIN, togglePin, type PaneLayout, type Workspace,
} from './workspace';
import { Splitter } from './Splitter';
import { DRAG_TAB, TabBar } from './TabBar';
import { QuickSwitcher, type Command } from './QuickSwitcher';

type ClipMap = Map<string | null, Clip[]>;
type OpenOpts = { newTab?: boolean; split?: boolean };

const isEditable = (t: EventTarget | null): boolean => {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
};

/** localStorage, ignoring failures (private mode, quota): the layout is a convenience, never data. */
const store = {
  get: (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
};
const parseCollapsed = (raw: string | null): Record<string, string[]> => {
  try {
    const v = JSON.parse(raw ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(v).filter(([, x]) => Array.isArray(x)).map(([k, x]) => [k, (x as unknown[]).filter((s): s is string => typeof s === 'string')]));
  } catch { return {}; }
};

export function App() {
  const ui = useUi();
  const [nav, setNav] = useState<LibraryState>(() => parseParams(location.search));
  const navRef = useRef(nav);
  navRef.current = nav;
  const [projects, setProjects] = useState<Project[]>([]);
  const [clipMap, setClipMap] = useState<ClipMap>(new Map());
  const [storedFolders, setStoredFolders] = useState<Map<string | null, string[]>>(new Map());
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [books, setBooks] = useState<BookSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [freshId, setFreshId] = useState<string | undefined>();
  const [editingTitle, setEditingTitle] = useState(false);
  /** Highlight to reveal inside the note that is opened next. */
  const [focusHl, setFocusHl] = useState<{ clip: string; id: string } | undefined>();
  const searchRef = useRef<HTMLInputElement>(null);

  // ---- layout state (tabs, pane sizes, collapsed folders)
  const [ws, setWs] = useState<Workspace>(() => parseWorkspace(store.get('tn.workspace')));
  const wsRef = useRef(ws);
  wsRef.current = ws;
  const [layout, setLayoutRaw] = useState<PaneLayout>(() => parseLayout(store.get('tn.layout')));
  const setLayout = (f: (l: PaneLayout) => PaneLayout) => setLayoutRaw((l) => clampLayout(f(l)));
  const [collapsedMap, setCollapsedMap] = useState(() => parseCollapsed(store.get('tn.collapsed')));
  const [switcher, setSwitcher] = useState(false);
  const [dragging, setDragging] = useState(false);
  /** The user closed every tab: don't reopen a note by itself until they pick one. */
  const closedAll = useRef(false);
  const detailRef = useRef<HTMLDivElement>(null);
  useEffect(() => store.set('tn.workspace', ws), [ws]);
  useEffect(() => store.set('tn.layout', layout), [layout]);
  useEffect(() => store.set('tn.collapsed', collapsedMap), [collapsedMap]);

  useEffect(() => { setFocusHl((f) => (f && f.clip !== nav.clip ? undefined : f)); }, [nav.clip]);
  const go = useCallback((patch: Partial<LibraryState>) => setNav((n) => ({ ...n, ...patch })), []);

  // ---- data
  const seq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const [projs, allHl, bks] = await Promise.all([
        send('project/list'), send('highlight/listAll', {}), bookStore.list(),
      ]);
      const keys: (string | null)[] = [null, ...projs.map((x) => x.id)];
      const [lists, fl] = await Promise.all([
        Promise.all(keys.map((k) => send('clip/list', { projectId: k }))),
        Promise.all(keys.map((k) => folderStore.get(k))),
      ]);
      if (mine !== seq.current) return; // a newer load is in flight
      setProjects(projs);
      setClipMap(new Map(keys.map((k, i) => [k, lists[i]!])));
      setStoredFolders(new Map(keys.map((k, i) => [k, fl[i]!])));
      setHighlights(allHl.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      setBooks(bks.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(({ chapters, ...rest }) => ({ ...rest, chapterCount: chapters.length })));
      if (navRef.current.project && !projs.some((x) => x.id === navRef.current.project)) {
        setNav((n) => ({ ...n, project: null, clip: undefined }));
      }
      setLoadError(null);
      setLoaded(true);
    } catch (e) {
      if (mine === seq.current) setLoadError(errText(e));
      ui.toast(errText(e), true);
    }
  }, [ui]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = onBroadcast('data/changed', () => { clearTimeout(timer); timer = setTimeout(() => void load(), 120); });
    return () => { off(); clearTimeout(timer); };
  }, [load]);

  // ---- while the Library is in front, changes made in the Slate app come quickly (does nothing when not connected)
  useEffect(() => {
    const ask = () => { if (document.visibilityState === 'visible') void send('slate/sync').catch(() => {}); };
    ask();
    const timer = setInterval(ask, 10_000);
    window.addEventListener('focus', ask);
    return () => { clearInterval(timer); window.removeEventListener('focus', ask); };
  }, []);

  // ---- openLibrary() from the popup/sidebar while this tab is open: navigate without a reload
  useEffect(() => onBroadcast('library/open', ({ tabId, search }) => {
    void browser.tabs.getCurrent().then((tab) => {
      if (tab?.id === tabId) setNav(parseParams(search));
    });
  }), []);

  // ---- URL follows the state, so a reload keeps the place
  useEffect(() => {
    history.replaceState(null, '', `${location.pathname}${buildParams(nav)}`);
  }, [nav]);

  // ---- derived
  const clips = clipMap.get(nav.project) ?? [];
  const allClips = useMemo(() => [...clipMap.values()].flat(), [clipMap]);
  const knownTags = useMemo(() => tagTree(allClips).map((x) => x.tag), [allClips]);
  const clipById = useMemo(() => new Map(allClips.map((c) => [c.id, c])), [allClips]);
  const foldersOf = useCallback((projectId: string | null) =>
    folderList(storedFolders.get(projectId) ?? [], clipMap.get(projectId) ?? []), [storedFolders, clipMap]);
  const projectFolders = useMemo(() => foldersOf(nav.project), [foldersOf, nav.project]);
  const projectHighlights = useMemo(() => highlights.filter((h) => h.projectId === nav.project), [highlights, nav.project]);
  const clipCounts = useMemo(() => new Map([...clipMap].map(([k, v]) => [k, v.length])), [clipMap]);
  const shownClips = useMemo(() => filterClips(clips, query), [clips, query]);
  const shownHl = useMemo(() => filterHighlights(projectHighlights, query), [projectHighlights, query]);
  const projectName = (id: string | null) => (id === null ? ut('inbox') : (projects.find((x) => x.id === id)?.name ?? ''));
  const project = projects.find((x) => x.id === nav.project);
  const ckey = nav.project ?? INBOX;
  const collapsed = useMemo(() => new Set((collapsedMap[ckey] ?? []).map((s) => s.toLowerCase())), [collapsedMap, ckey]);

  // Tabs of deleted notes go away.
  useEffect(() => { if (loaded) setWs((w) => pruneTabs(w, new Set(clipById.keys()))); }, [loaded, clipById]);

  // A note selected by URL / auto-select / another page shows in the focused tab group.
  useEffect(() => {
    if (nav.view !== 'clips' || !nav.clip || !clipById.has(nav.clip)) return;
    setWs((w) => (activeOf(w) === nav.clip ? w : openTab(w, nav.clip!)));
  }, [nav.view, nav.clip, clipById]);

  // Always have something selected when the list is not empty (notes: the focused tab first).
  useEffect(() => {
    if (!loaded || isWideView(nav.view)) return;
    if (nav.view === 'clips') {
      if (nav.clip && clipById.has(nav.clip)) return;
      const tab = activeOf(wsRef.current);
      const next = tab && clipById.has(tab) ? tab : closedAll.current ? undefined : clips[0]?.id;
      if (next !== nav.clip) go({ clip: next });
      return;
    }
    const ids = nav.view === 'highlights' ? projectHighlights.map((h) => h.id) : books.map((b) => b.id);
    if (nav.clip && ids.includes(nav.clip)) return;
    const first = ids[0];
    if (first !== nav.clip) go({ clip: first });
  }, [loaded, nav.view, nav.clip, clips, clipById, projectHighlights, books, go]);

  // ---- actions
  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); } catch (e) { ui.toast(errText(e), true); }
  };

  const toggleFolder = (path: string, open?: boolean) => setCollapsedMap((m) => {
    const cur = new Set((m[ckey] ?? []).map((x) => x.toLowerCase()));
    const k = path.toLowerCase();
    if (open ?? cur.has(k)) cur.delete(k); else cur.add(k);
    return { ...m, [ckey]: [...cur] };
  });
  /** Open a folder and all its parents in the list. */
  const revealFolder = (projectId: string | null, path: string) => setCollapsedMap((m) => {
    const k = projectId ?? INBOX;
    return { ...m, [k]: (m[k] ?? []).filter((x) => !isWithin(path, x)) };
  });

  /** Show a note: in the focused tab group (replacing its tab), a new tab, or the right group. The list follows. */
  const showNote = (id: string, opts: OpenOpts = {}) => {
    closedAll.current = false;
    const c = clipById.get(id);
    setWs((w) => (opts.split ? openRight(w, id) : openTab(w, id, { newTab: opts.newTab })));
    go({ view: 'clips', clip: id, ...(c ? { project: c.projectId } : {}) });
  };

  const newNote = (folder: string | null = null) => run(async () => {
    if (nav.view === 'books') return;
    const c = await send('clip/create', { projectId: nav.project, title: lt('newNoteTitle'), markdown: '', ...(folder ? { section: folder } : {}) });
    setQuery('');
    setFreshId(c.id);
    closedAll.current = false;
    if (folder) revealFolder(nav.project, folder);
    // Put it in the list before selecting it: the "always select something" effect
    // would otherwise see an unknown id and jump back to the first note.
    setClipMap((m) => new Map(m).set(nav.project, [...(m.get(nav.project) ?? []), c]));
    setWs((w) => openTab(w, c.id));
    go({ view: 'clips', clip: c.id });
    await load();
  });

  const deleteClip = (c: Clip) => run(async () => {
    const ok = await ui.confirm(lt('deleteClip'), { message: lt('deleteClipMsg', { title: c.title.trim() || lt('untitled') }), okLabel: ut('delete'), danger: true });
    if (!ok) return;
    const list = clipMap.get(c.projectId) ?? [];
    const i = list.findIndex((x) => x.id === c.id);
    const neighbour = list[i + 1] ?? list[i - 1];
    await send('clip/delete', { id: c.id });
    const next = closeTab(wsRef.current, c.id);
    setWs(next);
    if (nav.clip === c.id) go({ clip: activeOf(next) ?? neighbour?.id });
    await load();
    ui.toast(lt('clipDeleted'));
  });

  const moveClip = (c: Clip, projectId: string | null, name: string) => run(async () => {
    await send('clip/patch', { id: c.id, patch: { projectId } });
    ui.toast(lt('moved', { name }));
    await load();
  });

  const reorder = (ids: string[], moved?: { id: string; section: string | undefined }) => run(async () => {
    const byId = new Map(clips.map((c) => [c.id, c]));
    setClipMap((m) => new Map(m).set(nav.project, ids.map((id, i) => {
      const c = byId.get(id)!;
      return c && { ...c, order: i, ...(moved?.id === id ? { section: moved.section } : {}) };
    }).filter(Boolean)));
    try {
      const c = moved && byId.get(moved.id);
      if (c) await send('clip/patch', { id: c.id, patch: { section: moved!.section ?? null } });
      await send('clip/reorder', { projectId: nav.project, ids });
    } finally {
      await load();
    }
  });

  // ---- folders (= clip.section paths) inside the current project
  const saveFolders = async (list: string[]) => {
    await folderStore.set(nav.project, list);
    setStoredFolders((m) => new Map(m).set(nav.project, list));
  };
  /** Apply a folder edit: notes whose folder changes are patched, then the list is stored. */
  const applyEdit = async (edit: FolderEdit) => {
    for (const c of clips) {
      const next = edit.rename(c.section ?? '');
      if (next !== (c.section ?? '')) await send('clip/patch', { id: c.id, patch: { section: next || null } });
    }
    await saveFolders(edit.list);
    await load();
  };
  const newFolder = (parent: string | null = null) => run(async () => {
    const name = segmentName((await ui.prompt(parent ? lt('newSubfolder') : lt('newFolder'), { placeholder: lt('folderName'), okLabel: ut('create') })) ?? '');
    if (!name) return;
    const path = joinPath(parent, name);
    if (projectFolders.some((f) => samePath(f, path))) return ui.toast(lt('folderExists'), true);
    if (nav.view !== 'clips') go({ view: 'clips', clip: undefined });
    if (parent) revealFolder(nav.project, path);
    await saveFolders(folderList([...projectFolders, path], []));
  });
  const renameFolder = (from: string) => run(async () => {
    const to = await ui.prompt(lt('renameFolder'), { value: baseName(from), okLabel: ut('save') });
    if (to == null || segmentName(to) === baseName(from)) return;
    const edit = renameInList(projectFolders, from, to);
    if (!edit) return ui.toast(lt('folderExists'), true);
    await applyEdit(edit);
  });
  const moveFolderTo = (from: string, toParent: string | null) => run(async () => {
    const edit = moveInList(projectFolders, from, toParent);
    if (!edit) return ui.toast(lt('cantMoveFolder'), true);
    if (toParent) revealFolder(nav.project, toParent);
    await applyEdit(edit);
    ui.toast(lt('movedToFolder', { name: toParent ? toParent.split('/').join(' / ') : projectName(nav.project) }));
  });
  const deleteFolder = (path: string) => run(async () => {
    const inside = clips.filter((c) => isWithin(c.section ?? '', path) && (c.section ?? '') !== '');
    const subs = projectFolders.filter((f) => isWithin(f, path) && !samePath(f, path));
    let mode: 'lift' | 'all' = 'lift';
    if (inside.length || subs.length) {
      const choice = await ui.choose(lt('deleteFolder', { name: baseName(path) }), {
        message: lt('deleteFolderBody', { n: inside.length, m: subs.length }),
        choices: [
          { value: 'all', label: lt('deleteFolderAll'), danger: true },
          { value: 'lift', label: lt('deleteFolderLift'), primary: true },
        ],
      });
      if (!choice) return;
      mode = choice as 'lift' | 'all';
    }
    if (mode === 'all') {
      for (const c of inside) {
        await send('clip/delete', { id: c.id });
        setWs((w) => closeTab(w, c.id));
      }
    }
    await applyEdit(deleteInList(projectFolders, path, mode));
  });
  const moveToFolder = (c: Clip, folder: string | null) => run(async () => {
    await send('clip/patch', { id: c.id, patch: { section: folder } });
    if (folder) revealFolder(c.projectId, folder);
    ui.toast(lt('movedToFolder', { name: folder ? folder.split('/').join(' / ') : lt('noFolder') }));
    await load();
  });

  const jump = (h: Highlight) => run(() => send('highlight/open', { id: h.id }));

  // Saved note of a highlight's page (or the own note it was made in): same project first, then any other.
  const pageClips = useMemo(() => {
    const m = new Map<string, Clip[]>();
    for (const c of allClips) {
      const k = clipHighlightUrl(c);
      m.set(k, [...(m.get(k) ?? []), c]);
    }
    return m;
  }, [allClips]);
  const noteOf = (h: Highlight): Clip | undefined => {
    const list = pageClips.get(h.url) ?? [];
    return list.find((c) => c.projectId === h.projectId && c.kind === 'page') ?? list.find((c) => c.projectId === h.projectId)
      ?? list.find((c) => c.kind === 'page') ?? list[0];
  };
  const openNote = (h: Highlight, c: Clip) => {
    setQuery('');
    setFocusHl({ clip: c.id, id: h.id });
    showNote(c.id);
  };

  const openClip = (c: Clip) => { setQuery(''); showNote(c.id); };
  const openLink = (title: string) => {
    const c = resolveWikilink(title, allClips, nav.project);
    if (c) openClip(c);
    else ui.toast(lt('linkNotFound', { title }), true);
  };
  const searchTag = (tag: string) => { setQuery(`#${tag}`); go({ view: 'clips', clip: undefined }); };

  const moveCardTo = (c: Clip, status: string, ids: string[]) => run(async () => {
    const byId = new Map(clips.map((x) => [x.id, x]));
    // Optimistic: show the new column/order at once, then persist.
    setClipMap((m) => new Map(m).set(nav.project, ids.map((id, i) => ({ ...byId.get(id)!, order: i, ...(id === c.id ? { status } : {}) }))));
    try {
      if (c.status !== status) await send('clip/patch', { id: c.id, patch: { status } });
      await send('clip/reorder', { projectId: nav.project, ids });
    } finally {
      await load();
    }
  });
  // Not wrapped in run(): BoardView keeps the draft when this throws.
  const createCard = async (column: string, title: string, text: string) => {
    await send('clip/create', { projectId: nav.project, title, markdown: text, status: column });
    await load();
  };

  const columnRemoved = async (moved: Clip[], fallback: string) => {
    for (const c of moved) await send('clip/patch', { id: c.id, patch: { status: fallback } });
    await load();
  };

  const moveHighlight = (h: Highlight, projectId: string | null, name: string) => run(async () => {
    await send('highlight/move', { id: h.id, projectId });
    ui.toast(lt('moved', { name }));
    await load();
  });

  const deleteHighlight = (h: Highlight) => run(async () => {
    if (!(await ui.confirm(lt('deleteHighlight'), { message: lt('deleteHighlightMsg'), okLabel: ut('delete'), danger: true }))) return;
    await send('highlight/delete', { id: h.id });
    await load();
  });

  const deleteBook = (b: BookSummary) => run(async () => {
    if (!(await ui.confirm(lt('deleteBook'), { message: lt('deleteBookMsg', { title: b.title }), okLabel: ut('delete'), danger: true }))) return;
    await send('book/delete', { id: b.id });
    await load();
  });

  const newProject = () => run(async () => {
    const name = await ui.prompt(ut('newProject'), { placeholder: ut('projectName'), okLabel: ut('create') });
    if (!name) return;
    const created = await send('project/create', { name });
    setQuery('');
    go({ project: created.id, view: 'clips', clip: undefined });
    await load();
  });

  const renameProject = (pr: Project) => run(async () => {
    const name = await ui.prompt(lt('renameProject'), { value: pr.name, okLabel: ut('save') });
    if (!name || name === pr.name) return;
    await send('project/update', { ...pr, name });
    await load();
  });

  const deleteProject = (pr: Project) => run(async () => {
    const ok = await ui.confirm(lt('deleteProject', { name: pr.name }), {
      message: lt('deleteProjectMsg', { n: clipCounts.get(pr.id) ?? 0 }), okLabel: ut('delete'), danger: true,
    });
    if (!ok) return;
    await send('project/delete', { id: pr.id });
    if (nav.project === pr.id) go({ project: null, clip: undefined });
    await load();
  });

  const selectProject = (id: string | null) => {
    setQuery('');
    setEditingTitle(false);
    // Notes view: the open tab stays; other views start without a selection.
    const view = nav.view === 'books' || isDesk(nav.view) ? 'clips' : nav.view;
    go({ project: id, view, ...(view === 'clips' && activeOf(wsRef.current) ? {} : { clip: undefined }) });
  };
  const setView = (view: LibraryView) => {
    if (view === nav.view) return;
    go({ view, clip: view === 'clips' ? activeOf(wsRef.current) : undefined });
  };

  // ---- tabs and groups
  const activateTab = (group: number, id: string) => {
    setWs((w) => ({ ...w, focus: group, groups: w.groups.map((g, j) => (j === group ? { ...g, active: id } : g)) }));
    const c = clipById.get(id);
    go({ view: 'clips', clip: id, ...(c ? { project: c.projectId } : {}) });
  };
  const closeTabId = (id: string) => {
    const next = closeTab(wsRef.current, id);
    setWs(next);
    const a = activeOf(next);
    if (!a) closedAll.current = true;
    const c = a ? clipById.get(a) : undefined;
    go({ clip: a, ...(c ? { project: c.projectId } : {}) });
  };
  const closeOthers = (id: string) => {
    let w = wsRef.current;
    const g = w.groups.find((x) => x.tabs.includes(id));
    for (const t of g?.tabs ?? []) if (t !== id && !g!.pinned.includes(t)) w = closeTab(w, t);
    setWs(w);
    activateTab(w.groups.findIndex((x) => x.tabs.includes(id)), id);
  };
  const splitTab = (id: string) => { setWs((w) => openRight(w, id)); go({ view: 'clips', clip: id }); };
  const dropTab = (toGroup: number) => (id: string, fromGroup: number, index: number) => {
    setWs((w) => (fromGroup === toGroup ? reorderTab(w, id, index) : moveTab(w, id, toGroup, index)));
    go({ view: 'clips', clip: id });
  };
  const dropClip = (toGroup: number) => (id: string, index: number) => {
    closedAll.current = false;
    setWs((w) => {
      const opened = openTab({ ...w, focus: toGroup }, id, { newTab: true });
      return opened.focus === toGroup ? reorderTab(opened, id, index) : opened;
    });
    const c = clipById.get(id);
    go({ view: 'clips', clip: id, ...(c ? { project: c.projectId } : {}) });
  };
  const focusGroup = (i: number) => {
    if (wsRef.current.focus === i) return;
    const id = wsRef.current.groups[i]?.active;
    setWs((w) => ({ ...w, focus: i }));
    if (id) { const c = clipById.get(id); go({ clip: id, ...(c ? { project: c.projectId } : {}) }); }
  };

  // Dragging a note or a tab shows the "open to the right" drop zone.
  useEffect(() => {
    const carries = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].some((t) => t === DRAG_CLIP || t === DRAG_TAB);
    const start = (e: DragEvent) => { if (carries(e)) setDragging(true); };
    const stop = () => setDragging(false);
    document.addEventListener('dragstart', start);
    document.addEventListener('dragend', stop);
    document.addEventListener('drop', stop);
    return () => { document.removeEventListener('dragstart', start); document.removeEventListener('dragend', stop); document.removeEventListener('drop', stop); };
  }, []);

  // ---- layout
  const toggleNav = () => setLayout((l) => ({ ...l, navCollapsed: !l.navCollapsed }));
  const toggleList = () => setLayout((l) => ({ ...l, listCollapsed: !l.listCollapsed }));
  const focusMode = () => setLayout((l) => {
    const on = l.navCollapsed && l.listCollapsed;
    return { ...l, navCollapsed: !on, listCollapsed: !on };
  });
  const setAllFolders = (open: boolean) => setCollapsedMap((m) => ({ ...m, [ckey]: open ? [] : [...projectFolders] }));

  const commands: Command[] = [
    { id: 'new-note', label: lt('newNote'), icon: 'plus', hint: '⌘/Ctrl+N', run: () => void newNote() },
    { id: 'new-folder', label: lt('newFolder'), icon: 'folderPlus', run: () => void newFolder() },
    { id: 'toggle-nav', label: lt('toggleNav'), icon: 'sidebar', hint: '⌘/Ctrl+\\', run: toggleNav },
    { id: 'toggle-list', label: lt('toggleList'), icon: 'list', run: toggleList },
    { id: 'focus', label: lt('focusMode'), icon: 'focus', run: focusMode },
    { id: 'split', label: lt('splitRight'), icon: 'columns', run: () => { const a = activeOf(wsRef.current); if (a) splitTab(a); } },
    { id: 'expand', label: lt('expandAll'), icon: 'folderOpen', run: () => setAllFolders(true) },
    { id: 'collapse', label: lt('collapseAll'), icon: 'folder', run: () => setAllFolders(false) },
    ...DESK.map((v): Command => ({ id: v, label: dt(v), icon: ({ study: 'cap', plan: 'calendar', cards: 'layers', tags: 'tag' } as const)[v], run: () => setView(v) })),
    { id: 'graph', label: lt('graph'), icon: 'graph', run: () => setView('graph') },
    { id: 'board', label: lt('board'), icon: 'board', run: () => setView('board') },
    { id: 'highlights', label: lt('highlights'), icon: 'highlighter', run: () => setView('highlights') },
  ];

  // ---- global keys: Mod-N new note, Mod-O quick switcher, Mod-\ sidebar, "/" search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        void newNote();
      } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        setSwitcher(true);
      } else if (mod && e.code === 'Backslash') {
        e.preventDefault();
        if (e.shiftKey) toggleList(); else toggleNav();
      } else if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !isEditable(e.target)) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  // ---- render
  const selectedHl = nav.view === 'highlights' ? projectHighlights.find((h) => h.id === nav.clip) : undefined;
  const searching = query.trim() !== '';

  let listBody: ComponentChildren;
  if (!loaded) {
    listBody = loadError
      ? (
        <Empty icon="ban" title={lt('loadFailed')} text={loadError}>
          <button type="button" class="btn sm" onClick={() => void load()}>{lt('retry')}</button>
        </Empty>
      )
      : <Empty icon="note" title={lt('loading')} />;
  } else if (nav.view === 'clips') {
    listBody = !clips.length && !projectFolders.length
      ? <Empty icon="note" title={lt('emptyClips')} text={lt('emptyClipsText')} />
      // Only a search with no hits is "nothing found": a project with empty folders still shows its tree.
      : searching && !shownClips.length
        ? <Empty icon="search" title={lt('emptySearch')} text={lt('emptySearchText')} />
        : <ClipList clips={shownClips} projects={projects} folders={projectFolders} selected={nav.clip} canReorder={!searching}
          hideEmptyFolders={searching} onSelect={showNote} onMove={moveClip} onDelete={deleteClip} onReorder={reorder}
          onNewNote={(f) => void newNote(f)} onNewFolder={(f) => void newFolder(f)} onRenameFolder={renameFolder}
          onDeleteFolder={deleteFolder} onMoveFolder={moveFolderTo} onMoveToFolder={moveToFolder}
          collapsed={collapsed} onToggle={toggleFolder} />;
  } else if (nav.view === 'highlights') {
    listBody = !projectHighlights.length
      ? <Empty icon="highlighter" title={lt('emptyHighlights')} text={lt('emptyHighlightsText')} />
      : !shownHl.length
        ? <Empty icon="search" title={lt('emptySearch')} text={lt('emptySearchText')} />
        : <HighlightList items={shownHl} projects={projects} selected={nav.clip} onSelect={(id) => go({ clip: id })} onJump={jump}
          onDelete={deleteHighlight} onMove={moveHighlight} noteOf={noteOf} onOpenNote={openNote} />;
  } else {
    listBody = !books.length
      ? <Empty icon="book" title={lt('noBooks')} text={lt('noBooksText')} />
      : <BookList books={books} selected={nav.clip} onSelect={(id) => go({ clip: id })} onDelete={deleteBook}
        exportSlot={(b) => <ExportMenu subject={{ kind: 'book', id: b.id }} variant="icon" align="right" />} />;
  }


  /** Breadcrumb of a note: project › folder › subfolder; each part reveals itself in the list. */
  const crumbs = (c: Clip) => {
    const parts = (c.section ?? '').split('/').map((s) => s.trim()).filter(Boolean);
    return (
      <nav class="crumbs" aria-label={lt('folders')}>
        <button type="button" class="crumb" onClick={() => go({ project: c.projectId, view: 'clips' })}>
          <Icon name={c.projectId === null ? 'inbox' : 'folder'} size={12} />{projectName(c.projectId)}
        </button>
        {parts.map((name, i) => {
          const path = parts.slice(0, i + 1).join('/');
          return (
            <>
              <span class="crumb-sep" aria-hidden="true">›</span>
              <button type="button" class="crumb" onClick={() => { setQuery(''); go({ project: c.projectId, view: 'clips' }); revealFolder(c.projectId, path); }}>{name}</button>
            </>
          );
        })}
      </nav>
    );
  };

  const group = (i: number) => {
    const g = ws.groups[i]!;
    const c = g.active ? clipById.get(g.active) : undefined;
    return (
      <section class={`tab-group ${ws.groups.length > 1 && ws.focus === i ? 'focused' : ''}`} key={`g${i}`}
        style={ws.groups.length > 1 ? { flexBasis: `${(i === 0 ? layout.split : 1 - layout.split) * 100}%` } : undefined}
        onMouseDownCapture={() => focusGroup(i)} onFocusCapture={() => focusGroup(i)}>
        <TabBar group={g} index={i} focused={ws.groups.length > 1 && ws.focus === i} clipOf={(id) => clipById.get(id)}
          onActivate={(id) => activateTab(i, id)} onClose={closeTabId} onCloseOthers={closeOthers}
          onPin={(id) => setWs((w) => togglePin(w, id))} onSplit={splitTab} canSplit={ws.groups.length < 2 && g.tabs.length > 1}
          onDropTab={dropTab(i)} onDropClip={dropClip(i)} />
        {c ? (
          <>
            {c.section?.trim() && crumbs(c)}
            <ClipPane key={c.id} clip={c} projects={projects} fresh={c.id === freshId}
              knownTags={knownTags} highlights={highlightsForClip(c, highlights)} onOpenLink={openLink}
              folders={foldersOf(c.projectId)} onMoveToFolder={(f) => void moveToFolder(c, f)}
              focusHighlight={focusHl?.clip === c.id ? focusHl.id : undefined}
              onDelete={() => void deleteClip(c)} />
          </>
        ) : (
          <section class="pane">
            <Empty icon="note" title={lt('pickClip')} text={lt('pickClipText')} />
          </section>
        )}
      </section>
    );
  };

  let detail: ComponentChildren;
  if (nav.view === 'clips') {
    detail = (
      <div class="groups" ref={detailRef}>
        {group(0)}
        {ws.groups.length > 1 && (
          <Splitter value={layout.split} min={SPLIT_MIN} max={SPLIT_MAX} step={0.02} label={lt('splitRight')}
            perPixel={1 / Math.max(1, detailRef.current?.clientWidth ?? 800)}
            onChange={(v) => setLayout((l) => ({ ...l, split: v }))} onReset={() => setLayout((l) => ({ ...l, split: DEFAULT_LAYOUT.split }))} />
        )}
        {ws.groups.length > 1 && group(1)}
        {dragging && ws.groups.length < 2 && (
          <div class="split-drop" onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const tab = e.dataTransfer?.getData(DRAG_TAB);
              const clip = e.dataTransfer?.getData(DRAG_CLIP);
              if (tab) { const id = tab.slice(tab.indexOf(':') + 1); setWs((w) => moveTab(w, id, 1)); go({ clip: id }); }
              else if (clip) showNote(clip, { split: true });
            }}>
            <Icon name="columns" size={18} />{lt('dropToSplit')}
          </div>
        )}
      </div>
    );
  } else if (selectedHl) {
    detail = <HighlightPane key={selectedHl.id} h={selectedHl} projects={projects} note={noteOf(selectedHl)} onJump={jump} onDelete={deleteHighlight}
      onMove={moveHighlight} onOpenNote={openNote} />;
  } else if (nav.view === 'books' && nav.clip) {
    detail = <BookReader bookId={nav.clip} />;
  } else {
    detail = (
      <section class="pane">
        <Empty icon={nav.view === 'books' ? 'book' : 'highlighter'} title={nav.view === 'books' ? lt('pickBook') : lt('pickHighlight')} />
      </section>
    );
  }

  const wide = isWideView(nav.view);
  // Icon + label; the label hides in a narrow list (container query), the tooltip keeps it readable.
  const tab = (v: LibraryView, icon: IconName, label: string, count?: number) => (
    <button type="button" role="tab" aria-selected={nav.view === v} class={nav.view === v ? 'on' : ''} title={label} onClick={() => setView(v)}>
      <Icon name={icon} size={15} /><span class="view-label">{label}</span>{count ? <span class="view-count">{count}</span> : null}
    </button>
  );
  const navW = layout.navCollapsed ? 0 : layout.navWidth;
  const listW = layout.listCollapsed ? 0 : layout.listWidth;
  const columns = `auto ${navW}px 0 minmax(0, 1fr)`;
  const desk = isDesk(nav.view) ? nav.view : undefined;
  /** Pages of one project have the tabs; books and the pages about everything have only a name. */
  const inProject = !desk && nav.view !== 'books';
  const railBtn = (icon: IconName, title: string, onClick: () => void, active?: boolean, disabled?: boolean) => (
    <button type="button" class={`rail-btn ${active ? 'on' : ''}`} title={title} aria-label={title} aria-pressed={active} disabled={disabled} onClick={onClick}>
      <Icon name={icon} size={18} />
    </button>
  );

  return (
    <div class="lib" style={{ gridTemplateColumns: columns }}>
      {/* Always visible: panes can be hidden completely and come back from here. */}
      <nav class="rail" aria-label={lt('tabs')}>
        {railBtn('panelLeft', `${lt('toggleNav')} (⌘/Ctrl+\\)`, toggleNav, !layout.navCollapsed)}
        {railBtn('panelList', `${lt('toggleList')} (⌘/Ctrl+⇧+\\)`, toggleList, !wide && !layout.listCollapsed, wide)}
        <span class="rail-sep" />
        {railBtn('command', `${lt('quickOpen')} (⌘/Ctrl+O)`, () => setSwitcher(true))}
        {railBtn('plus', `${lt('newNote')} (⌘/Ctrl+N)`, () => void newNote())}
        <span class="grow" />
        {railBtn('focus', lt('focusMode'), focusMode, layout.navCollapsed && layout.listCollapsed)}
      </nav>
      <div class={`pane-slot ${layout.navCollapsed ? 'collapsed' : ''}`} aria-hidden={layout.navCollapsed}>
        <Nav desk={desk} onDesk={setView} projects={projects} counts={clipCounts} books={books} activeProject={nav.project} booksActive={nav.view === 'books'}
          activeBook={nav.view === 'books' ? nav.clip : undefined} query={query} onQuery={setQuery} searchRef={searchRef}
          onSelectProject={selectProject} onRename={renameProject} onDelete={deleteProject} onNewProject={newProject}
          onImported={(id) => { setQuery(''); go({ project: id, view: 'clips', clip: undefined }); void load(); }}
          onSelectBook={(id) => go({ view: 'books', clip: id })} onOpenBooks={() => setView('books')} />
      </div>
      {layout.navCollapsed ? <span /> : (
        <Splitter value={layout.navWidth} min={NAV_MIN} max={NAV_MAX} label={lt('toggleNav')} onCollapse={toggleNav}
          onChange={(v) => setLayout((l) => ({ ...l, navWidth: v }))} onReset={() => setLayout((l) => ({ ...l, navWidth: DEFAULT_LAYOUT.navWidth }))} />
      )}

      <section class="work">
        {/* The bar stays where it is whatever is shown below it: the name as wide as the list, then the tabs. */}
        <header class="topbar">
          <div class="topbar-name" style={{ width: `${layout.listWidth}px` }}>
            {!inProject
              ? <h1 class="list-title">{desk ? dt(desk) : lt('books')}</h1>
              : editingTitle && project
                ? <input class="list-title-input" defaultValue={project.name} autoFocus aria-label={lt('renameProject')}
                  onBlur={(e) => {
                    setEditingTitle(false);
                    const name = e.currentTarget.value.trim();
                    if (name && name !== project.name) void run(async () => { await send('project/update', { ...project, name }); await load(); });
                  }}
                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = project.name; e.currentTarget.blur(); } }} />
                : <h1 class="list-title truncate" title={project ? lt('renameProject') : undefined} onDblClick={() => { if (project) setEditingTitle(true); }}>{projectName(nav.project)}</h1>}
            {project && inProject && !editingTitle && (
              <IconButton icon="pencil" size="sm" title={lt('renameProject')} onClick={() => setEditingTitle(true)} />
            )}
          </div>
          {inProject && (
            <>
              <div class="view-tabs" role="tablist">
                {tab('clips', 'note', lt('notes'), clips.length)}
                {tab('highlights', 'highlighter', lt('highlights'), projectHighlights.length)}
                {tab('board', 'board', lt('board'))}
                {tab('graph', 'graph', lt('graph'))}
              </div>
              <span class="list-actions">
                <IconButton icon="folderPlus" title={lt('newFolder')} onClick={() => void newFolder()} />
                <ExportMenu lead={nav.view === 'board' ? { subject: { kind: 'board', projectId: nav.project }, title: lt('exportBoard') } : undefined} label={lt('exportProjectBtn')} subject={{ kind: 'project', projectId: nav.project }} extra={{ kind: 'highlights', projectId: nav.project }} extraFormats={['anki', 'anki-tsv']}
                  variant="icon" placement="down" align="right" />
                <button type="button" class="btn primary new-note-btn" onClick={() => void newNote()} title={`${lt('newNote')} (⌘/Ctrl+N)`}>
                  <Icon name="plus" size={14} /><span>{lt('newNote')}</span>
                </button>
              </span>
            </>
          )}
        </header>
        {wide ? (
          <div class="wide-view">
            {nav.view === 'graph' && (
              <GraphView projectClips={clips} allClips={allClips} projects={projects} onOpen={openClip} onTag={searchTag} />
            )}
            {nav.view === 'board' && (
              <BoardView projectId={nav.project} clips={clips} highlights={highlights} onOpen={openClip}
                onMove={moveCardTo} onColumnRemoved={columnRemoved} onCreate={createCard} onDelete={(c) => void deleteClip(c)} />
            )}
            {desk === 'study' && <StudyView />}
            {desk === 'plan' && <PlanView />}
            {desk === 'cards' && loaded && <CardsView clips={allClips} projects={projects} onOpen={openClip} onChanged={load} />}
            {desk === 'tags' && loaded && <TagsView clips={allClips} highlights={highlights} onOpen={openClip} onOpenHighlight={openNote} onChanged={load} />}
          </div>
        ) : (
          <div class="columns" style={{ gridTemplateColumns: `${listW}px 0 minmax(0, 1fr)` }}>
            <section class={`list-col pane-slot ${layout.listCollapsed ? 'collapsed' : ''}`} aria-hidden={layout.listCollapsed}>
              <div class="list-body">{listBody}</div>
            </section>
            {layout.listCollapsed ? <span /> : (
              <Splitter value={layout.listWidth} min={LIST_MIN} max={LIST_MAX} label={lt('toggleList')} onCollapse={toggleList}
                onChange={(v) => setLayout((l) => ({ ...l, listWidth: v }))} onReset={() => setLayout((l) => ({ ...l, listWidth: DEFAULT_LAYOUT.listWidth }))} />
            )}
            <main class="detail">{detail}</main>
          </div>
        )}
      </section>
      {switcher && (
        <QuickSwitcher clips={allClips} projects={projects} commands={commands} close={() => setSwitcher(false)}
          onOpen={(c, o) => { setQuery(''); showNote(c.id, o); }} />
      )}
    </div>
  );
}
