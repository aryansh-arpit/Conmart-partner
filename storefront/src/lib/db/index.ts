import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { sql, type SQL } from "drizzle-orm";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { ensureAdditive } from "../additive-migrate";
import { rewriteDeliveryRadiusCopy } from "../delivery-copy-migrate";
import { migrateTimingCopy } from "../timing-copy-migrate";
import { clearFreeDeliveryThresholds } from "../free-delivery-migrate";
import { ensurePhase2 } from "../phase2-migrate";
import * as schema from "./schema";

export type DB = BetterSQLite3Database<typeof schema>;

const globalForDb = globalThis as unknown as {
  conmartDb?: DB;
  conmartSqlite?: Database.Database;
  conmartCatalogWriteHook?: (() => void) | null;
  conmartCatalogWritesWrapped?: WeakSet<Database.Database>;
};

const CATALOG_WRITE = /^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i;
const CATALOG_TABLE = /\b(products|categories|product_categories|variants|inventory|city_prices|settings|product_images|product_groups|product_group_members|stores|cities|ops_reservations)\b/i;

export function setCatalogWriteHook(hook: (() => void) | null) {
  globalForDb.conmartCatalogWriteHook = hook;
}

function notifyCatalogWrite() {
  globalForDb.conmartCatalogWriteHook?.();
}

function wrapCatalogWrites(sqlite: Database.Database) {
  const wrapped = globalForDb.conmartCatalogWritesWrapped || new WeakSet<Database.Database>();
  globalForDb.conmartCatalogWritesWrapped = wrapped;
  if (wrapped.has(sqlite)) return;
  wrapped.add(sqlite);
  const originalPrepare = sqlite.prepare.bind(sqlite);
  sqlite.prepare = ((source: string) => {
    const stmt = originalPrepare(source);
    if (!CATALOG_WRITE.test(source) || !CATALOG_TABLE.test(source)) return stmt;
    const originalRun = stmt.run.bind(stmt);
    stmt.run = ((...args: unknown[]) => {
      const result = originalRun(...(args as Parameters<typeof stmt.run>));
      notifyCatalogWrite();
      return result;
    }) as typeof stmt.run;
    return stmt;
  }) as typeof sqlite.prepare;
  const originalExec = sqlite.exec.bind(sqlite);
  sqlite.exec = ((source: string) => {
    const result = originalExec(source);
    if (CATALOG_WRITE.test(source) && CATALOG_TABLE.test(source)) notifyCatalogWrite();
    return result;
  }) as typeof sqlite.exec;
}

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
  sqlite.pragma("busy_timeout = 5000");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite, { schema });
  // 0003_phase2 and 0004_push_tokens share timestamps with migrations a staging
  // database has already recorded (0005, and later 0006). Drizzle skips those
  // files. Create their tables first so later migrations can reference riders.
  if (tableExists(sqlite, "cities") && tableExists(sqlite, "orders")) ensurePhase2(sqlite);
  migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  ensurePhase2(sqlite);
  ensureAdditive(sqlite);
  try {
    const { hashExistingPodOtps, migratePublicPodFiles } = require("../pod-security") as typeof import("../pod-security");
    hashExistingPodOtps(sqlite);
    migratePublicPodFiles(sqlite);
  } catch (error) {
    console.error("pod security migrate", error instanceof Error ? error.message : "error");
  }
  rewriteDeliveryRadiusCopy(sqlite);
  migrateTimingCopy(sqlite);
  clearFreeDeliveryThresholds(sqlite);
  shipGuestCheckoutDefault(sqlite);
  rewriteShippingFreeDeliveryCopy(sqlite);
  wrapCatalogWrites(sqlite);
  globalForDb.conmartSqlite = sqlite;
  globalForDb.conmartDb = db;
  try {
    const { backfillHandoverAndStock } = require("../handover") as typeof import("../handover");
    backfillHandoverAndStock(sqlite);
    sqlite.exec("CREATE UNIQUE INDEX IF NOT EXISTS orders_idempotency_key ON orders (idempotency_key) WHERE idempotency_key IS NOT NULL AND idempotency_key != ''");
    const { backfillOpenReservations, closeLegacyDeductedReservations } = require("../ops/reservations") as typeof import("../ops/reservations");
    closeLegacyDeductedReservations(sqlite);
    backfillOpenReservations();
  } catch (error) {
    console.error("handover migrate", error instanceof Error ? error.message : "error");
  }
  return db;
}

function tableExists(sqlite: Database.Database, table: string): boolean {
  const row = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) as { name: string } | undefined;
  return Boolean(row);
}

/** One-time: this release ships api_guest_checkout on. Later admin changes are kept. */
function shipGuestCheckoutDefault(sqlite: Database.Database): void {
  if (!tableExists(sqlite, "settings")) return;
  const marker = sqlite.prepare("SELECT value FROM settings WHERE key = ?").get("api_guest_checkout_default_true_v1") as { value: string } | undefined;
  if (marker?.value === "done") return;
  sqlite.prepare("INSERT INTO settings (key, value) VALUES ('api_guest_checkout', 'true') ON CONFLICT(key) DO UPDATE SET value = 'true'").run();
  sqlite.prepare("INSERT INTO settings (key, value) VALUES ('api_guest_checkout_default_true_v1', 'done') ON CONFLICT(key) DO UPDATE SET value = 'done'").run();
}

/** Replace only the shipping free-delivery sentences if that CMS page is stored. */
function rewriteShippingFreeDeliveryCopy(sqlite: Database.Database): void {
  if (!tableExists(sqlite, "cms_pages")) return;
  const row = sqlite.prepare("SELECT body FROM cms_pages WHERE slug = 'shipping'").get() as { body: string } | undefined;
  if (!row?.body) return;
  const next = row.body
    .replace(/Large orders can qualify for free delivery\./g, "A delivery charge applies to every order.")
    .replace(/Arpit should confirm the ETA bands and the free-delivery threshold before launch\./g, "Arpit should confirm the ETA bands before launch. A delivery charge applies to every order.");
  if (next !== row.body) sqlite.prepare("UPDATE cms_pages SET body = ? WHERE slug = 'shipping'").run(next);
}

export function dbOpened(): boolean {
  return Boolean(globalForDb.conmartSqlite);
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
