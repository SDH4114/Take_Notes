// What a person reads in Settings and the popup when the connection does not work.
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SlateLink } from '@/src/slate/SlateLink';
import type { SlateState } from '@/src/slate/protocol';
import { UiProvider } from '@/src/ui/components';

let state: SlateState = { linked: false };
let refusal = '';
vi.mock('@/src/core/messages', () => ({
  send: vi.fn(async (type: string) => {
    if (type === 'slate/pair') throw new Error(refusal);
    return state;
  }),
  onBroadcast: vi.fn(() => () => {}),
}));

const consent = vi.hoisted(() => ({ given: true, asked: 0 }));
vi.mock('@/src/slate/consent', () => ({ askConsent: async () => { consent.asked++; return consent.given; } }));

const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
async function show(): Promise<HTMLElement> {
  const root = document.createElement('div');
  document.body.append(root);
  await act(async () => { render(h(UiProvider, null, h(SlateLink, null)), root); });
  await tick();
  return root;
}
async function connect(root: HTMLElement): Promise<string> {
  const input = root.querySelector('input')!;
  await act(async () => { input.value = '123 456'; input.dispatchEvent(new Event('input', { bubbles: true })); });
  await act(async () => { root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  await tick();
  return root.querySelector('.toasts')!.textContent ?? '';
}

beforeEach(() => { document.body.replaceChildren(); state = { linked: false }; refusal = ''; consent.given = true; consent.asked = 0; });

describe('messages of the connection', () => {
  it('sends no code without the consent of the user', async () => {
    consent.given = false;
    refusal = 'sent all the same';
    const root = await show();
    expect(consent.asked).toBe(0);
    expect(await connect(root)).toContain('may not hand data over');
    expect(consent.asked).toBe(1);
  });

  // Slate listens for a new browser only while it shows a live code, so "no answer" while pairing is not "open the app".
  it('pairing without an answer asks for a new code', async () => {
    refusal = 'offline';
    const said = await connect(await show());
    expect(said).toContain('Connect a browser');
    expect(said).not.toContain('by itself');
  });

  it('pairing blocked by the browser names the browser', async () => {
    refusal = 'blocked';
    expect(await connect(await show())).toMatch(/browser does not let TakeNotes/);
  });

  // Slate stops listening when its last browser is disconnected there.
  it('no answer later also names a browser disconnected in Slate', async () => {
    state = { linked: true, error: 'offline' };
    expect((await show()).textContent).toContain('disconnected this browser');
  });

  it('another folder is not called no folder', async () => {
    state = { linked: true, error: 'vault' };
    expect((await show()).textContent).toContain('another folder');
  });
});
