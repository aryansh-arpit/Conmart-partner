import type Database from "better-sqlite3";

const MARKER = "free_delivery_cleared_v1";

function tableExists(sqlite: Database.Database, table: string): boolean {
  const row = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) as { name: string } | undefined;
  return Boolean(row);
}

/** Clear stored free-delivery thresholds. Existing orders keep their charged delivery_paise. */
export function clearFreeDeliveryThresholds(sqlite: Database.Database): number {
  if (!tableExists(sqlite, "cities")) return 0;
  const cols = new Set((sqlite.prepare("PRAGMA table_info(cities)").all() as { name: string }[]).map((column) => column.name));
  if (!cols.has("free_delivery_above_paise")) return 0;
  const result = sqlite.prepare("UPDATE cities SET free_delivery_above_paise = NULL WHERE free_delivery_above_paise IS NOT NULL").run();
  if (tableExists(sqlite, "settings")) {
    sqlite.prepare("INSERT INTO settings (key, value) VALUES (?, 'done') ON CONFLICT(key) DO UPDATE SET value = 'done'").run(MARKER);
    sqlite.prepare("INSERT INTO settings (key, value) VALUES ('distance_fee_engine', 'false') ON CONFLICT(key) DO NOTHING").run();
  }
  return Number(result.changes || 0);
}
