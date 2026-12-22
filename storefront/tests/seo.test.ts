import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TrustAndCalculators } from "../src/components/calculators";
import { cityProfile } from "../src/lib/city-ui";
import {
  activeProductCounts,
  assignProductTitles,
  breadcrumbJsonLd,
  buildSitemap,
  canonicalUrl,
  categoryCrumbs,
  categorySeo,
  cleanProductName,
  formatProductTitle,
  HOME_DESCRIPTION,
  HOME_TITLE,
  OG_IMAGE,
  pageMetadata,
  productCrumbs,
  productMetaDescription,
  SEO_OVERRIDES,
  SITE_ORIGIN,
  subcategoryDescription,
  subcategoryTitle,
  websiteJsonLd,
  type ProductTitleInput,
} from "../src/lib/seo";

const HANDWRITTEN: Record<string, { title: string; description: string }> = {
  "/": {
    title: "Construction Materials in Lucknow, 60-Min Delivery | Conmart",
    description:
      "Order cement, CPVC pipes, plumbing, electrical, paints, plywood & hardware online in Lucknow. GST invoice. *In serviceable Lucknow pincodes, for in-stock items.",
  },
  "/categories": {
    title: "All Building Material Categories in Lucknow | Conmart",
    description:
      "Browse every Conmart category: cement, plumbing, electrical, paints, plywood, hardware, waterproofing and more, delivered across Lucknow.",
  },
  "/c/cement-and-binders": {
    title: "Cement in Lucknow | OPC, PPC & White Cement Online | Conmart",
    description:
      "Check cement prices in Lucknow and buy UltraTech, Ambuja, ACC, Maha & more cement bags, POP and plaster online with GST invoice and site delivery.",
  },
  "/c/general-construction-materials": {
    title: "Building & Construction Materials Online in Lucknow | Conmart",
    description:
      "Shop general construction materials in Lucknow: plaster, false ceiling, kitchen sinks, fittings and site supplies with GST invoice and site delivery.",
  },
  "/c/tiling-and-adhesives": {
    title: "Tile Adhesive, Grout & Spacers in Lucknow | Conmart",
    description:
      "Buy tile adhesives, epoxy grouts, tile spacers and tile cleaners from Roff, MYK Laticrete & more online in Lucknow with site delivery.",
  },
  "/c/paints-and-finishes": {
    title: "Paint Online in Lucknow | Asian Paints & More | Conmart",
    description:
      "Order Asian Paints interior & exterior emulsions, primers, wall putty, thinners and painting tools online in Lucknow with site delivery.",
  },
  "/c/plywood-and-boards": {
    title: "Plywood, HDHMR & MDF Boards in Lucknow | Conmart",
    description:
      "Buy plywood, BWP marine ply, HDHMR, MDF, laminates and doors online in Lucknow from Action Tesa, Century, Greenply & more.",
  },
  "/c/plumbing-and-sanitary": {
    title: "Plumbing & Sanitary Items Online in Lucknow | Conmart",
    description:
      "Shop CPVC & PVC pipes and fittings, SWR drainage, taps, showers, WC, basins and water tanks online in Lucknow with site delivery.",
  },
  "/c/electrical-and-lighting": {
    title: "Electrical Items & Lighting Online in Lucknow | Conmart",
    description:
      "Buy FR wires, switches & sockets, conduits, MCBs, panel lights and fans online in Lucknow with GST invoice and site delivery.",
  },
  "/c/cctv-and-networking": {
    title: "CCTV Cameras & Networking Products in Lucknow | Conmart",
    description: "Order IP dome & bullet CCTV cameras, DVR/NVR, routers and LAN accessories online in Lucknow with site delivery.",
  },
  "/c/hand-tools-and-hardware": {
    title: "Hardware & Hand Tools Online in Lucknow | Conmart",
    description: "Shop hand tools, screws, bolts, nails, anchors, cutting blades and site hardware online in Lucknow with site delivery.",
  },
  "/c/power-tools": {
    title: "Power Tools Online in Lucknow | Drills & Grinders | Conmart",
    description: "Buy angle grinders, cutters, drills, drivers and power-tool batteries online in Lucknow with GST invoice and site delivery.",
  },
  "/c/adhesives-and-tapes": {
    title: "Adhesives & Tapes Online in Lucknow | Fevicol & More | Conmart",
    description: "Order Fevicol wood adhesives, super glues, construction adhesives and tapes online in Lucknow with site delivery.",
  },
  "/c/waterproofing-and-sealants": {
    title: "Waterproofing Chemicals & Sealants in Lucknow | Conmart",
    description:
      "Buy waterproofing coatings, crack-fill compounds, damp-proof coatings and silicone sealants from Dr. Fixit & more in Lucknow.",
  },
  "/c/door-and-glass-hardware": {
    title: "Door Locks & Glass Hardware Online in Lucknow | Conmart",
    description: "Shop deadbolt & latch locks, cylindrical locks, door closers and glass patch fittings online in Lucknow with site delivery.",
  },
  "/c/furniture-and-cabinet-hardware": {
    title: "Modular Kitchen & Cabinet Hardware in Lucknow | Conmart",
    description: "Buy cabinet hinges, drawer channels, wardrobe fittings, pullouts and handles from Ebco, Hettich & more online in Lucknow.",
  },
  "/c/safety-and-ppe": {
    title: "Safety Shoes, Jackets & PPE in Lucknow | Conmart",
    description: "Order safety shoes, reflective safety jackets, safety harnesses and site safety gear online in Lucknow with site delivery.",
  },
  "/c/cleaning-and-chemicals": {
    title: "Construction Chemicals & Cleaners in Lucknow | Conmart",
    description: "Buy chemical anchors and surface cleaners online in Lucknow with GST invoice and site delivery.",
  },
  "/c/services-and-charges": {
    title: "Site Services & Add-on Charges | Conmart Lucknow",
    description: "See Conmart site service add-ons such as the order unloading helper for Lucknow deliveries.",
  },
  "/c/customize-your-stuff": {
    title: "Custom Doors, Chaukhat & Grills in Lucknow | Conmart",
    description: "Get made-to-measure doors, chaukhat and grills for your Lucknow site. Share your sizes and get a quote from Conmart.",
  },
};

