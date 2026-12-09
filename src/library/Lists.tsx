// Middle column lists: clips (folder tree, drag to reorder/move), highlights, books.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Book, Clip, Highlight, Project } from '@/src/core/types';
import { domainOf, IconButton, Menu, useUi } from '@/src/ui/components';
import { Icon } from '@/src/ui/icons';
import { ut } from '@/src/ui/strings';
import { clipIcon, moveId, relativeDate, snippet } from './logic';
import { lt } from './strings';
import { folderPath, folderTree, isWithin, parentPath, samePath, subtreeClips, type FolderNode } from './folders';
import { colorHex } from '@/src/core/colors';
import { isPageHighlightUrl } from '@/src/core/util';

/** Focusable list: Up/Down move the selection, Delete asks to delete it. */
export function ListBox(p: {
  ids: string[]; selected: string | undefined; onSelect: (id: string) => void; onDelete?: (id: string) => void;
  children: ComponentChildren;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!p.selected) return;
    ref.current?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
  }, [p.selected]);
  const onKeyDown = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input, textarea, select')) return;
    const i = p.selected ? p.ids.indexOf(p.selected) : -1;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = e.key === 'ArrowDown' ? Math.min(p.ids.length - 1, i + 1) : Math.max(0, i - 1);
      const id = p.ids[next];
      if (id) p.onSelect(id);
    } else if (e.key === 'Delete' && p.selected && p.onDelete) {
      e.preventDefault();
      p.onDelete(p.selected);
    }
  };
  return <div class="listbox" tabIndex={0} ref={ref} onKeyDown={onKeyDown}>{p.children}</div>;
}

// ---------- clips (folder tree)

/** dataTransfer type of a dragged note: tab bars and the split zone accept it too. */
export const DRAG_CLIP = 'application/x-takenotes-clip';

export interface ClipListProps {
  clips: Clip[]; projects: Project[]; folders: string[]; selected: string | undefined; canReorder: boolean;
  /** `newTab`: Ctrl/Cmd/middle click; `split`: open to the right. */
  onSelect: (id: string, opts?: { newTab?: boolean; split?: boolean }) => void;
  onMove: (c: Clip, projectId: string | null, name: string) => void;
  onDelete: (c: Clip) => void;
  /** New project order; `section` set when the dragged note lands in another folder ('' = root). */
  onReorder: (ids: string[], moved?: { id: string; section: string | undefined }) => void;
  onNewNote: (folder: string | null) => void;
  onNewFolder: (parent: string | null) => void;
  onRenameFolder: (path: string) => void; onDeleteFolder: (path: string) => void;
  onMoveFolder: (path: string, toParent: string | null) => void;
  onMoveToFolder: (c: Clip, folder: string | null) => void;
  /** Collapsed folders (lower-cased paths) and the toggle. */
  collapsed: ReadonlySet<string>; onToggle: (path: string, open?: boolean) => void;
  /** Searching: hide folders without matches and show every folder open. */
  hideEmptyFolders?: boolean;
}

type Drop = { id: string; where: 'before' | 'after' } | { folder: string | null } | null;

