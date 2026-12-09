import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { isFromWebPage, registerHandlers, resolveTabId } from '@/src/core/messages';

type Listener = (msg: unknown, sender: unknown, sendResponse: (r: unknown) => void) => boolean | undefined;
let listener: Listener;
const EXT = () => browser.runtime.getURL('/popup.html');

beforeEach(() => {
  fakeBrowser.reset();
  vi.spyOn(browser.runtime.onMessage as unknown as { addListener: (l: Listener) => void }, 'addListener').mockImplementation((l: Listener) => { listener = l; });
});

const send = (msg: unknown, sender: unknown) =>
  new Promise<{ ret: boolean | undefined; res?: unknown }>((resolve) => {
    let res: unknown;
    let done = false;
    let ret: boolean | undefined;
    const finish = () => { if (!done) { done = true; resolve({ ret, res }); } };
    ret = listener(msg, sender, (r) => { res = r; queueMicrotask(finish); });
    if (ret === undefined) setTimeout(finish, 10);
  });

describe('isFromWebPage', () => {
  it('extension pages are not web pages; web / empty-url senders are; undefined sender is trusted', () => {
    expect(isFromWebPage({ url: EXT() })).toBe(false);
    expect(isFromWebPage({ url: 'https://evil.com/' })).toBe(true);
    expect(isFromWebPage({})).toBe(true);
    expect(isFromWebPage(undefined)).toBe(false);
  });
  it('a web page whose URL merely contains the extension url is still a web page', () => {
    expect(isFromWebPage({ url: `https://evil.com/?u=${browser.runtime.getURL('/')}` })).toBe(true);
  });
});

describe('registerHandlers', () => {
  it('answers ok + data, and wraps thrown errors as { ok:false, error }', async () => {
    registerHandlers<Record<string, { req: unknown; res: unknown }>>({
      'a/ok': async () => 42 as never,
      'a/throw': () => { throw new Error('boom'); },
      'a/reject': () => Promise.reject('plain string') as never,
    } as never);
    expect(await send({ type: 'a/ok', payload: 1 }, { url: EXT() })).toMatchObject({ ret: true, res: { ok: true, data: 42 } });
    expect((await send({ type: 'a/throw' }, { url: EXT() })).res).toEqual({ ok: false, error: 'boom' });
    expect((await send({ type: 'a/reject' }, { url: EXT() })).res).toEqual({ ok: false, error: 'plain string' });
  });
  it('ignores unknown types, broadcast events and malformed messages (no response, returns undefined)', async () => {
    registerHandlers({ 'a/ok': () => 1 } as never);
    for (const m of [{ type: 'zzz' }, { type: 'a/ok', event: true }, null, undefined, 'str', { type: 5 }, {}]) {
      expect((await send(m, { url: EXT() })).ret).toBeUndefined();
    }
  });
  it('does not resolve handlers from Object.prototype ("constructor", "toString")', async () => {
    registerHandlers({ 'a/ok': () => 1 } as never);
    for (const type of ['constructor', 'toString', 'valueOf']) {
      expect((await send({ type }, { url: EXT() })).ret).toBeUndefined();
    }
  });
  it('allowlist: web pages get a refusal for non-allowed types, allowed types and extension pages pass', async () => {
    const del = vi.fn(() => 'deleted');
    registerHandlers({ 'p/delete': del, 'h/save': () => 'saved' } as never, { allowFromWebPages: ['h/save'] });
    const refused = await send({ type: 'p/delete', payload: {} }, { url: 'https://evil.com/' });
    expect(refused.res).toMatchObject({ ok: false });
    expect(del).not.toHaveBeenCalled();
    expect((await send({ type: 'h/save' }, { url: 'https://evil.com/' })).res).toMatchObject({ ok: true, data: 'saved' });
    expect((await send({ type: 'p/delete' }, { url: EXT() })).res).toMatchObject({ ok: true });
    expect(del).toHaveBeenCalledTimes(1);
  });
  it('a sender with no url is treated as a web page when an allowlist is set', async () => {
    const del = vi.fn();
    registerHandlers({ 'p/delete': del } as never, { allowFromWebPages: [] });
    expect((await send({ type: 'p/delete' }, {})).res).toMatchObject({ ok: false });
    expect(del).not.toHaveBeenCalled();
  });
  it('sendResponse throwing (tab closed) does not leak an unhandled rejection', async () => {
    registerHandlers({ 'a/ok': () => 1 } as never);
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    listener({ type: 'a/ok' }, { url: EXT() }, () => { throw new Error('port closed'); });
    await new Promise((r) => setTimeout(r, 20));
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });
});

describe('resolveTabId', () => {
  it('explicit id (including 0) wins, no active tab -> throws', async () => {
    expect(await resolveTabId(0)).toBe(0);
    vi.spyOn(browser.tabs, 'query').mockResolvedValue([] as never);
    await expect(resolveTabId()).rejects.toThrow(/No active tab/);
    vi.spyOn(browser.tabs, 'query').mockResolvedValue([{ id: 7 }] as never);
    expect(await resolveTabId()).toBe(7);
  });
});
