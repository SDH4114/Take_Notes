import { translator, type Dict } from '@/src/core/i18n';
import * as az from '@/src/locales/az';
import * as de from '@/src/locales/de';
import * as fr from '@/src/locales/fr';
import * as ja from '@/src/locales/ja';
import * as zh from '@/src/locales/zh';

export const dict = {
  ru: {
    menuHighlight: 'Выделить маркером',
    highlight: 'Выделить',
    moreColors: 'Другие цвета',
    note: 'Заметка…',
    delete: 'Удалить',
    copy: 'Копировать текст',
    copied: 'Скопировано',
    close: 'Закрыть',
    yellow: 'Жёлтый',
    green: 'Зелёный',
    blue: 'Синий',
    pink: 'Розовый',
    purple: 'Фиолетовый',
    notFound: 'Не удалось найти выделение на странице — возможно, текст изменился',
    unknownHighlight: 'Выделение не найдено',
    saveFailed: 'TakeNotes: не удалось сохранить выделение',
  },
  en: {
    menuHighlight: 'Highlight selection',
    highlight: 'Highlight',
    moreColors: 'More colors',
    note: 'Note…',
    delete: 'Delete',
    copy: 'Copy text',
    copied: 'Copied',
    close: 'Close',
    yellow: 'Yellow',
    green: 'Green',
    blue: 'Blue',
    pink: 'Pink',
    purple: 'Purple',
    notFound: 'Could not find the highlight on the page — the text may have changed',
    unknownHighlight: 'Highlight not found',
    saveFailed: 'TakeNotes: could not save the highlight',
  },
  az: az.highlight,
  de: de.highlight,
  fr: fr.highlight,
  ja: ja.highlight,
  zh: zh.highlight,
} satisfies Dict<string>;

export type HighlightStringKey = keyof (typeof dict)['en'];
export const t = translator<HighlightStringKey>(dict);
