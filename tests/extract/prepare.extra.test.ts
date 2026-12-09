import { describe, expect, it } from 'vitest';
import { collectImageUrls, finishHtml, prepareContent, sanitizeHtml } from '@/src/extract/prepare';
import { cleanTex, replaceMath } from '@/src/extract/math';
import { parseHtml, setHtml } from '@/src/core/html';

const BASE = 'https://ex.com/a/b/page.html';
const prep = (html: string, base = BASE) => {
  const root = document.createElement('div');
  root.append(parseHtml(html).content);
  prepareContent(root, base);
  return root.innerHTML;
};

describe('images', () => {
  it('data-src beats a placeholder src; relative urls become absolute; lazy attrs are removed', () => {
    const out = prep('<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-src="../img/x.png" data-original="/no.png">');
    expect(out).toBe('<img src="https://ex.com/a/img/x.png">');
  });
  it('tiny data: placeholder without a lazy source removes the image; a big data: image is kept as is', () => {
    expect(prep('<img src="data:image/gif;base64,R0lGOD">')).toBe('');
    const big = `data:image/png;base64,${'A'.repeat(500)}`;
    expect(prep(`<img src="${big}">`)).toBe(`<img src="${big}">`);
  });
  it('empty / whitespace / missing src with no srcset removes the image', () => {
    expect(prep('<p>a<img src="  ">b<img>c<img src="">d</p>')).toBe('<p>abcd</p>');
  });
  it('srcset only: first candidate becomes src; every candidate absolute with descriptors preserved', () => {
    const out = prep('<img srcset="small.png 1x, /big.png 2x">');
    expect(out).toContain('src="https://ex.com/a/b/small.png"');
    expect(out).toContain('srcset="https://ex.com/a/b/small.png 1x, https://ex.com/big.png 2x"');
  });
  it('data-srcset replaces srcset; protocol-relative and query urls resolve', () => {
    const out = prep('<img src="//cdn.ex.com/p.png?x=1&y=2" srcset="old.png 1x" data-srcset="new.png 2x">');
    expect(out).toContain('src="https://cdn.ex.com/p.png?x=1&amp;y=2"');
    expect(out).toContain('srcset="https://ex.com/a/b/new.png 2x"');
  });
  it('an unparsable base keeps relative image out (removed) instead of throwing', () => {
    expect(() => prep('<img src="x.png">', 'not a url')).not.toThrow();
    expect(prep('<img src="x.png">', 'not a url')).toBe('');
  });
});

describe('links, noise, code', () => {
  it('links: absolute, hash-only resolved against the page, empty href dropped, javascript: removed by the sanitizer', () => {
    const out = finishHtml(prep('<a href="c.html">1</a><a href="#s">2</a><a href="  ">3</a><a href="javascript:alert(1)">4</a>'), BASE).html;
    expect(out).toContain('href="https://ex.com/a/b/c.html"');
    expect(out).toContain('href="https://ex.com/a/b/page.html#s"');
    expect(out).not.toContain('javascript:');
  });
  it('our own highlight marks are unwrapped, foreign <mark> kept; footnote refs keep their label; edit links vanish', () => {
    const out = prep('<p><mark class="tn-hl" data-tn-id="1">hi</mark> <mark>orig</mark> text<sup class="reference"><a href="#n">[1]</a></sup><span class="mw-editsection">[edit]</span><span class="noprint">x</span></p>');
    expect(out).toBe('<p>hi <mark>orig</mark> text[1]</p>');
  });
  it('code: language is added as a class on <code>; an existing language- class is not duplicated; no language -> untouched', () => {
    expect(prep('<pre class="brush:rust;">fn</pre>')).toBe('<pre class="brush:rust;"><code class="language-rust">fn</code></pre>');
    expect(prep('<pre><code class="language-py">x</code></pre>')).toBe('<pre><code class="language-py">x</code></pre>');
    expect(prep('<pre><code class="hljs">x</code></pre>')).toBe('<pre><code class="hljs">x</code></pre>');
  });
});

describe('sanitizeHtml / finishHtml', () => {
  it('removes script, style, forms, inline handlers and style attributes', () => {
    const out = sanitizeHtml('<p style="color:red" onclick="x()">a</p><script>1</script><style>p{}</style><iframe src="//e"></iframe><form><input value=1><button></button></form><object data="x"></object>');
    expect(out).toBe('<p>a</p>');
  });
  it('svg/math payloads with event handlers are neutralised', () => {
    const out = sanitizeHtml('<svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg><math><mi onmouseover="x()">y</mi></math>');
    expect(out).not.toMatch(/javascript:|onmouseover/);
  });
  it('markdown and image urls are derived from the sanitized html (blocked content never leaks into them)', () => {
    const r = finishHtml('<p>t</p><script>alert(1)</script><img src="https://ex.com/i.png"><img src="data:image/png;base64,AAAA"><img src="https://ex.com/i.png">', BASE);
    expect(r.markdown).toBe('t\n\n![](https://ex.com/i.png)![](https://ex.com/i.png)');
    expect(r.markdown).not.toContain('alert');
    expect(r.imageUrls).toEqual(['https://ex.com/i.png']);
  });
  it('collectImageUrls: only http(s), deduped, order of appearance, case-insensitive scheme', () => {
    expect(collectImageUrls('<img src="HTTP://a/1"><img src="//a/2"><img src="data:x"><img src="https://a/3"><img src="HTTP://a/1"><img>')).toEqual(['HTTP://a/1', 'https://a/3']);
  });
});

