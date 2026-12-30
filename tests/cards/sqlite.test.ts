import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createDatabase } from '@/src/cards/sqlite';

/** Read by the real SQLite that comes with Node. */
async function open(bytes: Uint8Array) {
  // Vite does not know this module yet.
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const dir = mkdtempSync(join(tmpdir(), 'tn-sqlite-'));
  writeFileSync(join(dir, 'a.db'), bytes);
  const db = new DatabaseSync(join(dir, 'a.db'), { readOnly: true });
  return { all: (sql: string) => db.prepare(sql).all() as Record<string, unknown>[], close: () => { db.close(); rmSync(dir, { recursive: true }); } };
}

const SQL = 'CREATE TABLE t (id integer primary key, text text, n integer)';
describe('createDatabase', () => {
  it.each([0, 1, 3, 200, 3000, 60000])('SQLite finds nothing wrong with %i rows', async (count) => {
    const rows = Array.from({ length: count }, (_, i) => ({ id: 1_767_000_000_000 + i * 3, values: [null, `строка ${i}`, i % 2 ? -i : i] }));
    const db = await open(createDatabase([{ name: 't', sql: SQL, rows }, { name: 'e', sql: 'CREATE TABLE e (a)', rows: [] }]));
    expect(db.all('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
    expect(db.all('SELECT count(*) c, sum(n) s FROM t')[0]!.c).toBe(count);
    if (count) expect(db.all(`SELECT * FROM t WHERE id = ${rows.at(-1)!.id}`)[0]).toEqual({ id: rows.at(-1)!.id, text: `строка ${count - 1}`, n: rows.at(-1)!.values[2] });
    db.close();
  });

  it('texts of every length around the limits of a page come back', async () => {
    const lengths = [0, 57, 58, 121, 122, 126, 127, 128, 480, 4030, 4040, 4050, 4055, 4056, 4057, 4058, 4060, 4061, 4062, 4070, 4096, 8180, 8190, 12_345, 100_000, 1_000_000];
    const rows = lengths.map((n, i) => ({ id: i + 1, values: [null, 'x'.repeat(Math.max(0, n - 1)) + (n ? 'y' : ''), n] }));
    const db = await open(createDatabase([{ name: 't', sql: SQL, rows }]));
    expect(db.all('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
    expect(db.all('SELECT text FROM t ORDER BY id').map((r) => r.text)).toEqual(rows.map((r) => r.values[1]));
    db.close();
  });
});
