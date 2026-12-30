// Reusable Markdown editor (CodeMirror 6) with a formatting toolbar. Styling follows the tokens in base.css.
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { search, searchKeymap } from '@codemirror/search';
import { EditorSelection, EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap, placeholder as cmPlaceholder } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { useEffect, useRef } from 'preact/hooks';
import { translator } from '@/src/core/i18n';
import {
  cycleHeading, diffChange, toggleBlockquote, toggleBulletList, toggleCode, toggleLink, toggleOrderedList, toggleWrap,
  type Edit, type Sel,
} from '@/src/library/format';
import type { Highlight } from '@/src/core/types';
import { addPicture } from '@/src/cards/cards';
import { PictureError, toDataUrl } from '@/src/cards/picture';
import { t as cardT } from '@/src/cards/strings';
import { IconButton } from './components';
import { livePreview, setHighlights } from './livepreview';
import type { IconName } from './icons';
import * as az from '@/src/locales/az';
import * as de from '@/src/locales/de';
import * as fr from '@/src/locales/fr';
import * as ja from '@/src/locales/ja';
import * as zh from '@/src/locales/zh';

const t = translator({
  ru: {
    heading: 'Заголовок (H1 / H2 / H3 / обычный)', bold: 'Жирный', italic: 'Курсив', mark: 'Маркер', strike: 'Зачёркнутый',
    code: 'Код', link: 'Ссылка', quote: 'Цитата', list: 'Список', ordered: 'Нумерованный список', placeholder: 'Пишите в Markdown…',
  },
  en: {
    heading: 'Heading (H1 / H2 / H3 / none)', bold: 'Bold', italic: 'Italic', mark: 'Highlight', strike: 'Strikethrough',
    code: 'Code', link: 'Link', quote: 'Quote', list: 'Bullet list', ordered: 'Numbered list', placeholder: 'Write in Markdown…',
  },
  az: az.editor, de: de.editor, fr: fr.editor, ja: ja.editor, zh: zh.editor,
});

const isMac = /mac/i.test(globalThis.navigator?.platform ?? '');
const mod = isMac ? '⌘' : 'Ctrl+';
const shift = isMac ? '⇧' : 'Shift+';

type Command = (text: string, sel: Sel) => Edit;

interface Action { id: string; icon: IconName; label: () => string; keys?: string; shortcut?: string; run: Command }
const ACTIONS: Action[] = [
  { id: 'heading', icon: 'heading', label: () => t('heading'), run: cycleHeading },
  { id: 'bold', icon: 'bold', label: () => t('bold'), keys: 'Mod-b', shortcut: `${mod}B`, run: (x, s) => toggleWrap(x, s, '**') },
  { id: 'italic', icon: 'italic', label: () => t('italic'), keys: 'Mod-i', shortcut: `${mod}I`, run: (x, s) => toggleWrap(x, s, '*') },
  { id: 'mark', icon: 'highlighter', label: () => t('mark'), keys: 'Mod-Shift-h', shortcut: `${mod}${shift}H`, run: (x, s) => toggleWrap(x, s, '==') },
  { id: 'strike', icon: 'strike', label: () => t('strike'), keys: 'Mod-Shift-x', shortcut: `${mod}${shift}X`, run: (x, s) => toggleWrap(x, s, '~~') },
  { id: 'code', icon: 'code', label: () => t('code'), keys: 'Mod-e', shortcut: `${mod}E`, run: toggleCode },
  { id: 'link', icon: 'link', label: () => t('link'), keys: 'Mod-k', shortcut: `${mod}K`, run: toggleLink },
  { id: 'quote', icon: 'quote', label: () => t('quote'), run: toggleBlockquote },
  { id: 'list', icon: 'list', label: () => t('list'), run: toggleBulletList },
  { id: 'ordered', icon: 'listOrdered', label: () => t('ordered'), run: toggleOrderedList },
];

/** Apply a pure formatting command to the main selection, touching only the changed range. */
function applyFormat(view: EditorView, run: Command): boolean {
  const main = view.state.selection.main;
  const before = view.state.doc.toString();
  const edit = run(before, { from: main.from, to: main.to });
  const change = diffChange(before, edit.text);
  view.dispatch({
    changes: change,
    selection: EditorSelection.range(edit.from, edit.to),
    scrollIntoView: true,
    userEvent: 'input.format',
  });
  view.focus();
  return true;
}

