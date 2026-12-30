import { registerHandlers, type ContentMessages } from '@/src/core/messages';
import { setupExtractContent } from '@/src/extract/content';
import { setupHighlightContent } from '@/src/highlight/content';
import { setupCardsContent } from '@/src/cards/content';
import { setupCrawlContent } from '@/src/crawl/content';
import { setupYoutubeContent } from '@/src/youtube/content';
import { gateHandlers } from '@/src/sites/content';
import { initLang } from '@/src/core/lang';

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  main() {
    // Strings are looked up per call, so page UI follows the chosen language once this resolves.
    void initLang();
    // Every request from the extension is refused while TakeNotes is off globally or for this site.
    registerHandlers<ContentMessages>(gateHandlers<ContentMessages>({
      ...setupExtractContent(),
      ...setupHighlightContent(),
      ...setupCardsContent(),
      ...setupCrawlContent(),
      ...setupYoutubeContent(),
    }));
  },
});
