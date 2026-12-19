import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema.js';

export type DrizzleDb = BetterSQLite3Database<typeof schema>;

export interface DbClient {
  sqlite: Database.Database;
  db: DrizzleDb;
  close: () => void;
}

const defaultMigrationsFolder = join(dirname(fileURLToPath(import.meta.url)), 'migrations');

/**
 * Opens the SQLite database, enables WAL + foreign keys, and applies pending Drizzle migrations.
 * Synchronous by design so event sequencing and transactions execute atomically without await gaps.
 */
export function createDbClient(
  dbPath: string,
  migrationsFolder: string = defaultMigrationsFolder
): DbClient {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }

  const sqlite = new Database(dbPath);
  if (dbPath !== ':memory:') {
    sqlite.pragma('journal_mode = WAL');
  }
  sqlite.pragma('foreign_keys = ON');

  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder });

  return {
    sqlite,
    db,
    close: () => sqlite.close(),
  };
}