describe('math', () => {
  it.each([
    ['{\\displaystyle x^{2}}', 'x^{2}'],
    ['  {\\textstyle \\frac{1}{2}}  ', '\\frac{1}{2}'],
    ['{\\displaystyle {\\frac{a}{b}}}', '{\\frac{a}{b}}'],
    ['{\\scriptstyle a}', 'a'],
    ['{\\displaystyle}', '{\\displaystyle}'],
    ['plain', 'plain'],
    ['', ''],
  ])('cleanTex(%s)', (raw, out) => expect(cleanTex(raw)).toBe(out));

  const run = (html: string) => {
    const root = document.createElement('div');
    setHtml(root, html);
    replaceMath(root);
    return root.innerHTML;
  };
  it('KaTeX: display wrapper wins over the inner .katex (one marker, not two)', () => {
    const out = run('<span class="katex-display"><span class="katex"><annotation encoding="application/x-tex">a^2</annotation></span></span>');
    expect(out).toBe('<span class="tn-math" data-tn-math="display" data-tex="a^2">a^2</span>');
  });
  it('KaTeX inline and elements without an annotation are left alone', () => {
    expect(run('<span class="katex"><annotation encoding="application/x-tex">b</annotation></span>')).toContain('data-tn-math="inline"');
    expect(run('<span class="katex">no tex here</span>')).toBe('<span class="katex">no tex here</span>');
  });
  it('MathJax v2: rendered siblings are removed, display from the script type, other siblings kept', () => {
    const out = run('<p>keep</p><span class="MathJax_Preview">pv</span><div class="MathJax_Display">r</div><script type="math/tex; mode=display">E=mc^2</script><span>after</span>');
    expect(out).toBe('<p>keep</p><span class="tn-math" data-tn-math="display" data-tex="E=mc^2">E=mc^2</span><span>after</span>');
    expect(run('<script type="math/tex">x</script>')).toContain('data-tn-math="inline"');
  });
  it('MathJax script with empty body is left in place and does not remove its siblings\' text', () => {
    expect(run('<span>t</span><script type="math/tex">  </script>')).toContain('<span>t</span>');
  });
  it('Wikipedia: tex from the annotation, from data-mw JSON, from the fallback image alt; invalid JSON ignored', () => {
    expect(run('<span class="mwe-math-element"><math><annotation encoding="application/x-tex">{\\displaystyle a}</annotation></math></span>')).toContain('data-tex="a"');
    const mw = JSON.stringify({ body: { extsrc: 'x_1' } }).replace(/"/g, '&quot;');
    expect(run(`<span class="mwe-math-element" data-mw="${mw}"><math></math></span>`)).toContain('data-tex="x_1"');
    expect(run('<span class="mwe-math-element"><img class="mwe-math-fallback-image-inline" alt="{\\displaystyle y}"></span>')).toContain('data-tex="y"');
    expect(run('<span class="mwe-math-element" data-mw="{bad"><math></math></span>')).toContain('mwe-math-element');
    expect(run(`<span class="mwe-math-element" data-mw="${JSON.stringify({ body: { extsrc: 5 } }).replace(/"/g, '&quot;')}"></span>`)).toContain('mwe-math-element');
  });
  it('Wikipedia: block-level element and display="block" math are display; plain spans are inline', () => {
    const ann = '<annotation encoding="application/x-tex">z</annotation>';
    expect(run(`<div class="mwe-math-element"><math>${ann}</math></div>`)).toContain('data-tn-math="display"');
    expect(run(`<span class="mwe-math-element"><math display="block">${ann}</math></span>`)).toContain('data-tn-math="display"');
    expect(run(`<span class="mwe-math-element"><math>${ann}</math></span>`)).toContain('data-tn-math="inline"');
  });
  it('bare MathML with annotation; two formulas in one paragraph both converted in order', () => {
    const f = (t: string) => `<math><annotation encoding="application/x-tex">${t}</annotation></math>`;
    const out = run(`<p>${f('a')} and ${f('b')}</p>`);
    expect(out.indexOf('data-tex="a"')).toBeLessThan(out.indexOf('data-tex="b"'));
    expect(out).not.toContain('<math');
  });
  it('tex containing quotes and angle brackets is attribute-escaped, not injected', () => {
    const root = document.createElement('div');
    setHtml(root, '<math><annotation encoding="application/x-tex">a &lt; b "q" &amp; &lt;img src=x onerror=1&gt;</annotation></math>');
    replaceMath(root);
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('span')!.getAttribute('data-tex')).toBe('a < b "q" & <img src=x onerror=1>');
  });
});
