import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { expect, it, vi } from 'vitest';
import type { SlateCard, SlateStudy, StudyAct } from '@/src/slate/protocol';

const reps = new Map([['a', 0], ['b', 0], ['c', 0]]);
const memory = (n: number) => (n ? { due: '2027-01-02', last: '2027-01-01', first: '2027-01-01', stability: 1, difficulty: 1, reps: n, lapses: 0 } : null);
const acts: StudyAct[] = [];
vi.mock('@/src/core/messages', () => ({
  send: vi.fn(async (_type: string, { act: what }: { act?: StudyAct }): Promise<SlateStudy> => {
    if (what) { acts.push(what); reps.set(what.id, what.do === 'answer' ? what.reps + 1 : what.before?.reps ?? 0); }
    // As the app does: undone cards are new again and stand among the others in their order, "b" first.
    const cards = ['b', 'a', 'c'].filter((id) => !reps.get(id)).map((id): SlateCard => ({ id, front: `front ${id}`, back: `back ${id}`, cloze: false, from: 'N', memory: memory(0), next: [0, 1, 3, 15] }));
    return { ready: cards.length, total: 3, cards };
  }),
  onBroadcast: vi.fn(() => () => {}),
}));
import { StudyView } from '@/src/desk/StudyView';
import { UiProvider } from '@/src/ui/components';

const key = (k: string, o: KeyboardEventInit = {}) => act(async () => {
  document.querySelector('.study')!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }));
  await new Promise((r) => setTimeout(r, 5));
});
const front = () => document.querySelector('.flash')!.textContent!;

it('keys grade a card; undo brings back the very card that was answered', async () => {
  const root = document.body.appendChild(document.createElement('div'));
  await act(async () => { render(h(UiProvider, null, h(StudyView, null)), root); });
  await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
  expect(front()).toContain('front b');
  await key('3');
  expect(acts).toEqual([]); // the answer was not seen yet
  await key(' ');
  expect(front()).toContain('back b');
  await key('3');
  expect(front()).toContain('front a');
  await key(' '); await key('4');
  expect(front()).toContain('front c');
  await key('z', { code: 'KeyZ', metaKey: true });
  expect(acts.at(-1)).toEqual({ do: 'undo', id: 'a', before: null, reps: 1 });
  expect(front()).toContain('front a');
  await key('z', { code: 'KeyZ', metaKey: true });
  expect(front()).toContain('front b');
});
