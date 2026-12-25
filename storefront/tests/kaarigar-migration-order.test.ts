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

function journal() {
  return JSON.parse(fs.readFileSync(path.join(process.cwd(), "drizzle/meta/_journal.json"), "utf8")) as {
    entries: { tag: string; when: number; idx: number }[];
  };
}

test("journal places 0035_kaarigar_quotes after 0034_guided_returns", () => {
  const entries = journal().entries;
  const tags = entries.map((entry) => entry.tag);
  for (const tag of ["0030_sla_alerts", "0031_conmart_wallet", "0032_late_delivery_fee_waiver", "0033_late_order_cancel_reasons", "0034_guided_returns", "0035_kaarigar_quotes"]) {
    assert.equal(tags.includes(tag), true, tag);
  }
  assert.equal(tags.at(-1), "0035_kaarigar_quotes");
  assert.ok(tags.indexOf("0030_sla_alerts") < tags.indexOf("0031_conmart_wallet"));
  assert.ok(tags.indexOf("0031_conmart_wallet") < tags.indexOf("0032_late_delivery_fee_waiver"));
  assert.ok(tags.indexOf("0032_late_delivery_fee_waiver") < tags.indexOf("0033_late_order_cancel_reasons"));
  assert.ok(tags.indexOf("0033_late_order_cancel_reasons") < tags.indexOf("0034_guided_returns"));
  assert.ok(tags.indexOf("0034_guided_returns") < tags.indexOf("0035_kaarigar_quotes"));
  const when = Object.fromEntries(entries.map((entry) => [entry.tag, entry.when]));
  assert.ok(when["0035_kaarigar_quotes"] > when["0034_guided_returns"]);
  const idx = Object.fromEntries(entries.map((entry) => [entry.tag, entry.idx]));
  assert.ok(idx["0035_kaarigar_quotes"] > idx["0034_guided_returns"]);
});

test("0030 through 0035 apply in sequence on a fresh database and on a database already at 0030", () => {
  const entries = journal().entries;
  const folder = path.join(process.cwd(), "drizzle");
  const fresh = new Database(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "conmart-fresh-")), "store.db"));
  fresh.pragma("foreign_keys = ON");
  for (const entry of entries) applySql(fresh, path.join(folder, `${entry.tag}.sql`));
  const freshCols = new Set((fresh.pragma("table_info(orders)") as { name: string }[]).map((row) => row.name));
  assert.equal(freshCols.has("wallet_paid_paise"), true);
  assert.equal(freshCols.has("kaarigar_code"), true);
  assert.equal(Boolean(fresh.prepare("SELECT name FROM sqlite_master WHERE name = 'wallet_accounts'").get()), true);
  assert.equal(Boolean(fresh.prepare("SELECT name FROM sqlite_master WHERE name = 'return_cases'").get()), true);
  assert.equal(Boolean(fresh.prepare("SELECT name FROM sqlite_master WHERE name = 'kaarigar_quotes'").get()), true);
  fresh.close();

  const existing = new Database(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "conmart-0030-")), "store.db"));
  existing.pragma("foreign_keys = ON");
  const stop = entries.findIndex((entry) => entry.tag === "0030_sla_alerts");
  for (const entry of entries.slice(0, stop + 1)) applySql(existing, path.join(folder, `${entry.tag}.sql`));
  const before = new Set((existing.pragma("table_info(orders)") as { name: string }[]).map((row) => row.name));
  assert.equal(before.has("kaarigar_code"), false);
  for (const entry of entries.slice(stop + 1)) applySql(existing, path.join(folder, `${entry.tag}.sql`));
  const after = new Set((existing.pragma("table_info(orders)") as { name: string }[]).map((row) => row.name));
  assert.equal(after.has("wallet_paid_paise"), true);
  assert.equal(after.has("kaarigar_code"), true);
  assert.equal(Boolean(existing.prepare("SELECT name FROM sqlite_master WHERE name = 'kaarigar_quotes'").get()), true);
  existing.close();
});