test("hand-written homepage, categories, and category titles match the Lucknow copy", () => {
  assert.equal(Object.keys(HANDWRITTEN).length, 20);
  for (const [path, expected] of Object.entries(HANDWRITTEN)) {
    assert.deepEqual(SEO_OVERRIDES[path], expected, path);
  }
  assert.equal(HOME_TITLE, HANDWRITTEN["/"].title);
  assert.equal(HOME_DESCRIPTION, HANDWRITTEN["/"].description);
  assert.match(HOME_DESCRIPTION, /\*In serviceable Lucknow pincodes, for in-stock items\./);
  const blob = Object.values(HANDWRITTEN).map((row) => `${row.title} ${row.description}`).join("\n");
  for (const word of ["steel", "sand", "bricks", "tiles", "aggregates", "tmt"]) {
    assert.equal(new RegExp(`\\b${word}\\b`, "i").test(blob), false, word);
  }
});

test("special wiring overrides and the uncategorized noindex rule", () => {
  assert.deepEqual(SEO_OVERRIDES["/c/electrical-and-lighting-wiring-accessories"], {
    title: "Electrical Wiring Accessories in Lucknow | Conmart",
    description:
      "Buy electrical wiring accessories online in Lucknow from Conmart: insulation tape, cable ties, batten holders and more. GST invoice and site delivery.",
  });
  assert.deepEqual(SEO_OVERRIDES["/c/general-construction-materials-wiring-accessories"], {
    title: "Wiring Accessories Lucknow | Conmart",
    description: "Buy wiring accessories online in Lucknow from Conmart. Genuine brands, GST invoice and site delivery across Lucknow.",
  });
  const wiring = categorySeo({
    slug: "electrical-and-lighting-wiring-accessories",
    name: "Wiring Accessories",
    parentSlug: "electrical-and-lighting",
    activeProducts: 4,
  });
  assert.equal(wiring.title, "Electrical Wiring Accessories in Lucknow | Conmart");
  assert.equal(wiring.robots, undefined);
  const uncategorized = categorySeo({
    slug: "general-construction-materials-uncategorized",
    name: "Uncategorized",
    parentSlug: "general-construction-materials",
    activeProducts: 6,
  });
  assert.equal(uncategorized.title, "Uncategorized in Lucknow | Conmart");
  assert.deepEqual(uncategorized.robots, { index: false, follow: true });
});

