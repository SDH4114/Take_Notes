import { afterEach, describe, expect, it } from 'vitest';
import { extractSelectionFrom } from '@/src/extract/content';
import { parseHtml, setHtml } from '@/src/core/html';

const URL_ = 'https://ex.com/dir/page.html';

function selectRanges(...ranges: Array<[Node, number, Node, number]>): Selection {
  const sel = window.getSelection()!;
  sel.removeAllRanges();
  for (const [a, ao, b, bo] of ranges) {
    const r = document.createRange();
    r.setStart(a, ao);
    r.setEnd(b, bo);
    sel.addRange(r);
  }
  return sel;
}
afterEach(() => { window.getSelection()?.removeAllRanges(); document.body.innerHTML = ''; document.title = ''; });

describe('extractSelectionFrom edge cases', () => {
  it('null selection / no ranges -> null', () => {
    expect(extractSelectionFrom(null, document, URL_)).toBeNull();
    window.getSelection()!.removeAllRanges();
    expect(extractSelectionFrom(window.getSelection(), document, URL_)).toBeNull();
  });
  it('a selection containing only an image (no text) is still saved', () => {
    document.body.innerHTML = '<p><img src="/i.png" alt="pic"></p>';
    const p = document.querySelector('p')!;
    const r = extractSelectionFrom(selectRanges([p, 0, p, 1]), document, URL_)!;
    expect(r.markdown).toBe('![pic](https://ex.com/i.png)');
  });
  it('whitespace-only selection -> null even when it spans several nodes', () => {
    document.body.innerHTML = '<p>a</p><p>  </p><p>b</p>';
    const mid = document.querySelectorAll('p')[1]!;
    expect(extractSelectionFrom(selectRanges([mid, 0, mid, 1]), document, URL_)).toBeNull();
  });
  it('a partial selection of a text node keeps only the selected characters (Cyrillic)', () => {
    document.body.innerHTML = '<p id="a">Привет, мир!</p>';
    const t = document.getElementById('a')!.firstChild!;
    expect(extractSelectionFrom(selectRanges([t, 0, t, 6]), document, URL_)!.markdown).toBe('Привет');
  });
  it('selection inside <pre> without a language keeps a plain fence; code with backticks gets a longer fence', () => {
    document.body.innerHTML = '<pre id="p">a ``` b</pre>';
    const t = document.getElementById('p')!.firstChild!;
    expect(extractSelectionFrom(selectRanges([t, 0, t, 7]), document, URL_)!.markdown).toBe('````\na ``` b\n````');
  });
  it('a selection starting in a paragraph and ending in a <pre> is not turned into one code block', () => {
    document.body.innerHTML = '<div id="d"><p id="p">text</p><pre id="c">code</pre></div>';
    const r = extractSelectionFrom(selectRanges([document.getElementById('p')!.firstChild!, 0, document.getElementById('c')!.firstChild!, 4]), document, URL_)!;
    expect(r.markdown).toContain('text');
    expect(r.markdown).toMatch(/```\ncode\n```/);
    expect(r.markdown.startsWith('```')).toBe(false);
  });
  it('the live page is not mutated and images are not loaded from the selection fragment (inert clone)', () => {
    document.body.innerHTML = '<p id="a">x <img src="/lazy.png" data-src="/real.png"> y</p>';
    const a = document.getElementById('a')!;
    const before = document.body.innerHTML;
    extractSelectionFrom(selectRanges([a, 0, a, 3]), document, URL_);
    expect(document.body.innerHTML).toBe(before);
  });
  it('highlight marks of the extension inside the selection do not leak into the saved note', () => {
    document.body.innerHTML = '<p id="a">one <mark class="tn-hl" data-tn-id="h">two</mark> three</p>';
    const a = document.getElementById('a')!;
    const r = extractSelectionFrom(selectRanges([a, 0, a, 3]), document, URL_)!;
    expect(r.html).not.toContain('tn-hl');
    expect(r.markdown).toBe('one two three');
  });
  it('source meta is attached and url is kept verbatim (with hash)', () => {
    document.body.innerHTML = '<p id="a">x</p>';
    document.title = 'Doc';
    const a = document.getElementById('a')!;
    const r = extractSelectionFrom(selectRanges([a, 0, a, 1]), document, `${URL_}#h`)!;
    expect(r.source.url).toBe(`${URL_}#h`);
    expect(r.source.title).toBe('Doc');
  });
});

describe('parseHtml / setHtml edge cases', () => {
  it('scripts in parsed html stay inert (no execution, no img loading side effects)', () => {
    (globalThis as { __pwned?: boolean }).__pwned = false;
    const tpl = parseHtml('<img src=x onerror="globalThis.__pwned=true"><script>globalThis.__pwned=true</script>');
    document.body.append(tpl.content.cloneNode(true));
    expect((globalThis as { __pwned?: boolean }).__pwned).toBe(false);
  });
  it('setHtml replaces all children and is reusable', () => {
    const el = document.createElement('div');
    el.innerHTML = '<i>old</i>text';
    setHtml(el, '<b>new</b>');
    setHtml(el, '<u>newer</u>');
    expect(el.innerHTML).toBe('<u>newer</u>');
  });
  it('table rows parse in place (template context), not dropped like in a div', () => {
    expect(parseHtml('<tr><td>1</td></tr><tr><td>2</td></tr>').content.querySelectorAll('td')).toHaveLength(2);
  });
  it('setHtml with an empty string empties the element', () => {
    const el = document.createElement('div');
    el.textContent = 'x';
    setHtml(el, '');
    expect(el.childNodes).toHaveLength(0);
  });
});
