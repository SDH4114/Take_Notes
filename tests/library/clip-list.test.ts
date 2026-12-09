import { h, render } from 'preact';
import { useState } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Clip } from '@/src/core/types';

vi.mock('@/src/core/storage', () => ({ folders: { get: async () => [], set: async () => {} } }));
vi.mock('@/src/core/messages', () => ({ send: vi.fn(), onBroadcast: vi.fn(() => () => {}) }));

import { UiProvider } from '@/src/ui/components';
import { ClipList, type ClipListProps } from '@/src/library/Lists';

const clip = (id: string, order: number, section?: string): Clip => ({
  id, projectId: 'p1', kind: 'page', title: `Note ${id}`, html: '', markdown: '', tags: [], order, assetIds: [], section,
  source: { url: '', title: id, authors: [], accessed: '' }, createdAt: '2026-06-01T10:00:00.000Z', updatedAt: '2026-06-01T10:00:00.000Z',
});

/** ClipList's collapsed state is owned by the page; the harness plays that part. */
function Harness(p: Omit<ClipListProps, 'collapsed' | 'onToggle'>) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const onToggle = (path: string, open?: boolean) => setCollapsed((s) => {
    const n = new Set(s);
    const k = path.toLowerCase();
    if (open ?? n.has(k)) n.delete(k); else n.add(k);
    return n;
  });
  return h(ClipList, { ...p, collapsed, onToggle });
}

function mount(clips = [clip('r', 0), clip('a', 1, 'Chapter 1'), clip('b', 2, 'Chapter 1'), clip('c', 3, 'Chapter 2')],
  folders = ['Chapter 1', 'Chapter 2', 'Empty']) {
  const props = {
    clips, projects: [], folders, selected: undefined as string | undefined, canReorder: true,
    onSelect: vi.fn(), onMove: vi.fn(), onDelete: vi.fn(), onReorder: vi.fn(), onRenameFolder: vi.fn(), onDeleteFolder: vi.fn(),
    onNewNote: vi.fn(), onNewFolder: vi.fn(), onMoveFolder: vi.fn(), onMoveToFolder: vi.fn(),
  };
  const host = document.createElement('div');
  document.body.append(host);
  const draw = (over: { hideEmptyFolders?: boolean } = {}) =>
    act(() => render(h(UiProvider, null, h(Harness, { ...props, ...over })), host));
  return { host, props, draw };
}
const titles = (host: HTMLElement) => [...host.querySelectorAll('.clip-item .item-title')].map((e) => e.textContent);
const head = (host: HTMLElement, name: string) =>
  [...host.querySelectorAll<HTMLElement>('.folder-head')].find((x) => x.querySelector('.folder-name')?.textContent === name)!;

/** jsdom has no DataTransfer: a minimal one for drag events. */
const dragEvent = (type: string) => {
  const e = new Event(type, { bubbles: true, cancelable: true }) as DragEvent;
  const data = new Map<string, string>();
  Object.defineProperty(e, 'dataTransfer', { value: { setData: (k: string, v: string) => data.set(k, v), getData: (k: string) => data.get(k) ?? '', effectAllowed: '', types: [] } });
  return e;
};
const drag = async (from: HTMLElement, to: HTMLElement) => {
  await act(() => { from.dispatchEvent(dragEvent('dragstart')); });
  await act(() => { to.dispatchEvent(dragEvent('dragover')); });
  await act(() => { to.dispatchEvent(dragEvent('drop')); });
};

