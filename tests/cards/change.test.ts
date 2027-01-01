import { describe, expect, it } from 'vitest';
import { changeCard, clozeText, findCards, readCards } from '@/src/cards/cards';

const at = (md: string, i = 0) => findCards(md)[i]!;

describe('a card in the text of its note', () => {
  it('knows its kind and its lines', () => {
    const md = 'a :: b\n\nc ::: d\n\nwhat\n?\nthat\nand this\n\nIt is ==hidden== here';
    // Hidden words are cards only in a note of cards: marks are ordinary elsewhere.
    const cards = ['cards'];
    expect(findCards(md, cards).map((c) => [c.kind, c.from, c.to, !!c.flip])).toEqual([
      ['line', 0, 0, false], ['both', 2, 2, false], ['both', 2, 2, true], ['block', 4, 7, false], ['cloze', 9, 9, false],
    ]);
    expect(readCards(md, cards)).toHaveLength(5);
    expect(readCards(md)).toHaveLength(4);
  });
  it('gets other words, and its neighbours and list mark stay', () => {
    expect(changeCard('x\n- a :: b\ny', [], at('x\n- a :: b\ny'), { front: 'q', back: 'w' })).toBe('x\n- q :: w\ny');
    expect(changeCard('a ::: b', [], at('a ::: b'), { front: 'q', back: 'w' })).toBe('q ::: w');
    const md = 'one\n\na\n?\nb\n\ntwo';
    expect(changeCard(md, [], at(md), { front: 'q', back: 'w\ne' })).toBe('one\n\nq\n?\nw\ne\n\ntwo');
  });
  it('two lines in an answer make it a block apart from its neighbours', () => {
    const out = changeCard('p :: r\na :: b\nc :: d', [], at('p :: r\na :: b\nc :: d', 1), { front: 'a', back: 'b\nmore' })!;
    expect(readCards(out)).toEqual([{ front: 'p', back: 'r' }, { front: 'a', back: 'b\nmore' }, { front: 'c', back: 'd' }]);
  });
  it('goes without leaving two empty lines', () => {
    expect(changeCard('a\n\nq :: w\n\nb', [], at('a\n\nq :: w\n\nb'), null)).toBe('a\n\nb');
  });
  it('is found after the note moved, the nearest of two equal; a card that is gone is not guessed', () => {
    expect(changeCard('new\nnew\na :: b', [], at('a :: b'), null)).toBe('new\nnew');
    const two = 'a :: b\n\ntext\n\na :: b';
    expect(changeCard(two, [], at(two, 1), { front: 'z', back: 'b' })).toBe('a :: b\n\ntext\n\nz :: b');
    expect(changeCard('a :: changed', [], at('a :: b'), null)).toBeNull();
    expect(changeCard('a :: b', [], at('a :: b'), { front: ' ', back: 'b' })).toBeNull();
  });
  it('a sentence with hidden words', () => {
    expect(clozeText('The ==light==\nturns')).toBe('The ==light== turns');
    expect(clozeText('nothing')).toBe('');
    expect(readCards(clozeText('The ==light== turns'), ['cards'])).toHaveLength(1);
  });
  it('code with :: in it stays as it was written', () => {
    const md = 'Path in C++? :: `std :: vec` or `a::b`';
    expect(changeCard(md, [], at(md), { front: 'Path?', back: '`std :: vec` or `a::b`' })).toBe('Path? :: `std :: vec` or `a::b`');
    expect(readCards('Path? :: `std :: vec` or `a::b`')).toHaveLength(1);
  });
});
