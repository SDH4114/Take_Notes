import { registerHandlers, type BackgroundMessages } from '@/src/core/messages';
import { browser } from 'wxt/browser';
import { createExtractMenus, MENU_PAGE, MENU_SELECTION, setupExtractBackground } from '@/src/extract/background';
import { setupProjectsBackground } from '@/src/projects/background';
import { createHighlightMenus, MENU_HIGHLIGHT, setupHighlightBackground } from '@/src/highlight/background';
import { setupCrawlBackground } from '@/src/crawl/background';
import { setupExportBackground } from '@/src/export/background';
import { setupYoutubeBackground } from '@/src/youtube/background';
import { createCardMenus, MENU_CARD, MENU_CARD_PICTURE, MENU_PICTURE, setupCardsBackground } from '@/src/cards/background';
import { setupSitesBackground } from '@/src/sites/background';
import { setupSlateBackground } from '@/src/slate/background';
import { setupDeskBackground } from '@/src/desk/background';
import { initLang } from '@/src/core/lang';

export default defineBackground(() => {
  // One owner for context menus: wipe and recreate all items on install/update to avoid duplicate-id errors.
  const createMenus = () =>
    browser.contextMenus
      .removeAll()
      .then(() => {
        createExtractMenus();
        createHighlightMenus();
        createCardMenus();
      })
      .catch((e) => console.error('[TakeNotes] menu setup failed', e));
  // Menu titles are fixed at creation: load the chosen language first, re-create them when it changes.
  const langReady = initLang(() => void createMenus());
  browser.runtime.onInstalled.addListener(() => void langReady.then(createMenus));
  // Hide page menu items where TakeNotes is off (the content script also refuses such requests).
  setupSitesBackground([MENU_SELECTION, MENU_PAGE, MENU_HIGHLIGHT, MENU_CARD, MENU_CARD_PICTURE, MENU_PICTURE]);
  registerHandlers<BackgroundMessages>({
    ...setupExtractBackground(),
    ...setupProjectsBackground(),
    ...setupHighlightBackground(),
    ...setupCardsBackground(),
    ...setupCrawlBackground(),
    ...setupExportBackground(),
    ...setupYoutubeBackground(),
    ...setupSlateBackground(),
    ...setupDeskBackground(),
  }, {
    // The only messages content scripts send; highlight handlers additionally check the sender's page URL.
    allowFromWebPages: ['highlight/save', 'highlight/recolor', 'highlight/setNote', 'highlight/delete', 'highlight/listForUrl', 'highlight/palette', 'card/add'],
  });
});
