// The form of a new card on the page (closed Shadow DOM), and short notices.
import { extractSourceMeta } from '@/src/cite';
import { isTrustedEvent, shadowMode } from '@/src/core/dom-guard';
import { send, type ContentMessages, type Handlers } from '@/src/core/messages';
import { normalizeUrl } from '@/src/core/util';
import { t } from './strings';

const FORM_ID = 'tn-card-host';
const NOTICE_ID = 'tn-notice-host';
const NOTICE_MS = 3500;
const DONE_MS = 1200;

const STYLE = `
:host{all:initial}
.box{position:fixed;z-index:2147483647;top:16px;right:16px;width:320px;max-width:calc(100vw - 32px);max-height:calc(100vh - 32px);overflow:auto;
 box-sizing:border-box;padding:14px;border-radius:14px;background:#fff;color:#1f2328;border:1px solid #d8dee4;
 box-shadow:0 12px 32px rgba(0,0,0,.2),0 1px 3px rgba(0,0,0,.12);font:13px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
.box.notice{width:auto;padding:10px 14px}
b{display:block;font-size:14px;margin-bottom:10px}
label{display:block;margin-bottom:10px;color:#59636e}
textarea{display:block;width:100%;box-sizing:border-box;min-height:58px;margin-top:4px;resize:vertical;font:inherit;color:#1f2328;padding:7px 9px;
 border-radius:8px;border:1px solid #d8dee4;background:transparent;outline:none}
textarea:focus{border-color:#5b5bd6;box-shadow:0 0 0 2px rgba(91,91,214,.25)}
img{display:block;max-width:100%;max-height:140px;margin:6px auto 0;border-radius:6px;object-fit:contain}
.row{display:flex;gap:6px;align-items:center}
.grow{flex:1}
button{font:inherit;padding:6px 12px;border-radius:8px;border:1px solid transparent;background:transparent;color:inherit;cursor:pointer}
button:hover{background:rgba(127,127,127,.15)}
button:focus-visible{outline:2px solid #5b5bd6;outline-offset:1px}
button.main{background:#5b5bd6;color:#fff}
button.main:hover{background:#4a4ac4}
button:disabled{opacity:.55;cursor:default}
.error{color:#cf222e;margin-bottom:8px}
.error:empty{display:none}
@media (prefers-color-scheme:dark){
 .box{background:#22272e;color:#e6edf3;border-color:#444c56;box-shadow:0 12px 32px rgba(0,0,0,.55)}
 label{color:#9198a1}textarea{color:#e6edf3;border-color:#444c56}.error{color:#ff7b72}}
`;