test("other subcategories use the Lucknow pattern and shorten titles past 60 characters", () => {
  const pipes = categorySeo({
    slug: "plumbing-and-sanitary-cpvc-pipes",
    name: "CPVC Pipes",
    parentSlug: "plumbing-and-sanitary",
    activeProducts: 3,
  });
  assert.equal(pipes.title, "CPVC Pipes in Lucknow | Conmart");
  assert.equal(pipes.description, subcategoryDescription("CPVC Pipes"));
  assert.equal(pipes.robots, undefined);
  const longName = "Cabinet Lift Up Fittings And Push Open Hardware";
  assert.ok(subcategoryTitle(longName).length <= 60 || !subcategoryTitle(longName).includes(" in Lucknow"));
  assert.ok(`${longName} in Lucknow | Conmart`.length > 60);
  assert.equal(subcategoryTitle(longName), `${longName} Lucknow | Conmart`);
  const empty = categorySeo({
    slug: "furniture-and-cabinet-hardware-cabinet-lift-up-fittings",
    name: "Cabinet Lift Up Fittings",
    parentSlug: "furniture-and-cabinet-hardware",
    activeProducts: 0,
  });
  assert.equal(empty.title, "Cabinet Lift Up Fittings in Lucknow | Conmart");
  assert.deepEqual(empty.robots, { index: false, follow: true });
  const stockedOverride = categorySeo({
    slug: "cement-and-binders",
    name: "Cement & Binders",
    parentSlug: null,
    activeProducts: 12,
  });
  assert.equal(stockedOverride.title, HANDWRITTEN["/c/cement-and-binders"].title);
  assert.equal(stockedOverride.robots, undefined);
});

test("canonical URLs drop query strings and trailing slashes", () => {
  assert.equal(canonicalUrl("/"), SITE_ORIGIN);
  assert.equal(canonicalUrl("/?utm_source=google"), SITE_ORIGIN);
  assert.equal(canonicalUrl("https://www.conmart.in/?utm_source=ads"), SITE_ORIGIN);
  assert.equal(canonicalUrl("/c/cement-and-binders?brand=ultratech&sort=price"), "https://www.conmart.in/c/cement-and-binders");
  assert.equal(canonicalUrl("/c/cement-and-binders/"), "https://www.conmart.in/c/cement-and-binders");
  assert.equal(canonicalUrl("/p/ultratech-opc-43"), "https://www.conmart.in/p/ultratech-opc-43");
  const home = pageMetadata({ title: HOME_TITLE, description: HOME_DESCRIPTION, path: "/" });
  assert.equal(home.alternates && "canonical" in home.alternates ? home.alternates.canonical : "", SITE_ORIGIN);
  assert.equal(home.title && typeof home.title === "object" && "absolute" in home.title ? home.title.absolute : "", HOME_TITLE);
  const category = pageMetadata({
    title: HANDWRITTEN["/c/cement-and-binders"].title,
    description: HANDWRITTEN["/c/cement-and-binders"].description,
    path: "/c/cement-and-binders?brand=acc",
  });
  const noindex = pageMetadata({
    title: "Hidden",
    description: "Hidden",
    path: "/c/general-construction-materials-uncategorized",
    robots: { index: false, follow: true },
  });
  assert.equal(noindex.robots, "noindex,follow");
  assert.equal(category.openGraph?.url, "https://www.conmart.in/c/cement-and-binders");
  assert.equal(category.openGraph?.siteName, "Conmart");
  const twitter = category.twitter;
  assert.equal(twitter && "card" in twitter ? twitter.card : "", "summary_large_image");
  const ogImages = category.openGraph?.images;
  const first = Array.isArray(ogImages) ? ogImages[0] : ogImages;
  const imageUrl = typeof first === "string" ? first : first && "url" in first ? first.url : "";
  assert.equal(imageUrl, OG_IMAGE);
  const twitterImages = category.twitter?.images;
  const twitterFirst = Array.isArray(twitterImages) ? twitterImages[0] : twitterImages;
  assert.equal(typeof twitterFirst === "string" ? twitterFirst : "", OG_IMAGE);
});

