// Tiny i18n: each module keeps its own dictionary (src/<module>/strings.ts) to avoid merge conflicts.
// RU and EN live inline there; the other languages in src/locales/<lang>.ts (one file per language, one export per module).
// Manifest-level strings live in public/_locales.
export const LANGS = ['en', 'ru', 'az', 'de', 'fr', 'ja', 'zh'] as const;
export type Lang = (typeof LANGS)[number];
export type Dict<K extends string> = Record<Lang, Record<K, string>>;

/** Each language in its own name (for the language picker). */
export const LANG_NAMES: Record<Lang, string> = {
  en: 'English', ru: 'Русский', az: 'Azərbaycanca', de: 'Deutsch', fr: 'Français', ja: '日本語', zh: '简体中文',
};

export const isLang = (v: unknown): v is Lang => typeof v === 'string' && (LANGS as readonly string[]).includes(v);

/** localStorage key read synchronously by extension pages; the source of truth is storage.local (src/core/lang.ts). */
export const LANG_LOCAL_KEY = 'tn.lang';

/** Browser language → UI language: CIS languages without their own UI fall back to Russian, the rest to English. */
export function browserLang(tag: string = globalThis.navigator?.language ?? 'en'): Lang {
  const l = tag.toLowerCase();
  const base = l.split(/[-_]/)[0]!;
  if (isLang(base)) return base;
  return /^(uk|be|kk|ky|uz|tg|hy|ka)$/.test(base) ? 'ru' : 'en';
}

// undefined = not loaded yet (extension pages then read localStorage), null = follow the browser.
let chosen: Lang | null | undefined;

/** Set by initLang() / the options page. Pass null to follow the browser language. */
export function setUiLang(lang: Lang | null | undefined): void {
  chosen = lang;
}

function pageChoice(): Lang | null {
  // Only on our own pages: in a content script localStorage belongs to the website.
  try {
    if (!/^(moz|chrome)-extension:$/.test(globalThis.location?.protocol ?? '')) return null;
    const v = globalThis.localStorage?.getItem(LANG_LOCAL_KEY);
    return isLang(v) ? v : null;
  } catch {
    return null;
  }
}

export function uiLang(): Lang {
  const c = chosen === undefined ? pageChoice() : chosen;
  return c ?? browserLang();
}

/**
 * Create a translator: const t = translator(strings); t('save', { n: 3 }) — "{n}" placeholders.
 * Without `lang` the language is looked up on every call, so a choice loaded later (content scripts) applies.
 */
export function translator<K extends string>(
  dict: { en: Record<K, string> } & Partial<Record<Lang, Partial<Record<K, string>>>>, lang?: Lang,
) {
  return (key: K, vars?: Record<string, string | number>): string => {
    let s: string = dict[lang ?? uiLang()]?.[key] ?? dict.en[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, () => String(v)); // a function: "$&" in the value stays literal
    return s;
  };
}
