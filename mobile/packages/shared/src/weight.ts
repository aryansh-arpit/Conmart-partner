export type WeightClass = "light" | "medium" | "heavy" | "bulk";

export type VehicleClass = "bike" | "scooter" | "auto" | "pickup" | "mini_truck" | "truck";

const VEHICLE_RANK: readonly VehicleClass[] = ["bike", "scooter", "auto", "pickup", "mini_truck", "truck"];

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

/** Smallest vehicle that can take this load off a construction site. */
export function vehicleClassForKg(kg: number): VehicleClass {
  const value = Number.isFinite(kg) ? kg : 0;
  if (value <= 10) return "bike";
  if (value <= 25) return "scooter";
  if (value <= 80) return "auto";
  if (value <= 400) return "pickup";
  if (value <= 1200) return "mini_truck";
  return "truck";
}

export function vehicleLabel(kind: VehicleClass): string {
  switch (kind) {
    case "bike":
      return "Bike";
    case "scooter":
      return "Scooter";
    case "auto":
      return "Three-wheeler";
    case "pickup":
      return "Pickup";
    case "mini_truck":
      return "Mini truck";
    case "truck":
      return "Truck";
  }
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
