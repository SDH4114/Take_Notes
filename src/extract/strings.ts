import { translator, type Dict } from '@/src/core/i18n';
import * as az from '@/src/locales/az';
import * as de from '@/src/locales/de';
import * as fr from '@/src/locales/fr';
import * as ja from '@/src/locales/ja';
import * as zh from '@/src/locales/zh';

export const dict = {
  ru: {
    menuSelection: 'Сохранить выделение в TakeNotes',
    menuPage: 'Сохранить страницу в TakeNotes',
    inbox: 'Входящие',
    project: 'Проект',
    savePage: 'Сохранить страницу',
    saveSelection: 'Сохранить выделение',
    exportMd: 'Экспорт страницы в .md',
    exportPdf: 'Экспорт страницы в PDF',
    crawl: 'Скачать раздел документации',
    sidebar: 'Боковая панель',
    youtube: 'Сохранить субтитры YouTube',
    saved: 'Сохранено: {title}',
    exported: 'Экспортировано: {title}',
    noSelection: 'Нет выделенного текста',
    working: 'Подождите…',
    error: 'Ошибка: {message}',
    saveTo: 'Сохранять в',
    crawlHint: 'Все главы раздела в одну книгу',
    exportPage: 'Экспорт этой страницы',
    openLibrary: 'Открыть библиотеку',
    settings: 'Настройки',
    openClip: 'Открыть',
    noTranscript: 'Субтитры не найдены',
    chooseLang: 'На каком языке сохранить субтитры?',
  },
  en: {
    menuSelection: 'Save selection to TakeNotes',
    menuPage: 'Save page to TakeNotes',
    inbox: 'Inbox',
    project: 'Project',
    savePage: 'Save page',
    saveSelection: 'Save selection',
    exportMd: 'Export page as .md',
    exportPdf: 'Export page as PDF',
    crawl: 'Download documentation section',
    sidebar: 'Sidebar',
    youtube: 'Save YouTube transcript',
    saved: 'Saved: {title}',
    exported: 'Exported: {title}',
    noSelection: 'No text selected',
    working: 'Working…',
    error: 'Error: {message}',
    saveTo: 'Save to',
    crawlHint: 'All chapters of a section in one book',
    exportPage: 'Export this page',
    openLibrary: 'Open library',
    settings: 'Settings',
    openClip: 'Open',
    noTranscript: 'No transcript found',
    chooseLang: 'Which language should the transcript be in?',
  },
  az: az.extract,
  de: de.extract,
  fr: fr.extract,
  ja: ja.extract,
  zh: zh.extract,
} satisfies Dict<string>;

export type ExtractStringKey = keyof (typeof dict)['en'];
export const t = translator<ExtractStringKey>(dict);
