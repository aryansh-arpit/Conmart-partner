import { cityProfile } from "./city-ui";
import { haversineKm } from "./fleet";
import { getSqlite } from "./db";
import { lookupPin, type PinJudge } from "./read";
import { seedPincodeCentres } from "./drop-point";
import { allLucknowOpen } from "./store-ops-settings";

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

function cityCentre(slug: string, cityId: number): { lat: number; lon: number } | null {
  const profile = cityProfile(slug);
  if (profile.lat != null && profile.lon != null) return { lat: profile.lat, lon: profile.lon };
  const warehouse = getSqlite()
    .prepare(
      `SELECT lat, lon FROM warehouses
       WHERE city_id = ? AND active = 1 AND lat IS NOT NULL AND lon IS NOT NULL
       ORDER BY id LIMIT 1`,
    )
    .get(cityId) as { lat: number; lon: number } | undefined;
  return warehouse || null;
}

/** Resolve a browser lat/lon to a serviceable pincode. Never jumps to a far or closed city. */
export function nearestPincode(lat: number, lon: number): NearestPin | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  seedPincodeCentres(getSqlite());
  const sqlite = getSqlite();
  const cities = sqlite
    .prepare("SELECT id, slug, name, service_radius_km as radiusKm FROM cities WHERE enabled = 1")
    .all() as { id: number; slug: string; name: string; radiusKm: number }[];
  let nearestCity: (typeof cities)[number] | null = null;
  let nearestCityKm = Number.POSITIVE_INFINITY;
  for (const city of cities) {
    const centre = cityCentre(city.slug, city.id);
    if (!centre) continue;
    const km = haversineKm(lat, lon, centre.lat, centre.lon);
    if (km < nearestCityKm) {
      nearestCityKm = km;
      nearestCity = city;
    }
  }
  if (!nearestCity) return null;
  const radiusKm = nearestCity.radiusKm > 0 ? nearestCity.radiusKm : 20;
  const lucknowOpen = allLucknowOpen() && nearestCity.slug === "lucknow";
  const lucknowBoundKm = 80;
  if (lucknowOpen ? nearestCityKm > lucknowBoundKm : nearestCityKm > radiusKm) return null;

  const rows = sqlite
    .prepare(
      `SELECT p.code, p.lat, p.lon, c.name as cityName, c.slug as citySlug
       FROM pincodes p JOIN cities c ON c.id = p.city_id
       WHERE p.city_id = ? AND p.enabled = 1 AND c.enabled = 1
         AND p.lat IS NOT NULL AND p.lon IS NOT NULL`,
    )
    .all(nearestCity.id) as { code: string; lat: number; lon: number; cityName: string; citySlug: string }[];
  let best: (typeof rows)[number] | null = null;
  let bestKm = Number.POSITIVE_INFINITY;
  for (const row of rows) {
    const km = haversineKm(lat, lon, row.lat, row.lon);
    if (km < bestKm) {
      bestKm = km;
      best = row;
    }
  }
  if (!best || (lucknowOpen ? bestKm > lucknowBoundKm : bestKm > radiusKm)) return null;
  const pin = lookupPin(best.code);
  if (pin.status !== "ok") return null;
  return {
    pincode: best.code,
    cityName: best.cityName,
    citySlug: best.citySlug,
    area: best.cityName,
    lat: best.lat,
    lon: best.lon,
    distanceKm: Math.round(bestKm * 1000) / 1000,
    pin,
  };
}
