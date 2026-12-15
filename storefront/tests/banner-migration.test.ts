import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import Database from "better-sqlite3";
import { linkKindOf } from "../src/lib/home-feed";

function applySql(sqlite: Database.Database, file: string) {
  const text = fs.readFileSync(file, "utf8");
  for (const part of text.split("--> statement-breakpoint")) {
    const statement = part.trim();
    if (statement) sqlite.exec(statement);
  }
}

test("0007 and 0008 keep the staging banners, coupon, and notification template", async () => {
  const migration = fs.readFileSync(path.join(process.cwd(), "drizzle/0007_banners_offers.sql"), "utf8");
  assert.equal(/CREATE TABLE(?! IF NOT EXISTS)\s+[`']?(banners|coupons|notification_templates)/i.test(migration), false);
  assert.equal(/DROP TABLE/i.test(migration), false);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-banners-"));
  const file = path.join(dir, "store.db");
  const sqlite = new Database(file);
  sqlite.pragma("foreign_keys = ON");
  const folder = path.join(process.cwd(), "drizzle");
  // Schema through 0006, matching staging 60f1042. banners/coupons/notification_templates come from 0000.
  for (const tag of ["0000_init", "0001_security", "0002_mvp", "0003_otp_index", "0005_ops_warehouse", "0006_ops_phase2"]) {
    applySql(sqlite, path.join(folder, `${tag}.sql`));
  }
  const before = sqlite.prepare("SELECT name FROM pragma_table_info('banners')").all() as { name: string }[];
  assert.deepEqual(before.map((column) => column.name), ["id", "title", "subtitle", "image_url", "href", "sort_order", "active", "city_id"]);

  sqlite.prepare("INSERT INTO cities (slug, name, enabled) VALUES ('lucknow', 'Lucknow', 1)").run();
  const cityId = 1;
  const banners = [
    ["Construction materials, Lucknow.", "Cement, steel, sand, bricks, tiles. ETA depends on your pincode.", "/c/cement-and-binders", 0, 1],
    ["GST invoice on every order.", "For contractors who need the bill with the material.", "/search?q=cement", 1, 1],
    ["One cart for the whole site.", "Plumbing, electrical, paint, tools. Check your pincode first.", "/", 2, 0],
  ] as const;
  const insertBanner = sqlite.prepare("INSERT INTO banners (title, subtitle, image_url, href, sort_order, active, city_id) VALUES (?, ?, NULL, ?, ?, ?, NULL)");
  for (const row of banners) insertBanner.run(row[0], row[1], row[2], row[3], row[4]);
  sqlite.prepare("INSERT INTO coupons (code, type, value, active, used_count) VALUES ('YUSUF50', 'percent', 150, 1, 0)").run();
  sqlite.prepare("INSERT INTO notification_templates (key, channel, name, body, active) VALUES ('order_placed_customer', 'sms', 'Order placed SMS', 'Conmart: Order {{number}}', 1)").run();
  sqlite.prepare(
    `INSERT INTO orders (number, public_token, city_id, address_line, pincode, payment_method, subtotal_paise, total_paise, created_at, updated_at)
     VALUES ('CM10001', 'keep-me', ?, '12 Gomti Nagar', '226010', 'cod', 1000, 1000, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
  ).run(cityId);
  sqlite.exec(`CREATE TABLE IF NOT EXISTS __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)`);
  const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
  for (const when of [1795008171912, 1795009000000, 1795012000000, 1795015000000, 1795018000000, 1795021000000]) {
    record.run("preexisting", when);
  }
  sqlite.close();

  const globals = globalThis as { conmartDb?: unknown; conmartSqlite?: unknown };
  delete globals.conmartDb;
  delete globals.conmartSqlite;
  process.env.DATABASE_URL = `file:${file}`;
  process.env.ENV = "development";
  const { getSqlite } = await import("../src/lib/db/index");
  const { homePayload } = await import("../src/lib/home-feed");
  const db = getSqlite();
  const rows = db.prepare(
    `SELECT id, title, subtitle, href, sort_order as sortOrder, active, city_id as cityId,
            cta_label as ctaLabel, platform, city_slugs as citySlugs, starts_at as startsAt, ends_at as endsAt
     FROM banners ORDER BY id`,
  ).all() as {
    id: number;
    title: string;
    subtitle: string;
    href: string;
    sortOrder: number;
    active: number;
    cityId: number | null;
    ctaLabel: string;
    platform: string;
    citySlugs: string;
    startsAt: string | null;
    endsAt: string | null;
  }[];
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((row) => [row.id, row.title, row.href, row.sortOrder, row.active]), banners.map((row, index) => [index + 1, row[0], row[2], row[3], row[4]]));
  for (const row of rows) {
    assert.equal(row.cityId, null);
    assert.equal(row.platform, "both");
    assert.equal(row.citySlugs, "");
    assert.equal(row.ctaLabel, "");
    assert.equal(row.startsAt, null);
    assert.equal(row.endsAt, null);
  }
  assert.equal(linkKindOf(rows[0].href).kind, "category");
  assert.equal(linkKindOf(rows[0].href).value, "cement-and-binders");
  assert.equal(linkKindOf(rows[1].href).kind, "url");
  assert.equal(linkKindOf(rows[2].href).kind, "url");

  const coupon = db.prepare(
    "SELECT code, type, value, active, show_on_home as showOnHome, display_title as displayTitle, description, city_slugs as citySlugs FROM coupons",
  ).get() as { code: string; type: string; value: number; active: number; showOnHome: number; displayTitle: string; description: string; citySlugs: string };
  assert.deepEqual(coupon, { code: "YUSUF50", type: "percent", value: 150, active: 1, showOnHome: 0, displayTitle: "", description: "", citySlugs: "" });
  const template = db.prepare("SELECT key, body, active FROM notification_templates").get() as { key: string; body: string; active: number };
  assert.equal(template.key, "order_placed_customer");
  assert.equal(template.active, 1);
  assert.match(template.body, /Order \{\{number\}\}/);
  const order = db.prepare("SELECT number, total_paise as total, drop_approximate as approximate FROM orders").get() as { number: string; total: number; approximate: number };
  assert.deepEqual(order, { number: "CM10001", total: 1000, approximate: 1 });

  const web = homePayload("lucknow", "web", false);
  assert.deepEqual(web.banners.map((banner) => banner.title), [banners[0][0], banners[1][0]]);
  assert.equal(web.banners[0].ctaLink, "/c/cement-and-binders");
  assert.equal(web.banners[0].ctaLabel, "");
  assert.equal(web.offers.length, 0);
  const app = homePayload("lucknow", "app", true);
  assert.equal(app.banners.length, 2);
  assert.equal(app.banners[0].imageUrl, "");
  assert.equal(app.offers.length, 0);
});