const theme = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'transparent', color: 'var(--fg)', fontSize: '15px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font)', lineHeight: '1.7', overflow: 'auto' },
  '.cm-content': { padding: '20px 28px 120px', maxWidth: '760px', margin: '0 auto', caretColor: 'var(--accent)' },
  '.cm-line': { padding: '0' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'var(--accent-soft)' },
  '.cm-activeLine': { backgroundColor: 'transparent' },
  '.cm-hl-mark': { backgroundColor: 'color-mix(in srgb, var(--hl-yellow) 55%, transparent)', borderRadius: '3px' },
  '.cm-placeholder': { color: 'var(--muted)' },
  '.cm-panels': { backgroundColor: 'var(--bg-sub)', color: 'var(--fg)', borderColor: 'var(--border)' },
  '.cm-panels input, .cm-panels button': { font: '12px var(--font)' },
  '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--hl-yellow) 50%, transparent)' },
  '.cm-searchMatch-selected': { backgroundColor: 'color-mix(in srgb, var(--hl-blue) 60%, transparent)' },
});

const highlightStyle = HighlightStyle.define([
  { tag: tags.heading1, fontSize: '1.7em', fontWeight: '700', lineHeight: '1.3' },
  { tag: tags.heading2, fontSize: '1.4em', fontWeight: '700' },
  { tag: tags.heading3, fontSize: '1.18em', fontWeight: '650' },
  { tag: [tags.heading4, tags.heading5, tags.heading6], fontWeight: '650' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through', color: 'var(--muted)' },
  { tag: tags.monospace, fontFamily: 'var(--mono)', fontSize: '.9em', backgroundColor: 'var(--bg-hover)', borderRadius: '3px' },
  { tag: tags.link, color: 'var(--accent)' },
  { tag: tags.url, color: 'var(--accent)', opacity: '.75' },
  { tag: tags.quote, color: 'var(--fg-sub)', fontStyle: 'italic' },
  { tag: [tags.processingInstruction, tags.contentSeparator], color: 'var(--muted)' },
]);

/** Typing * _ ~ = over a selection wraps it (the pair is not auto-inserted, so lists and snake_case stay untouched). */
const wrapOnType = EditorView.inputHandler.of((view, from, to, text) => {
  if (from === to || text.length !== 1 || !'*_~='.includes(text)) return false;
  view.dispatch({
    changes: [{ from, insert: text }, { from: to, insert: text }],
    selection: EditorSelection.range(from + 1, to + 1),
    userEvent: 'input.type',
  });
  return true;
});

/** Pictures go inside the note: a short mark at the cursor, the bytes at the end. */
function insertPictures(view: EditorView, files: FileList | undefined, onProblem?: (message: string) => void, at?: number): boolean {
  const pictures = [...(files ?? [])].filter((f) => f.type.startsWith('image/'));
  if (!pictures.length) return false;
  if (at !== undefined) view.dispatch({ selection: { anchor: at } });
  void (async () => {
    for (const file of pictures) {
      try {
        const url = await toDataUrl(file);
        const before = view.state.doc.toString();
        const { from, to } = view.state.selection.main;
        const { label } = addPicture(before, url);
        const mark = `![][${label}]`;
        const after = addPicture(before.slice(0, from) + mark + before.slice(to), url).markdown;
        view.dispatch({ changes: diffChange(before, after), selection: { anchor: from + mark.length }, userEvent: 'input.paste' });
      } catch (e) {
        onProblem?.(e instanceof PictureError ? cardT(`err_${e.kind}`) : String(e));
      }
    }
  })();
  return true;
}

export interface EditorApi {
  focus(): void;
  /** Scroll to a 0..1 fraction of the scrollable height. */
  scrollToRatio(r: number): void;
  /** Scroll a page highlight (colored in the note) into view and flash it. False: its text is not in the note. */
  revealHighlight(id: string): boolean;
}

export interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
  onSave?: () => void;
  onScroll?: (ratio: number) => void;
  onReady?: (api: EditorApi) => void;
  /** A pasted or dropped picture could not be used. */
  onProblem?: (message: string) => void;
  autofocus?: boolean;
  hideToolbar?: boolean;
  /** Page highlights colored inside the note. */
  highlights?: readonly Highlight[];
  /** A [[wikilink]] was clicked. */
  onOpenLink?: (title: string) => void;
}

/**
 * The editor owns its document: `value` is applied from outside only while the editor is not focused, so reloads of
 * the surrounding data never move the cursor or overwrite text being typed. Remount (key=...) to switch documents.
 */
