import fs from "node:fs";
import path from "node:path";
import { hashPassword } from "./passwords";
import { applyCatalog } from "./catalog-seed";
import type { CatalogFile } from "./catalog-types";
import { getDb, nowIso } from "./db";
import { banners, cities, coupons, notificationTemplates, pincodes, products, settings, staff, stores } from "./db/schema";
import { SETTING_DEFAULTS } from "./settings";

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
          freeDeliveryAbovePaise: 149900,
          perKmPaise: 1000,
          includedKm: 5,
          perKgPaise: 0,
          surgePercent: 0,
          deliveryTimeText: "60 minutes",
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

  if (db.select().from(settings).all().length === 0) {
    for (const [key, value] of Object.entries(SETTING_DEFAULTS)) {
      db.insert(settings).values({ key, value }).run();
    }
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
      ["Construction materials. On site in 60 minutes.", "Cement, steel, sand, bricks, tiles — Lucknow delivery.", "/c/cement-and-binders"],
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
    if (!password && env === "production") {
      throw new Error("ADMIN_PASSWORD is required when ENV=production");
    }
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
    if (!password) console.info("Storefront owner login: owner@conmart.in / conmart-local");
  }

  if (db.select().from(products).all().length === 0) {
    const filePath = path.join(process.cwd(), "data", "catalog.json");
    if (fs.existsSync(filePath)) {
      const file = JSON.parse(fs.readFileSync(filePath, "utf8")) as CatalogFile;
      const result = applyCatalog(file, "init");
      console.info(`Seeded catalog: ${result.products} products, ${result.categories} categories`);
    }
  }
}
