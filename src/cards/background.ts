// Cards and pictures taken from web pages: context menus, and writing them into notes.
import { browser } from 'wxt/browser';
import { dom } from '@/src/core/dom';
import { broadcast, isFromWebPage, resolveTabId, sendToTab, type BackgroundMessages, type Handlers } from '@/src/core/messages';
import { activeProjectId, clips } from '@/src/core/storage';
import type { Clip, SourceMeta } from '@/src/core/types';
import { newId, normalizeUrl, nowIso } from '@/src/core/util';
import { serialClip, updateClip } from '@/src/projects/background';
import { CARDS_TAG, addCard, addPicture, appendText, cardText, changeCard, clozeText, isCardsNote, pageHeading } from './cards';
import { fetchPicture, PictureError } from './picture';
import { t as dt } from '@/src/desk/strings';
import { t } from './strings';

export const MENU_CARD = 'tn-card';
export const MENU_CARD_PICTURE = 'tn-card-picture';
export const MENU_PICTURE = 'tn-picture';
export const COMMAND_CARD = 'tn-new-card';

/** Called from entrypoints/background.ts after contextMenus.removeAll() on install/update. */
export function createCardMenus(): void {
  browser.contextMenus.create({ id: MENU_CARD, title: t('menuCard'), contexts: ['selection'] });
  browser.contextMenus.create({ id: MENU_CARD_PICTURE, title: t('menuCardPicture'), contexts: ['image'] });
  browser.contextMenus.create({ id: MENU_PICTURE, title: t('menuPicture'), contexts: ['image'] });
}

const picture = (url: string) => fetchPicture(url).catch((e: unknown) => {
  throw e instanceof PictureError ? new Error(t(`err_${e.kind}`)) : e;
});

/** Change a note, or make it when there is none. */
async function write(note: Clip | undefined, fresh: Pick<Clip, 'title' | 'source' | 'tags' | 'projectId'>, change: (markdown: string) => string): Promise<Clip> {
  if (note) return updateClip({ ...note, markdown: change(note.markdown) });
  const now = nowIso();
  const markdown = change('');
  const clip: Clip = {
    ...fresh, id: newId(), kind: 'selection', markdown, html: await dom('renderMarkdown', { md: markdown }), order: await clips.nextOrder(fresh.projectId),
    assetIds: [], createdAt: now, updatedAt: now,
  };
  await clips.put(clip);
  broadcast('data/changed', { kind: 'clip' });
  return clip;
}

export async function saveCard(
  card: { front: string; back: string; cloze?: boolean; picture?: string; pictureOn?: 'front' | 'back' }, page: { url: string; title: string }, project?: string | null,
): Promise<Clip> {
  const hidden = card.cloze ? clozeText(card.front) : '';
  if (card.cloze && !hidden) throw new Error(t('emptyCloze'));
  const data = card.picture && !card.cloze ? await picture(card.picture) : null;
  const side = (text: string, here: boolean) => ({ text: text.trim(), here: here && !!data });
  const [front, back] = [side(card.front, card.pictureOn !== 'back'), side(card.back, card.pictureOn === 'back')];
  if (!card.cloze && [front, back].some((s) => !s.text && !s.here)) throw new Error(t('empty'));
  const projectId = project === undefined ? await activeProjectId() : project;
  return serialClip(async () => {
    const note = (await clips.listByProject(projectId)).find((c) => !c.source.url && isCardsNote(c.tags));
    const title = t('noteTitle');
    return write(note, { title, projectId, tags: [CARDS_TAG], source: { url: '', title, authors: [], accessed: nowIso() } }, (markdown) => {
      if (hidden) return addCard(markdown, pageHeading(page.title, page.url), hidden);
      const kept = data ? addPicture(markdown, data) : { markdown, label: '' };
      const [a, b] = [front, back].map((s) => [s.here ? `![][${kept.label}]` : '', s.text].filter(Boolean).join(s.text.includes('\n') ? '\n' : ' '));
      return addCard(kept.markdown, pageHeading(page.title, page.url), cardText(a!, b!));
    });
  });
}

/** Add a picture to the note of its page; without one, the note is made. */
export async function savePicture(url: string, source: SourceMeta): Promise<Clip> {
  const data = await picture(url);
  const projectId = await activeProjectId();
  return serialClip(async () => {
    const page = normalizeUrl(source.url);
    const note = (await clips.listByProject(projectId)).find((c) => c.source.url && normalizeUrl(c.source.url) === page);
    return write(note, { title: source.title || page, projectId, tags: [], source }, (markdown) => {
      const kept = addPicture(markdown, data);
      return appendText(kept.markdown, `![][${kept.label}]`);
    });
  });
}

export function setupCardsBackground(): Handlers<BackgroundMessages> {
  browser.contextMenus?.onClicked?.addListener((info, tab) => {
    const id = tab?.id;
    if (id == null) return;
    const src = info.srcUrl;
    const work = async () => {
      if (info.menuItemId === MENU_CARD) await sendToTab(id, 'content/newCard', {});
      else if (info.menuItemId === MENU_CARD_PICTURE && src) await sendToTab(id, 'content/newCard', { picture: src });
      else if (info.menuItemId === MENU_PICTURE && src) {
        // Asking the page first: it refuses where TakeNotes is switched off.
        const source = await sendToTab(id, 'content/source');
        const text = await savePicture(src, source).then((c) => t('pictureSaved', { title: c.title }), (e: unknown) => (e instanceof Error ? e.message : String(e)));
        await sendToTab(id, 'content/notice', { text });
      }
    };
    work().catch((e) => console.warn('[take-notes] card or picture from the menu failed', e));
  });
  browser.commands?.onCommand?.addListener((command) => {
    if (command !== COMMAND_CARD) return;
    void resolveTabId().then((id) => sendToTab(id, 'content/newCard', {})).catch((e) => console.warn('[take-notes] card by the shortcut failed', e));
  });
  return {
    'card/change': ({ clip: id, card, next }) => serialClip(async () => {
      const clip = await clips.get(id);
      const markdown = clip && changeCard(clip.markdown, clip.tags, card, next);
      if (!clip || markdown == null) throw new Error(t('cardGone'));
      await updateClip({ ...clip, markdown });
    }),
    'card/add': async ({ own, ...card }, sender) => {
      // Under a heading without an address: it must not seem to come from the page of the card above.
      if (own && !isFromWebPage(sender)) return { note: (await saveCard(card, { url: '', title: dt('ownCards') }, own.projectId)).title };
      const { tab } = sender;
      const note = await saveCard(card, { url: normalizeUrl(tab?.url ?? sender.url ?? ''), title: tab?.title ?? '' });
      return { note: note.title };
    },
  };
}
