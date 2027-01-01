import { translator, type Dict } from '@/src/core/i18n';
import * as az from '@/src/locales/az';
import * as de from '@/src/locales/de';
import * as fr from '@/src/locales/fr';
import * as ja from '@/src/locales/ja';
import * as zh from '@/src/locales/zh';

type K =
  | 'title' | 'text' | 'howTo' | 'code' | 'connect' | 'connecting' | 'connected' | 'syncedAt' | 'syncNow' | 'disconnect'
  | 'disconnectText' | 'err_offline' | 'err_pairOffline' | 'err_blocked' | 'err_consent' | 'err_refused' | 'err_code' | 'err_vault' | 'err_failed' | 'err_old';

export const dict: Dict<K> = {
  ru: {
    err_old: 'Эта страница появилась в Slate 0.10.1. Обновите приложение.',
    title: 'Приложение Slate',
    text: 'Проекты, заметки, доски и выделения хранятся ещё и обычными файлами .md на этом компьютере. Правки идут в обе стороны. Данные передаются только приложению на этом же компьютере.',
    howTo: 'В Slate откройте «Настройки → Подключения → TakeNotes → Подключить браузер» и введите сюда код.',
    code: 'Код из Slate', connect: 'Подключить', connecting: 'Подключение…', connected: 'Подключено',
    syncedAt: 'Последний обмен: {time}', syncNow: 'Обменяться сейчас', disconnect: 'Отключить',
    disconnectText: 'Заметки останутся и здесь, и в файлах, но правки перестанут переходить.',
    err_offline: 'Slate не отвечает. Откройте приложение: обмен начнётся сам. Если вы отключили этот браузер в Slate, отключите его здесь и подключите заново.',
    err_pairOffline: 'Slate не отвечает. Откройте его, нажмите «Подключить браузер» и введите здесь новый код.',
    err_blocked: 'Браузер не пускает TakeNotes к Slate. Разрешите расширению доступ ко всем сайтам в настройках расширений браузера.',
    err_consent: 'Firefox не разрешено передавать данные в Slate. Нажмите «Подключить» и согласитесь; если браузер уже подключён, сначала отключите его здесь.',
    err_refused: 'Slate больше не знает этот браузер. Отключите и подключите ещё раз.',
    err_code: 'Код не подошёл или устарел. Возьмите в Slate новый.',
    err_vault: 'В Slate не открыта папка с заметками этого браузера: папки нет или открыта другая папка.',
    err_failed: 'Обмен не удался: {detail}',
  },
  en: {
    err_old: 'This page needs Slate 0.10.1 or newer. Update the app.',
    title: 'Slate app',
    text: 'Projects, notes, boards and highlights are also kept as plain .md files on this computer. Changes go both ways. Data is sent only to the app on this same computer.',
    howTo: 'In Slate open “Settings → Connections → TakeNotes → Connect a browser” and type the code here.',
    code: 'Code from Slate', connect: 'Connect', connecting: 'Connecting…', connected: 'Connected',
    syncedAt: 'Last exchange: {time}', syncNow: 'Exchange now', disconnect: 'Disconnect',
    disconnectText: 'Notes stay both here and in the files, but changes stop going across.',
    err_offline: 'Slate does not answer. Open the app: the exchange starts by itself. If you disconnected this browser in Slate, disconnect here and connect again.',
    err_pairOffline: 'Slate does not answer. Open it, press “Connect a browser” and type the new code here.',
    err_blocked: 'The browser does not let TakeNotes reach Slate. Give the extension access to all websites in the browser’s extension settings.',
    err_consent: 'Firefox may not hand data over to Slate. Press “Connect” and agree; if the browser is connected already, disconnect it here first.',
    err_refused: 'Slate does not know this browser any more. Disconnect and connect again.',
    err_code: 'The code is wrong or too old. Get a new one in Slate.',
    err_vault: 'The notes folder of this browser is not open in Slate: no folder is open there, or another folder is.',
    err_failed: 'The exchange failed: {detail}',
  },
  az: az.slate, de: de.slate, fr: fr.slate, ja: ja.slate, zh: zh.slate,
};

export const t = translator(dict);
