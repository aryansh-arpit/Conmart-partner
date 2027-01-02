export type WeightClass = "light" | "medium" | "heavy" | "bulk";

/** Same classes as the Phase 2 fleet helper. */
export const VEHICLES = ["bike", "e_rickshaw", "loader", "tempo", "tractor"] as const;
export type VehicleType = (typeof VEHICLES)[number];
export type VehicleClass = VehicleType;

const VEHICLE_RANK: readonly VehicleType[] = VEHICLES;

export const VEHICLE_MAX_KG: Record<VehicleType, number> = {
  bike: 30,
  e_rickshaw: 250,
  loader: 1000,
  tempo: 3000,
  tractor: 8000,
};

export function weightClass(kg: number): WeightClass {
  const value = Number.isFinite(kg) ? kg : 0;
  if (value < 20) return "light";
  if (value < 50) return "medium";
  if (value < 250) return "heavy";
  return "bulk";
}

export function weightClassLabel(kind: WeightClass): string {
  switch (kind) {
    case "light":
      return "Light";
    case "medium":
      return "Medium";
    case "heavy":
      return "Heavy";
    case "bulk":
      return "Bulk";
  }
}

/** Smallest vehicle that can take this load. Ceilings match the Phase 2 fleet table. */
export function vehicleForLoadKg(kg: number): VehicleType {
  const value = Number.isFinite(kg) ? kg : 0;
  if (value <= 30) return "bike";
  if (value <= 250) return "e_rickshaw";
  if (value <= 1000) return "loader";
  if (value <= 3000) return "tempo";
  return "tractor";
}

export function vehicleClassForKg(kg: number): VehicleType {
  return vehicleForLoadKg(kg);
}

export function vehicleLabel(kind: string): string {
  switch (kind) {
    case "bike":
      return "Bike";
    case "e_rickshaw":
      return "E-rickshaw";
    case "loader":
      return "Loader";
    case "tempo":
      return "Tempo";
    case "tractor":
      return "Tractor";
    default:
      return kind;
  }
}

export function vehicleCanCarryLoad(vehicle: VehicleType, maxLoadKg: number, loadKg: number): boolean {
  if (!Number.isFinite(loadKg) || loadKg < 0) return false;
  if (maxLoadKg + 1e-9 < loadKg) return false;
  return vehicleRank(vehicle) >= vehicleRank(vehicleForLoadKg(loadKg));
}

export function vehicleRank(kind: VehicleClass): number {
  return VEHICLE_RANK.indexOf(kind);
}

export function vehicleCanCarry(rider: VehicleClass, required: VehicleClass): boolean {
  return vehicleRank(rider) >= vehicleRank(required);
}

export function formatWeight(kg: number): string {
  const value = Number.isFinite(kg) ? kg : 0;
  if (value >= 1000) {
    const tonnes = value / 1000;
    const digits = Number.isInteger(tonnes) ? 0 : 1;
    return `${tonnes.toFixed(digits)} t`;
  }
  if (Number.isInteger(value)) return `${value} kg`;
  return `${value.toFixed(1)} kg`;
}

export function pluralUnit(unit: string, qty: number): string {
  if (qty === 1) return unit;
  if (unit === "box") return "boxes";
  if (unit.endsWith("s")) return unit;
  return `${unit}s`;
}

export function formatQty(qty: number, unit: string): string {
  return `${qty} ${pluralUnit(unit, qty)}`;
}

export function loadSummary(qty: number, unit: string, unitWeightKg: number): string {
  const total = qty * unitWeightKg;
  return `${formatQty(qty, unit)} · ${formatWeight(total)} · ${vehicleLabel(vehicleClassForKg(total))}`;
}

export const UNKNOWN_WEIGHT_LABEL = "Weight confirm hoga · vehicle at checkout";

/**
 * Summary text for a load. Never prints "0 kg": an unknown or zero total shows the
 * confirmation note, and any estimated line is marked with "~" and "(approx)".
 */
export function loadLabel(totalKg: number, estimated: boolean): string {
  if (!Number.isFinite(totalKg) || totalKg <= 0) return UNKNOWN_WEIGHT_LABEL;
  const vehicle = vehicleLabel(vehicleForLoadKg(totalKg));
  return estimated ? `~${formatWeight(totalKg)} (approx) · ${vehicle}` : `${formatWeight(totalKg)} · ${vehicle}`;
}

export type WeightedLine = { weightGrams: number; qty: number; weightEstimated?: boolean };

/** Total kg of cart lines plus whether any line's weight is an estimate. */
export function cartLoad(lines: WeightedLine[]): { kg: number; estimated: boolean } {
  let grams = 0;
  let estimated = false;
  for (const line of lines) {
    grams += Math.max(0, line.weightGrams) * line.qty;
    if (line.weightEstimated) estimated = true;
  }
  return { kg: grams / 1000, estimated };
}
