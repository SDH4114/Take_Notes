import { afterEach, describe, expect, it } from 'vitest';
import { browserLang, LANGS, setUiLang, translator, uiLang, type Lang } from '@/src/core/i18n';
import { exportLabels, dict as exportDict } from '@/src/export/strings';
import { uiStrings } from '@/src/ui/strings';
import { libraryStrings } from '@/src/library/strings';
import { dict as projects } from '@/src/projects/strings';
import { dict as highlight } from '@/src/highlight/strings';
import { strings as youtube } from '@/src/youtube/strings';
import { dict as sites } from '@/src/sites/strings';
import { dict as extract } from '@/src/extract/strings';
import { dict as imports } from '@/src/import/strings';
import { strings as crawl } from '@/src/crawl/strings';
import { dict as slate } from '@/src/slate/strings';
import { dict as cards } from '@/src/cards/strings';
import { dict as desk } from '@/src/desk/strings';
import * as az from '@/src/locales/az';
import * as de from '@/src/locales/de';
import * as fr from '@/src/locales/fr';
import * as ja from '@/src/locales/ja';
import * as zh from '@/src/locales/zh';

type AnyDict = Record<Lang, Record<string, string>>;
const dicts: Record<string, AnyDict> = {
  ui: uiStrings, library: libraryStrings, projects, highlight, youtube, sites, extract, imports, crawl, slate, cards, desk, exports: exportDict,
} as unknown as Record<string, AnyDict>;
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('every language has every string', () => {
  for (const [name, d] of Object.entries(dicts)) {
    it(`${name}: same keys as English, same {placeholders}, nothing empty`, () => {
      const keys = Object.keys(d.en).sort();
      for (const lang of LANGS) {
        expect(Object.keys(d[lang] ?? {}).sort(), `${name}.${lang}`).toEqual(keys);
        for (const k of keys) {
          expect(d[lang][k]!.trim(), `${name}.${lang}.${k}`).not.toBe('');
          expect(placeholders(d[lang][k]!), `${name}.${lang}.${k}`).toEqual(placeholders(d.en[k]!));
        }
      }
    });
  }
  it('locale files export exactly the module sections in use (no stale ones)', () => {
    const sections = ['ui', 'editor', 'messages', 'libraryDate', 'library', 'projects', 'highlight', 'youtube', 'sites', 'extract', 'imports', 'crawl', 'slate', 'cards', 'desk', 'exports'].sort();
    for (const loc of [az, de, fr, ja, zh]) expect(Object.keys(loc).sort()).toEqual(sections);
    for (const s of ['editor', 'messages', 'libraryDate'] as const) {
      for (const loc of [de, fr, ja, zh]) expect(Object.keys(loc[s]).sort()).toEqual(Object.keys(az[s]).sort());
    }
  });
});

describe('language choice', () => {
  afterEach(() => setUiLang(undefined));

  it('browser language: own UI if we have it, CIS → Russian, others → English', () => {
    expect(browserLang('de-AT')).toBe('de');
    expect(browserLang('zh-TW')).toBe('zh');
    expect(browserLang('ja')).toBe('ja');
    expect(browserLang('az-Latn-AZ')).toBe('az');
    expect(browserLang('uk-UA')).toBe('ru');
    expect(browserLang('es-ES')).toBe('en');
    expect(browserLang('')).toBe('en');
  });

  it('a chosen language wins over the browser and applies to translators made earlier', () => {
    const t = translator({ en: { hi: 'Hi {n}' }, de: { hi: 'Hallo {n}' } });
    setUiLang('de');
    expect(uiLang()).toBe('de');
    expect(t('hi', { n: 1 })).toBe('Hallo 1');
    setUiLang('fr'); // no French entry → English
    expect(t('hi', { n: 2 })).toBe('Hi 2');
    setUiLang(null);
    expect(uiLang()).toBe(browserLang());
  });

  it('import labels cover every language and are regex-safe', () => {
    const re = new RegExp(`^(?:${exportLabels('highlights')})$`);
    for (const l of LANGS) expect(re.test(exportDict[l].highlights)).toBe(true);
    expect(re.test('x')).toBe(false);
  });
});
