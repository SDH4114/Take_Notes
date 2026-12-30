import { translator, type Dict } from '@/src/core/i18n';
import * as az from '@/src/locales/az';
import * as de from '@/src/locales/de';
import * as fr from '@/src/locales/fr';
import * as ja from '@/src/locales/ja';
import * as zh from '@/src/locales/zh';

type K =
  | 'title' | 'text' | 'howTo' | 'code' | 'connect' | 'connecting' | 'connected' | 'syncedAt' | 'syncNow' | 'disconnect'
  | 'disconnectText' | 'err_offline' | 'err_refused' | 'err_code' | 'err_vault' | 'err_failed';

export const dict: Dict<K> = {
  ru: {
    title: 'Приложение Slate',
    text: 'Проекты, заметки, доски и выделения хранятся ещё и обычными файлами .md на этом компьютере. Правки идут в обе стороны. Данные передаются только приложению на этом же компьютере.',
    howTo: 'В Slate откройте «Настройки → Подключения → TakeNotes → Подключить браузер» и введите сюда код.',
    code: 'Код из Slate', connect: 'Подключить', connecting: 'Подключение…', connected: 'Подключено',
    syncedAt: 'Последний обмен: {time}', syncNow: 'Обменяться сейчас', disconnect: 'Отключить',
    disconnectText: 'Заметки останутся и здесь, и в файлах, но правки перестанут переходить.',
    err_offline: 'Slate не отвечает. Откройте приложение: обмен начнётся сам.',
    err_refused: 'Slate больше не знает этот браузер. Отключите и подключите ещё раз.',
    err_code: 'Код не подошёл или устарел. Возьмите в Slate новый.',
    err_vault: 'В Slate не открыта папка с заметками.',
    err_failed: 'Обмен не удался: {detail}',
  },
  en: {
    title: 'Slate app',
    text: 'Projects, notes, boards and highlights are also kept as plain .md files on this computer. Changes go both ways. Data is sent only to the app on this same computer.',
    howTo: 'In Slate open “Settings → Connections → TakeNotes → Connect a browser” and type the code here.',
    code: 'Code from Slate', connect: 'Connect', connecting: 'Connecting…', connected: 'Connected',
    syncedAt: 'Last exchange: {time}', syncNow: 'Exchange now', disconnect: 'Disconnect',
    disconnectText: 'Notes stay both here and in the files, but changes stop going across.',
    err_offline: 'Slate does not answer. Open the app: the exchange starts by itself.',
    err_refused: 'Slate does not know this browser any more. Disconnect and connect again.',
    err_code: 'The code is wrong or too old. Get a new one in Slate.',
    err_vault: 'No notes folder is open in Slate.',
    err_failed: 'The exchange failed: {detail}',
  },
  az: az.slate, de: de.slate, fr: fr.slate, ja: ja.slate, zh: zh.slate,
};

export const t = translator(dict);
