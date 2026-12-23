import type Database from "better-sqlite3";

function sqliteDb(): Database.Database {
  // Lazy so additive-migrate can import the centre seed without a cycle through getDb.
  return (require("./db") as typeof import("./db")).getSqlite();
}

/** Approximate centres for the seeded service pincodes. Unknown pins fall back to the city warehouse. */
const CENTRES: Record<string, [number, number]> = {
  "226001": [26.8467, 80.9462],
  "226010": [26.8566, 80.9762],
  "226016": [26.849, 81.001],
  "226018": [26.87, 81.0],
  "226020": [26.86, 80.99],
  "226004": [26.812, 80.9],
  "226005": [26.808, 80.912],
  "226012": [26.82, 80.89],
  "226023": [26.79, 80.88],
  "208001": [26.472, 80.346],
  "208002": [26.46, 80.35],
  "208003": [26.45, 80.33],
  "208004": [26.48, 80.32],
  "208011": [26.45, 80.36],
  "208012": [26.49, 80.3],
};

const CITY_FALLBACK: Record<string, [number, number]> = {
  lucknow: [26.85, 80.95],
  kanpur: [26.46, 80.33],
  gurgaon: [28.46, 77.03],
  ayodhya: [26.79, 82.2],
  gorakhpur: [26.76, 83.37],
};

function offsetCentre(base: [number, number], code: string): [number, number] {
  const n = Number(code.slice(-2)) || 0;
  return [base[0] + (n % 10) * 0.008, base[1] + Math.floor(n / 10) * 0.008];
}

export function seedPincodeCentres(sqlite: Database.Database): void {
  const updateMissing = sqlite.prepare("UPDATE pincodes SET lat = ?, lon = ? WHERE code = ? AND lat IS NULL");
  for (const [code, [lat, lon]] of Object.entries(CENTRES)) updateMissing.run(lat, lon, code);
  const rows = sqlite
    .prepare(
      `SELECT p.code, p.lat, p.lon, c.slug
       FROM pincodes p JOIN cities c ON c.id = p.city_id`,
    )
    .all() as { code: string; lat: number | null; lon: number | null; slug: string }[];
  const rewrite = sqlite.prepare("UPDATE pincodes SET lat = ?, lon = ? WHERE code = ?");
  for (const row of rows) {
    const fallback = CITY_FALLBACK[row.slug] || CITY_FALLBACK.lucknow;
    const missing = row.lat == null || row.lon == null;
    const plantedInLucknow =
      row.slug !== "lucknow" &&
      row.lat != null &&
      row.lon != null &&
      Math.abs(row.lat - 26.85) < 0.15 &&
      Math.abs(row.lon - 80.95) < 0.15;
    if (!missing && !plantedInLucknow) continue;
    if (CENTRES[row.code] && !plantedInLucknow) continue;
    const [lat, lon] = CENTRES[row.code] && row.slug === "lucknow" ? CENTRES[row.code] : offsetCentre(fallback, row.code);
    rewrite.run(lat, lon, row.code);
  }
}

export function pincodeCentre(code: string, cityId: number): { lat: number; lon: number } | null {
  const sqlite = sqliteDb();
  const pin = sqlite.prepare("SELECT lat, lon FROM pincodes WHERE code = ?").get(code) as { lat: number | null; lon: number | null } | undefined;
  if (pin?.lat != null && pin.lon != null) return { lat: pin.lat, lon: pin.lon };
  const known = CENTRES[code];
  if (known) return { lat: known[0], lon: known[1] };
  const listed = sqlite
    .prepare(
      `SELECT lat, lon FROM warehouses
       WHERE city_id = ? AND active = 1 AND lat IS NOT NULL AND lon IS NOT NULL
         AND (',' || replace(pincodes, ' ', '') || ',') LIKE ?
       ORDER BY id LIMIT 1`,
    )
    .get(cityId, `%,${code},`) as { lat: number; lon: number } | undefined;
  if (listed) return listed;
  const fallback = sqlite
    .prepare("SELECT lat, lon FROM warehouses WHERE city_id = ? AND active = 1 AND lat IS NOT NULL AND lon IS NOT NULL ORDER BY id LIMIT 1")
    .get(cityId) as { lat: number; lon: number } | undefined;
  return fallback || null;
}

export function fillOrderDrop(orderId: number): void {
  const sqlite = sqliteDb();
  const order = sqlite
    .prepare("SELECT drop_lat as lat, pincode, city_id as cityId FROM orders WHERE id = ?")
    .get(orderId) as { lat: number | null; pincode: string; cityId: number } | undefined;
  if (!order || order.lat != null) return;
  const centre = pincodeCentre(order.pincode, order.cityId);
  if (!centre) return;
  sqlite.prepare("UPDATE orders SET drop_lat = ?, drop_lon = ?, drop_approximate = 1 WHERE id = ?").run(centre.lat, centre.lon, orderId);
}

export function setExplicitDrop(orderId: number, lat: number, lon: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) return false;
  sqliteDb().prepare("UPDATE orders SET drop_lat = ?, drop_lon = ?, drop_approximate = 0 WHERE id = ?").run(lat, lon, orderId);
  return true;
}