test("product titles drop bracket tags and stay unique", () => {
  assert.equal(cleanProductName("Havells FR Wire [Single Core FR Wires]"), "Havells FR Wire");
  assert.equal(cleanProductName("  Panel Light  [LED Panels]  "), "Panel Light");
  const short = assignProductTitles([
    { slug: "a", name: "Havells FR Wire [Single Core FR Wires]", sku: "HV-1", size: "1.0 sq mm" },
    { slug: "b", name: "Havells FR Wire [Single Core FR Wires]", sku: "HV-2", size: "1.5 sq mm" },
  ]);
  assert.equal(short.get("a"), "Havells FR Wire - 1.0 sq mm | Buy Online in Lucknow | Conmart");
  assert.equal(short.get("b"), "Havells FR Wire - 1.5 sq mm | Buy Online in Lucknow | Conmart");
  for (const title of short.values()) {
    assert.equal(title.includes("["), false);
    assert.ok(title.length <= 65);
  }
  const longName = "UltraTech Super Premium Weather Shield Exterior Emulsion";
  assert.ok(`${longName} | Buy Online in Lucknow | Conmart`.length > 65);
  assert.equal(formatProductTitle(longName), `${longName} | Conmart Lucknow`);
  const collided = assignProductTitles([
    { slug: "red", name: longName, sku: "RED-1", grade: "Red" },
    { slug: "blue", name: `${longName} [Exterior]`, sku: "BLUE-1", grade: "Blue" },
  ]);
  assert.notEqual(collided.get("red"), collided.get("blue"));
  assert.match(collided.get("red") || "", /Red/);
  assert.match(collided.get("blue") || "", /Blue/);
  assert.equal((collided.get("red") || "").includes("["), false);
  const sameSize = assignProductTitles([
    { slug: "sku-a", name: "CPVC Elbow", sku: "SKU-A", size: "20 mm" },
    { slug: "sku-b", name: "CPVC Elbow", sku: "SKU-B", size: "20 mm" },
  ]);
  assert.notEqual(sameSize.get("sku-a"), sameSize.get("sku-b"));
  assert.match(sameSize.get("sku-a") || "", /SKU-A/);
  assert.match(sameSize.get("sku-b") || "", /SKU-B/);
});

test("manufacturer meta descriptions are replaced and other summaries stay", () => {
  const replaced = productMetaDescription({
    slug: "dr-fixit",
    name: "Dr. Fixit 301 [Waterproofing]",
    summary: "Manufacturer: Pidilite. Roof coating.",
    brand: "Dr. Fixit",
    categoryName: "Waterproofing",
  });
  assert.equal(
    replaced,
    "Dr. Fixit 301 - buy online in Lucknow from Conmart. Waterproofing. GST invoice and site delivery.",
  );
  assert.equal(/manufacturer\s*:/i.test(replaced), false);
  const sized = productMetaDescription({
    slug: "wire",
    name: "Havells FR Wire [Single Core FR Wires]",
    summary: "Manufacturer: Havells India",
    brand: "Havells",
    size: "1.5 sq mm",
    categoryName: "Single Core FR Wires",
  } satisfies ProductTitleInput);
  assert.equal(
    sized,
    "Havells FR Wire - buy online in Lucknow from Conmart. 1.5 sq mm. GST invoice and site delivery.",
  );
  assert.equal(productMetaDescription({ slug: "cement", name: "OPC 53", summary: "OPC 53 grade bag." }), "OPC 53 grade bag.");
  assert.equal(
    productMetaDescription({ slug: "plain", name: "Site Helper", summary: "" }),
    "Site Helper - buy online in Lucknow from Conmart. GST invoice and site delivery.",
  );
});

test("breadcrumb and website JSON-LD stay free of business placeholders", () => {
  const category = breadcrumbJsonLd(categoryCrumbs({
    name: "Cement & Binders",
    slug: "cement-and-binders",
    parentName: null,
    parentSlug: null,
  }));
  assert.equal(category["@type"], "BreadcrumbList");
  assert.deepEqual(
    category.itemListElement.map((item) => item.item),
    ["https://www.conmart.in", "https://www.conmart.in/c/cement-and-binders"],
  );
  const nested = breadcrumbJsonLd(categoryCrumbs({
    name: "OPC",
    slug: "cement-and-binders-opc",
    parentName: "Cement & Binders",
    parentSlug: "cement-and-binders",
  }));
  assert.deepEqual(nested.itemListElement.map((item) => item.name), ["Home", "Cement & Binders", "OPC"]);
  const product = breadcrumbJsonLd(productCrumbs({
    name: "UltraTech OPC 43 [Cement]",
    slug: "ultratech-opc-43",
    categoryName: "OPC",
    categorySlug: "cement-and-binders-opc",
    parentName: "Cement & Binders",
    parentSlug: "cement-and-binders",
  }));
  assert.equal(product.itemListElement.length, 4);
  assert.equal(product.itemListElement[3].name, "UltraTech OPC 43");
  assert.equal(product.itemListElement[3].item, "https://www.conmart.in/p/ultratech-opc-43");
  const site = websiteJsonLd();
  const serialized = JSON.stringify(site);
  assert.equal(site["@type"], "WebSite");
  assert.equal(site.potentialAction["@type"], "SearchAction");
  assert.equal(site.url, "https://www.conmart.in");
  assert.equal(serialized.includes("[___]"), false);
  assert.equal(serialized.includes("HardwareStore"), false);
  assert.equal(serialized.includes("Organization"), false);
  assert.match(site.potentialAction.target, /^https:\/\/www\.conmart\.in\/search\?q=/);
});