export function ClipList(p: ClipListProps) {
  const ui = useUi();
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragFolder, setDragFolder] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop>(null);
  const tree = folderTree(p.clips, p.folders);
  const isOpen = (path: string) => p.hideEmptyFolders || !p.collapsed.has(path.toLowerCase());
  const visibleFolder = (n: FolderNode) => !p.hideEmptyFolders || subtreeClips(n).length > 0;

  // Keyboard order = render order: folders first, then the notes of that level.
  const order: string[] = [];
  const walk = (n: { children: FolderNode[]; clips: Clip[] }, open: boolean) => {
    if (!open) return;
    for (const f of n.children) if (visibleFolder(f)) walk(f, isOpen(f.path));
    order.push(...n.clips.map((c) => c.id));
  };
  walk(tree, true);
  const allIds = [...p.clips].sort((a, b) => a.order - b.order).map((c) => c.id);

  const end = () => { setDragId(null); setDragFolder(null); setDrop(null); };
  const dropInto = (folder: string | null) => {
    const [id, f] = [dragId, dragFolder];
    end();
    if (f) {
      const intoItself = folder !== null && isWithin(folder, f);
      if (!intoItself && !samePath(parentPath(f), folder)) p.onMoveFolder(f, folder);
      return;
    }
    const card = id && p.clips.find((c) => c.id === id);
    if (!card || samePath(card.section, folder)) return;
    p.onMoveToFolder(card, folder);
  };
  const folderTargetProps = (folder: string | null) => ({
    onDragOver: (e: DragEvent) => {
      if (!dragId && !dragFolder) return;
      if (dragFolder && folder !== null && isWithin(folder, dragFolder)) return; // not into itself
      e.preventDefault();
      e.stopPropagation();
      if (!drop || !('folder' in drop) || drop.folder !== folder) setDrop({ folder });
    },
    onDrop: (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); dropInto(folder); },
  });

  const noteMenu = (e: MouseEvent, c: Clip) => ui.contextMenu(e, [
    { label: lt('openNewTab'), icon: 'plus', onSelect: () => p.onSelect(c.id, { newTab: true }) },
    { label: lt('openRight'), icon: 'columns', onSelect: () => p.onSelect(c.id, { split: true }) },
    ...(folderPath(c.section) ? [{ label: lt('noFolder'), icon: 'note' as const, section: lt('moveToFolder'), separatorBefore: true, onSelect: () => p.onMoveToFolder(c, null) }] : []),
    ...p.folders.filter((f) => !samePath(f, c.section)).map((f, i) => ({
      label: f.split('/').join(' / '), icon: 'folder' as const, onSelect: () => p.onMoveToFolder(c, f),
      ...(i === 0 && !folderPath(c.section) ? { section: lt('moveToFolder'), separatorBefore: true } : {}),
    })),
    { label: ut('delete'), icon: 'trash', danger: true, separatorBefore: true, onSelect: () => p.onDelete(c) },
  ]);

  const item = (c: Clip) => {
    const cls = ['item', 'clip-item', c.id === p.selected && 'selected', c.id === dragId && 'dragging',
      drop && 'id' in drop && drop.id === c.id && `drop-${drop.where}`].filter(Boolean).join(' ');
    return (
      <div key={c.id} class={cls} draggable
        onClick={(e) => p.onSelect(c.id, e.ctrlKey || e.metaKey ? { newTab: true } : undefined)}
        onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); p.onSelect(c.id, { newTab: true }); } }}
        onContextMenu={(e) => noteMenu(e, c)}
        onDragStart={(e) => {
          setDragId(c.id);
          if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'copyMove'; e.dataTransfer.setData('text/plain', c.id); e.dataTransfer.setData(DRAG_CLIP, c.id); }
        }}
        onDragOver={(e) => {
          if (!dragId || dragId === c.id || !p.canReorder) return;
          e.preventDefault();
          e.stopPropagation();
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          const where = e.clientY < r.top + r.height / 2 ? 'before' : 'after';
          if (!drop || !('id' in drop) || drop.id !== c.id || drop.where !== where) setDrop({ id: c.id, where });
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (dragId && drop && 'id' in drop) {
            const next = moveId(allIds, dragId, drop.id, drop.where);
            const dragged = p.clips.find((x) => x.id === dragId);
            const moved = dragged && !samePath(dragged.section, c.section) ? { id: dragId, section: folderPath(c.section) || undefined } : undefined;
            if (next.join() !== allIds.join() || moved) p.onReorder(next, moved);
          }
          end();
        }}
        onDragEnd={end}>
        <span class="item-icon"><Icon name={clipIcon(c)} size={16} /></span>
        <div class="item-main">
          <div class="item-title">{c.title.trim() || lt('untitled')}</div>
          <div class="item-meta truncate">
            {c.source.url && <>{domainOf(c.source.url)} <span aria-hidden="true">·</span> </>}{relativeDate(c.updatedAt)}
          </div>
          {c.note && <div class="item-note">{snippet(c.note, 90)}</div>}
        </div>
        <div class="item-actions" onClick={(e) => e.stopPropagation()}>
          {c.source.url && (
            <a class="icon-btn sm" href={c.source.url} target="_blank" rel="noopener noreferrer" title={lt('openSource')}
              aria-label={lt('openSource')}><Icon name="external" size={14} /></a>
          )}
          <MoveMenu current={c.projectId} projects={p.projects} onMove={(id, name) => p.onMove(c, id, name)} />
          <IconButton icon="trash" size="sm" danger title={ut('delete')} onClick={() => p.onDelete(c)} />
        </div>
      </div>
    );
  };

  const folderMenu = (e: MouseEvent, f: FolderNode) => ui.contextMenu(e, [
    { label: lt('newNoteHere'), icon: 'plus', onSelect: () => p.onNewNote(f.path) },
    { label: lt('newSubfolder'), icon: 'folderPlus', onSelect: () => p.onNewFolder(f.path) },
    { label: lt('renameFolder'), icon: 'pencil', separatorBefore: true, onSelect: () => p.onRenameFolder(f.path) },
    ...(parentPath(f.path) ? [{ label: lt('moveToRoot'), icon: 'folder' as const, onSelect: () => p.onMoveFolder(f.path, null) }] : []),
    { label: ut('delete'), icon: 'trash', danger: true, separatorBefore: true, onSelect: () => p.onDeleteFolder(f.path) },
  ]);

  const folder = (f: FolderNode): ComponentChildren => {
    if (!visibleFolder(f)) return null;
    const open = isOpen(f.path);
    const dropHere = drop && 'folder' in drop && drop.folder !== null && samePath(drop.folder, f.path);
    const count = subtreeClips(f).length;
    return (
      <div key={`f:${f.path.toLowerCase()}`} class={`folder ${dragFolder && samePath(dragFolder, f.path) ? 'dragging' : ''}`}>
        <div class={`folder-head ${dropHere ? 'drop-into' : ''}`} role="treeitem" tabIndex={0} aria-expanded={open}
          draggable={!p.hideEmptyFolders} title={f.path.split('/').join(' / ')}
          onClick={() => p.onToggle(f.path)}
          onContextMenu={(e) => folderMenu(e, f)}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return;
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); p.onToggle(f.path); }
            else if (e.key === 'ArrowRight' && !open) { e.preventDefault(); p.onToggle(f.path, true); }
            else if (e.key === 'ArrowLeft' && open) { e.preventDefault(); p.onToggle(f.path, false); }
            else if (e.key === 'F2') { e.preventDefault(); p.onRenameFolder(f.path); }
          }}
          onDragStart={(e) => {
            e.stopPropagation();
            setDragFolder(f.path);
            if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', f.path); }
          }}
          onDragEnd={end}
          {...folderTargetProps(f.path)}>
          <Icon name={open ? 'chevronDown' : 'chevronRight'} size={13} />
          <Icon name={open ? 'folderOpen' : 'folder'} size={14} />
          <span class="folder-name truncate">{f.name}</span>
          <span class="nav-count">{count}</span>
          <span class="folder-actions" onClick={(e) => e.stopPropagation()}>
            <IconButton icon="plus" size="sm" title={lt('newNoteHere')} onClick={() => p.onNewNote(f.path)} />
            <IconButton icon="folderPlus" size="sm" title={lt('newSubfolder')} onClick={() => p.onNewFolder(f.path)} />
            <IconButton icon="pencil" size="sm" title={lt('renameFolder')} onClick={() => p.onRenameFolder(f.path)} />
            <IconButton icon="trash" size="sm" danger title={ut('delete')} onClick={() => p.onDeleteFolder(f.path)} />
          </span>
        </div>
        {open && (
          <div class="folder-body" role="group">
            {f.children.map(folder)}
            {f.clips.map(item)}
            {!f.clips.length && !f.children.length && (
              <div class="folder-empty muted small">{lt('emptyFolder')}</div>
            )}
          </div>
        )}
      </div>
    );
  };

  const rootDrop = drop && 'folder' in drop && drop.folder === null;
  return (
    <ListBox ids={order} selected={p.selected} onSelect={(id) => p.onSelect(id)}
      onDelete={(id) => { const c = p.clips.find((x) => x.id === id); if (c) p.onDelete(c); }}>
      <div class={`folder-root ${rootDrop ? 'drop-into' : ''}`} role="tree" {...folderTargetProps(null)}
        onContextMenu={(e) => ui.contextMenu(e, [
          { label: lt('newNote'), icon: 'plus', onSelect: () => p.onNewNote(null) },
          { label: lt('newFolder'), icon: 'folderPlus', onSelect: () => p.onNewFolder(null) },
        ])}>
        {tree.children.map(folder)}
        {tree.clips.map(item)}
        {(dragId || dragFolder) && <div class="drop-root muted small">{lt('dropToRoot')}</div>}
      </div>
    </ListBox>
  );
}

