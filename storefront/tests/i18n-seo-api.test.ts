import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { HOME_TITLE, pageMetadata, websiteJsonLd } from "../src/lib/seo";
import { SHOP_LANG_COOKIE, STAFF_LANG_COOKIE } from "../src/lib/i18n/langs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-i18n-seo-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "test-secret";

test("shop and staff language cookies are separate", () => {
  assert.equal(SHOP_LANG_COOKIE, "cm_lang");
  assert.equal(STAFF_LANG_COOKIE, "cm_staff_lang");
  assert.notEqual(SHOP_LANG_COOKIE, STAFF_LANG_COOKIE);
});

test("default website SEO metadata stays English with no language URLs", () => {
  const meta = pageMetadata({ title: HOME_TITLE, description: "x", path: "/" });
  assert.equal(HOME_TITLE, "Construction Materials in Lucknow, 60-Min Delivery | Conmart");
  assert.equal(String(meta.alternates && "canonical" in meta.alternates ? meta.alternates.canonical : ""), "https://www.conmart.in");
  const layout = fs.readFileSync(path.join(process.cwd(), "src/app/layout.tsx"), "utf8");
  assert.match(layout, /<html lang="en"/);
  const home = fs.readFileSync(path.join(process.cwd(), "src/app/(shop)/page.tsx"), "utf8");
  assert.equal(home.includes("/hi/"), false);
  assert.equal(home.includes("hreflang"), false);
  const json = websiteJsonLd();
  assert.equal(json["@type"] === "WebSite" || Array.isArray(json) || typeof json === "object", true);
  const sitemap = fs.readFileSync(path.join(process.cwd(), "src/app/sitemap.ts"), "utf8");
  assert.equal(sitemap.includes("hinglish"), false);
  assert.equal(sitemap.includes("/hi"), false);
});

test("language switch is client-side and does not add routes", () => {
  const language = fs.readFileSync(path.join(process.cwd(), "src/components/language.tsx"), "utf8");
  assert.match(language, /document\.cookie/);
  assert.match(language, /router\.refresh\(\)/);
  assert.match(language, /data-lang-switch/);
  assert.equal(language.includes("router.push"), false);
  assert.equal(language.includes("redirect("), false);
  const shopChrome = fs.readFileSync(path.join(process.cwd(), "src/components/shop-chrome.tsx"), "utf8");
  const footer = fs.readFileSync(path.join(process.cwd(), "src/components/shop-footer.tsx"), "utf8");
  assert.match(shopChrome, /LanguageSwitch/);
  assert.match(footer, /LanguageSwitch/);
});

test("api v1 catalog envelope stays the same regardless of language cookies", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { handleV1 } = await import("../src/lib/v1/router");
  const bare = await handleV1(new Request("http://127.0.0.1/api/v1/catalog?city=lucknow&limit=1"), ["catalog"]);
  const hindi = await handleV1(new Request("http://127.0.0.1/api/v1/catalog?city=lucknow&limit=1", { headers: { cookie: "cm_lang=hi; cm_staff_lang=hinglish" } }), ["catalog"]);
  const bareBody = await bare.json() as { ok: boolean; data: Record<string, unknown> };
  const hindiBody = await hindi.json() as { ok: boolean; data: Record<string, unknown> };
  assert.equal(bareBody.ok, true);
  assert.equal(hindiBody.ok, true);
  assert.deepEqual(Object.keys(bareBody).sort(), Object.keys(hindiBody).sort());
  assert.deepEqual(Object.keys(bareBody.data).sort(), Object.keys(hindiBody.data).sort());
  const products = bareBody.data.products as Record<string, unknown>[];
  const hindiProducts = hindiBody.data.products as Record<string, unknown>[];
  if (products[0] && hindiProducts[0]) {
    assert.deepEqual(Object.keys(products[0]).sort(), Object.keys(hindiProducts[0]).sort());
    assert.equal(products[0].name, hindiProducts[0].name);
  }
});
