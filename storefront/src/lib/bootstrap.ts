import fs from "node:fs";
import path from "node:path";
import { hashPassword } from "./passwords";
import { applyCatalog } from "./catalog-seed";
import { applyBuiltSeed } from "./seed-apply";
import type { CatalogFile } from "./catalog-types";
import { getDb, getSqlite, nowIso } from "./db";
import { banners, cities, coupons, notificationTemplates, pincodes, products, settings, staff, stores } from "./db/schema";
import { seedPhase2 } from "./phase2-seed";
import { SETTING_DEFAULTS } from "./settings";
import { ensurePaintCatalog } from "./paint-shades";
import { seedPincodeCentres } from "./drop-point";
import { rewriteDeliveryRadiusCopy } from "./delivery-copy-migrate";

type CitySeed = {
  slug: string;
  name: string;
  enabled: boolean;
  pins: { code: string; distanceKm: number }[];
};

const CENTRAL = new Set(["226001", "226004", "226006", "226010", "226016", "226018", "226020"]);

function range(prefix: string, from: number, to: number, distanceKm: number) {
  const pins: { code: string; distanceKm: number }[] = [];
  for (let n = from; n <= to; n += 1) {
    const code = `${prefix}${String(n).padStart(3, "0")}`;
    pins.push({ code, distanceKm: CENTRAL.has(code) ? 3 : distanceKm });
  }
  return pins;
}

const CITY_SEEDS: CitySeed[] = [
  { slug: "lucknow", name: "Lucknow", enabled: true, pins: range("226", 1, 30, 8) },
  {
    slug: "kanpur",
    name: "Kanpur",
    enabled: false,
    pins: range("208", 1, 12, 6).map((pin) => ({ ...pin, distanceKm: 6 })),
  },
  {
    slug: "gurgaon",
    name: "Gurgaon",
    enabled: false,
    pins: ["122001", "122002", "122003", "122004", "122015", "122018"].map((code) => ({ code, distanceKm: 6 })),
  },
  {
    slug: "ayodhya",
    name: "Ayodhya",
    enabled: false,
    pins: ["224001", "224123", "224133"].map((code) => ({ code, distanceKm: 5 })),
  },
  {
    slug: "gorakhpur",
    name: "Gorakhpur",
    enabled: false,
    pins: range("273", 1, 10, 6),
  },
];

let started = false;
let bootError: string | null = null;

