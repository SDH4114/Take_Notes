// @vitest-environment jsdom
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const send = vi.hoisted(() => vi.fn());
vi.mock('@/src/core/messages', () => ({ send }));
import { CardsView } from '@/src/desk/CardsView';
import { PlanView } from '@/src/desk/PlanView';
import { UiProvider } from '@/src/ui/components';

let host: HTMLElement;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const show = async (view: ReturnType<typeof h>) => { await act(() => render(<UiProvider>{view}</UiProvider>, host)); await settle(); };
const click = async (el: Element) => { await act(() => (el as HTMLElement).click()); await settle(); };
const write = (el: HTMLTextAreaElement, text: string) => act(() => { el.value = text; el.dispatchEvent(new Event('input', { bubbles: true })); });
beforeEach(() => { localStorage.clear(); host = document.body.appendChild(document.createElement('div')); });
afterEach(async () => { await act(() => render(null, host)); host.remove(); });

it('groups of tasks fold, and stay folded next time', async () => {
  const task = (plain: string, date: string | null) => ({ path: 'a.md', line: plain.length, raw: plain, plain, from: 'a', done: false, late: false, date, time: null, repeat: null, flag: false, priority: 0, ahead: [] });
  send.mockResolvedValue({ tasks: [task('later', '2099-01-01'), task('some day', null)] });
  await show(<PlanView />);
  const folds = () => [...host.querySelectorAll('.fold')];
  expect(host.querySelectorAll('.task')).toHaveLength(2);
  await click(folds()[1]!);
  expect([...host.querySelectorAll('.task-words > span')].map((x) => x.textContent)).toEqual(['later']);
  expect(folds().map((x) => x.getAttribute('aria-expanded'))).toEqual(['true', 'false']);
  expect(folds()[1]!.textContent).toContain('1'); // how many are hidden
  await act(() => render(null, host));
  await show(<PlanView />);
  expect(host.querySelectorAll('.task')).toHaveLength(1);
  await click(folds()[1]!);
  expect(host.querySelectorAll('.task')).toHaveLength(2);
});

it('a card is written on the page of cards, and the form waits for the next one', async () => {
  send.mockImplementation(async (type: string) => (type === 'slate/state' ? { linked: true } : { note: 'Cards' }));
  const changed = vi.fn(async () => {});
  const project = { id: 'p1', name: 'Physics', citationStyle: 'gost', createdAt: '', updatedAt: '' } as const;
  await show(<CardsView clips={[]} projects={[project]} onOpen={() => {}} onChanged={changed} />);
  const [question, answer] = host.querySelectorAll('textarea');
  const add = host.querySelector<HTMLButtonElement>('.card-new [type=submit]')!;
  expect(add.disabled).toBe(true);
  await write(question!, 'Light?');
  await write(answer!, 'a wave');
  await act(() => { const s = host.querySelector('select')!; s.value = 'p1'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await act(() => { answer!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true })); });
  await settle();
  expect(send).toHaveBeenCalledWith('card/add', { front: 'Light?', back: 'a wave', own: { projectId: 'p1' } });
  expect(changed).toHaveBeenCalledOnce();
  expect([question!.value, answer!.value]).toEqual(['', '']);
  expect(document.body.textContent).toContain('Slate');
});
