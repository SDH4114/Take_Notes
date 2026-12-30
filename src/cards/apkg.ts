// An Anki package: a zip with an SQLite collection (schema 11, which every Anki imports) and the pictures.
import { createZip } from '@/src/export/zip';
import { createDatabase } from './sqlite';

export interface AnkiCard {
  /** Stays the same between exports: Anki then updates the card instead of adding a second one. */
  guid: string;
  /** HTML. */
  front: string;
  back: string;
  tags: string[];
}

/** Fixed: Anki tells note types apart by this number. */
const MODEL_ID = 1_767_052_800_000;

const CSS = `.card { font-family: system-ui, sans-serif; font-size: 20px; line-height: 1.5; text-align: center; color: black; background: white; }
.card img { max-width: 100%; max-height: 60vh; }
.card pre, .card ul, .card ol, .card blockquote { text-align: left; }
.nightMode.card { color: #eee; background: #2c2c2c; }`;

const SCHEMA = {
  col: 'CREATE TABLE col (id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null, decks text not null, dconf text not null, tags text not null)',
  notes: 'CREATE TABLE notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null)',
  cards: 'CREATE TABLE cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null)',
  revlog: 'CREATE TABLE revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null)',
  graves: 'CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null)',
};

const sha1 = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text)));
const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
/** A stable positive number that fits an Anki id. */
const idOf = async (text: string) => 1_000_000_000_000 + (parseInt(hex(await sha1(text)).slice(0, 10), 16) % 500_000_000_000);

export const guidOf = async (text: string): Promise<string> => `tn${hex(await sha1(text)).slice(0, 18)}`;

export async function buildApkg(deck: string, cards: readonly AnkiCard[], media: Record<string, Uint8Array>, now = Date.now()): Promise<Blob> {
  const seconds = Math.floor(now / 1000);
  const deckId = await idOf(deck);
  const common = { mod: seconds, usn: -1 };
  const deckOf = (id: number, name: string) => ({
    ...common, id, name, desc: '', dyn: 0, conf: 1, collapsed: false, browserCollapsed: false, extendNew: 0, extendRev: 0,
    newToday: [0, 0], revToday: [0, 0], lrnToday: [0, 0], timeToday: [0, 0],
  });
  const field = (name: string, ord: number) => ({ name, ord, sticky: false, rtl: false, font: 'Arial', size: 20, media: [] });
  const model = {
    ...common, id: MODEL_ID, name: 'TakeNotes', type: 0, did: deckId, sortf: 0, tags: [], vers: [], css: CSS,
    flds: [field('Front', 0), field('Back', 1)], req: [[0, 'any', [0]]],
    tmpls: [{ name: 'Card 1', ord: 0, qfmt: '{{Front}}', afmt: '{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}', bqfmt: '', bafmt: '', did: null }],
    latexPre: '\\documentclass[12pt]{article}\n\\begin{document}\n', latexPost: '\\end{document}',
  };
  const options = {
    ...common, usn: 0, id: 1, name: 'Default', maxTaken: 60, autoplay: true, timer: 0, replayq: true, dyn: false,
    new: { bury: true, delays: [1, 10], initialFactor: 2500, ints: [1, 4, 7], order: 1, perDay: 20, separate: true },
    rev: { bury: true, ease4: 1.3, fuzz: 0.05, ivlFct: 1, maxIvl: 36500, minSpace: 1, perDay: 200 },
    lapse: { delays: [10], leechAction: 0, leechFails: 8, minInt: 1, mult: 0 },
  };
  const conf = {
    activeDecks: [1], curDeck: 1, newSpread: 0, collapseTime: 1200, timeLim: 0, estTimes: true, dueCounts: true, curModel: String(MODEL_ID),
    nextPos: cards.length + 1, sortType: 'noteFld', sortBackwards: false, addToCur: true, dayLearnFirst: false,
  };
  const notes = await Promise.all(cards.map(async (c, i) => {
    const plain = c.front.replace(/<[^>]*>/g, '').trim();
    return {
      id: now + i,
      values: [null, c.guid, MODEL_ID, seconds, -1, ` ${c.tags.join(' ')} `, `${c.front}\x1f${c.back}`, plain, parseInt(hex(await sha1(plain)).slice(0, 8), 16), 0, ''],
    };
  }));
  const db = createDatabase([
    {
      name: 'col', sql: SCHEMA.col, rows: [{
        id: 1,
        values: [null, seconds, now, now, 11, 0, 0, 0, JSON.stringify(conf), JSON.stringify({ [MODEL_ID]: model }),
          JSON.stringify({ 1: deckOf(1, 'Default'), [deckId]: deckOf(deckId, deck) }), JSON.stringify({ 1: options }), '{}'],
      }],
    },
    { name: 'notes', sql: SCHEMA.notes, rows: notes },
    { name: 'cards', sql: SCHEMA.cards, rows: notes.map((n, i) => ({ id: n.id, values: [null, n.id, deckId, 0, seconds, -1, 0, 0, i + 1, 0, 0, 0, 0, 0, 0, 0, 0, ''] })) },
    { name: 'revlog', sql: SCHEMA.revlog, rows: [] },
    { name: 'graves', sql: SCHEMA.graves, rows: [] },
  ]);
  const names = Object.keys(media);
  return createZip({
    'collection.anki2': db,
    media: JSON.stringify(Object.fromEntries(names.map((n, i) => [i, n]))),
    ...Object.fromEntries(names.map((n, i) => [String(i), media[n]!])),
  });
}
