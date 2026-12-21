import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  analyticsIdsFromEnv,
  analyticsPayloads,
  analyticsScripts,
  dispatchAnalytics,
  flushAnalytics,
  inrFromPaise,
  resetAnalyticsQueue,
  trackSearch,
  type AnalyticsIds,
  type AnalyticsSink,
} from "../src/lib/analytics";
import {
  buildGoogleRss,
  buildMetaCsv,
  escapeCsv,
  escapeXml,
  FEED_CACHE_CONTROL,
  FEED_IMAGE_RULES,
  formatFeedPrice,
  googleAvailability,
  metaAvailability,
  selectFeedRows,
  type RawFeedRow,
} from "../src/lib/catalog-feeds";
import {
  captureLandingIntent,
  emptyIntent,
  humanizeIntentToken,
  INTENT_LIMITS,
  readIntent,
  recommendationFocus,
  recommendFromCatalog,
  recordCategoryView,
  recordProductView,
  recordSearch,
  type IntentStore,
  type ViewedProduct,
} from "../src/lib/intent";
import { BUILTIN_SYNONYM_GROUPS } from "../src/lib/search-synonyms";
import type { SearchIndexPayload, SearchIndexProduct } from "../src/lib/search-index-query";
import { Analytics } from "../src/components/analytics";
import { GrowthShelves } from "../src/components/growth-shelves";

const OFF: AnalyticsIds = { metaPixelId: "", ga4MeasurementId: "", googleAdsId: "" };
const ON: AnalyticsIds = { metaPixelId: "1234567890123", ga4MeasurementId: "G-TEST1234", googleAdsId: "AW-123456789" };

function calls() {
  const meta: unknown[][] = [];
  const google: unknown[][] = [];
  const sink: AnalyticsSink = {
    fbq: (...args) => meta.push(args),
    gtag: (...args) => google.push(args),
  };
  return { meta, google, sink };
}

