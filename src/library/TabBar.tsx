// Tabs of one editor group: click to activate, middle click / × to close, drag to reorder or to the other group,
// right click for pin / close others / split. Notes dragged from the list can be dropped here too.
import { useState } from 'preact/hooks';
import type { Clip } from '@/src/core/types';
import { IconButton, useUi } from '@/src/ui/components';
import { Icon } from '@/src/ui/icons';
import { clipIcon } from './logic';
import { DRAG_CLIP } from './Lists';
import { lt } from './strings';
import type { TabGroup } from './workspace';

/** dataTransfer type of a dragged tab: "<group>:<clipId>". */
export const DRAG_TAB = 'application/x-takenotes-tab';

const dragged = (e: DragEvent): { tab?: { group: number; id: string }; clip?: string } => {
  const dt = e.dataTransfer;
  if (!dt) return {};
  const tab = dt.getData(DRAG_TAB);
  if (tab) { const i = tab.indexOf(':'); return { tab: { group: Number(tab.slice(0, i)), id: tab.slice(i + 1) } }; }
  const clip = dt.getData(DRAG_CLIP);
  return clip ? { clip } : {};
};
const carries = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].some((t) => t === DRAG_TAB || t === DRAG_CLIP);

export function TabBar(p: {
  group: TabGroup; index: number; focused: boolean; clipOf: (id: string) => Clip | undefined;
  onActivate: (id: string) => void; onClose: (id: string) => void; onCloseOthers: (id: string) => void;
  onPin: (id: string) => void; onSplit: (id: string) => void; canSplit: boolean;
  /** A tab (from any group) or a note from the list dropped at `index`. */
  onDropTab: (id: string, fromGroup: number, index: number) => void; onDropClip: (id: string, index: number) => void;
  /** Buttons on the right (layout toggles). */
  tools?: preact.ComponentChildren;
}) {
  const ui = useUi();
  const [over, setOver] = useState<number | null>(null);
  const tabs = p.group.tabs;

  const drop = (e: DragEvent, index: number) => {
    e.preventDefault();
    e.stopPropagation();
    setOver(null);
    const d = dragged(e);
    if (d.tab) p.onDropTab(d.tab.id, d.tab.group, index);
    else if (d.clip) p.onDropClip(d.clip, index);
  };

  return (
    <div class={`tabbar ${p.focused ? 'focused' : ''}`} role="tablist" aria-label={lt('tabs')}
      onDragOver={(e) => { if (carries(e)) { e.preventDefault(); setOver(tabs.length); } }}
      onDragLeave={(e) => { if (e.target === e.currentTarget) setOver(null); }}
      onDrop={(e) => drop(e, tabs.length)}>
      <div class="tabs-scroll">
        {tabs.map((id, i) => {
          const c = p.clipOf(id);
          const active = id === p.group.active;
          const pinned = p.group.pinned.includes(id);
          const title = c?.title.trim() || lt('untitled');
          return (
            <div key={id} role="tab" aria-selected={active} tabIndex={active ? 0 : -1} title={title}
              class={['tab', active && 'active', pinned && 'pinned', over === i && 'drop-before'].filter(Boolean).join(' ')}
              draggable
              onClick={() => p.onActivate(id)}
              onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); p.onClose(id); } }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                  e.preventDefault();
                  const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
                  if (next) p.onActivate(next);
                } else if (e.key === 'Delete') { e.preventDefault(); p.onClose(id); }
              }}
              onContextMenu={(e) => ui.contextMenu(e, [
                { label: pinned ? lt('unpinTab') : lt('pinTab'), icon: 'pin', onSelect: () => p.onPin(id) },
                ...(p.canSplit ? [{ label: lt('openRight'), icon: 'columns' as const, onSelect: () => p.onSplit(id) }] : []),
                { label: lt('closeOthers'), icon: 'x', separatorBefore: true, onSelect: () => p.onCloseOthers(id) },
                { label: lt('closeTab'), icon: 'x', onSelect: () => p.onClose(id) },
              ])}
              onDragStart={(e) => { if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData(DRAG_TAB, `${p.index}:${id}`); e.dataTransfer.setData('text/plain', title); } }}
              onDragOver={(e) => { if (carries(e)) { e.preventDefault(); e.stopPropagation(); setOver(i); } }}
              onDrop={(e) => drop(e, i)}>
              {pinned ? <Icon name="pin" size={13} /> : c && <Icon name={clipIcon(c)} size={13} />}
              <span class="tab-title truncate">{title}</span>
              {!pinned && (
                <button type="button" class="tab-close" tabIndex={-1} title={lt('closeTab')} aria-label={lt('closeTab')}
                  onClick={(e) => { e.stopPropagation(); p.onClose(id); }}><Icon name="x" size={12} /></button>
              )}
            </div>
          );
        })}
        <div class={`tab-end ${over === tabs.length ? 'drop-before' : ''}`} />
      </div>
      <div class="tab-tools">
        {p.canSplit && p.group.active && (
          <IconButton icon="columns" size="sm" title={lt('splitRight')} onClick={() => p.onSplit(p.group.active!)} />
        )}
        {p.tools}
      </div>
    </div>
  );
}
