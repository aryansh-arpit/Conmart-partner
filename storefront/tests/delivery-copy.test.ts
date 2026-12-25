import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { cityProfile, deliveryAcrossCopy, noticeText, shippingPolicyLead } from "../src/lib/city-ui";
import { rewriteDeliveryRadiusCopy, rewriteDeliveryRadiusText } from "../src/lib/delivery-copy-migrate";

test("delivery copy is built from the city name in config", () => {
  const lucknow = cityProfile("lucknow");
  const kanpur = cityProfile("kanpur");
  assert.equal(deliveryAcrossCopy(lucknow, "en"), "Delivery across Lucknow, anywhere");
  assert.equal(deliveryAcrossCopy(lucknow, "hi"), "पूरे लखनऊ में, कहीं भी डिलीवरी");
  assert.equal(deliveryAcrossCopy(lucknow, "hinglish"), "Poore Lucknow mein, kahin bhi delivery");
  assert.equal(deliveryAcrossCopy(kanpur, "en"), "Delivery across Kanpur, anywhere");
  assert.equal(noticeText(lucknow, "en"), "Check availability via pincode • Delivery across Lucknow, anywhere");
  assert.match(shippingPolicyLead(lucknow.name), /Conmart delivers across Lucknow to the pincodes it serves/);
  assert.equal(/20\s*km|within 20|radius/i.test(noticeText(lucknow, "en") + deliveryAcrossCopy(lucknow, "hi") + shippingPolicyLead("Kanpur")), false);
});

test("stored 20 km delivery strings rewrite once and leave other text alone", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-delivery-copy-"));
  const file = path.join(dir, "store.db");
  process.env.DATABASE_URL = `file:${file}`;
  process.env.ENV = "development";
  const globals = globalThis as { conmartDb?: unknown; conmartSqlite?: unknown };
  delete globals.conmartDb;
  delete globals.conmartSqlite;
  const { getSqlite } = await import("../src/lib/db/index");
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const sqlite = getSqlite();
  sqlite.prepare("UPDATE settings SET value = ? WHERE key = ?").run("Delivery within 20 km in Lucknow", "tagline");
  sqlite.prepare("UPDATE banners SET subtitle = ? WHERE id = 1").run("Delivery across Lucknow within 20 km");
  sqlite.prepare("INSERT INTO cms_pages (slug, title, body, seo_title, meta_description, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    "shipping",
    "Shipping and delivery",
    "Delivery is inside a 20 km service area of the Lucknow dark store, and only for pincodes the city desk has switched on. Each pincode has its own ETA. Nearby pincodes aim for about 45 minutes. Farther pincodes inside the radius aim for 60 to 120 minutes. The time you see after checking a pincode is the one that applies.",
    "Shipping and delivery",
    "Draft",
    "2026-12-01T00:00:00.000Z",
  );
  sqlite.prepare("UPDATE cities SET service_radius_km = 20 WHERE slug = 'lucknow'").run();
  const first = rewriteDeliveryRadiusCopy(sqlite);
  assert.ok(first.length >= 3);
  assert.equal((sqlite.prepare("SELECT value FROM settings WHERE key = 'tagline'").get() as { value: string }).value, "Delivery across Lucknow, anywhere");
  assert.equal((sqlite.prepare("SELECT subtitle FROM banners WHERE id = 1").get() as { subtitle: string }).subtitle, "Delivery across Lucknow, anywhere");
  const shipping = sqlite.prepare("SELECT body FROM cms_pages WHERE slug = 'shipping'").get() as { body: string };
  assert.match(shipping.body, /Conmart delivers across Lucknow to the pincodes it serves/);
  assert.equal(/20\s*km|inside the radius/i.test(shipping.body), false);
  assert.equal((sqlite.prepare("SELECT service_radius_km as km FROM cities WHERE slug = 'lucknow'").get() as { km: number }).km, 20);
  const second = rewriteDeliveryRadiusCopy(sqlite);
  assert.equal(second.length, 0);
  assert.equal(rewriteDeliveryRadiusText("GST invoice on every order.", [{ name: "Lucknow", nameHi: "लखनऊ" }]), "GST invoice on every order.");
});
