import { describe, expect, it } from 'vitest';
import { detectCodeLanguage, htmlToMarkdown } from '@/src/markdown';

const base = 'https://example.com/docs/page.html';
const md = (html: string) => htmlToMarkdown(html, base);

describe('tables', () => {
  it('simple thead table becomes a pipe table with a separator row', () => {
    const out = md('<table><thead><tr><th>A</th><th>C</th></tr></thead><tbody><tr><td>a</td><td>x</td></tr></tbody></table>');
    expect(out).toBe('| A | C |\n| --- | --- |\n| a | x |');
  });
  it('pipes inside cells are escaped', () => {
    const out = md('<table><thead><tr><th>A|B</th><th>C</th></tr></thead><tbody><tr><td>a|b</td><td>x</td></tr></tbody></table>');
    expect(out).toContain('| A\\|B | C |');
    expect(out).toContain('| a\\|b | x |');
  });
  it('table whose first row is plain <td> falls back to HTML (no header row to promote)', () => {
    expect(md('<table><tr><td>a</td><td>b</td></tr></table>')).toBe('<table><tbody><tr><td>a</td><td>b</td></tr></tbody></table>');
  });
  it('colspan / rowspan / nested tables / block content in cells fall back to HTML and keep span attributes only', () => {
    expect(md('<table><thead><tr><th colspan="2" class="x" style="color:red">h</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>'))
      .toBe('<table><thead><tr><th colspan="2">h</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>');
    expect(md('<table><thead><tr><th>h</th></tr></thead><tbody><tr><td><p>a</p><p>b</p></td></tr></tbody></table>')).toMatch(/^<table>/);
  });
  it('HTML table fallback strips event handlers and unknown attributes', () => {
    const out = md('<table><tr><td onclick="evil()" data-x="1" id="i">a</td></tr></table>');
    expect(out).not.toMatch(/onclick|data-x|id=/);
  });
  it('HTML fallback keeps href/src/alt inside cells', () => {
    expect(md('<table><tr><td><a href="/x" target="_blank">l</a></td></tr></table>')).toContain('<a href="/x">l</a>');
  });
});

describe('code', () => {
  it('blank lines inside a fenced block survive the global blank-line collapsing', () => {
    expect(md('<pre>a\n\n\n\nb</pre>')).toBe('```\na\n\n\n\nb\n```');
  });
  it('3+ blank lines between paragraphs collapse to one', () => {
    expect(md('<p>x</p><p></p><p></p><p>y</p>')).toBe('x\n\ny');
  });
  it('inline code with < or backticks is not escaped / uses a longer delimiter', () => {
    const out = md('<p>use <code>a &lt; b</code> and <code>x`y</code></p>');
    expect(out).toContain('`a < b`');
    expect(out).toContain('``x`y``');
  });
  it('language classes: language-text / plaintext produce no language, symbols like c++ are kept lower-case', () => {
    expect(md('<pre><code class="language-text">x</code></pre>')).toBe('```\nx\n```');
    expect(md('<pre><code class="language-C++">x</code></pre>')).toBe('```c++\nx\n```');
    expect(md('<pre><code class="lang-NONE">x</code></pre>')).toBe('```\nx\n```');
  });
  it('detectCodeLanguage: data-lang and ancestor classes; code child wins over nothing', () => {
    const d = document.createElement('div');
    d.innerHTML = '<div class="highlight-source-rust"><div><pre id="a">x</pre></div></div><pre id="b" data-lang="Go">y</pre><pre id="c">z</pre>';
    expect(detectCodeLanguage(d.querySelector('#a')!)).toBe('rust');
    expect(detectCodeLanguage(d.querySelector('#b')!)).toBe('go');
    expect(detectCodeLanguage(d.querySelector('#c')!)).toBe('');
  });
  it('a code block containing a 4-backtick run gets a 5-backtick fence', () => {
    expect(md('<pre>````\nx</pre>').startsWith('`````\n')).toBe(true);
  });
  it('a ``` line inside a longer fence does not end it for the blank-line collapser', () => {
    expect(md('<pre>````\n```\n\n\n\nx\n````</pre>')).toContain('```\n\n\n\nx');
  });
});