// ---------- highlights

/** Projects a highlight/clip can move to (everything except where it is now). */
export function moveTargets(current: string | null, projects: Project[]): { id: string | null; name: string }[] {
  return [
    ...(current === null ? [] : [{ id: null as string | null, name: ut('inbox') }]),
    ...projects.filter((x) => x.id !== current).map((x) => ({ id: x.id as string | null, name: x.name })),
  ];
}

export function MoveMenu(p: { current: string | null; projects: Project[]; onMove: (projectId: string | null, name: string) => void }) {
  const others = moveTargets(p.current, p.projects);
  return (
    <Menu placement="down" align="right"
      items={others.map((o) => ({ label: o.name, icon: o.id === null ? 'inbox' : 'folder', onSelect: () => p.onMove(o.id, o.name) }))}
      trigger={(toggle) => <IconButton icon="folder" size="sm" title={lt('moveTo')} onClick={toggle} disabled={!others.length} />} />
  );
}

export function HighlightList(p: {
  items: Highlight[]; projects: Project[]; selected: string | undefined; onSelect: (id: string) => void;
  onJump: (h: Highlight) => void; onDelete: (h: Highlight) => void;
  onMove: (h: Highlight, projectId: string | null, name: string) => void;
  /** The saved note of the highlight's page, if any. */
  noteOf: (h: Highlight) => Clip | undefined; onOpenNote: (h: Highlight, c: Clip) => void;
}) {
  return (
    <ListBox ids={p.items.map((h) => h.id)} selected={p.selected} onSelect={p.onSelect}
      onDelete={(id) => { const h = p.items.find((x) => x.id === id); if (h) p.onDelete(h); }}>
      {p.items.map((h) => (
        <div key={h.id} class={`item hl-item ${h.id === p.selected ? 'selected' : ''}`} onClick={() => p.onSelect(h.id)}>
          <span class="hl-bar" style={{ background: colorHex(h.color) }} />
          <div class="item-main">
            <div class="item-text">{h.text}</div>
            {h.note && <div class="item-note italic">{h.note}</div>}
            <div class="item-meta truncate">{isPageHighlightUrl(h.url) ? domainOf(h.url) : h.source.title} <span aria-hidden="true">·</span> {relativeDate(h.createdAt)}</div>
            <div class="row hl-links">
              {(() => {
                const note = p.noteOf(h);
                return note && (
                  <button type="button" class="btn sm ghost jump" onClick={(e) => { e.stopPropagation(); p.onOpenNote(h, note); }}>
                    <Icon name="note" size={13} />{lt('openNote')}
                  </button>
                );
              })()}
              {isPageHighlightUrl(h.url) && (
                <button type="button" class="btn sm ghost jump" onClick={(e) => { e.stopPropagation(); p.onJump(h); }}>
                  <Icon name="external" size={13} />{lt('goToSpot')}
                </button>
              )}
            </div>
          </div>
          <div class="item-actions" onClick={(e) => e.stopPropagation()}>
            <MoveMenu current={h.projectId} projects={p.projects} onMove={(id, name) => p.onMove(h, id, name)} />
            <IconButton icon="trash" size="sm" danger title={ut('delete')} onClick={() => p.onDelete(h)} />
          </div>
        </div>
      ))}
    </ListBox>
  );
}