describe('ClipList folder tree', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('renders folders first (with counts, empty ones too), then the root notes', async () => {
    const { host, draw } = mount();
    await draw();
    const heads = [...host.querySelectorAll('.folder-head')];
    expect(heads.map((x) => x.querySelector('.folder-name')?.textContent)).toEqual(['Chapter 1', 'Chapter 2', 'Empty']);
    expect(heads.map((x) => x.querySelector('.nav-count')?.textContent)).toEqual(['2', '1', '0']);
    expect(titles(host)).toEqual(['Note a', 'Note b', 'Note c', 'Note r']);
    expect(host.querySelector('.folder-empty')).not.toBeNull();
  });

  it('nests subfolders; a folder count includes its subfolders', async () => {
    const { host, draw } = mount([clip('x', 0, 'A/B'), clip('y', 1, 'A')], ['A', 'A/B']);
    await draw();
    const b = head(host, 'B');
    expect(b.closest('.folder-body')?.previousElementSibling).toBe(head(host, 'A'));
    expect(head(host, 'A').querySelector('.nav-count')?.textContent).toBe('2');
    expect(titles(host)).toEqual(['Note x', 'Note y']);
    // collapsing the parent hides the subfolder and its notes
    await act(() => head(host, 'A').click());
    expect(titles(host)).toEqual([]);
    expect(host.querySelector('.folder-name')?.textContent).toBe('A');
  });

  it('hides folders without matches when asked (search), also inside a parent', async () => {
    const { host, draw } = mount([clip('x', 0, 'A/B')], ['A', 'A/B', 'A/C', 'Empty']);
    await draw({ hideEmptyFolders: true });
    expect([...host.querySelectorAll('.folder-name')].map((x) => x.textContent)).toEqual(['A', 'B']);
  });

  it('collapsing a folder hides its notes; arrow keys open/close a focused folder', async () => {
    const { host, draw } = mount();
    await draw();
    const ch1 = head(host, 'Chapter 1');
    expect(ch1.getAttribute('aria-expanded')).toBe('true');
    await act(() => ch1.click());
    expect(ch1.getAttribute('aria-expanded')).toBe('false');
    expect(titles(host)).toEqual(['Note c', 'Note r']);
    await act(() => { ch1.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); });
    expect(titles(host)).toEqual(['Note a', 'Note b', 'Note c', 'Note r']);
  });

  it('folder buttons: new note here, new subfolder, rename, delete; none toggles the folder', async () => {
    const { host, props, draw } = mount();
    await draw();
    const ch2 = head(host, 'Chapter 2');
    const [note, sub, rename, del] = [...ch2.querySelectorAll('.folder-actions button')] as HTMLElement[];
    await act(() => note!.click());
    await act(() => sub!.click());
    await act(() => rename!.click());
    await act(() => del!.click());
    expect(props.onNewNote).toHaveBeenCalledWith('Chapter 2');
    expect(props.onNewFolder).toHaveBeenCalledWith('Chapter 2');
    expect(props.onRenameFolder).toHaveBeenCalledWith('Chapter 2');
    expect(props.onDeleteFolder).toHaveBeenCalledWith('Chapter 2');
    expect(ch2.getAttribute('aria-expanded')).toBe('true');
  });

  it('click selects, Ctrl/Cmd-click and middle click open in a new tab; trash only deletes', async () => {
    const { host, props, draw } = mount();
    await draw();
    const a = host.querySelectorAll<HTMLElement>('.clip-item')[0]!;
    await act(() => a.click());
    expect(props.onSelect).toHaveBeenLastCalledWith('a', undefined);
    await act(() => { a.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true })); });
    expect(props.onSelect).toHaveBeenLastCalledWith('a', { newTab: true });
    await act(() => { a.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 1 })); });
    expect(props.onSelect).toHaveBeenLastCalledWith('a', { newTab: true });
    const buttons = a.querySelectorAll('.item-actions button');
    await act(() => (buttons[buttons.length - 1] as HTMLElement).click());
    expect((props.onDelete.mock.calls[0] as unknown as [Clip])[0].id).toBe('a');
    expect(props.onSelect).toHaveBeenCalledTimes(3);
  });

  it('dragging a note onto a folder moves it there', async () => {
    const { host, props, draw } = mount();
    await draw();
    const r = [...host.querySelectorAll<HTMLElement>('.clip-item')].find((x) => x.textContent?.includes('Note r'))!;
    await drag(r, head(host, 'Chapter 2'));
    expect(props.onMoveToFolder).toHaveBeenCalledTimes(1);
    expect((props.onMoveToFolder.mock.calls[0] as unknown as [Clip, string])[1]).toBe('Chapter 2');
  });

  it('dragging a folder onto another folder nests it; never into its own subfolder', async () => {
    const { host, props, draw } = mount([clip('x', 0, 'A/B')], ['A', 'A/B', 'C']);
    await draw();
    await drag(head(host, 'C'), head(host, 'A'));
    expect(props.onMoveFolder).toHaveBeenCalledWith('C', 'A');
    await drag(head(host, 'A'), head(host, 'B'));
    expect(props.onMoveFolder).toHaveBeenCalledTimes(1);
  });

  it('right-click on a folder opens its menu; choosing an item runs it', async () => {
    const { host, props, draw } = mount();
    await draw();
    await act(() => { head(host, 'Chapter 1').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })); });
    const items = [...document.querySelectorAll<HTMLElement>('.menu.context .menu-item')];
    expect(items.length).toBeGreaterThanOrEqual(4);
    await act(() => items[1]!.click()); // new subfolder
    expect(props.onNewFolder).toHaveBeenCalledWith('Chapter 1');
    expect(document.querySelector('.menu.context')).toBeNull();
  });
});