test("sitemap keeps stocked categories and drops search, credits, uncategorized, and empty categories", () => {
  const entries = buildSitemap({
    categories: [
      { slug: "cement-and-binders", activeProducts: 8, updatedAt: "2026-12-19T10:00:00.000Z" },
      { slug: "customize-your-stuff", activeProducts: 0, updatedAt: null },
      { slug: "general-construction-materials-uncategorized", activeProducts: 4, updatedAt: "2026-12-01T00:00:00.000Z" },
      { slug: "furniture-and-cabinet-hardware-cabinet-lift-up-fittings", activeProducts: 0 },
      { slug: "general-construction-materials-push-open-fittings", activeProducts: 0 },
    ],
    products: [
      { slug: "ultratech-opc", updatedAt: "2026-12-18 08:30:00" },
      { slug: "hidden", updatedAt: "not-a-date" },
    ],
    policies: [{ slug: "about", updatedAt: "2026-11-02T00:00:00.000Z" }],
    homepageUpdatedAt: "2026-12-19T10:00:00.000Z",
  });
  const urls = entries.map((entry) => entry.url);
  assert.ok(urls.includes("https://www.conmart.in"));
  assert.equal(urls.includes("https://www.conmart.in/"), false);
  assert.ok(urls.includes("https://www.conmart.in/categories"));
  assert.ok(urls.includes("https://www.conmart.in/c/customize-your-stuff"));
  assert.ok(urls.includes("https://www.conmart.in/c/cement-and-binders"));
  assert.ok(urls.includes("https://www.conmart.in/policies/about"));
  assert.ok(urls.includes("https://www.conmart.in/policies/contact"));
  assert.ok(urls.includes("https://www.conmart.in/policies/privacy"));
  assert.ok(urls.includes("https://www.conmart.in/p/ultratech-opc"));
  assert.equal(urls.some((url) => url === "https://www.conmart.in/search" || url.endsWith("/image-credits")), false);
  assert.equal(urls.some((url) => url.includes("uncategorized")), false);
  assert.equal(urls.some((url) => url.includes("cabinet-lift-up-fittings")), false);
  assert.equal(urls.some((url) => url.includes("push-open-fittings")), false);
  const home = entries.find((entry) => entry.url === "https://www.conmart.in");
  assert.equal(home?.lastModified?.toISOString(), "2026-12-19T10:00:00.000Z");
  const cement = entries.find((entry) => entry.url === "https://www.conmart.in/c/cement-and-binders");
  assert.ok(cement?.lastModified instanceof Date);
  const product = entries.find((entry) => entry.url === "https://www.conmart.in/p/ultratech-opc");
  assert.ok(product?.lastModified instanceof Date);
  const undated = entries.find((entry) => entry.url === "https://www.conmart.in/p/hidden");
  assert.equal(undated?.lastModified, undefined);
  const contact = entries.find((entry) => entry.url === "https://www.conmart.in/policies/contact");
  assert.equal(contact?.lastModified, undefined);
  const about = entries.find((entry) => entry.url === "https://www.conmart.in/policies/about");
  assert.ok(about?.lastModified instanceof Date);
});

test("active product counts include descendant categories", () => {
  const counts = activeProductCounts(
    [
      { id: 1, parentId: null },
      { id: 2, parentId: 1 },
      { id: 3, parentId: 1 },
    ],
    [
      { productId: 10, categoryId: 2 },
      { productId: 11, categoryId: 2 },
      { productId: 11, categoryId: 3 },
    ],
  );
  assert.equal(counts.get(1), 2);
  assert.equal(counts.get(2), 2);
  assert.equal(counts.get(3), 1);
});

test("homepage calculator hides TMT and tile tabs", () => {
  const html = renderToStaticMarkup(createElement(TrustAndCalculators, { city: cityProfile("lucknow"), lang: "en", whatsapp: "" }));
  assert.match(html, /How much material do I need\?/);
  assert.match(html, />Cement</);
  assert.match(html, />Paint</);
  assert.equal(html.includes("TMT"), false);
  assert.equal(html.includes(">Tiles<"), false);
});

