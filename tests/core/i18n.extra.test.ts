import { afterEach, describe, expect, it, vi } from 'vitest';
import { translator, uiLang } from '@/src/core/i18n';

const dict = { ru: { a: 'Привет {n} {n}', only_en: undefined as unknown as string }, en: { a: 'Hello {n} {n}', only_en: 'EN only' } };

afterEach(() => vi.unstubAllGlobals());

describe('translator', () => {
  it('replaces every occurrence of a placeholder', () => {
    expect(translator(dict, 'en')('a', { n: 1 })).toBe('Hello 1 1');
  });
  it('falls back to en when the key is missing in ru', () => {
    expect(translator(dict, 'ru')('only_en')).toBe('EN only');
  });
  it('unknown key returns the key itself', () => {
    expect(translator(dict, 'en')('nope' as 'a')).toBe('nope');
  });
  it('leaves unknown placeholders alone and supports 0 and empty string', () => {
    const t = translator({ ru: { k: '{x}|{y}' }, en: { k: '{x}|{y}' } }, 'en');
    expect(t('k', { x: 0, y: '' })).toBe('0|');
    expect(t('k', { z: 1 })).toBe('{x}|{y}');
  });
  it('substitutes values containing $ patterns literally', () => {
    const t = translator({ ru: { k: 'Price: {p}' }, en: { k: 'Price: {p}' } }, 'en');
    expect(t('k', { p: '$$5' })).toBe('Price: $$5');
    expect(t('k', { p: '$&' })).toBe('Price: $&');
  });
});

describe('uiLang', () => {
  it.each([['ru-RU', 'ru'], ['uk', 'ru'], ['be-BY', 'ru'], ['kk', 'ru'], ['az-AZ', 'az'], ['en-US', 'en'], ['de', 'de'], ['es', 'en'], ['ruby', 'en'], ['RU', 'ru']])('%s -> %s', (nav, out) => {
    vi.stubGlobal('navigator', { language: nav });
    expect(uiLang()).toBe(out);
  });
  it('missing navigator.language -> en', () => {
    vi.stubGlobal('navigator', {});
    expect(uiLang()).toBe('en');
  });
});
