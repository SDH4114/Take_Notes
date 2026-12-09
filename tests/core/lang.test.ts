import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { setUiLang, uiLang, browserLang } from '@/src/core/i18n';
import { getLangChoice, initLang, LANG_KEY, setLangChoice } from '@/src/core/lang';

beforeEach(() => fakeBrowser.reset());
afterEach(() => setUiLang(undefined));

describe('stored UI language (storage.local)', () => {
  it('set → get; null clears the choice (follow the browser)', async () => {
    expect(await getLangChoice()).toBeNull();
    await setLangChoice('ja');
    expect(await getLangChoice()).toBe('ja');
    expect(uiLang()).toBe('ja');
    await setLangChoice(null);
    expect(await getLangChoice()).toBeNull();
    expect(uiLang()).toBe(browserLang());
  });

  it('garbage in storage is ignored', async () => {
    await fakeBrowser.storage.local.set({ [LANG_KEY]: '<script>' });
    expect(await getLangChoice()).toBeNull();
  });

  it('initLang loads the choice and follows changes made in another context', async () => {
    await fakeBrowser.storage.local.set({ [LANG_KEY]: 'de' });
    const onChange = vi.fn();
    await initLang(onChange);
    expect(uiLang()).toBe('de');
    await fakeBrowser.storage.local.set({ [LANG_KEY]: 'zh' });
    expect(uiLang()).toBe('zh');
    expect(onChange).toHaveBeenLastCalledWith('zh');
    await fakeBrowser.storage.local.remove(LANG_KEY);
    expect(uiLang()).toBe(browserLang());
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});