function memory(): IntentStore {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

function row(partial: Partial<RawFeedRow> & Pick<RawFeedRow, "id" | "slug" | "name">): RawFeedRow {
  return {
    summary: partial.summary ?? partial.name,
    brand: partial.brand ?? "Ebco",
    pricePaise: partial.pricePaise ?? 45000,
    qty: partial.qty ?? 4,
    image: partial.image === undefined ? "https://cdn.example.com/p.jpg" : partial.image,
    productType: partial.productType ?? "Kitchen Hardware",
    ...partial,
  };
}

function viewed(id: number, name = `Product ${id}`): Omit<ViewedProduct, "at"> {
  return {
    id,
    slug: `product-${id}`,
    name,
    brand: "Ebco",
    categoryName: "Kitchen Hardware",
    categorySlug: "kitchen-hardware",
    pricePaise: 45000,
    comparePaise: null,
    image: "/uploads/p.jpg",
    variantId: id,
    qty: 3,
    listing: "priced",
  };
}

function indexProduct(partial: Pick<SearchIndexProduct, "id" | "slug" | "name" | "haystack"> & Partial<SearchIndexProduct>): SearchIndexProduct {
  return {
    brand: "Ebco",
    sku: "SKU",
    categorySlugs: ["kitchen-hardware"],
    categoryName: "Kitchen Hardware",
    pricePaise: 45000,
    mrpPaise: null,
    imageUrl: "https://www.conmart.in/uploads/p.jpg",
    inStock: (partial.qty ?? 4) > 0,
    groupId: null,
    image: "/uploads/p.jpg",
    variantId: partial.id,
    listing: "priced",
    qty: 4,
    shadeRequired: false,
    shadePicker: "",
    optionCount: 1,
    featured: false,
    categoryId: 1,
    summary: "",
    variantSize: "",
    groupName: null,
    ...partial,
  };
}

test("analytics stays silent when measurement ids are unset", () => {
  resetAnalyticsQueue();
  const seen = calls();
  assert.deepEqual(analyticsIdsFromEnv({}), OFF);
  assert.equal(analyticsScripts(OFF).length, 0);
  assert.equal(cleanScriptsHaveNoHosts(), true);
  for (const event of [
    { name: "PageView" as const, path: "/" },
    { name: "Search" as const, search: "cement" },
    { name: "ViewContent" as const, id: "1", productName: "Cement", category: "Cement", value: 450 },
    { name: "AddToCart" as const, id: "1", productName: "Cement", quantity: 2, value: 900 },
    { name: "InitiateCheckout" as const, items: [{ id: "1", name: "Cement", quantity: 1 }], value: 450 },
    { name: "Purchase" as const, orderId: "CM1", items: [{ id: "1", name: "Cement", quantity: 1 }], value: 450 },
  ]) {
    dispatchAnalytics(event, OFF, seen.sink);
  }
  assert.equal(seen.meta.length, 0);
  assert.equal(seen.google.length, 0);
  flushAnalytics(OFF, seen.sink);
  assert.equal(seen.meta.length, 0);
  const previous = {
    meta: process.env.NEXT_PUBLIC_META_PIXEL_ID,
    ga4: process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID,
    ads: process.env.NEXT_PUBLIC_GOOGLE_ADS_ID,
  };
  delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
  delete process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID;
  delete process.env.NEXT_PUBLIC_GOOGLE_ADS_ID;
  assert.doesNotThrow(() => trackSearch("modular kitchen"));
  process.env.NEXT_PUBLIC_META_PIXEL_ID = previous.meta;
  process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID = previous.ga4;
  process.env.NEXT_PUBLIC_GOOGLE_ADS_ID = previous.ads;
  const html = renderToStaticMarkup(createElement(Analytics, { ids: OFF }));
  assert.equal(html, "");
  assert.equal(html.includes("connect.facebook.net"), false);
  assert.equal(html.includes("googletagmanager"), false);
});

function cleanScriptsHaveNoHosts(): boolean {
  const blob = JSON.stringify(analyticsScripts(OFF));
  return !blob.includes("facebook") && !blob.includes("google");
}

test("analytics fires Meta and GA4 ecommerce events when ids are set", () => {
  const ids = analyticsIdsFromEnv({
    NEXT_PUBLIC_META_PIXEL_ID: "1234567890123",
    NEXT_PUBLIC_GA4_MEASUREMENT_ID: "G-TEST1234",
    NEXT_PUBLIC_GOOGLE_ADS_ID: " AW-123456789 ",
  });
  assert.deepEqual(ids, ON);
  assert.equal(inrFromPaise(45000), 450);
  const scripts = analyticsScripts(ids);
  const blob = JSON.stringify(scripts);
  assert.match(blob, /connect\.facebook\.net/);
  assert.match(blob, /www\.googletagmanager\.com\/gtag\/js\?id=G-TEST1234/);
  assert.match(blob, /G-TEST1234/);
  assert.match(blob, /AW-123456789/);
  assert.equal(blob.includes("<script"), false);

  const seen = calls();
  dispatchAnalytics({ name: "PageView", path: "/?utm_campaign=modular-kitchen" }, ids, seen.sink);
  dispatchAnalytics({ name: "Search", search: "modular kitchen" }, ids, seen.sink);
  dispatchAnalytics({ name: "ViewContent", id: "9", productName: "Tandem Box", category: "Kitchen Hardware", value: 450 }, ids, seen.sink);
  dispatchAnalytics({ name: "AddToCart", id: "9", productName: "Tandem Box", category: "Kitchen Hardware", quantity: 2, value: 900 }, ids, seen.sink);
  dispatchAnalytics({
    name: "InitiateCheckout",
    value: 900,
    items: [{ id: "9", name: "Tandem Box", category: "Kitchen Hardware", quantity: 2, price: 450 }],
  }, ids, seen.sink);
  dispatchAnalytics({
    name: "Purchase",
    orderId: "CM100",
    value: 900,
    items: [{ id: "9", name: "Tandem Box", quantity: 2, price: 450 }],
  }, ids, seen.sink);

  assert.deepEqual(seen.meta.map((call) => call[1]), ["PageView", "Search", "ViewContent", "AddToCart", "InitiateCheckout", "Purchase"]);
  assert.deepEqual(seen.google.map((call) => call[1]), ["page_view", "search", "view_item", "add_to_cart", "begin_checkout", "purchase"]);
  const search = analyticsPayloads({ name: "Search", search: "modular kitchen" });
  assert.equal((search.meta.params as { search_string: string }).search_string, "modular kitchen");
  assert.equal((search.google.params as { search_term: string }).search_term, "modular kitchen");
  const view = seen.meta[2][2] as { content_ids: string[]; content_name: string; content_category: string; value: number; currency: string };
  assert.deepEqual(view.content_ids, ["9"]);
  assert.equal(view.content_name, "Tandem Box");
  assert.equal(view.content_category, "Kitchen Hardware");
  assert.equal(view.value, 450);
  assert.equal(view.currency, "INR");
  const gaView = seen.google[2][2] as { currency: string; items: { item_id: string; item_name: string; item_category: string }[] };
  assert.equal(gaView.currency, "INR");
  assert.equal(gaView.items[0].item_id, "9");
  assert.equal(gaView.items[0].item_name, "Tandem Box");
  assert.equal(gaView.items[0].item_category, "Kitchen Hardware");
  const purchase = seen.google[5][2] as { transaction_id: string; value: number; currency: string };
  assert.equal(purchase.transaction_id, "CM100");
  assert.equal(purchase.value, 900);
  assert.equal(purchase.currency, "INR");
  const metaPurchase = seen.meta[5][2] as { order_id: string; currency: string };
  assert.equal(metaPurchase.order_id, "CM100");
  assert.equal(metaPurchase.currency, "INR");
});

test("analytics queues until the browser pixel exists and never throws without one", () => {
  resetAnalyticsQueue();
  const ids: AnalyticsIds = { metaPixelId: "1234567890123", ga4MeasurementId: "", googleAdsId: "" };
  const meta: unknown[][] = [];
  const previous = (globalThis as { window?: unknown }).window;
  Object.defineProperty(globalThis, "window", { value: {}, configurable: true });
  assert.doesNotThrow(() => dispatchAnalytics({ name: "Search", search: "hinges" }, ids));
  (globalThis as { window: { fbq?: (...args: unknown[]) => void } }).window.fbq = (...args: unknown[]) => {
    meta.push(args);
  };
  flushAnalytics(ids);
  assert.equal(meta.length, 1);
  assert.equal(meta[0][1], "Search");
  assert.equal((meta[0][2] as { search_string: string }).search_string, "hinges");
  resetAnalyticsQueue();
  if (previous === undefined) delete (globalThis as { window?: unknown }).window;
  else Object.defineProperty(globalThis, "window", { value: previous, configurable: true });
});

test("catalog feeds escape xml and csv, mark qty <= 0 out of stock, and require https images", () => {
  assert.equal(escapeXml(`A & B <C> "D" 'E'`), "A &amp; B &lt;C&gt; &quot;D&quot; &apos;E&apos;");
  assert.equal(escapeCsv(`Say "hi", please`), `"Say ""hi"", please"`);
  assert.equal(escapeCsv("plain"), "plain");
  assert.equal(googleAvailability(0), "out_of_stock");
  assert.equal(googleAvailability(-1), "out_of_stock");
  assert.equal(googleAvailability(2), "in_stock");
  assert.equal(metaAvailability(0), "out of stock");
  assert.equal(metaAvailability(2), "in stock");
  assert.equal(formatFeedPrice(45000), "450.00 INR");

  const items = selectFeedRows([
    row({ id: 1, slug: "tandem-box", name: `Tandem & Box, 5 < 6`, summary: `Width 4" & deep`, qty: 3, image: "/uploads/tandem.jpg", pricePaise: 45000 }),
    row({ id: 2, slug: "magic-corner", name: "Magic Corner", qty: 0, image: "http://cdn.example.com/magic.jpg" }),
    row({ id: 3, slug: "no-photo", name: "No Photo", image: "" }),
    row({ id: 4, slug: "bad-photo", name: "Bad Photo", image: "data:image/png;base64,aaaa" }),
    row({ id: 5, slug: "script-photo", name: "Script Photo", image: "javascript:alert(1)" }),
    row({ id: 6, slug: "relative", name: "Relative", brand: "", image: "uploads/rel.jpg", productType: "" }),
  ]);
  assert.deepEqual(items.map((item) => item.id), ["1", "2", "6"]);
  assert.equal(items[0].imageLink, "https://www.conmart.in/uploads/tandem.jpg");
  assert.equal(items[0].link, "https://www.conmart.in/product/tandem-box");
  assert.equal(items[0].availabilityGoogle, "in_stock");
  assert.equal(items[0].price, "450.00 INR");
  assert.equal(items[1].availabilityGoogle, "out_of_stock");
  assert.equal(items[1].availabilityMeta, "out of stock");
  assert.equal(items[1].imageLink, "https://cdn.example.com/magic.jpg");
  assert.equal(items[2].brand, "Conmart");
  assert.equal(items[2].productType, "Construction materials");
  assert.equal(items[2].imageLink, "https://www.conmart.in/uploads/rel.jpg");

  const xml = buildGoogleRss(items);
  assert.match(xml, /xmlns:g="http:\/\/base\.google\.com\/ns\/1.0"/);
  assert.match(xml, /<g:title>Tandem &amp; Box, 5 &lt; 6<\/g:title>/);
  assert.match(xml, /<g:description>Width 4&quot; &amp; deep<\/g:description>/);
  assert.match(xml, /<g:availability>out_of_stock<\/g:availability>/);
  assert.match(xml, /<g:availability>in_stock<\/g:availability>/);
  assert.match(xml, /<g:condition>new<\/g:condition>/);
  assert.match(xml, /<g:price>450\.00 INR<\/g:price>/);
  const bare = xml.replace(/&(?:amp|lt|gt|quot|apos);/g, "");
  assert.equal(bare.includes("&"), false);

  const csv = buildMetaCsv(items);
  assert.ok(csv.startsWith("id,title,description,availability,condition,price,link,image_link,brand,product_type\r\n"));
  assert.match(csv, /out of stock/);
  assert.match(csv, /in stock/);
  assert.match(csv, /"Tandem & Box, 5 < 6"/);
  assert.match(csv, /"Width 4"" & deep"/);
  assert.equal(csv.includes("data:image"), false);
  assert.equal(csv.includes("javascript:"), false);
});

test("utm, search, and category intent stay local, bounded, and match modular kitchen", () => {
  assert.equal(readIntent(null).products.length, 0);
  assert.equal(recommendationFocus(emptyIntent()), null);
  assert.equal(humanizeIntentToken("modular-kitchen"), "modular kitchen");
  assert.equal(humanizeIntentToken("modular_kitchen"), "modular kitchen");
  assert.equal(humanizeIntentToken("modular+kitchen"), "modular kitchen");

  const store = memory();
  captureLandingIntent("?utm_campaign=modular-kitchen&utm_term=&intent=", store);
  captureLandingIntent("", store);
  const landed = readIntent(store);
  assert.equal(landed.utm.campaign, "modular-kitchen");
  const focus = recommendationFocus(landed);
  assert.equal(focus?.query, "modular kitchen");
  assert.equal(focus?.source, "utm_campaign");
  assert.match(focus?.subtitle || "", /Modular kitchen hardware and accessories/);

  const noise = memory();
  captureLandingIntent("?utm_campaign=cpc", noise);
  assert.equal(recommendationFocus(readIntent(noise)), null);
  recordSearch("modular kitchen", noise);
  recordSearch("Modular Kitchen", noise);
  assert.equal(readIntent(noise).searches.length, 1);
  assert.equal(recommendationFocus(readIntent(noise))?.source, "search");
  recordCategoryView({ slug: "kitchen-hardware", name: "Kitchen Hardware" }, noise);
  assert.equal(readIntent(noise).categories[0].slug, "kitchen-hardware");

  const recent = memory();
  for (let id = 1; id <= 20; id += 1) recordProductView({ ...viewed(id), at: 1_000 + id }, recent);
  const products = readIntent(recent).products;
  assert.equal(products.length, INTENT_LIMITS.products);
  assert.equal(products[0].id, 20);
  assert.equal(products.at(-1)?.id, 9);
  recordProductView({ ...viewed(20, "Ebco Tandem Box"), at: 5_000 }, recent);
  assert.equal(readIntent(recent).products.filter((product) => product.id === 20).length, 1);
  assert.equal(readIntent(recent).products[0].name, "Ebco Tandem Box");

  const index: SearchIndexPayload = {
    city: { id: 1, slug: "lucknow", name: "Lucknow" },
    generatedAt: "2026-12-21T00:00:00.000Z",
    categories: [],
    synonyms: BUILTIN_SYNONYM_GROUPS,
    products: [
      indexProduct({ id: 1, slug: "tandem-box", name: "Ebco Tandem Box", haystack: "ebco tandem box soft close kitchen basket" }),
      indexProduct({ id: 2, slug: "cement", name: "UltraTech Cement", brand: "UltraTech", categoryName: "Cement", categorySlugs: ["cement"], haystack: "ultratech cement ppc" }),
      indexProduct({ id: 3, slug: "magic-corner", name: "Magic Corner", haystack: "hettich magic corner kitchen accessories", qty: 0, inStock: false }),
    ],
  };
  const recommended = recommendFromCatalog(index, readIntent(store), 8);
  assert.ok(recommended);
  assert.equal(recommended.products.some((product) => product.slug === "cement"), false);
  assert.equal(recommended.products[0].slug, "tandem-box");
  assert.equal(recommended.products.some((product) => product.slug === "magic-corner"), true);
  assert.equal(recommended.products[0].inStock, true);

  const html = renderToStaticMarkup(createElement(GrowthShelves, { citySlug: "lucknow", cart: [] }));
  assert.equal(html, "");
});

test("csp allows meta and google without weakening the existing policy", () => {
  const source = fs.readFileSync(path.join(process.cwd(), "next.config.ts"), "utf8");
  for (const host of [
    "connect.facebook.net",
    "www.facebook.com",
    "www.googletagmanager.com",
    "www.google-analytics.com",
    "region1.google-analytics.com",
    "www.googleadservices.com",
    "googleads.g.doubleclick.net",
  ]) {
    assert.ok(source.includes(host), host);
  }
  assert.match(source, /default-src 'self'/);
  assert.match(source, /object-src 'none'/);
  assert.match(source, /frame-ancestors 'none'/);
  assert.match(source, /base-uri 'self'/);
  assert.match(source, /form-action 'self'/);
  assert.match(source, /script-src 'self' 'unsafe-inline' https:\/\/checkout\.razorpay\.com/);
  const privacy = fs.readFileSync(path.join(process.cwd(), "src/app/(shop)/policies/[slug]/page.tsx"), "utf8");
  assert.match(privacy, /Meta Pixel/);
  assert.match(privacy, /Google Analytics 4/);
  assert.match(privacy, /Recently Viewed/);
  const home = fs.readFileSync(path.join(process.cwd(), "src/app/(shop)/page.tsx"), "utf8");
  assert.match(home, /GrowthShelves/);
  assert.match(home, /data-home-categories="compact"/);
});

test("live google and meta feeds return cached catalog documents", async () => {
  const { handleV1 } = await import("../src/lib/v1/router");
  const { openApiDocument } = await import("../src/lib/openapi");
  const google = await handleV1(new Request("http://127.0.0.1/api/v1/feeds/google.xml"), ["feeds", "google.xml"]);
  assert.equal(google.status, 200);
  assert.equal(google.headers.get("cache-control"), FEED_CACHE_CONTROL);
  assert.match(google.headers.get("content-type") || "", /application\/xml/);
  const xml = await google.text();
  assert.match(xml, /xmlns:g="http:\/\/base\.google\.com\/ns\/1.0"/);
  assert.match(xml, /<g:condition>new<\/g:condition>/);
  assert.match(xml, /<g:link>https:\/\/www\.conmart\.in\/product\//);
  assert.match(xml, /<g:image_link>https:\/\//);
  assert.equal(xml.includes("<g:image_link>http://"), false);
  const bare = xml.replace(/&(?:amp|lt|gt|quot|apos);/g, "");
  assert.equal(bare.includes("&"), false);
  const meta = await handleV1(new Request("http://127.0.0.1/api/v1/feeds/meta.csv"), ["feeds", "meta.csv"]);
  assert.equal(meta.status, 200);
  assert.equal(meta.headers.get("cache-control"), FEED_CACHE_CONTROL);
  assert.match(meta.headers.get("content-type") || "", /text\/csv/);
  const csv = await meta.text();
  assert.ok(csv.startsWith("id,title,description,availability,condition,price,link,image_link,brand,product_type\r\n"));
  assert.match(csv, /https:\/\/www\.conmart\.in\/product\//);
  assert.match(csv, /,in stock,|,out of stock,/);
  const spec = openApiDocument() as { paths: Record<string, { get?: { summary?: string } }> };
  assert.match(spec.paths["/feeds/google.xml"].get?.summary || "", /omitted/);
  assert.match(spec.paths["/feeds/meta.csv"].get?.summary || "", /RFC 4180/);
  assert.match(spec.paths["/feeds/google.xml"].get?.summary || "", new RegExp(FEED_CACHE_CONTROL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(FEED_IMAGE_RULES, /omitted/);
  const listed = await handleV1(new Request("http://127.0.0.1/api/v1/openapi.json"), ["openapi.json"]);
  const body = await listed.json() as { paths: Record<string, unknown> };
  assert.ok(body.paths["/feeds/google.xml"]);
  assert.ok(body.paths["/feeds/meta.csv"]);
});
