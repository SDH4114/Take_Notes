import { describe, expect, it } from 'vitest';
import {
  defaultColumns, doneColumnId, setDoneColumn, isDone, toggleDone, columnOf, groupByColumn, moveCard, removeColumn, importColumns,
} from '@/src/library/board';
import type { BoardColumn, Clip } from '@/src/core/types';

const cols = defaultColumns({ todo: 'Todo', doing: 'Doing', done: 'X' });
const clip = (id: string, order: number, status?: string): Clip => ({ id, order, status } as Clip);

describe('board edge cases', () => {
  it('doneColumnId fallbacks: flag > id "done" > last > empty', () => {
    expect(doneColumnId([{ id: 'a', name: 'a' }, { id: 'b', name: 'b', done: true }, { id: 'c', name: 'c' }])).toBe('b');
    expect(doneColumnId([{ id: 'a', name: 'a' }, { id: 'done', name: 'x' }, { id: 'c', name: 'c' }])).toBe('done');
    expect(doneColumnId([{ id: 'a', name: 'a' }, { id: 'c', name: 'c' }])).toBe('c');
    expect(doneColumnId([])).toBe('');
  });
  it('setDoneColumn leaves exactly one flag, null clears all, does not mutate', () => {
    const out = setDoneColumn(cols, 'doing');
    expect(out.filter((c) => c.done).map((c) => c.id)).toEqual(['doing']);
    expect(cols.find((c) => c.id === 'done')!.done).toBe(true);
    expect(setDoneColumn(cols, null).some((c) => 'done' in c)).toBe(false);
    expect(setDoneColumn(cols, 'nope').some((c) => c.done)).toBe(false);
  });
  it('columnOf: unknown or empty status -> first column; no columns -> ""', () => {
    expect(columnOf({ status: 'ghost' }, cols)).toBe('todo');
    expect(columnOf({ status: '' }, cols)).toBe('todo');
    expect(columnOf({ status: undefined }, cols)).toBe('todo');
    expect(columnOf({ status: 'x' }, [])).toBe('');
  });
  it('groupByColumn sorts by order and sends unknown statuses to first column', () => {
    const g = groupByColumn([clip('c', 3, 'done'), clip('a', 1), clip('b', 2, 'ghost'), clip('d', 0, 'doing')], cols);
    expect(g.get('todo')!.map((c) => c.id)).toEqual(['a', 'b']);
    expect(g.get('doing')!.map((c) => c.id)).toEqual(['d']);
    expect(g.get('done')!.map((c) => c.id)).toEqual(['c']);
  });
  it('groupByColumn does not mutate the input order', () => {
    const input = [clip('b', 2), clip('a', 1)];
    groupByColumn(input, cols);
    expect(input.map((c) => c.id)).toEqual(['b', 'a']);
  });
  it('isDone is false on single-column boards even if the only column is done', () => {
    expect(isDone({ status: 'x' }, [{ id: 'x', name: 'x', done: true }])).toBe(false);
  });
  it('toggleDone: null for unknown card / single column; done -> back to first non-done column', () => {
    const clips = [clip('a', 0, 'done'), clip('b', 1, 'todo')];
    expect(toggleDone(clips, cols, 'zzz')).toBeNull();
    expect(toggleDone(clips, [cols[0]!], 'a')).toBeNull();
    expect(toggleDone(clips, cols, 'a')!.status).toBe('todo');
    expect(toggleDone(clips, cols, 'b')!.status).toBe('done');
  });
  it('toggleDone when the done column is first: unchecking goes to the second column', () => {
    const c2: BoardColumn[] = [{ id: 'd', name: 'd', done: true }, { id: 'n', name: 'n' }];
    expect(toggleDone([clip('a', 0, 'd')], c2, 'a')!.status).toBe('n');
  });
  it('moveCard: moves to end of target column, other cards keep relative order', () => {
    const clips = [clip('a', 0, 'todo'), clip('b', 1, 'doing'), clip('c', 2, 'todo'), clip('d', 3, 'doing')];
    const r = moveCard(clips, cols, 'a', 'doing');
    expect(r.status).toBe('doing');
    expect(r.ids).toEqual(['b', 'c', 'd', 'a']);
      });
  it('moveCard before a given card, including itself/unknown as anchor', () => {
    const clips = [clip('a', 0, 'todo'), clip('b', 1, 'todo'), clip('c', 2, 'todo')];
    expect(moveCard(clips, cols, 'c', 'todo', 'a').ids).toEqual(['c', 'a', 'b']);
    expect(moveCard(clips, cols, 'a', 'todo', 'a').ids).toEqual(['b', 'c', 'a']);
    expect(moveCard(clips, cols, 'a', 'todo', 'ghost').ids).toEqual(['b', 'c', 'a']);
  });
  it('moveCard into an empty column keeps the card where it was', () => {
    const clips = [clip('a', 0, 'todo'), clip('b', 1, 'todo'), clip('c', 2, 'todo')];
    expect(moveCard(clips, cols, 'b', 'done').ids).toEqual(['a', 'b', 'c']);
  });
  it('moveCard of unknown id returns order unchanged and does not duplicate', () => {
    const clips = [clip('a', 0), clip('b', 1)];
    expect(moveCard(clips, cols, 'zz', 'done').ids).toEqual(['a', 'b']);
  });
  it('removeColumn: fallback is left neighbour, else right; null for last column / unknown', () => {
    expect(removeColumn(cols, 'doing')!.fallback).toBe('todo');
    expect(removeColumn(cols, 'todo')!.fallback).toBe('doing');
    expect(removeColumn(cols, 'nope')).toBeNull();
    expect(removeColumn([cols[0]!], 'todo')).toBeNull();
  });
  it('importColumns: matches names case-insensitively, appends new ones', () => {
    let n = 0;
    const r = importColumns(cols, [' todo ', 'Review', 'X'], () => `n${++n}`, false);
    expect(r.ids).toEqual(['todo', 'n1', 'done']);
    expect(r.columns.map((c) => c.id)).toEqual(['todo', 'doing', 'done', 'n1']);
    expect(r.columns.find((c) => c.id === 'done')!.done).toBe(true);
  });
  it('importColumns replace: exactly the imported columns in order; duplicate names share one column', () => {
    let n = 0;
    const r = importColumns(cols, ['Review', 'review', 'X', 'todo'], () => `n${++n}`, true);
    expect(r.ids).toEqual(['n1', 'n1', 'done', 'todo']);
    expect(r.columns.map((c) => c.id)).toEqual(['n1', 'done', 'todo']);
  });
  it('importColumns non-replace: duplicate imported names do not add two columns', () => {
    let n = 0;
    const r = importColumns(cols, ['New', 'new'], () => `n${++n}`, false);
    expect(r.columns).toHaveLength(4);
    expect(r.ids[0]).toBe(r.ids[1]);
  });
});
