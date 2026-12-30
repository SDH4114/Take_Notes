// Writes a small SQLite database: a few tables, rows in order of their ids, no indexes. That is all an Anki package needs,
// and a whole SQLite in WebAssembly would be larger than the extension. Format: https://www.sqlite.org/fileformat.html

export type Value = string | number | null;
export interface Table {
  name: string;
  sql: string;
  /** In ascending order of `id`. A column that is INTEGER PRIMARY KEY holds null: SQLite reads the id there. */
  rows: { id: number; values: Value[] }[];
}

const PAGE = 4096;
/** Bytes of a row that stay in a leaf page; the rest goes to overflow pages. */
const MOST = PAGE - 35;
const LEAST = Math.floor(((PAGE - 12) * 32) / 255) - 23;
const utf8 = new TextEncoder();

function varint(n: number): number[] {
  const out = [n % 128];
  for (let left = Math.floor(n / 128); left > 0; left = Math.floor(left / 128)) out.unshift((left % 128) | 0x80);
  return out;
}

/** Type code of a value and its bytes. Whole numbers only. */
function encode(v: Value): [number, Uint8Array] {
  if (v === null) return [0, new Uint8Array()];
  if (typeof v === 'string') {
    const bytes = utf8.encode(v);
    return [13 + 2 * bytes.length, bytes];
  }
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigInt64(0, BigInt(v));
  return [6, bytes];
}

function join(chunks: readonly (Uint8Array | number[])[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

function record(values: readonly Value[]): Uint8Array {
  const cells = values.map(encode);
  const types = cells.flatMap(([type]) => varint(type));
  // The header counts its own length, which may itself need one byte more.
  let size = types.length + 1;
  if (varint(size).length > 1) size = types.length + varint(size + 1).length;
  return join([varint(size), types, ...cells.map(([, bytes]) => bytes)]);
}

class File {
  pages: Uint8Array[] = [];

  add(): number {
    this.pages.push(new Uint8Array(PAGE));
    return this.pages.length;
  }

  /** A page with cells, filled from its end. `start`: where its header begins. */
  fill(page: number, kind: 'leaf' | 'inner', cells: readonly Uint8Array[], right = 0, start = 0): void {
    const bytes = this.pages[page - 1]!;
    const view = new DataView(bytes.buffer);
    const header = kind === 'leaf' ? 8 : 12;
    let end = PAGE;
    cells.forEach((cell, i) => {
      end -= cell.length;
      bytes.set(cell, end);
      view.setUint16(start + header + 2 * i, end);
    });
    if (end < start + header + 2 * cells.length) throw new Error('A database page is too full');
    bytes[start] = kind === 'leaf' ? 13 : 5;
    view.setUint16(start + 3, cells.length);
    view.setUint16(start + 5, end);
    if (kind === 'inner') view.setUint32(start + 8, right);
  }

  cell(id: number, payload: Uint8Array): Uint8Array {
    const head = [...varint(payload.length), ...varint(id)];
    if (payload.length <= MOST) return join([head, payload]);
    const wanted = LEAST + ((payload.length - LEAST) % (PAGE - 4));
    const here = wanted <= MOST ? wanted : LEAST;
    let next = 0;
    const count = Math.ceil((payload.length - here) / (PAGE - 4));
    for (let i = count - 1; i >= 0; i--) {
      const page = this.add();
      const from = here + i * (PAGE - 4);
      new DataView(this.pages[page - 1]!.buffer).setUint32(0, next);
      this.pages[page - 1]!.set(payload.subarray(from, from + PAGE - 4), 4);
      next = page;
    }
    const link = new Uint8Array(4);
    new DataView(link.buffer).setUint32(0, next);
    return join([head, payload.subarray(0, here), link]);
  }

  /** The rows as a tree of pages; returns its root. */
  tree(rows: Table['rows']): number {
    let level: { page: number; last: number }[] = [];
    let cells: Uint8Array[] = [];
    let room = PAGE - 8;
    let last = 0;
    const close = () => {
      const page = this.add();
      this.fill(page, 'leaf', cells);
      level.push({ page, last });
      [cells, room] = [[], PAGE - 8];
    };
    for (const { id, values } of rows) {
      const cell = this.cell(id, record(values));
      if (cell.length + 2 > room) close();
      cells.push(cell);
      room -= cell.length + 2;
      last = id;
    }
    if (cells.length || !level.length) close();
    // An inner cell takes at most 4 + 9 + 2 bytes.
    const fan = Math.floor((PAGE - 12) / 15);
    while (level.length > 1) {
      const next: typeof level = [];
      // Even groups: a page with only a right-most child would be damaged.
      const groups = Math.ceil(level.length / fan);
      for (let i = 0; i < groups; i++) {
        const group = level.slice(Math.floor((i * level.length) / groups), Math.floor(((i + 1) * level.length) / groups));
        const page = this.add();
        const right = group.at(-1)!;
        this.fill(page, 'inner', group.slice(0, -1).map((child) => {
          const link = new Uint8Array(4);
          new DataView(link.buffer).setUint32(0, child.page);
          return join([link, varint(child.last)]);
        }), right.page);
        next.push({ page, last: right.last });
      }
      level = next;
    }
    return level[0]!.page;
  }
}

export function createDatabase(tables: readonly Table[]): Uint8Array {
  const file = new File();
  file.add();
  const schema = tables.map((t, i) => file.cell(i + 1, record(['table', t.name, t.name, file.tree(t.rows), t.sql])));
  file.fill(1, 'leaf', schema, 0, 100);
  const first = file.pages[0]!;
  const view = new DataView(first.buffer);
  first.set(utf8.encode('SQLite format 3\0'));
  view.setUint16(16, PAGE);
  first.set([1, 1, 0, 64, 32, 32], 18); // plain journal, no reserved bytes, the fixed payload fractions
  view.setUint32(24, 1); // change counter
  view.setUint32(28, file.pages.length);
  view.setUint32(40, 1); // schema cookie
  view.setUint32(44, 4); // schema format
  view.setUint32(56, 1); // UTF-8
  view.setUint32(92, 1); // the counter the page count is valid for
  view.setUint32(96, 3_045_000);
  return join(file.pages);
}
