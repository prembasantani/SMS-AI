import * as SQLite from 'expo-sqlite';

import { MIGRATIONS } from './schema';

export type Db = SQLite.SQLiteDatabase;

const DB_NAME = 'pawket.db';

let dbPromise: Promise<Db> | null = null;
let dbInstance: Db | null = null;

/** Brings a database to the latest schema, one migration per transaction. Safe to call on any version. */
export async function migrate(db: Db): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  while (version < MIGRATIONS.length) {
    const sql = MIGRATIONS[version];
    const next = version + 1;
    await db.withTransactionAsync(async () => {
      await db.execAsync(sql);
      await db.execAsync(`PRAGMA user_version = ${next}`);
    });
    version = next;
  }
}

export function openDb(): Promise<Db> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync(DB_NAME);
      try {
        await db.execAsync('PRAGMA journal_mode = WAL');
      } catch {
        // not supported by every backend (web); harmless
      }
      await db.execAsync('PRAGMA busy_timeout = 5000');
      await migrate(db);
      dbInstance = db;
      return db;
    })();
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}

/** Tests only: use an already open (and migrated) database, or null to reset. */
export function __setDbForTests(d: Db | null): void {
  dbInstance = d;
  dbPromise = d ? Promise.resolve(d) : null;
  writeChain = Promise.resolve();
}

/** Synchronous access once openDb() has resolved (App waits for it before rendering). */
export function db(): Db {
  if (!dbInstance) throw new Error('Database not open yet');
  return dbInstance;
}

/**
 * All writes go through one queue so a long sync batch and a user edit never interleave inside the same
 * SQL transaction (withTransactionAsync is not isolated from other async queries on the connection).
 */
let writeChain: Promise<unknown> = Promise.resolve();

export function write<T>(task: (db: Db) => Promise<T>, opts: { transaction?: boolean } = {}): Promise<T> {
  const run = async () => {
    const d = db();
    if (opts.transaction === false) return task(d);
    let result!: T;
    await d.withTransactionAsync(async () => {
      result = await task(d);
    });
    return result;
  };
  const p = writeChain.then(run, run);
  writeChain = p.catch(() => undefined);
  return p;
}

/** Builds "?, ?, ?" for IN lists. */
export function placeholders(n: number): string {
  return new Array(n).fill('?').join(', ');
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