export function MarkdownEditor(p: MarkdownEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const cb = useRef(p);
  cb.current = p;
  const suppress = useRef(false);

  useEffect(() => {
    const extensions: Extension[] = [
      history(), closeBrackets(), search({ top: true }), markdown({ base: markdownLanguage }), syntaxHighlighting(highlightStyle),
      livePreview({ onWikilink: (title) => cb.current.onOpenLink?.(title) }),
      EditorView.lineWrapping, cmPlaceholder(t('placeholder')), theme, wrapOnType,
      EditorState.languageData.of(() => [{ closeBrackets: { brackets: ['(', '[', '{', '`'] } }]),
      keymap.of([
        ...ACTIONS.filter((a) => a.keys).map((a) => ({ key: a.keys!, preventDefault: true, run: (v: EditorView) => applyFormat(v, a.run) })),
        { key: 'Mod-s', preventDefault: true, run: () => { cb.current.onSave?.(); return true; } },
        ...closeBracketsKeymap, ...searchKeymap, ...historyKeymap, ...defaultKeymap,
      ]),
      EditorView.updateListener.of((u) => {
        if (u.docChanged && !suppress.current) cb.current.onChange(u.state.doc.toString());
      }),
      EditorView.domEventHandlers({
        // Word and browsers put a picture next to copied text: then the text is meant.
        paste: (e, v) => !e.clipboardData?.getData('text/plain') && insertPictures(v, e.clipboardData?.files, cb.current.onProblem),
        drop: (e, v) => insertPictures(v, e.dataTransfer?.files, cb.current.onProblem, v.posAtCoords({ x: e.clientX, y: e.clientY }) ?? undefined),
        scroll: (_e, v) => {
          const d = v.scrollDOM;
          const max = d.scrollHeight - d.clientHeight;
          cb.current.onScroll?.(max > 0 ? d.scrollTop / max : 0);
        },
      }),
    ];
    const v = new EditorView({ parent: host.current!, state: EditorState.create({ doc: cb.current.value, extensions }) });
    view.current = v;
    if (cb.current.highlights?.length) v.dispatch({ effects: setHighlights.of(cb.current.highlights) });
    cb.current.onReady?.({
      focus: () => v.focus(),
      scrollToRatio: (r) => { v.scrollDOM.scrollTop = r * (v.scrollDOM.scrollHeight - v.scrollDOM.clientHeight); },
      revealHighlight: (id) => revealHighlight(v, id),
    });
    if (cb.current.autofocus) v.focus();
    return () => { v.destroy(); view.current = null; };
  }, []);

  const hlKey = (p.highlights ?? []).map((h) => `${h.id}:${h.color}:${h.note ?? ''}:${h.text}`).join('|');
  useEffect(() => { view.current?.dispatch({ effects: setHighlights.of(p.highlights ?? []) }); }, [hlKey]);

  // External value changes (e.g. refreshed data) are ignored while the user is working in the editor.
  useEffect(() => {
    const v = view.current;
    if (!v || v.hasFocus) return;
    const current = v.state.doc.toString();
    if (current === p.value) return;
    suppress.current = true;
    try { v.dispatch({ changes: diffChange(current, p.value) }); } finally { suppress.current = false; }
  }, [p.value]);

  return (
    <div class="md-editor">
      {!p.hideToolbar && (
        <div class="md-toolbar" role="toolbar">
          {ACTIONS.map((a) => (
            <IconButton key={a.id} icon={a.icon} title={a.shortcut ? `${a.label()} (${a.shortcut})` : a.label()}
              onClick={() => { if (view.current) applyFormat(view.current, a.run); }} />
          ))}
        </div>
      )}
      <div class="md-editor-host" ref={host} />
    </div>
  );
}

/** Find the highlight's mark in the document, center it and flash it. */
function revealHighlight(v: EditorView, id: string): boolean {
  const find = () => [...v.contentDOM.querySelectorAll<HTMLElement>('[data-tn-id]')].filter((m) => m.dataset.tnId === id);
  // The mark may be outside the rendered viewport: locate it through the decorations' source positions.
  let pos = -1;
  const deco = v.state.facet(EditorView.decorations);
  for (const d of deco) {
    const set = typeof d === 'function' ? d(v) : d;
    set.between(0, v.state.doc.length, (from, _to, value) => {
      if (value.spec.attributes?.['data-tn-id'] === id) { pos = from; return false; }
      return undefined;
    });
    if (pos >= 0) break;
  }
  if (pos < 0) return false;
  v.dispatch({ effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
  requestAnimationFrame(() => {
    const marks = find();
    marks.forEach((m) => m.classList.add('flash'));
    setTimeout(() => marks.forEach((m) => m.classList.remove('flash')), 1600);
  });
  return true;
}
