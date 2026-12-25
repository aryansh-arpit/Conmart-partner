import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import Database from "better-sqlite3";

function applySql(sqlite: Database.Database, file: string) {
  const text = fs.readFileSync(file, "utf8");
  for (const part of text.split("--> statement-breakpoint")) {
    const statement = part.trim();
    if (statement) sqlite.exec(statement);
  }
}

test("journal keeps 0004_push_tokens at its original when, in when order", () => {
  const journal = JSON.parse(fs.readFileSync(path.join(process.cwd(), "drizzle/meta/_journal.json"), "utf8")) as {
    entries: { tag: string; when: number }[];
  };
  const whens = journal.entries.map((entry) => entry.when);
  assert.ok(whens.every((value, index) => index === 0 || value >= whens[index - 1]));
  const when = Object.fromEntries(journal.entries.map((entry) => [entry.tag, entry.when]));
  assert.equal(when["0004_push_tokens"], 1795018000000);
  assert.equal(when["0005_ops_warehouse"], 1795018000000);
  assert.equal(when["0003_phase2"], 1795015000000);
  assert.equal(when["0006_ops_phase2"], 1795021000000);
  assert.ok(when["0007_banners_offers"] > when["0006_ops_phase2"]);
  assert.ok(when["0008_rider_tracking"] > when["0007_banners_offers"]);
  assert.ok(when["0018_saved_addresses"] > when["0017_order_alert_indexes"]);
  assert.ok(when["0019_fcm_push_tokens"] > when["0018_saved_addresses"]);
  const tags = journal.entries.map((entry) => entry.tag);
  assert.ok(tags.indexOf("0006_ops_phase2") < tags.indexOf("0007_banners_offers"));
  assert.ok(tags.indexOf("0003_phase2") < tags.indexOf("0004_push_tokens"));
  assert.ok(tags.indexOf("0004_push_tokens") < tags.indexOf("0005_ops_warehouse"));
});

test("a database that already has 0005 and 0006 still applies 0007 and 0008", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-mig-"));
  const file = path.join(dir, "store.db");
  const sqlite = new Database(file);
  sqlite.pragma("foreign_keys = ON");
  const folder = path.join(process.cwd(), "drizzle");
  for (const tag of ["0000_init", "0001_security", "0002_mvp", "0003_otp_index", "0005_ops_warehouse", "0006_ops_phase2"]) {
    applySql(sqlite, path.join(folder, `${tag}.sql`));
  }
  sqlite.exec(`CREATE TABLE IF NOT EXISTS __drizzle_migrations (
    id SERIAL PRIMARY KEY,
    hash text NOT NULL,
    created_at numeric
  )`);
  const insert = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
  for (const when of [1795008171912, 1795009000000, 1795012000000, 1795015000000, 1795018000000, 1795021000000]) {
    insert.run("preexisting", when);
  }
  sqlite.close();

  process.env.DATABASE_URL = `file:${file}`;
  process.env.ENV = "development";
  const { getSqlite } = await import("../src/lib/db/index");
  const db = getSqlite();
  const columns = (table: string) => new Set((db.pragma(`table_info(${table})`) as { name: string }[]).map((row) => row.name));
  assert.equal(columns("banners").has("platform"), true);
  assert.equal(columns("orders").has("drop_lat"), true);
  assert.equal(columns("orders").has("offer_expires_at"), true);
  assert.equal(columns("cities").has("eta_config"), true);
  for (const table of ["push_tokens", "fcm_push_tokens", "riders", "warehouses", "rider_offers", "custom_requests", "ops_warehouses", "ops_reservations"]) {
    assert.equal(Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)), true, table);
  }
  assert.equal(columns("ops_warehouses").has("store_id"), true);
  const applied = db.prepare("SELECT created_at as at FROM __drizzle_migrations ORDER BY created_at").all() as { at: number }[];
  assert.equal(applied.filter((row) => row.at === 1795018000000).length, 1);
  assert.equal(applied.filter((row) => row.at === 1795021000000).length, 1);
  assert.equal(applied.some((row) => row.at === 1795020000000), false);
  assert.equal(applied.some((row) => row.at === 1795022000000), true);
  assert.equal(applied.some((row) => row.at === 1795023000000), true);
  const kept = db.prepare("SELECT name FROM sqlite_master WHERE name = 'ops_grns'").get();
  assert.ok(kept);
});
