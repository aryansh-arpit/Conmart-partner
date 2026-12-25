import { intSetting } from "./settings";

export function gpsStaleMinutes(): number {
  const value = intSetting("gps_stale_minutes", 15);
  return value > 0 ? value : 15;
}

export function gpsIsFresh(pingAt: string | null | undefined, now = Date.now()): boolean {
  if (!pingAt) return false;
  const at = Date.parse(pingAt);
  if (!Number.isFinite(at)) return false;
  return now - at <= gpsStaleMinutes() * 60_000;
}

/** Stale or missing GPS is ignored for assignment. Warehouse coordinates stay as the fallback. */
export function assignmentPoint(
  lastLat: number | null | undefined,
  lastLon: number | null | undefined,
  pingAt: string | null | undefined,
  baseLat: number | null | undefined,
  baseLon: number | null | undefined,
): { lat: number; lon: number } | null {
  if (gpsIsFresh(pingAt) && lastLat != null && lastLon != null) return { lat: lastLat, lon: lastLon };
  if (baseLat != null && baseLon != null) return { lat: baseLat, lon: baseLon };
  return null;
}
