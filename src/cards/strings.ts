import { translator, type Dict } from '@/src/core/i18n';
import * as az from '@/src/locales/az';
import * as de from '@/src/locales/de';
import * as fr from '@/src/locales/fr';
import * as ja from '@/src/locales/ja';
import * as zh from '@/src/locales/zh';

type K =
  | 'menuCard' | 'menuCardPicture' | 'menuPicture' | 'noteTitle' | 'title' | 'question' | 'answer' | 'swap' | 'save' | 'cancel' | 'saved'
  | 'pictureSaved' | 'empty' | 'err_load' | 'err_type' | 'err_large' | 'hide' | 'cloze' | 'plain' | 'sentence' | 'emptyCloze' | 'cardGone';

export const dict: Dict<K> = {
  ru: {
    hide: 'Скрыть выделенное',
    cloze: 'С пропуском',
    plain: 'Вопрос и ответ',
    sentence: 'Предложение',
    emptyCloze: 'Выделите в предложении слова и нажмите «Скрыть выделенное».',
    cardGone: 'Этой карточки уже нет в заметке.',
    menuCard: 'Карточка Anki из выделенного', menuCardPicture: 'Карточка Anki с этой картинкой', menuPicture: 'Сохранить картинку в заметку',
    noteTitle: 'Карточки', title: 'Новая карточка', question: 'Вопрос', answer: 'Ответ', swap: 'Поменять местами', save: 'Сохранить', cancel: 'Отмена',
    saved: 'Сохранено в заметку «{note}»', pictureSaved: 'Картинка сохранена в заметку «{title}»', empty: 'Нужны и вопрос, и ответ.',
    err_load: 'Картинка не скачалась: сайт её не отдаёт.', err_type: 'Это не картинка или её формат не подходит.', err_large: 'Картинка больше 5 МБ.',
  },
  en: {
    hide: 'Hide the selected words',
    cloze: 'Hidden words',
    plain: 'Question and answer',
    sentence: 'Sentence',
    emptyCloze: 'Select words in the sentence and press “Hide the selected words”.',
    cardGone: 'This card is not in the note any more.',
    menuCard: 'Anki card from the selection', menuCardPicture: 'Anki card with this picture', menuPicture: 'Save the picture to a note',
    noteTitle: 'Cards', title: 'New card', question: 'Question', answer: 'Answer', swap: 'Swap sides', save: 'Save', cancel: 'Cancel',
    saved: 'Saved to the note “{note}”', pictureSaved: 'Picture saved to the note “{title}”', empty: 'A card needs both a question and an answer.',
    err_load: 'The picture did not load: the site does not give it.', err_type: 'This is not a picture, or its format is not supported.', err_large: 'The picture is larger than 5 MB.',
  },
  az: az.cards, de: de.cards, fr: fr.cards, ja: ja.cards, zh: zh.cards,
};

export const t = translator(dict);
