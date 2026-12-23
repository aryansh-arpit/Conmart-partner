import { haversineKm } from "./fleet";
import { getSqlite } from "./db";
import { lookupPin, type PinJudge } from "./read";
import { seedPincodeCentres } from "./drop-point";

export type NearestPin = {
  pincode: string;
  cityName: string;
  citySlug: string;
  area: string;
  lat: number;
  lon: number;
  distanceKm: number;
  pin: PinJudge;
};

/** Resolve a browser lat/lon to the nearest pincode centre already stored in the DB. No external geocoder. */
export function nearestPincode(lat: number, lon: number): NearestPin | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  seedPincodeCentres(getSqlite());
  const rows = getSqlite()
    .prepare(
      `SELECT p.code, p.lat, p.lon, c.name as cityName, c.slug as citySlug
       FROM pincodes p JOIN cities c ON c.id = p.city_id
       WHERE p.lat IS NOT NULL AND p.lon IS NOT NULL`,
    )
    .all() as { code: string; lat: number; lon: number; cityName: string; citySlug: string }[];
  let best: (typeof rows)[number] | null = null;
  let bestKm = Number.POSITIVE_INFINITY;
  for (const row of rows) {
    const km = haversineKm(lat, lon, row.lat, row.lon);
    if (km < bestKm) {
      bestKm = km;
      best = row;
    }
  }
  if (!best) return null;
  return {
    pincode: best.code,
    cityName: best.cityName,
    citySlug: best.citySlug,
    area: best.cityName,
    lat: best.lat,
    lon: best.lon,
    distanceKm: Math.round(bestKm * 1000) / 1000,
    pin: lookupPin(best.code),
  };
}