function shouldSeedDemoWarehouses(): boolean {
  if ((process.env.SEED_DEMO_WAREHOUSES || "").trim().toLowerCase() === "true") return true;
  const sqlite = getSqlite();
  const count = (table: string) => (sqlite.prepare(`SELECT COUNT(*) as n FROM ${table}`).get() as { n: number }).n;
  const has = (table: string) => Boolean(sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
  if (!has("products") || !has("warehouses") || !has("orders")) return false;
  return count("warehouses") === 0 && count("orders") === 0;
}

export function bootProblem(): string | null {
  return bootError;
}

export function bootstrap(): void {
  if (started) return;
  started = true;
  const db = getDb();
  const existingCities = db.select().from(cities).all();
  if (existingCities.length === 0) {
    for (const city of CITY_SEEDS) {
      const inserted = db
        .insert(cities)
        .values({
          slug: city.slug,
          name: city.name,
          enabled: city.enabled,
          minOrderPaise: 49900,
          deliveryBasePaise: 4900,
          freeDeliveryAbovePaise: null,
          perKmPaise: 1000,
          includedKm: 5,
          perKgPaise: 0,
          surgePercent: 0,
          deliveryTimeText: "Fast delivery",
          serviceRadiusKm: 20,
        })
        .run();
      const cityId = Number(inserted.lastInsertRowid);
      for (const pin of city.pins) {
        db.insert(pincodes)
          .values({ cityId, code: pin.code, enabled: true, distanceKm: pin.distanceKm })
          .run();
      }
      db.insert(stores)
        .values({
          cityId,
          name: `Conmart ${city.name} Dark Store`,
          slug: `${city.slug}-dark-store`,
          address: city.slug === "lucknow" ? "Gomti Nagar, Lucknow, Uttar Pradesh 226010" : `${city.name}`,
          phone: "+918417900834",
          opensAt: "07:00",
          closesAt: "21:00",
          radiusKm: 20,
          enabled: city.enabled,
          isDarkStore: true,
        })
        .run();
    }
  }

  const existingSettings = new Set(db.select().from(settings).all().map((row) => row.key));
  for (const [key, value] of Object.entries(SETTING_DEFAULTS)) {
    if (!existingSettings.has(key)) db.insert(settings).values({ key, value }).run();
  }

  if (!db.select().from(coupons).all().length) {
    db.insert(coupons)
      .values({
        code: "YUSUF50",
        type: "percent",
        value: 150,
        minOrderPaise: 0,
        active: true,
        usedCount: 0,
      })
      .run();
  }

  if (!db.select().from(banners).all().length) {
    const rows = [
      ["Construction materials, Lucknow.", "Cement, steel, sand, bricks, tiles. ETA depends on your pincode.", "/c/cement-and-binders"],
      ["GST invoice on every order.", "For contractors who need the bill with the material.", "/search?q=cement"],
      ["One cart for the whole site.", "Plumbing, electrical, paint, tools. Check your pincode first.", "/"],
    ];
    rows.forEach(([title, subtitle, href], index) => {
      db.insert(banners).values({ title, subtitle, href, sortOrder: index, active: true }).run();
    });
  }

  if (!db.select().from(notificationTemplates).all().length) {
    const templates = [
      ["order_placed_customer", "sms", "Order placed SMS", "Conmart: Order {{number}} for {{total}} is placed in {{city}}. Delivery aim {{timing}}."],
      ["order_status_customer", "whatsapp", "Status WhatsApp", "Conmart: Order {{number}} is now {{status}}."],
      ["order_placed_admin", "email", "Admin new order", "New order {{number}} · {{total}} · {{city}} · {{phone}} · {{address}}"],
    ] as const;
    for (const [key, channel, name, body] of templates) {
      db.insert(notificationTemplates).values({ key, channel, name, body, active: true }).run();
    }
  }

  const ownerEmail = (process.env.ADMIN_EMAIL || "owner@conmart.in").trim().toLowerCase();
  const existingOwner = db.select().from(staff).all();
  if (existingOwner.length === 0) {
    const env = (process.env.ENV || "development").toLowerCase();
    const password = (process.env.ADMIN_PASSWORD || "").trim();
    const strict = env === "production" || env === "staging";
    if (!password && strict) {
      bootError = "ADMIN_PASSWORD is not set. Refusing to create the owner login. Set ADMIN_PASSWORD and ADMIN_EMAIL, then restart.";
      console.error(bootError);
    } else {
      db.insert(staff)
        .values({
          name: "Arpit Agarwal",
          email: ownerEmail,
          phone: "918417900834",
          passwordHash: hashPassword(password || "conmart-local"),
          role: "owner",
          active: true,
          commissionPaise: 0,
          createdAt: nowIso(),
        })
        .run();
      if (!password) console.info(`Storefront owner ${ownerEmail} uses the development password documented in storefront/README.md.`);
    }
  }

  if (db.select().from(products).all().length === 0) {
    const seedPath = path.join(process.cwd(), "data", "seed", "catalog-source.json");
    if (fs.existsSync(seedPath)) {
      const result = applyBuiltSeed();
      console.info(`Seeded catalog: ${result.products} construction SKUs, ${result.custom} custom products, ${result.categories} categories`);
    } else {
      const filePath = path.join(process.cwd(), "data", "catalog.json");
      if (fs.existsSync(filePath)) {
        const file = JSON.parse(fs.readFileSync(filePath, "utf8")) as CatalogFile;
        const result = applyCatalog(file, "init");
        console.info(`Seeded legacy catalog.json: ${result.products} products, ${result.categories} categories`);
      }
    }
  }
  ensurePaintCatalog();
  seedPincodeCentres(getSqlite());
  // Demo warehouses, riders, and godown stock must not land in an existing database.
  // Seed only a brand-new empty database, or when SEED_DEMO_WAREHOUSES=true.
  if (shouldSeedDemoWarehouses()) seedPhase2();
  rewriteDeliveryRadiusCopy(getSqlite());
}
