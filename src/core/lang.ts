// The chosen UI language. Source of truth: browser.storage.local (content scripts and the Chrome service worker
// can read it); extension pages also get a localStorage copy so they know the language synchronously at load.
import { browser } from 'wxt/browser';
import { browserLang, isLang, LANG_LOCAL_KEY, setUiLang, uiLang, type Lang } from './i18n';

export const LANG_KEY = 'tn-lang';

function mirror(lang: Lang | null): void {
  try {
    if (!/^(moz|chrome)-extension:$/.test(globalThis.location?.protocol ?? '')) return;
    if (lang) localStorage.setItem(LANG_LOCAL_KEY, lang);
    else localStorage.removeItem(LANG_LOCAL_KEY);
  } catch { /* no localStorage (service worker) */ }
}

/** The stored choice; null = follow the browser. */
export async function getLangChoice(): Promise<Lang | null> {
  const got = await browser.storage.local.get(LANG_KEY);
  const v = got[LANG_KEY];
  return isLang(v) ? v : null;
}

export async function setLangChoice(lang: Lang | null): Promise<void> {
  setUiLang(lang);
  mirror(lang);
  if (lang) await browser.storage.local.set({ [LANG_KEY]: lang });
  else await browser.storage.local.remove(LANG_KEY);
}

/** Load the choice and follow later changes. `onChange` runs after a change from another context. */
export async function initLang(onChange?: (lang: Lang | null) => void): Promise<void> {
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !(LANG_KEY in changes)) return;
    const v = changes[LANG_KEY]!.newValue;
    const lang = isLang(v) ? v : null;
    setUiLang(lang);
    mirror(lang);
    onChange?.(lang);
  });
  try {
    const lang = await getLangChoice();
    setUiLang(lang);
    mirror(lang);
  } catch { /* keep the browser language */ }
}

/**
 * For extension pages, after initTheme(): they already render in the localStorage copy's language (read
 * synchronously). If storage.local says otherwise (copy missing or stale), fix the copy and reload once, so a page
 * never mixes two languages.
 */
export function initPageLang(): void {
  const shown = uiLang();
  document.documentElement.lang = shown;
  getLangChoice()
    .then((lang) => {
      mirror(lang);
      if ((lang ?? browserLang()) !== shown) location.reload();
    })
    .catch(() => {});
}