function mount(id: string, box: HTMLElement): HTMLElement {
  document.getElementById(id)?.remove();
  const host = document.createElement('div');
  host.id = id;
  const style = document.createElement('style');
  style.textContent = STYLE;
  host.attachShadow({ mode: shadowMode() }).append(style, box);
  document.body.appendChild(host);
  return host;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: Node[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export function showNotice(text: string): void {
  const box = el('div', { className: 'box notice', textContent: text });
  box.setAttribute('role', 'status');
  const host = mount(NOTICE_ID, box);
  setTimeout(() => host.remove(), NOTICE_MS);
}

/** Pictures the page made itself (`blob:`) can be read only here. */
async function readable(url: string): Promise<string> {
  if (!url.startsWith('blob:')) return url;
  const blob = await (await fetch(url)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Cannot read the picture'));
    reader.readAsDataURL(blob);
  });
}

export function openCardForm(o: { text?: string; picture?: string }): void {
  const question = el('textarea');
  const answer = el('textarea', { value: o.text ?? '' });
  const sides = [el('label', { textContent: t('question') }, question), el('label', { textContent: t('answer') }, answer)] as const;
  let on: 'front' | 'back' = 'front';
  const image = o.picture ? el('img', { src: o.picture, alt: '' }) : null;
  const placeImage = () => { if (image) sides[on === 'front' ? 0 : 1].append(image); };
  placeImage();

  // The other kind of card: one sentence, some of its words hidden.
  const sentence = el('textarea', { value: o.text ?? '' });
  const hide = el('button', { type: 'button', textContent: t('hide') });
  const clozeSide = el('label', { textContent: t('sentence') }, sentence);
  let cloze = false;

  const error = el('div', { className: 'error' });
  error.setAttribute('role', 'alert');
  const save = el('button', { type: 'button', className: 'main', textContent: t('save') });
  const swap = el('button', { type: 'button', textContent: t('swap') });
  const cancel = el('button', { type: 'button', textContent: t('cancel') });
  const kind = el('button', { type: 'button', textContent: t('cloze') });
  const head = el('div', { className: 'row' }, el('b', { className: 'grow', textContent: t('title') }), ...(o.picture ? [] : [kind]));
  const box = el('div', { className: 'box' }, head, ...sides, error, el('div', { className: 'row' }, swap, el('span', { className: 'grow' }), cancel, save));
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', t('title'));

  const close = () => host.remove();
  const submit = async () => {
    if (save.disabled) return;
    const missing = cloze ? (/==[^=\n]+==/.test(sentence.value) ? undefined : sentence) : [question, answer].find((field, i) => !field.value.trim() && !(image && on === (i ? 'back' : 'front')));
    if (missing) {
      error.textContent = t(cloze ? 'emptyCloze' : 'empty');
      missing.focus();
      return;
    }
    save.disabled = true;
    error.textContent = '';
    try {
      const picture = o.picture ? await readable(o.picture) : undefined;
      const { note } = await send('card/add', cloze ? { front: sentence.value, back: '', cloze } : { front: question.value, back: answer.value, ...(picture ? { picture, pictureOn: on } : {}) });
      box.replaceChildren(document.createTextNode(t('saved', { note })));
      setTimeout(close, DONE_MS);
    } catch (e) {
      error.textContent = e instanceof Error ? e.message : String(e);
      save.disabled = false;
    }
  };
  const press = (button: HTMLElement, run: () => void) => button.addEventListener('click', (e) => { if (isTrustedEvent(e)) run(); });
  press(cancel, close);
  press(save, () => void submit());
  press(hide, () => {
    const { selectionStart: from, selectionEnd: to, value } = sentence;
    const words = value.slice(from, to);
    const text = words.trim();
    if (!text) { error.textContent = t('emptyCloze'); return sentence.focus(); }
    const at = from + words.indexOf(text);
    sentence.value = `${value.slice(0, at)}==${text.replace(/==/g, '').replace(/\n+/g, ' ')}==${value.slice(at + text.length)}`;
    error.textContent = '';
    sentence.focus();
  });
  press(kind, () => {
    cloze = !cloze;
    error.textContent = '';
    kind.textContent = t(cloze ? 'plain' : 'cloze');
    if (cloze) { sides[0].replaceWith(clozeSide); sides[1].remove(); swap.replaceWith(hide); sentence.focus(); }
    else { clozeSide.replaceWith(...sides); hide.replaceWith(swap); question.focus(); }
  });
  press(swap, () => {
    [question.value, answer.value] = [answer.value, question.value];
    on = on === 'front' ? 'back' : 'front';
    placeImage();
  });
  // Keys must not reach the hotkeys of the page.
  for (const type of ['keydown', 'keypress', 'keyup'] as const) {
    box.addEventListener(type, (e) => {
      e.stopPropagation();
      if (type !== 'keydown' || !isTrustedEvent(e)) return;
      if (e.key === 'Escape') close();
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void submit();
    });
  }
  const host = mount(FORM_ID, box);
  question.focus();
}

export function setupCardsContent(): Handlers<ContentMessages> {
  return {
    'content/newCard': ({ picture }) => openCardForm(picture ? { picture } : { text: window.getSelection()?.toString().trim() }),
    'content/source': () => extractSourceMeta(document, normalizeUrl(location.href)),
    'content/notice': ({ text }) => showNotice(text),
  };
}