describe('text, escaping, lists', () => {
  it('literal < becomes &lt; so page text cannot turn into live HTML', () => {
    const out = md('<p>&lt;img src=x onerror=alert(1)&gt;</p>');
    expect(out).not.toContain('<img');
    expect(out).toContain('&lt;img');
  });
  it('Markdown-significant characters in text are escaped', () => {
    expect(md('<p>a*b_c</p>')).toBe('a\\*b\\_c');
  });
  it('nested ul/ol keep structure and order', () => {
    const out = md('<ul><li>a<ul><li>b<ol><li>c</li><li>d</li></ol></li></ul></li><li>e</li></ul>');
    expect(out.split('\n').map((l) => l.trim())).toEqual(['-   a', '-   b', '1.  c', '2.  d', '-   e'].map((l) => l.trim()));
    expect(out.split('\n')[2]!.search(/\S/)).toBeGreaterThan(out.split('\n')[1]!.search(/\S/));
  });
  it('ordered list honours the start attribute', () => {
    expect(md('<ol start="3"><li>x</li><li>y</li></ol>')).toMatch(/^3\.\s+x\n4\.\s+y$/);
  });
  it('task list checkboxes', () => {
    const out = md('<ul><li><input type="checkbox" checked> done</li><li><input type="checkbox"> todo</li></ul>');
    expect(out).toMatch(/\[x\]\s+done/);
    expect(out).toMatch(/\[ \]\s+todo/);
  });
  it('strikethrough via s and del, double tilde', () => {
    expect(md('<p><s>a</s> <del>b</del></p>')).toBe('~~a~~ ~~b~~');
  });
  it('nested blockquotes and hr', () => {
    expect(md('<blockquote><p>q1</p><blockquote><p>q2</p></blockquote></blockquote>')).toContain('> > q2');
    expect(md('<p>a</p><hr><p>b</p>')).toBe('a\n\n* * *\n\nb');
  });
  it('empty input -> empty string; Cyrillic preserved', () => {
    expect(md('')).toBe('');
    expect(md('<h1>Заголовок</h1><p>Ёжик</p>')).toBe('# Заголовок\n\nЁжик');
  });
});

describe('links and images', () => {
  it('relative links resolved against base, parens percent-encoded, Cyrillic percent-encoded', () => {
    expect(md('<a href="/x(1).html">t</a>')).toBe('[t](https://example.com/x%281%29.html)');
    expect(md('<a href="https://e.com/ы">с</a>')).toBe('[с](https://e.com/%D1%8B)');
  });
  it('same-page anchors and non-web schemes become plain text; mailto stays a link', () => {
    expect(md('<p><a href="#frag">same</a> <a href="page.html#sec">same2</a> <a href="javascript:alert(1)">js</a> <a href="mailto:a@b.c">m</a></p>'))
      .toBe('same same2 js [m](mailto:a@b.c)');
  });
  it('anchor to another page with a fragment keeps the fragment', () => {
    expect(md('<a href="other.html#sec">o</a>')).toBe('[o](https://example.com/docs/other.html#sec)');
  });
  it('empty links disappear; links with only an image keep the image', () => {
    expect(md('<p>x<a href="/y"></a></p>')).toBe('x');
    expect(md('<a href="/y"><img src="a.png"></a>')).toBe('[![](https://example.com/docs/a.png)](https://example.com/y)');
  });
  it('images: alt brackets and newlines cleaned, data: and src-less dropped, protocol-relative resolved', () => {
    expect(md('<p><img src="a.png" alt="x [y]\nz"></p>')).toBe('![x y z](https://example.com/docs/a.png)');
    expect(md('<p><img src="data:image/png;base64,AA"><img alt="nosrc"></p>')).toBe('');
    expect(md('<img src="//cdn.com/p.png">')).toBe('![](https://cdn.com/p.png)');
  });
  it('image URL with parentheses stays a valid single link', () => {
    expect(md('<img src="/a/Foo_(bar).jpg">')).toBe('![](https://example.com/a/Foo_%28bar%29.jpg)');
  });
});

describe('math markers', () => {
  it('inline: whitespace collapsed; empty tex dropped; display: own block', () => {
    expect(md('<p><span data-tn-math="inline" data-tex="a\n   b">z</span></p>')).toBe('$a b$');
    expect(md('<p>x<span data-tn-math="inline" data-tex="  ">z</span>y</p>')).toBe('xy');
    expect(md('<p>a</p><span data-tn-math="display" data-tex="x^2">z</span><p>b</p>')).toBe('a\n\n$$\nx^2\n$$\n\nb');
  });
  it('tex with underscores, stars and backslashes is not escaped', () => {
    expect(md('<p><span data-tn-math="inline" data-tex="a_1 * b_2 \\alpha">z</span></p>')).toBe('$a_1 * b_2 \\alpha$');
  });
  it('falls back to text content when data-tex is missing', () => {
    expect(md('<p><span data-tn-math="inline">x+1</span></p>')).toBe('$x+1$');
  });
});
