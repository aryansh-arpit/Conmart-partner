import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { sql, type SQL } from "drizzle-orm";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { ensureAdditive } from "../additive-migrate";
import { ensurePhase2 } from "../phase2-migrate";
import * as schema from "./schema";

export type DB = BetterSQLite3Database<typeof schema>;

const globalForDb = globalThis as unknown as { conmartDb?: DB; conmartSqlite?: Database.Database };

export function databaseFile(): string {
  const url = process.env.DATABASE_URL || "file:./data/storefront.db";
  const file = url.startsWith("file:") ? url.slice("file:".length) : url;
  return file.startsWith("/") ? file : path.resolve(/*turbopackIgnore: true*/ process.cwd(), file);
}

export function getDb(): DB {
  if (globalForDb.conmartDb) return globalForDb.conmartDb;
  const file = databaseFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  ensurePhase2(sqlite);
  ensureAdditive(sqlite);
  globalForDb.conmartSqlite = sqlite;
  globalForDb.conmartDb = db;
  return db;
}

export function getSqlite(): Database.Database {
  getDb();
  if (!globalForDb.conmartSqlite) throw new Error("Database failed to open");
  return globalForDb.conmartSqlite;
}

export function many<T>(query: SQL): T[] {
  return getDb().all(query) as T[];
}

export function one<T>(query: SQL): T | undefined {
  return getDb().get(query) as T | undefined;
}

export { sql };

export function nowIso(): string {
  return new Date().toISOString();
}
