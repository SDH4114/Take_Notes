import type { Dict } from '@/src/core/i18n';
import * as az from '@/src/locales/az';
import * as de from '@/src/locales/de';
import * as fr from '@/src/locales/fr';
import * as ja from '@/src/locales/ja';
import * as zh from '@/src/locales/zh';

export const strings: Dict<'transcript' | 'noCaptions' | 'notVideo' | 'channel' | 'video' | 'auto'> = {
  ru: { transcript: 'Субтитры', noCaptions: 'Не удалось получить субтитры: у видео нет текста или YouTube его не показал. Откройте «Показать текст видео» под описанием и попробуйте снова.', notVideo: 'Это не страница видео YouTube', channel: 'Канал', video: 'Видео', auto: 'автосубтитры' },
  en: { transcript: 'Transcript', noCaptions: 'Could not get captions: the video has no transcript or YouTube did not show it. Open "Show transcript" under the description and try again.', notVideo: 'Not a YouTube video page', channel: 'Channel', video: 'Video', auto: 'auto-generated' },
  az: az.youtube,
  de: de.youtube,
  fr: fr.youtube,
  ja: ja.youtube,
  zh: zh.youtube,
};