// ---------- books

export type BookSummary = Omit<Book, 'chapters'> & { chapterCount: number };

export function BookList(p: {
  books: BookSummary[]; selected: string | undefined; onSelect: (id: string) => void;
  onDelete: (b: BookSummary) => void; exportSlot: (b: BookSummary) => ComponentChildren;
}) {
  return (
    <ListBox ids={p.books.map((b) => b.id)} selected={p.selected} onSelect={p.onSelect}
      onDelete={(id) => { const b = p.books.find((x) => x.id === id); if (b) p.onDelete(b); }}>
      {p.books.map((b) => (
        <div key={b.id} class={`item ${b.id === p.selected ? 'selected' : ''}`} onClick={() => p.onSelect(b.id)}>
          <span class="item-icon"><Icon name="book" size={16} /></span>
          <div class="item-main">
            <div class="item-title">{b.title}</div>
            <div class="item-meta truncate">
              {domainOf(b.rootUrl)} <span aria-hidden="true">·</span> {lt('bookChapters', { n: b.chapterCount })} <span aria-hidden="true">·</span> {relativeDate(b.createdAt)}
            </div>
          </div>
          <div class="item-actions">
            {p.exportSlot(b)}
            <IconButton icon="trash" size="sm" danger title={ut('delete')} onClick={() => p.onDelete(b)} />
          </div>
        </div>
      ))}
    </ListBox>
  );
}
