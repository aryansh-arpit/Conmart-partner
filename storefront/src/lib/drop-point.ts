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

export function seedPincodeCentres(sqlite: Database.Database): void {
  const update = sqlite.prepare("UPDATE pincodes SET lat = ?, lon = ? WHERE code = ? AND lat IS NULL");
  for (const [code, [lat, lon]] of Object.entries(CENTRES)) update.run(lat, lon, code);
  const missing = sqlite.prepare("SELECT code FROM pincodes WHERE lat IS NULL OR lon IS NULL").all() as { code: string }[];
  for (const row of missing) {
    const n = Number(row.code.slice(-2)) || 0;
    const base = row.code.startsWith("208") ? [26.46, 80.33] : [26.85, 80.95];
    update.run(base[0] + (n % 10) * 0.008, base[1] + Math.floor(n / 10) * 0.008, row.code);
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
