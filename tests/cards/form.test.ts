import { beforeEach, expect, it, vi } from 'vitest';
const send = vi.hoisted(() => vi.fn(async () => ({ note: 'Cards' })));
vi.mock('@/src/core/messages', () => ({ send }));
import { openCardForm } from '@/src/cards/content';

const form = () => document.getElementById('tn-card-host')!.shadowRoot!;
const button = (text: string) => [...form().querySelectorAll('button')].find((b) => b.textContent === text)!;
beforeEach(() => { document.body.replaceChildren(); send.mockClear(); });

it('hides the selected words of a sentence and sends it as one', async () => {
  openCardForm({ text: 'The light turns' });
  button('Hidden words').click();
  const area = form().querySelector('textarea')!;
  expect(form().querySelectorAll('textarea')).toHaveLength(1);
  button('Save').click();
  expect(send).not.toHaveBeenCalled();
  area.setSelectionRange(3, 10); // " light " with its spaces
  button('Hide the selected words').click();
  expect(area.value).toBe('The ==light== turns');
  button('Save').click();
  await vi.waitFor(() => expect(send).toHaveBeenCalledWith('card/add', { front: 'The ==light== turns', back: '', cloze: true }));
});
it('goes back to a question and an answer with the text still there', () => {
  openCardForm({ text: 'Fresnel' });
  button('Hidden words').click();
  button('Question and answer').click();
  expect([...form().querySelectorAll('textarea')].map((a) => a.value)).toEqual(['', 'Fresnel']);
  expect(button('Hide the selected words')).toBeUndefined();
});
it('a card with a picture has no sentence', () => {
  openCardForm({ picture: 'https://e.com/a.png' });
  expect(button('Hidden words')).toBeUndefined();
});
