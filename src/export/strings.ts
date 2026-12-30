import { translator, type Dict, type Lang } from '@/src/core/i18n';
import * as az from '@/src/locales/az';
import * as de from '@/src/locales/de';
import * as fr from '@/src/locales/fr';
import * as ja from '@/src/locales/ja';
import * as zh from '@/src/locales/zh';

export const dict = {
  ru: {
    references: 'Список литературы',
    related: 'Связанные заметки',
    contents: 'Содержание',
    source: 'Источник',
    accessed: 'дата обращения',
    inbox: 'Входящие',
    highlights: 'Выделения',
    highlightsOf: 'Выделения: {name}',
    board: 'Доска',
    fromNote: 'Заметка',
    shortNote: 'Короткая заметка',
    longNote: 'Заметка',
    errNoBoard: 'На доске нет карточек',
    errEmptyProject: 'В проекте нет заметок',
    errUnsupported: 'Формат «{format}» недоступен для {what}',
    errNoClip: 'Заметка не найдена',
    errNoProject: 'Проект не найден',
    errNoBook: 'Книга не найдена',
    errNoHighlights: 'Нет выделений для экспорта',
    errNoCards: 'Карточек пока нет. Выделите текст на странице и выберите «Карточка Anki» или напишите в заметке «вопрос :: ответ»',
    errPdf: 'Не удалось сохранить PDF: {reason}',
    errPdfTimeout: 'Страница печати не загрузилась вовремя',
    errPdfNotSaved: 'PDF не сохранён',
    whatClip: 'заметки',
    whatProject: 'проекта',
    whatBook: 'книги',
    whatHighlights: 'выделений',
    mathNote: 'Формулы показаны как исходный TeX.',
    printMissing: 'Документ для печати не найден',
  },
  en: {
    references: 'References',
    related: 'Related notes',
    contents: 'Contents',
    source: 'Source',
    accessed: 'accessed',
    inbox: 'Inbox',
    highlights: 'Highlights',
    highlightsOf: 'Highlights: {name}',
    board: 'Board',
    fromNote: 'Note',
    shortNote: 'Short note',
    longNote: 'Note',
    errNoBoard: 'The board has no cards',
    errEmptyProject: 'The project has no notes',
    errUnsupported: 'Format "{format}" is not available for {what}',
    errNoClip: 'Clip not found',
    errNoProject: 'Project not found',
    errNoBook: 'Book not found',
    errNoHighlights: 'No highlights to export',
    errNoCards: 'No cards yet. Select text on a page and choose “Anki card”, or write “question :: answer” in a note',
    errPdf: 'Could not save PDF: {reason}',
    errPdfTimeout: 'The print page did not load in time',
    errPdfNotSaved: 'PDF was not saved',
    whatClip: 'a clip',
    whatProject: 'a project',
    whatBook: 'a book',
    whatHighlights: 'highlights',
    mathNote: 'Formulas are shown as raw TeX.',
    printMissing: 'Document to print was not found',
  },
  az: az.exports,
  de: de.exports,
  fr: fr.exports,
  ja: ja.exports,
  zh: zh.exports,
} satisfies Dict<string>;

export type ExportKey = keyof (typeof dict)['en'];
export const exportT = (lang?: Lang) => translator<ExportKey>(dict, lang);

/** Every language's text for a label as a regex alternation (escaped, longest first): the importer reads exports made in any UI language. */
export function exportLabels(key: ExportKey): string {
  const all = [...new Set(Object.values(dict).map((d) => (d as Record<ExportKey, string>)[key]))];
  return all.sort((a, b) => b.length - a.length).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
}
