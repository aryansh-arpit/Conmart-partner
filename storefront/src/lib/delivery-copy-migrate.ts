import type Database from "better-sqlite3";
import { cityProfile, deliveryAcrossCopy, noticeText, type CityProfile } from "./city-ui";

type CityName = { name: string; nameHi: string };

const TEXT_TARGETS: { table: string; id: string; columns: string[] }[] = [
  { table: "settings", id: "key", columns: ["value"] },
  { table: "banners", id: "id", columns: ["title", "subtitle", "cta_label"] },
  { table: "cms_pages", id: "slug", columns: ["title", "body", "seo_title", "meta_description"] },
  { table: "notification_templates", id: "id", columns: ["name", "body"] },
  { table: "coupons", id: "id", columns: ["display_title", "description"] },
  { table: "cities", id: "id", columns: ["delivery_time_text"] },
];

function tableExists(sqlite: Database.Database, table: string): boolean {
  const row = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) as { name: string } | undefined;
  return Boolean(row);
}

function columnNames(sqlite: Database.Database, table: string): Set<string> {
  return new Set((sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((column) => column.name));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function profileFor(name: string, nameHi: string): CityProfile {
  return {
    slug: name.toLowerCase().replace(/\s+/g, "-") || "city",
    name,
    nameHi: nameHi || name,
    storeTitle: name,
    locality: name,
    addressLine: name,
    radiusKm: 20,
    lat: null,
    lon: null,
    deliveryMinutes: "60 minutes",
    badge: "60-min delivery",
    stocked: { cement: true, tmt: true, tiles: true, paint: true },
    search: { cement: "cement", tmt: "tmt", tiles: "tile adhesive", paint: "paint" },
  };
}

export function rewriteDeliveryRadiusText(text: string, cities: CityName[]): string {
  let next = text || "";
  const names = cities.length ? cities : [{ name: "Lucknow", nameHi: "लखनऊ" }];
  for (const city of names) {
    const profile = profileFor(city.name, city.nameHi);
    const en = escapeRegExp(city.name);
    const hi = escapeRegExp(city.nameHi || city.name);
    const replacements: [RegExp, string][] = [
      [new RegExp(`Check availability via pincode\\s*[•·]\\s*Delivery across ${en} within\\s*20\\s*km`, "gi"), noticeText(profile, "en")],
      [new RegExp(`Delivery across ${en} within\\s*20\\s*km`, "gi"), deliveryAcrossCopy(profile, "en")],
      [new RegExp(`Delivery within\\s*20\\s*km in ${en}`, "gi"), deliveryAcrossCopy(profile, "en")],
      [new RegExp(`${en} within\\s*20\\s*km`, "gi"), deliveryAcrossCopy(profile, "en")],
      [new RegExp(`${en} में\\s*20\\s*km के अंदर डिलीवरी`, "gi"), deliveryAcrossCopy(profile, "hi")],
      [new RegExp(`${hi} में\\s*20\\s*km के अंदर डिलीवरी`, "gi"), deliveryAcrossCopy(profile, "hi")],
      [new RegExp(`पूरे ${en} में,?\\s*20\\s*km`, "gi"), deliveryAcrossCopy(profile, "hi")],
      [
        new RegExp(
          `Delivery is inside a 20\\s*km service area of the ${en} dark store, and only for pincodes the city desk has switched on\\.`,
          "gi",
        ),
        `Conmart delivers across ${city.name} to the pincodes it serves.`,
      ],
    ];
    for (const [pattern, replacement] of replacements) next = next.replace(pattern, replacement);
  }
  next = next.replace(/Farther pincodes inside the radius aim for/gi, "Farther pincodes aim for");
  return next;
}

function cityNames(sqlite: Database.Database): CityName[] {
  if (!tableExists(sqlite, "cities")) {
    const fallback = cityProfile("lucknow");
    return [{ name: fallback.name, nameHi: fallback.nameHi }];
  }
  const rows = sqlite.prepare("SELECT slug, name FROM cities ORDER BY id").all() as { slug: string; name: string }[];
  const names = rows.map((row) => {
    const profile = cityProfile(row.slug);
    return { name: row.name, nameHi: profile.name === row.name ? profile.nameHi : row.name };
  });
  if (names.length) return names;
  const fallback = cityProfile("lucknow");
  return [{ name: fallback.name, nameHi: fallback.nameHi }];
}

function rewriteSixtyMinuteCopy(sqlite: Database.Database, changes: { table: string; id: string; column: string; before: string; after: string }[]) {
  const swaps: { table: string; id: string; column: string; before: string; after: string }[] = [];
  if (tableExists(sqlite, "cities") && columnNames(sqlite, "cities").has("delivery_time_text")) {
    const rows = sqlite.prepare("SELECT id, delivery_time_text as value FROM cities WHERE delivery_time_text = '60 minutes'").all() as { id: number; value: string }[];
    for (const row of rows) {
      sqlite.prepare("UPDATE cities SET delivery_time_text = ? WHERE id = ?").run("Fast delivery", row.id);
      swaps.push({ table: "cities", id: String(row.id), column: "delivery_time_text", before: row.value, after: "Fast delivery" });
    }
  }
  if (tableExists(sqlite, "settings")) {
    for (const key of ["delivery_timing", "tagline"]) {
      const row = sqlite.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
      if (!row?.value || !/60[\s-]*min/i.test(row.value)) continue;
      const after = key === "tagline" ? "Construction materials, delivered across Lucknow." : "Fast delivery";
      sqlite.prepare("UPDATE settings SET value = ? WHERE key = ?").run(after, key);
      swaps.push({ table: "settings", id: key, column: "value", before: row.value, after });
    }
  }
  for (const change of swaps) {
    changes.push(change);
    console.info(`Rewrote 60-minute copy in ${change.table}.${change.column} (${change.id})`);
  }
}

export function rewriteDeliveryRadiusCopy(sqlite: Database.Database): { table: string; id: string; column: string; before: string; after: string }[] {
  const cities = cityNames(sqlite);
  const changes: { table: string; id: string; column: string; before: string; after: string }[] = [];
  for (const target of TEXT_TARGETS) {
    if (!tableExists(sqlite, target.table)) continue;
    const columns = columnNames(sqlite, target.table);
    const usable = target.columns.filter((column) => columns.has(column));
    if (!usable.length || !columns.has(target.id)) continue;
    const rows = sqlite.prepare(`SELECT ${target.id} as rowId, ${usable.join(", ")} FROM ${target.table}`).all() as Record<string, string | number>[];
    for (const row of rows) {
      for (const column of usable) {
        const before = String(row[column] ?? "");
        if (!before) continue;
        if (!/20\s*km|20\s*किमी|within\s*20|inside the radius/i.test(before)) continue;
        const after = rewriteDeliveryRadiusText(before, cities);
        if (after === before) continue;
        sqlite.prepare(`UPDATE ${target.table} SET ${column} = ? WHERE ${target.id} = ?`).run(after, row.rowId);
        changes.push({ table: target.table, id: String(row.rowId), column, before, after });
        console.info(`Rewrote delivery radius copy in ${target.table}.${column} (${target.id}=${row.rowId})`);
      }
    }
  }
  rewriteSixtyMinuteCopy(sqlite, changes);
  return changes;
}
