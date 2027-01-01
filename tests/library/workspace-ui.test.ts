import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Clip, Project } from '@/src/core/types';

const now = '2026-06-01T10:00:00.000Z';
const project: Project = { id: 'p1', name: 'Coursework', citationStyle: 'gost', createdAt: now, updatedAt: now };
const mkClip = (id: string, title: string, order: number, section?: string): Clip => ({
  id, projectId: 'p1', kind: 'page', title, html: '', markdown: `body of ${title}`, section,
  source: { url: `https://site.test/${id}`, title, authors: [], accessed: now }, tags: [], order, assetIds: [],
  createdAt: now, updatedAt: now,
});
let data: Clip[] = [];
let storedFolders: string[] = [];
let failLoad = false;

const sent: [string, unknown][] = [];
vi.mock('@/src/core/messages', () => ({
  send: vi.fn(async (type: string, payload: { projectId?: string | null; id?: string; patch?: { section?: string | null } }) => {
    sent.push([type, payload]);
    switch (type) {
      case 'project/list': if (failLoad) throw new Error('db down'); return [project];
      case 'highlight/listAll': return [];
      case 'clip/list': return payload.projectId === 'p1' ? data : [];
      case 'clip/patch': {
        data = data.map((c) => (c.id === payload.id ? { ...c, section: payload.patch?.section ?? undefined } : c));
        return data.find((c) => c.id === payload.id);
      }
      case 'clip/delete': data = data.filter((c) => c.id !== payload.id); return undefined;
      default: return undefined;
    }
  }),
  onBroadcast: vi.fn(() => () => {}),
}));
vi.mock('@/src/core/storage', () => ({
  books: { list: async () => [], get: async () => undefined },
  clips: { get: async () => undefined },
  folders: { get: async (k: string | null) => (k === 'p1' ? storedFolders : []), set: async (_k: string | null, v: string[]) => { storedFolders = v; } },
  highlights: { get: async () => undefined },
  boards: { get: async () => null, set: async () => {} },
}));
// CodeMirror is not drivable in jsdom: a textarea with the same props contract.
vi.mock('@/src/ui/editor', () => ({
  MarkdownEditor: (p: { value: string }) => h('textarea', { class: 'fake-editor', value: p.value }),
}));

import { UiProvider } from '@/src/ui/components';
import { App } from '@/src/library/App';

const flush = () => new Promise<void>((r) => setTimeout(r, 200));
const tabs = (host: HTMLElement, group = 0) =>
  [...host.querySelectorAll('.tab-group')[group]?.querySelectorAll('.tab .tab-title') ?? []].map((e) => e.textContent);
const item = (host: HTMLElement, title: string) =>
  [...host.querySelectorAll<HTMLElement>('.clip-item')].find((x) => x.querySelector('.item-title')?.textContent === title)!;
const titleInputs = (host: HTMLElement) => [...host.querySelectorAll<HTMLInputElement>('.title-input')].map((i) => i.value);

async function mount() {
  history.replaceState(null, '', '/library.html?project=p1');
  const host = document.createElement('div');
  document.body.append(host);
  await act(() => render(h(UiProvider, null, h(App, null)), host));
  await flush();
  return host;
}

