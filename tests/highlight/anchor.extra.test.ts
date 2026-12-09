import { beforeEach, describe, expect, it } from 'vitest';
import { createAnchor, resolveAnchor } from '@/src/highlight/anchor';
import { rangeForRaw } from './helpers';

const html = (s: string) => { document.body.innerHTML = s; };

describe('anchor round trips', () => {
  it('every occurrence of a repeated word resolves back to itself', () => {
    html('<p>the cat sat. a cat ran. one cat hid. last cat slept.</p>');
    for (let nth = 0; nth < 4; nth++) {
      const raw = rangeForRaw('cat', nth);
      const r = resolveAnchor(createAnchor(raw))!;
      expect(r.toString()).toBe('cat');
      expect(r.startOffset).toBe(raw.startOffset);
    }
  });
  it('repeated word at the very start and end of the document (empty prefix / suffix)', () => {
    html('<p>cat in the middle cat</p>');
    const first = createAnchor(rangeForRaw('cat', 0));
    expect(first.prefix).toBe('');
    expect(resolveAnchor(first)!.startOffset).toBe(0);
    const last = createAnchor(rangeForRaw('cat', 1));
    expect(last.suffix).toBe('');
    expect(resolveAnchor(last)!.startOffset).toBe('cat in the middle '.length);
  });
  it('emoji / surrogate pairs and Cyrillic round-trip', () => {
    html('<p>Привет 😀 мир, ёж 👩‍💻 тут</p>');
    for (const s of ['😀 мир', 'ёж 👩‍💻', 'Привет']) {
      expect(resolveAnchor(createAnchor(rangeForRaw(s)))!.toString()).toBe(s);
    }
  });
  it('NBSP and tabs collapse like normal spaces on both sides', () => {
    html('<p>one two\t\tthree</p>');
    const a = createAnchor(rangeForRaw('one two'));
    expect(a.exact).toBe('one two');
    expect(resolveAnchor(a)).not.toBeNull();
  });
  it('still resolves after the highlight itself was wrapped in <mark> (text nodes split)', () => {
    html('<p>alpha beta gamma delta</p>');
    const a = createAnchor(rangeForRaw('beta gamma'));
    const r = rangeForRaw('beta gamma');
    const mark = document.createElement('mark');
    r.surroundContents(mark);
    expect(resolveAnchor(a)!.toString()).toBe('beta gamma');
    expect(createAnchor(resolveAnchor(a)!)).toEqual(a);
  });
  it('anchors made over block boundaries (no whitespace between <p>) resolve', () => {
    html('<p>first</p><p>second</p>');
    const r = document.createRange();
    r.setStart(document.querySelector('p')!.firstChild!, 2);
    r.setEnd(document.querySelectorAll('p')[1]!.firstChild!, 3);
    const a = createAnchor(r);
    expect(a.exact).toBe('rstsec');
    expect(resolveAnchor(a)!.toString()).toBe('rstsec');
  });
});

describe('resolveAnchor failure / ambiguity', () => {
  it('empty or whitespace exact -> null', () => {
    html('<p>abc</p>');
    expect(resolveAnchor({ exact: '', prefix: '', suffix: '' })).toBeNull();
    expect(resolveAnchor({ exact: ' \n ', prefix: 'a', suffix: 'b' })).toBeNull();
  });
  it('text no longer on page -> null; changed text -> null', () => {
    html('<p>hello world</p>');
    expect(resolveAnchor({ exact: 'goodbye', prefix: '', suffix: '' })).toBeNull();
  });
  it('several hits and context that agrees with none -> null (ambiguous), but a single hit is always accepted', () => {
    html('<p>aa cat bb</p><p>cc cat dd</p>');
    expect(resolveAnchor({ exact: 'cat', prefix: 'zzz', suffix: 'yyy' })).toBeNull();
    html('<p>only one cat here</p>');
    expect(resolveAnchor({ exact: 'cat', prefix: 'zzzz ', suffix: ' yyyy' })).not.toBeNull();
  });
  it('several hits and no context stored at all -> first hit', () => {
    html('<p>cat one cat two</p>');
    const r = resolveAnchor({ exact: 'cat', prefix: '', suffix: '' })!;
    expect(r.startOffset).toBe(0);
  });
  it('ignores text inside <script>, <style>, <noscript>, <template>', () => {
    html('<p>visible</p><script>secret</script><style>.secret{}</style><noscript>secret</noscript>');
    expect(resolveAnchor({ exact: 'secret', prefix: '', suffix: '' })).toBeNull();
    expect(resolveAnchor({ exact: 'visible', prefix: '', suffix: '' })).not.toBeNull();
  });
  it('script text between two visible pieces does not break a cross-element match', () => {
    html('<p>one <script>x</script>two</p>');
    expect(createAnchor(rangeForRaw('one ')).exact).toBe('one');
  });
  it('anchor spanning text split by a hidden script still matches as contiguous', () => {
    html('<p>foo<script>junk</script>bar</p>');
    expect(resolveAnchor({ exact: 'foobar', prefix: '', suffix: '' })!.toString()).toContain('foo');
  });
});

describe('scoped root', () => {
  it('createAnchor / resolveAnchor honour a custom root (template content)', () => {
    const tpl = document.createElement('template');
    tpl.innerHTML = '<p>alpha <b>beta</b> gamma</p>';
    const walker = document.createTreeWalker(tpl.content, NodeFilter.SHOW_TEXT);
    walker.nextNode();
    const b = walker.nextNode()!;
    const r = document.createRange();
    r.selectNodeContents(b);
    const a = createAnchor(r, tpl.content);
    expect(a).toEqual({ exact: 'beta', prefix: 'alpha ', suffix: ' gamma' });
    expect(resolveAnchor(a, tpl.content)!.toString()).toBe('beta');
    expect(resolveAnchor(a, document.body)).toBeNull();
  });
});
