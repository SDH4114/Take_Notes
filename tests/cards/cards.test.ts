import { describe, expect, it } from 'vitest';
import { addCard, addPicture, appendText, cardText, pageHeading, readCards, withPictures } from '@/src/cards/cards';

const sides = (md: string, tags: string[] = []) => readCards(md, tags).map((c) => [c.front, c.back]);

describe('readCards', () => {
  // The same text and answers as the test in Slate (src-tauri/core/src/cards.rs): both must read cards alike.
  it('reads a note the way Slate does', () => {
    const text = '---\na: b :: c\n---\n- Столица :: Баку\n2. вода ::: water\n`std::vec` и a::b\nkey:: value\n```\nx :: y\n```\n\nЧто такое\nлинза?\n?\n- стекло\n- и свет\n\nконец';
    expect(sides(text)).toEqual([['Столица', 'Баку'], ['вода', 'water'], ['water', 'вода'], ['Что такое\nлинза?', '- стекло\n- и свет']]);
  });

  it('hidden words only in a note with the tag', () => {
    expect(sides('Свет ==быстрее== звука')).toEqual([]);
    expect(sides('Свет ==быстрее== ==звука==', ['Cards'])).toEqual([['Свет […] звука', 'Свет быстрее звука'], ['Свет быстрее […]', 'Свет быстрее звука']]);
  });

  it('an example in code is not a card', () => {
    expect(sides('Пиши `вопрос :: ответ` или `a ::: b`, а `==x==` тут', ['cards'])).toEqual([]);
    expect(sides('Что делает `a :: b`? :: зовёт `b`')).toEqual([['Что делает `a :: b`?', 'зовёт `b`']]);
  });

  // Tests with the same names and answers stand in Slate.
  it('a card begins with its own signs', () => {
    for (const [line, front] of [['**Термин** :: x', '**Термин**'], ['-273 °C :: x', '-273 °C'], ['1.5 В :: x', '1.5 В'], ['+7 :: x', '+7'], ['> - [ ] вода :: x', 'вода'], ['- **Термин** :: x', '**Термин**']] as const) {
      expect(sides(line)).toEqual([[front, 'x']]);
    }
  });

  it('a question ends where something else begins', () => {
    expect(sides('---\ntags: a\n---\nВопрос\n?\nответ')).toEqual([['Вопрос', 'ответ']]);
    expect(sides('a :: b\nВопрос\n?\nответ')).toEqual([['a', 'b'], ['Вопрос', 'ответ']]);
  });

  it('only a real fence hides cards', () => {
    expect(sides('```x``` в строке\nc :: d')).toEqual([['c', 'd']]);
    expect(sides('````\n```\na :: b\n```\n````\nc :: d')).toEqual([['c', 'd']]);
    expect(sides('```\na :: b\n```js\na :: b\n```\nc :: d')).toEqual([['c', 'd']]);
  });

  it('nothing in an empty note, in an unclosed fence, or with an empty side', () => {
    for (const md of ['', '?', '```\na :: b', 'a :: ', ' :: b', 'a\n?\n']) expect(sides(md)).toEqual([]);
  });
});

describe('cardText comes back as the same card', () => {
  it.each([
    ['Столица?', 'Баку'], ['a :: b', 'c'], ['a', 'b ::: c'], ['раз\n\nдва', 'три\nчетыре'], ['- пункт', 'x'], ['1. первый', 'x'], ['q', '?\nend'],
    ['![][img-1]', 'линза'], ['a ::', ':: b'], ['код', '```\nx\n```'],
  ])('%j / %j', (front, back) => {
    const cards = readCards(`before\n\n${cardText(front, back)}\n\nafter`);
    expect(cards).toHaveLength(1);
    const clean = (s: string) => s.split('\n').filter(Boolean).join('\n').replace(/^(?=\?$|```)|(?<=^|\s)(?=::)/gm, '\\');
    expect([cards[0]!.front, cards[0]!.back]).toEqual([clean(front), clean(back)]);
  });

  it('a tag from a page is text', () => {
    expect(cardText('Vec<T>', 'код `a<b>`')).toBe('Vec\\<T> :: код `a<b>`');
  });
});

describe('pictures of a note', () => {
  const png = 'data:image/png;base64,AAAA';
  const gif = 'data:image/gif;base64,BBBB';

  it('stand at the end, each once, and text goes above them', () => {
    const one = addPicture('Привет\n', png);
    expect(one).toEqual({ markdown: `Привет\n\n[img-1]: <${png}>\n`, label: 'img-1' });
    expect(addPicture(one.markdown, png)).toEqual(one);
    const two = addPicture(one.markdown, gif);
    expect(two.label).toBe('img-2');
    expect(appendText(two.markdown, 'ещё')).toBe(`Привет\n\nещё\n\n[img-1]: <${png}>\n[img-2]: <${gif}>\n`);
    expect(appendText('', 'x')).toBe('x\n');
  });

  it('go along with the side that shows them', () => {
    const md = `a\n\n[img-1]: <${png}>\n[img-2]: <${gif}>\n`;
    expect(withPictures('![][img-2]', md)).toBe(`![][img-2]\n\n[img-2]: <${gif}>`);
    expect(withPictures('без', md)).toBe('без');
  });
});

describe('addCard', () => {
  it('cards of one page share a heading', () => {
    const h = pageHeading('Rust :: [книга]', 'https://e.com/a (b)');
    expect(h).toBe('## [Rust : \\[книга\\]](<https://e.com/a%20(b)>)');
    const md = addCard(addCard('', h, 'a :: b'), h, 'c :: d');
    expect(md).toBe(`${h}\n\na :: b\n\nc :: d\n`);
    expect(addCard(md, '## X', 'e :: f')).toBe(`${h}\n\na :: b\n\nc :: d\n\n## X\n\ne :: f\n`);
    expect(readCards(md)).toHaveLength(2);
  });
});
