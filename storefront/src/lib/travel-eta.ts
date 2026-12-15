import { getSqlite } from "./db";
import { isVehicle, VEHICLES, type VehicleType } from "./fleet";

export const DEFAULT_SPEED_KMH: Record<VehicleType, number> = {
  bike: 20,
  e_rickshaw: 20,
  loader: 15,
  tempo: 15,
  tractor: 12,
};

export const DEFAULT_LOADING_MIN: Record<VehicleType, number> = {
  bike: 5,
  e_rickshaw: 8,
  loader: 12,
  tempo: 15,
  tractor: 20,
};

export type EtaProfile = {
  speeds: Record<VehicleType, number>;
  loading: Record<VehicleType, number>;
};

export function defaultEtaProfile(): EtaProfile {
  return {
    speeds: { ...DEFAULT_SPEED_KMH },
    loading: { ...DEFAULT_LOADING_MIN },
  };
}

export function parseEtaConfig(raw: string | null | undefined): EtaProfile {
  const profile = defaultEtaProfile();
  if (!raw?.trim()) return profile;
  try {
    const parsed = JSON.parse(raw) as { speeds?: Record<string, unknown>; loading?: Record<string, unknown> };
    for (const vehicle of VEHICLES) {
      const speed = Number(parsed.speeds?.[vehicle]);
      const loading = Number(parsed.loading?.[vehicle]);
      if (Number.isFinite(speed) && speed > 0 && speed <= 120) profile.speeds[vehicle] = speed;
      if (Number.isFinite(loading) && loading >= 0 && loading <= 180) profile.loading[vehicle] = loading;
    }
  } catch {
    return defaultEtaProfile();
  }
  return profile;
}

/** distanceKm * 1.3 / speed * 60 + loading minutes. */
export function travelMinutes(distanceKm: number, vehicle: string, profile: EtaProfile = defaultEtaProfile()): number {
  const kind: VehicleType = isVehicle(vehicle) ? vehicle : "bike";
  const speed = profile.speeds[kind] > 0 ? profile.speeds[kind] : DEFAULT_SPEED_KMH[kind];
  const loading = profile.loading[kind];
  const km = Number.isFinite(distanceKm) && distanceKm > 0 ? distanceKm : 0;
  return Math.max(1, Math.round((km * 1.3 / speed) * 60 + loading));
}

export function cityEtaProfile(cityId: number): EtaProfile {
  const row = getSqlite().prepare("SELECT eta_config as eta FROM cities WHERE id = ?").get(cityId) as { eta: string | null } | undefined;
  return parseEtaConfig(row?.eta);
}
