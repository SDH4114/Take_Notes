import { describe, expect, it, vi } from 'vitest';
vi.mock('@/src/core/messages', () => ({ send: vi.fn() }));
import type { SlateCard, SlateTask } from '@/src/slate/protocol';
import { groupsOf, tasksOn } from '@/src/desk/PlanView';
import { nextCard } from '@/src/desk/StudyView';
import { monthGrid, monthStart } from '@/src/desk/days';

const card = (id: string) => ({ id }) as SlateCard;
const task = (x: Partial<SlateTask>) => ({ date: null, time: null, done: false, ahead: [], ...x }) as SlateTask;

describe('review', () => {
  it('a forgotten card comes back after others, and at once when it is the only one', () => {
    expect(nextCard([card('a'), card('b')], ['a'])!.id).toBe('b');
    expect(nextCard([card('a'), card('b')], ['a', 'b'])!.id).toBe('a');
    expect(nextCard([card('a')], ['a'])!.id).toBe('a');
    expect(nextCard([], ['a'])).toBeUndefined();
  });
});
describe('calendar', () => {
  it('groups what is open; a repeating task is seen on its days', () => {
    const tasks = [task({ plain: 'n' }), task({ date: '2027-01-02' }), task({ date: '2026-12-30' }), task({ date: '2027-01-01', time: '10:00', ahead: ['2027-01-08'] }), task({ date: '2026-12-01', done: true })];
    expect(groupsOf(tasks, '2027-01-01').map((g) => [g.id, g.tasks.length])).toEqual([['late', 1], ['today', 1], ['soon', 1], ['someday', 1]]);
    expect(tasksOn(tasks, '2027-01-08')).toHaveLength(1);
  });
  it('a month is always six weeks from a Monday', () => {
    const grid = monthGrid('2027-02-10');
    expect([grid.length, grid[0], grid.at(-1)]).toEqual([42, '2027-02-01', '2027-03-14']);
    expect(monthStart('2027-01-31', 1)).toBe('2027-02-01');
  });
});
