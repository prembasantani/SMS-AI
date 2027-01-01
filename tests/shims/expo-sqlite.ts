/**
 * Test-only stand-in for expo-sqlite, backed by Node's built-in node:sqlite. Covers the subset of the
 * SQLiteDatabase API that src/db uses. Aliased in vitest.config.mts.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');

type Param = string | number | null | bigint | Uint8Array;
type Args = unknown[];

function bind(args: Args): { named?: Record<string, Param>; list: Param[] } {
  const norm = (v: unknown): Param => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : (v as Param));
  if (args.length === 1 && Array.isArray(args[0])) return { list: (args[0] as unknown[]).map(norm) };
  if (args.length === 1 && args[0] !== null && typeof args[0] === 'object' && !(args[0] instanceof Uint8Array)) {
    const named: Record<string, Param> = {};
    for (const [k, v] of Object.entries(args[0] as Record<string, unknown>)) named[k] = norm(v);
    return { named, list: [] };
  }
  return { list: args.map(norm) };
}

const plain = <T>(row: unknown): T => ({ ...(row as object) }) as T;

export class SQLiteDatabase {
  readonly raw: InstanceType<typeof DatabaseSync>;
  constructor(path = ':memory:') {
    this.raw = new DatabaseSync(path);
  }
  private stmt(sql: string, args: Args) {
    const s = this.raw.prepare(sql);
    const { named, list } = bind(args);
    return { s, params: named ? [named] : list };
  }
  async execAsync(sql: string): Promise<void> {
    this.raw.exec(sql);
  }
  async runAsync(sql: string, ...args: Args): Promise<{ changes: number; lastInsertRowId: number }> {
    const { s, params } = this.stmt(sql, args);
    const r = s.run(...(params as Param[]));
    return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
  }
  async getFirstAsync<T>(sql: string, ...args: Args): Promise<T | null> {
    const { s, params } = this.stmt(sql, args);
    const r = s.get(...(params as Param[]));
    return r === undefined ? null : plain<T>(r);
  }
  async getAllAsync<T>(sql: string, ...args: Args): Promise<T[]> {
    const { s, params } = this.stmt(sql, args);
    return s.all(...(params as Param[])).map((r) => plain<T>(r));
  }
  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    this.raw.exec('BEGIN');
    try {
      await task();
      this.raw.exec('COMMIT');
    } catch (e) {
      this.raw.exec('ROLLBACK');
      throw e;
    }
  }
  async prepareAsync(sql: string) {
    const s = this.raw.prepare(sql);
    return {
      executeAsync: async (...args: Args) => {
        const { named, list } = bind(args);
        const r = named ? s.run(named) : s.run(...list);
        return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
      },
      finalizeAsync: async () => undefined,
    };
  }
  async closeAsync(): Promise<void> {
    this.raw.close();
  }
}

export async function openDatabaseAsync(_name: string): Promise<SQLiteDatabase> {
  return new SQLiteDatabase(':memory:');
}
