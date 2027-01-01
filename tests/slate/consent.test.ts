// Firefox: nothing goes to Slate unless the user has agreed.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import config from '@/wxt.config';
import { askConsent, hasConsent, SENT } from '@/src/slate/consent';

let given: string[] | undefined;
const request = vi.fn(async () => true);
beforeEach(() => {
  given = undefined;
  request.mockClear();
  vi.stubEnv('BROWSER', 'firefox');
  Object.assign(browser, { permissions: { request, getAll: async () => ({ permissions: [], data_collection: given }) } });
});
afterEach(() => vi.unstubAllEnvs());

it('asks for everything that is sent, at once in the click', () => {
  void askConsent();
  expect(request).toHaveBeenCalledWith({ data_collection: SENT });
});
it('needs every kind, and notices when one is taken back', async () => {
  expect(await hasConsent()).toBe(false);
  given = [SENT[0]!];
  expect(await hasConsent()).toBe(false);
  given = [...SENT];
  expect(await hasConsent()).toBe(true);
});
it('Chrome has no such question', async () => {
  vi.stubEnv('BROWSER', 'chrome');
  expect([await askConsent(), await hasConsent()]).toEqual([true, true]);
  expect(request).not.toHaveBeenCalled();
});
it('the manifest declares the same kinds', () => {
  const manifest = (config.manifest as (env: { browser: string }) => { browser_specific_settings?: { gecko: { data_collection_permissions: unknown } } });
  expect(manifest({ browser: 'firefox' }).browser_specific_settings!.gecko.data_collection_permissions).toEqual({ required: ['none'], optional: SENT });
  expect(manifest({ browser: 'chrome' }).browser_specific_settings).toBeUndefined();
});
