import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { SITE_ACCESS_KEY, getSiteAccess, onSiteAccessChanged, resetSiteAccess, setSiteAccess } from '@/src/sites/store';
import { gateHandlers, watchSiteActive } from '@/src/sites/content';

beforeEach(() => { fakeBrowser.reset(); vi.restoreAllMocks(); });

describe('site access storage', () => {
  it('corrupt stored values fall back to safe defaults and are cleaned', async () => {
    await browser.storage.local.set({ [SITE_ACCESS_KEY]: { enabled: 'no', blockedSites: ['A.com', 'a.com', 5, null, 'bad host!', 'https://www.b.com/x', ''] } });
    expect(await getSiteAccess()).toEqual({ enabled: true, blockedSites: ['a.com', 'b.com'] });
    await browser.storage.local.set({ [SITE_ACCESS_KEY]: 'garbage' });
    expect(await getSiteAccess()).toEqual({ enabled: true, blockedSites: [] });
    await browser.storage.local.set({ [SITE_ACCESS_KEY]: { blockedSites: 'a.com' } });
    expect(await getSiteAccess()).toEqual({ enabled: true, blockedSites: [] });
  });
  it('setSiteAccess merges patches (enabled keeps the list, list keeps enabled) and normalizes entries', async () => {
    await setSiteAccess({ blockedSites: ['HTTPS://www.X.com/p', 'x.com'] });
    expect(await setSiteAccess({ enabled: false })).toEqual({ enabled: false, blockedSites: ['x.com'] });
    expect(await setSiteAccess({ blockedSites: ['y.com'] })).toEqual({ enabled: false, blockedSites: ['y.com'] });
  });
  it('resetSiteAccess returns to defaults', async () => {
    await setSiteAccess({ enabled: false, blockedSites: ['a.com'] });
    await resetSiteAccess();
    expect(await getSiteAccess()).toEqual({ enabled: true, blockedSites: [] });
  });
  it('onSiteAccessChanged: only the local area and our key; removal yields defaults; unsubscribe works', async () => {
    const seen: unknown[] = [];
    const off = onSiteAccessChanged((a) => seen.push(a));
    fakeBrowser.storage.onChanged.trigger({ other: { newValue: 1 } } as never, 'local');
    fakeBrowser.storage.onChanged.trigger({ [SITE_ACCESS_KEY]: { newValue: { enabled: false } } } as never, 'sync');
    expect(seen).toEqual([]);
    fakeBrowser.storage.onChanged.trigger({ [SITE_ACCESS_KEY]: { newValue: { enabled: false } } } as never, 'local');
    fakeBrowser.storage.onChanged.trigger({ [SITE_ACCESS_KEY]: {} } as never, 'local');
    expect(seen).toEqual([{ enabled: false, blockedSites: [] }, { enabled: true, blockedSites: [] }]);
    off();
    fakeBrowser.storage.onChanged.trigger({ [SITE_ACCESS_KEY]: { newValue: { enabled: false } } } as never, 'local');
    expect(seen).toHaveLength(2);
  });
});

describe('content gating', () => {
  it('storage read failure fails open (default access) instead of breaking the page', async () => {
    vi.spyOn(browser.storage.local, 'get').mockRejectedValue(new Error('storage down'));
    const h = vi.fn(async () => 'ok');
    const gated = gateHandlers<{ 'content/x': [void, string] }>({ 'content/x': h }, () => 'https://a.com/');
    expect(await gated['content/x']!(undefined, {} as never)).toBe('ok');
  });
  it('gated handler errors differ for global-off vs blocked-site, and the payload/sender are passed through', async () => {
    const h = vi.fn(async (p: unknown) => p);
    const gated = gateHandlers<{ 'content/x': [number, number] }>({ 'content/x': h as never }, () => 'https://a.com/');
    const sender = { id: 'x' } as never;
    expect(await gated['content/x']!(5, sender)).toBe(5);
    expect(h).toHaveBeenCalledWith(5, sender);
    await setSiteAccess({ blockedSites: ['a.com'] });
    const siteErr = await Promise.resolve(gated['content/x']!(1, sender)).catch((e: Error) => e.message);
    await setSiteAccess({ enabled: false });
    const globalErr = await Promise.resolve(gated['content/x']!(1, sender)).catch((e: Error) => e.message);
    expect(siteErr).not.toBe(globalErr);
  });
  it('handler exceptions pass through unchanged', async () => {
    const gated = gateHandlers<{ 'content/x': [void, void] }>({ 'content/x': async () => { throw new Error('inner'); } }, () => 'https://a.com/');
    await expect(gated['content/x']!(undefined, {} as never)).rejects.toThrow('inner');
  });
  it('a slow initial read must not override a newer storage change', async () => {
    let release!: (v: unknown) => void;
    vi.spyOn(browser.storage.local, 'get').mockImplementation((() => new Promise((r) => { release = r; })) as never);
    const seen: boolean[] = [];
    const stop = watchSiteActive((a) => seen.push(a), () => 'https://a.com/');
    fakeBrowser.storage.onChanged.trigger({ [SITE_ACCESS_KEY]: { newValue: { enabled: false } } } as never, 'local');
    release({ [SITE_ACCESS_KEY]: { enabled: true, blockedSites: [] } }); // stale value read before the change
    await new Promise((r) => setTimeout(r, 10));
    stop();
    expect(seen.at(-1)).toBe(false);
  });
});