describe('Library workspace: tabs, split, panes, folders', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    localStorage.clear();
    sent.length = 0;
    document.body.innerHTML = '';
    failLoad = false;
    storedFolders = [];
    data = [mkClip('a', 'Alpha', 0), mkClip('b', 'Beta', 1), mkClip('c', 'Gamma', 2)];
  });

  it('a click replaces the open tab; Ctrl/Cmd-click opens another tab; closing a tab shows its neighbour', async () => {
    const host = await mount();
    expect(tabs(host)).toEqual(['Alpha']);
    await act(() => item(host, 'Beta').click());
    await flush();
    expect(tabs(host)).toEqual(['Beta']);
    await act(() => { item(host, 'Gamma').dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true })); });
    await flush();
    expect(tabs(host)).toEqual(['Beta', 'Gamma']);
    expect(titleInputs(host)).toEqual(['Gamma']);
    await act(() => (host.querySelector('.tab.active .tab-close') as HTMLElement).click());
    await flush();
    expect(tabs(host)).toEqual(['Beta']);
    expect(titleInputs(host)).toEqual(['Beta']);
    expect(location.search).toContain('clip=b');
    // the layout survives a reload
    expect(JSON.parse(localStorage.getItem('tn.workspace')!).groups[0].tabs).toEqual(['b']);
    await act(() => render(null, host));
  });

  it('"open to the right" shows two editors side by side; closing the right one removes the split', async () => {
    const host = await mount();
    await act(() => { item(host, 'Beta').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
    const right = [...document.querySelectorAll<HTMLElement>('.menu.context .menu-item')][1]!;
    await act(() => right.click());
    await flush();
    expect(host.querySelectorAll('.tab-group')).toHaveLength(2);
    expect(tabs(host, 0)).toEqual(['Alpha']);
    expect(tabs(host, 1)).toEqual(['Beta']);
    expect(titleInputs(host)).toEqual(['Alpha', 'Beta']);
    expect(host.querySelector('.groups > .splitter')).not.toBeNull();
    const rightGroup = host.querySelectorAll('.tab-group')[1]!;
    await act(() => (rightGroup.querySelector('.tab-close') as HTMLElement).click());
    await flush();
    expect(host.querySelectorAll('.tab-group')).toHaveLength(1);
    await act(() => render(null, host));
  });

  it('sidebar and list collapse (button and Mod+\\), and the choice is remembered', async () => {
    const host = await mount();
    const slot = () => host.querySelector('.pane-slot') as HTMLElement;
    expect(slot().classList.contains('collapsed')).toBe(false);
    await act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: '\\', code: 'Backslash', ctrlKey: true, bubbles: true })); });
    expect(slot().classList.contains('collapsed')).toBe(true);
    expect(JSON.parse(localStorage.getItem('tn.layout')!).navCollapsed).toBe(true);
    // rail first, then the hidden sidebar takes no space at all
    expect((host.querySelector('.lib') as HTMLElement).style.gridTemplateColumns.startsWith('auto 0px')).toBe(true);
    await act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: '|', code: 'Backslash', ctrlKey: true, shiftKey: true, bubbles: true })); });
    expect(host.querySelector('.list-col')!.classList.contains('collapsed')).toBe(true);
    await act(() => render(null, host));
  });

  it('the rail shows and hides both panes completely; it stays when everything is hidden', async () => {
    const host = await mount();
    const rail = (i: number) => host.querySelectorAll<HTMLElement>('.rail .rail-btn')[i]!;
    await act(() => rail(0).click());
    await act(() => rail(1).click());
    const cols = (host.querySelector('.lib') as HTMLElement).style.gridTemplateColumns;
    expect(cols).toBe('auto 0px 0px minmax(0px, 1fr)');
    expect((host.querySelector('.columns') as HTMLElement).style.gridTemplateColumns).toBe('0px 0px minmax(0px, 1fr)');
    expect(rail(0).getAttribute('aria-pressed')).toBe('false');
    await act(() => rail(0).click());
    expect((host.querySelector('.lib') as HTMLElement).style.gridTemplateColumns.startsWith('auto 240px')).toBe(true);
    await act(() => render(null, host));
  });

  it('dragging a splitter far past the minimum hides the pane', async () => {
    const host = await mount();
    const sp = host.querySelector('.lib > .splitter') as HTMLElement;
    const ev = (type: string, x: number) => Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, button: 0 }), { pointerId: 1 });
    await act(() => { sp.dispatchEvent(ev('pointerdown', 240)); });
    await act(() => { sp.dispatchEvent(ev('pointermove', 200)); }); // 200 px: still open, at the minimum
    expect(JSON.parse(localStorage.getItem('tn.layout')!).navCollapsed).toBe(false);
    await act(() => { sp.dispatchEvent(ev('pointermove', 60)); }); // 60 < 160 / 2 → hidden
    expect(JSON.parse(localStorage.getItem('tn.layout')!).navCollapsed).toBe(true);
    expect(document.body.classList.contains('resizing')).toBe(false);
    await act(() => render(null, host));
  });

  it('a splitter resizes its pane with the keyboard and resets on double click', async () => {
    const host = await mount();
    const sp = host.querySelector('.lib > .splitter') as HTMLElement;
    await act(() => { sp.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); });
    expect(JSON.parse(localStorage.getItem('tn.layout')!).navWidth).toBe(256);
    await act(() => { sp.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
    expect(JSON.parse(localStorage.getItem('tn.layout')!).navWidth).toBe(240);
    await act(() => render(null, host));
  });

  it('quick switcher (Mod+O): type, Enter opens the note', async () => {
    const host = await mount();
    await act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', metaKey: true, bubbles: true })); });
    const input = host.querySelector('.qs input') as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    input.value = 'gam';
    await act(() => { input.dispatchEvent(new Event('input', { bubbles: true })); });
    expect([...host.querySelectorAll('.qs-row .qs-title')].map((e) => e.textContent)[0]).toBe('Gamma');
    await act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    await flush();
    expect(host.querySelector('.qs')).toBeNull();
    expect(titleInputs(host)).toEqual(['Gamma']);
    await act(() => render(null, host));
  });

  it('nested folders: subfolder in the tree, breadcrumb of the open note', async () => {
    storedFolders = ['Rust', 'Rust/Ownership'];
    data = [mkClip('a', 'Alpha', 0, 'Rust/Ownership'), mkClip('b', 'Beta', 1)];
    const host = await mount();
    const names = [...host.querySelectorAll('.folder-name')].map((e) => e.textContent);
    expect(names).toEqual(['Rust', 'Ownership']);
    await act(() => item(host, 'Alpha').click());
    await flush();
    expect([...host.querySelectorAll('.crumbs .crumb')].map((e) => e.textContent)).toEqual(['Coursework', 'Rust', 'Ownership']);
    await act(() => render(null, host));
  });

  it('deleting a folder with notes asks; "move them up" keeps the notes one level higher', async () => {
    storedFolders = ['Rust', 'Rust/Ownership'];
    data = [mkClip('a', 'Alpha', 0, 'Rust/Ownership'), mkClip('b', 'Beta', 1, 'Rust')];
    const host = await mount();
    const head = [...host.querySelectorAll<HTMLElement>('.folder-head')].find((x) => x.querySelector('.folder-name')?.textContent === 'Rust')!;
    const del = [...head.querySelectorAll<HTMLElement>('.folder-actions button')].at(-1)!;
    await act(() => del.click());
    const choices = [...document.querySelectorAll<HTMLElement>('.dialog .actions button')].map((b) => b.textContent);
    expect(choices).toHaveLength(3); // cancel, delete everything, move up
    await act(() => [...document.querySelectorAll<HTMLElement>('.dialog .actions button')].at(-1)!.click());
    await flush();
    expect(data.map((c) => [c.id, c.section])).toEqual([['a', 'Ownership'], ['b', undefined]]);
    expect(storedFolders).toEqual(['Ownership']);
    expect(sent.some(([t]) => t === 'clip/delete')).toBe(false);
    await act(() => render(null, host));
  });

  it('a new empty folder (and an empty subfolder) shows up at once, before any note is in it', async () => {
    const host = await mount();
    const prompt = async (name: string) => {
      const input = document.querySelector('.dialog input') as HTMLInputElement;
      input.value = name;
      await act(() => { input.dispatchEvent(new Event('input', { bubbles: true })); });
      await act(() => (document.querySelector('.dialog .actions .btn.primary') as HTMLElement).click());
      await flush();
    };
    await act(() => (host.querySelector(`[title="${'New folder'}"]`) as HTMLElement).click());
    await prompt('Empty');
    expect([...host.querySelectorAll('.folder-name')].map((e) => e.textContent)).toEqual(['Empty']);
    expect(storedFolders).toEqual(['Empty']);
    const head = host.querySelector('.folder-head') as HTMLElement;
    await act(() => { head.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
    const sub = [...document.querySelectorAll<HTMLElement>('.menu.context .menu-item')].find((b) => b.textContent?.includes('New subfolder'))!;
    await act(() => sub.click());
    await prompt('Inner');
    expect([...host.querySelectorAll('.folder-name')].map((e) => e.textContent)).toEqual(['Empty', 'Inner']);
    await act(() => render(null, host));
  });

  it('a project with folders but no notes shows its folders (not "nothing found")', async () => {
    data = [];
    storedFolders = ['Lectures', 'Lectures/Week 1'];
    const host = await mount();
    expect([...host.querySelectorAll('.folder-name')].map((e) => e.textContent)).toEqual(['Lectures', 'Week 1']);
    expect(host.querySelector('.list-body')?.textContent).not.toContain('Nothing found');
    await act(() => render(null, host));
  });

  it('a failed first load shows the error with a Retry button that loads again', async () => {
    failLoad = true;
    const host = await mount();
    expect(host.querySelector('.list-body')?.textContent).toContain('db down');
    failLoad = false;
    await act(() => (host.querySelector('.list-body .btn') as HTMLElement).click());
    await flush();
    expect(host.querySelectorAll('.clip-item')).toHaveLength(3);
    await act(() => render(null, host));
  });
});