test("homepage source renders one Lucknow h1 and category alts", () => {
  const page = fs.readFileSync(path.join(process.cwd(), "src/app/(shop)/page.tsx"), "utf8");
  assert.match(page, /<h1[^>]*>Construction Materials Delivered to Your Site in Lucknow<\/h1>|<Tx k="home_h1" \/>/);
  assert.equal(HOME_TITLE.includes("Lucknow"), true);
  assert.match(page, /alt=\{category\.name\}/);
  assert.match(page, /websiteJsonLd/);
  const layout = fs.readFileSync(path.join(process.cwd(), "src/app/layout.tsx"), "utf8");
  assert.equal(layout.includes("steel, sand, bricks, tiles"), false);
  assert.match(layout, /metadataBase: new URL\(SITE_ORIGIN\)/);
});

test("bootstrapped sitemap omits search, image credits, and empty categories", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-seo-sitemap-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
  process.env.ENV = "development";
  process.env.ADMIN_PASSWORD = "test-admin-password";
  process.env.ADMIN_EMAIL = "owner@conmart.in";
  process.env.SECRET_KEY = "test-secret";
  process.env.OTP_DEV_MODE = "true";
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { getSqlite } = await import("../src/lib/db");
  bootstrap();
  const sqlite = getSqlite();
  sqlite.prepare("INSERT INTO cms_pages (slug, title, body, seo_title, meta_description, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    "about",
    "About",
    "About",
    "About",
    "About",
    "2026-12-01T00:00:00.000Z",
  );
  const { default: sitemap } = await import("../src/app/sitemap");
  const entries = sitemap();
  const urls = entries.map((entry) => entry.url);
  assert.ok(urls.includes("https://www.conmart.in"));
  assert.ok(urls.includes("https://www.conmart.in/categories"));
  assert.equal(urls.some((url) => url.endsWith("/search")), false);
  assert.equal(urls.some((url) => url.includes("/image-credits")), false);
  assert.equal(urls.some((url) => url.endsWith("/c/general-construction-materials-uncategorized")), false);
  const customize = urls.find((url) => url.endsWith("/c/customize-your-stuff"));
  const customizeRow = sqlite.prepare("SELECT slug FROM categories WHERE slug = 'customize-your-stuff' AND enabled = 1").get() as { slug: string } | undefined;
  if (customizeRow) assert.ok(customize);
  for (const entry of entries) {
    if (entry.url.startsWith("https://www.conmart.in/policies/") || entry.url.startsWith("https://www.conmart.in/c/") || entry.url.startsWith("https://www.conmart.in/p/")) {
      assert.equal(entry.url.includes("?"), false);
      assert.equal(entry.url.endsWith("/"), false);
    }
    if (entry.lastModified) assert.ok(entry.lastModified instanceof Date && !Number.isNaN(entry.lastModified.getTime()));
  }
  const about = entries.find((entry) => entry.url === "https://www.conmart.in/policies/about");
  assert.ok(about?.lastModified instanceof Date);
  assert.equal(about.lastModified.toISOString(), "2026-12-01T00:00:00.000Z");
  const zeroProduct = sqlite
    .prepare(
      `SELECT c.slug as slug
       FROM categories c
       WHERE c.enabled = 1
         AND c.slug != 'customize-your-stuff'
         AND NOT EXISTS (
           SELECT 1 FROM product_categories pc
           JOIN products p ON p.id = pc.product_id AND p.enabled = 1 AND p.deleted_at IS NULL
           WHERE pc.category_id = c.id
         )`,
    )
    .all() as { slug: string }[];
  for (const row of zeroProduct) {
    const selfAndChildren = sqlite
      .prepare(
        `WITH RECURSIVE tree(id) AS (
           SELECT id FROM categories WHERE slug = ?
           UNION ALL
           SELECT c.id FROM categories c JOIN tree ON c.parent_id = tree.id
         )
         SELECT COUNT(DISTINCT pc.product_id) as n
         FROM tree
         JOIN product_categories pc ON pc.category_id = tree.id
         JOIN products p ON p.id = pc.product_id AND p.enabled = 1 AND p.deleted_at IS NULL`,
      )
      .get(row.slug) as { n: number };
    if (selfAndChildren.n === 0) assert.equal(urls.some((url) => url.endsWith(`/c/${row.slug}`)), false, row.slug);
  }
});
