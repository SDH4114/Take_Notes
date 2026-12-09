import { describe, expect, it } from 'vitest';
import {
  activeOf, clampLayout, openRight, closeTab, DEFAULT_LAYOUT, emptyWorkspace, moveTab, openTab, parseLayout, parseWorkspace, pruneTabs,
  reorderTab, splitRight, togglePin, type Workspace,
} from '@/src/library/workspace';

const ws = (groups: { tabs: string[]; active?: string; pinned?: string[] }[], focus = 0): Workspace => ({
  groups: groups.map((g) => ({ tabs: g.tabs, active: g.active ?? g.tabs[0], pinned: g.pinned ?? [] })), focus,
});

describe('tabs', () => {
  it('opening a note replaces the active tab (preview-style); a new tab is added after the active one', () => {
    let w = openTab(emptyWorkspace(), 'a');
    expect(w.groups[0]).toEqual({ tabs: ['a'], active: 'a', pinned: [] });
    w = openTab(w, 'b');
    expect(w.groups[0]!.tabs).toEqual(['b']);
    w = openTab(ws([{ tabs: ['x', 'y', 'z'], active: 'y' }]), 'n', { newTab: true });
    expect(w.groups[0]).toMatchObject({ tabs: ['x', 'y', 'n', 'z'], active: 'n' });
  });
  it('a pinned active tab is never replaced: the note opens in a new tab', () => {
    const w = openTab(ws([{ tabs: ['a'], pinned: ['a'] }]), 'b');
    expect(w.groups[0]).toMatchObject({ tabs: ['a', 'b'], active: 'b' });
  });
  it('a note already open anywhere is activated (and its group focused), never duplicated', () => {
    const w = openTab(ws([{ tabs: ['a'] }, { tabs: ['b', 'c'], active: 'b' }]), 'c');
    expect(w.focus).toBe(1);
    expect(w.groups[1]).toMatchObject({ tabs: ['b', 'c'], active: 'c' });
    expect(w.groups[0]!.tabs).toEqual(['a']);
  });
  it('closing the active tab activates its right neighbour, else the left one', () => {
    expect(closeTab(ws([{ tabs: ['a', 'b', 'c'], active: 'b' }]), 'b').groups[0]!.active).toBe('c');
    expect(closeTab(ws([{ tabs: ['a', 'b'], active: 'b' }]), 'b').groups[0]!.active).toBe('a');
    expect(closeTab(ws([{ tabs: ['a', 'b'], active: 'b' }]), 'a').groups[0]).toMatchObject({ tabs: ['b'], active: 'b' });
    expect(closeTab(ws([{ tabs: ['a'] }]), 'a').groups[0]).toEqual({ tabs: [], active: undefined, pinned: [] });
  });
  it('closing the last tab of the right group removes the split', () => {
    const w = closeTab(ws([{ tabs: ['a'] }, { tabs: ['b'] }], 1), 'b');
    expect(w.groups).toHaveLength(1);
    expect(w.focus).toBe(0);
  });
  it('reorder and pin', () => {
    expect(reorderTab(ws([{ tabs: ['a', 'b', 'c'] }]), 'a', 2).groups[0]!.tabs).toEqual(['b', 'c', 'a']);
    const p = togglePin(ws([{ tabs: ['a', 'b'] }]), 'b');
    expect(p.groups[0]).toMatchObject({ tabs: ['b', 'a'], pinned: ['b'] }); // pinned tabs go first
    expect(togglePin(p, 'b').groups[0]!.pinned).toEqual([]);
  });
});

describe('split view', () => {
  it('split right moves the active tab into a new right group', () => {
    const w = splitRight(ws([{ tabs: ['a', 'b'], active: 'b' }]));
    expect(w.groups.map((g) => g.tabs)).toEqual([['a'], ['b']]);
    expect(w.focus).toBe(1);
  });
  it('split needs a second tab to leave behind, and at most two groups', () => {
    const one = ws([{ tabs: ['a'] }]);
    expect(splitRight(one)).toBe(one);
    const two = ws([{ tabs: ['a', 'b'] }, { tabs: ['c'] }]);
    expect(splitRight(two)).toBe(two);
  });
  it('moving a tab to the other group (dragging it) creates the split when needed and closes an emptied group', () => {
    let w = moveTab(ws([{ tabs: ['a', 'b'] }]), 'b', 1);
    expect(w.groups.map((g) => g.tabs)).toEqual([['a'], ['b']]);
    w = moveTab(w, 'b', 0, 0);
    expect(w.groups.map((g) => g.tabs)).toEqual([['b', 'a']]);
    expect(w.groups[0]!.active).toBe('b');
    expect(moveTab(ws([{ tabs: ['a'] }]), 'a', 1).groups.map((g) => g.tabs)).toEqual([['a']]); // nothing to leave behind
  });
  it('open to the right: new right group, an already open note moves over, the left keeps a tab', () => {
    expect(openRight(ws([{ tabs: ['a'] }]), 'b').groups.map((g) => g.tabs)).toEqual([['a'], ['b']]);
    expect(openRight(ws([{ tabs: ['a', 'b'] }]), 'b').groups.map((g) => g.tabs)).toEqual([['a'], ['b']]);
    expect(openRight(ws([{ tabs: ['a'] }]), 'a').groups.map((g) => g.tabs)).toEqual([['a']]); // can't leave the left empty
    const two = openRight(ws([{ tabs: ['a'] }, { tabs: ['b'] }]), 'c');
    expect(two.groups.map((g) => g.tabs)).toEqual([['a'], ['b', 'c']]);
    expect(two.focus).toBe(1);
  });

  it('the focused group decides which note is active', () => {
    expect(activeOf(ws([{ tabs: ['a'] }, { tabs: ['b'] }], 1))).toBe('b');
    expect(activeOf(emptyWorkspace())).toBeUndefined();
  });
});

describe('workspace upkeep', () => {
  it('prune drops deleted notes and empty groups', () => {
    const w = pruneTabs(ws([{ tabs: ['a', 'gone'], active: 'gone', pinned: ['gone'] }, { tabs: ['gone2'] }], 1), new Set(['a']));
    expect(w).toEqual({ groups: [{ tabs: ['a'], active: 'a', pinned: [] }], focus: 0 });
  });
  it('prune returns the same object when nothing changed (no re-render loop)', () => {
    const w = ws([{ tabs: ['a'] }]);
    expect(pruneTabs(w, new Set(['a']))).toBe(w);
  });
  it('parse survives garbage from localStorage', () => {
    expect(parseWorkspace('nope')).toEqual(emptyWorkspace());
    expect(parseWorkspace(JSON.stringify({ groups: [{ tabs: ['a', 7, 'a'], active: 'zz' }], focus: 5 }))).toEqual({
      groups: [{ tabs: ['a'], active: 'a', pinned: [] }], focus: 0,
    });
  });
});

describe('pane layout', () => {
  it('clamps widths and the split ratio', () => {
    expect(clampLayout({ ...DEFAULT_LAYOUT, navWidth: 20, listWidth: 5000, split: 0.99 })).toMatchObject({ navWidth: 160, listWidth: 640, split: 0.8 });
  });
  it('parse falls back to defaults field by field', () => {
    expect(parseLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout(JSON.stringify({ navWidth: 300, navCollapsed: 'yes' }))).toEqual({ ...DEFAULT_LAYOUT, navWidth: 300 });
  });
});
