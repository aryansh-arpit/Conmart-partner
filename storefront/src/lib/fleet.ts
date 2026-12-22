import { getSqlite, nowIso } from "./db";
import { fillOrderDrop } from "./drop-point";

export const VEHICLES = ["bike", "e_rickshaw", "loader", "tempo", "tractor"] as const;
export type VehicleType = (typeof VEHICLES)[number];

export const VEHICLE_LABELS: Record<VehicleType, string> = {
  bike: "Bike",
  e_rickshaw: "E-rickshaw",
  loader: "Loader",
  tempo: "Tempo",
  tractor: "Tractor",
};

/** Class ceilings. A heavier load steps up to the next class. Tractor is anything above 3000 kg. */
export const VEHICLE_MAX_KG: Record<VehicleType, number> = {
  bike: 30,
  e_rickshaw: 250,
  loader: 1000,
  tempo: 3000,
  tractor: 8000,
};

export function isVehicle(value: string): value is VehicleType {
  return (VEHICLES as readonly string[]).includes(value);
}

export function vehicleRank(vehicle: VehicleType): number {
  return VEHICLES.indexOf(vehicle);
}

export function vehicleForLoadKg(kg: number): VehicleType {
  if (kg <= 30) return "bike";
  if (kg <= 250) return "e_rickshaw";
  if (kg <= 1000) return "loader";
  if (kg <= 3000) return "tempo";
  return "tractor";
}

export function formatKg(grams: number): string {
  const kg = grams / 1000;
  if (kg >= 10) return `${Math.round(kg)} kg`;
  return `${kg.toFixed(1)} kg`;
}

export function lineKilograms(input: { name: string; unit?: string; qty: number; weightGrams?: number }): number {
  const qty = Number.isFinite(input.qty) ? Math.max(0, input.qty) : 0;
  const grams = input.weightGrams || 0;
  if (grams > 0) return (grams * qty) / 1000;
  const text = `${input.name} ${input.unit || ""}`.toLowerCase();
  let each = 1;
  if (/cement/.test(text)) each = 50;
  else if (/paint/.test(text) && /bucket|drum|20\s*l|20l/.test(text)) each = 20;
  else if (/paint/.test(text)) each = 10;
  else if (/sand|bajri|gitti|aggregate|gravel/.test(text)) each = 50;
  else if (/brick/.test(text)) each = 3;
  else if (/tmt|steel|sariya|rebar/.test(text)) each = 12;
  else if (/tile/.test(text)) each = 2;
  else if (/pipe|cpvc|upvc|plumbing/.test(text)) each = 3;
  return each * qty;
}

export function canCarry(vehicle: VehicleType, maxLoadKg: number, loadKg: number): boolean {
  if (!Number.isFinite(loadKg) || loadKg < 0) return false;
  if (maxLoadKg + 1e-9 < loadKg) return false;
  return vehicleRank(vehicle) >= vehicleRank(vehicleForLoadKg(loadKg));
}

export type WarehouseChoice = {
  warehouseId: number;
  code: string;
  name: string;
  address: string;
  lat: number | null;
  lon: number | null;
  score: number;
};

type WarehouseRow = {
  id: number;
  city_id: number;
  name: string;
  code: string;
  address: string;
  lat: number | null;
  lon: number | null;
  pincodes: string;
  zones: string;
  active: number;
};

function splitList(value: string): string[] {
  return value
    .split(/[,|\n]/)
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
}

export function routeWarehouse(input: {
  cityId: number;
  pincode: string;
  zone?: string;
  lines: { productId: number; qty: number }[];
}): WarehouseChoice | null {
  const sqlite = getSqlite();
  const rows = sqlite
    .prepare(
      `SELECT id, city_id, name, code, address, lat, lon, pincodes, zones, active
       FROM warehouses WHERE city_id = ? AND active = 1 ORDER BY id`,
    )
    .all(input.cityId) as WarehouseRow[];
  const pin = input.pincode.trim();
  const zone = (input.zone || "").trim().toLowerCase();
  let best: WarehouseChoice | null = null;
  for (const row of rows) {
    const pins = splitList(row.pincodes);
    const zones = splitList(row.zones);
    let score = 1;
    if (pin && pins.includes(pin)) score += 1000;
    if (zone && zones.some((item) => item === zone || zone.includes(item) || item.includes(zone))) score += 500;
    let covered = 0;
    for (const line of input.lines) {
      if (!line.productId || line.qty <= 0) continue;
      const stock = sqlite
        .prepare("SELECT stock_qty as qty FROM warehouse_inventory WHERE warehouse_id = ? AND product_id = ?")
        .get(row.id, line.productId) as { qty: number } | undefined;
      const qty = stock?.qty || 0;
      if (qty >= line.qty) {
        covered += 1;
        score += 100;
      }
      score += Math.min(qty, line.qty);
    }
    score += covered;
    const choice: WarehouseChoice = {
      warehouseId: row.id,
      code: row.code,
      name: row.name,
      address: row.address,
      lat: row.lat,
      lon: row.lon,
      score,
    };
    if (!best || choice.score > best.score || (choice.score === best.score && choice.warehouseId < best.warehouseId)) best = choice;
  }
  return best;
}

export type OrderPlan = {
  orderId: number;
  cityId: number;
  pincode: string;
  grams: number;
  kg: number;
  vehicle: VehicleType;
  warehouseId: number | null;
  warehouseName: string;
  warehouseAddress: string;
};

export function saveOrderPlan(orderId: number): OrderPlan | null {
  const sqlite = getSqlite();
  const order = sqlite
    .prepare("SELECT id, city_id as cityId, pincode, area, status FROM orders WHERE id = ?")
    .get(orderId) as { id: number; cityId: number; pincode: string; area: string; status: string } | undefined;
  if (!order) return null;
  const items = sqlite
    .prepare(
      `SELECT oi.name, oi.qty, oi.weight_grams as weightGrams, v.product_id as productId
       FROM order_items oi LEFT JOIN variants v ON v.id = oi.variant_id WHERE oi.order_id = ?`,
    )
    .all(orderId) as { name: string; qty: number; weightGrams: number; productId: number | null }[];
  const kg = items.reduce((sum, item) => sum + lineKilograms({ name: item.name, qty: item.qty, weightGrams: item.weightGrams }), 0);
  const grams = Math.round(kg * 1000);
  const vehicle = vehicleForLoadKg(kg);
  const warehouse = routeWarehouse({
    cityId: order.cityId,
    pincode: order.pincode,
    zone: order.area,
    lines: items.filter((item) => item.productId).map((item) => ({ productId: item.productId as number, qty: item.qty })),
  });
  sqlite
    .prepare(
      `UPDATE orders SET load_grams = ?, vehicle_class = ?, warehouse_id = COALESCE(?, warehouse_id), updated_at = ? WHERE id = ?`,
    )
    .run(grams, vehicle, warehouse?.warehouseId ?? null, nowIso(), orderId);
  fillOrderDrop(orderId);
  return {
    orderId,
    cityId: order.cityId,
    pincode: order.pincode,
    grams,
    kg,
    vehicle,
    warehouseId: warehouse?.warehouseId ?? null,
    warehouseName: warehouse?.name || "",
    warehouseAddress: warehouse?.address || "",
  };
}

export type RiderCandidate = {
  id: number;
  name: string;
  phone: string;
  cityId: number | null;
  warehouseId: number | null;
  vehicleType: VehicleType;
  maxLoadKg: number;
  online: number;
  active: number;
};

export function pickRider(input: { cityId: number; loadKg: number; warehouseId: number | null; onlineOnly: boolean; testOnly?: boolean }): RiderCandidate | null {
  const sqlite = getSqlite();
  const rows = sqlite
    .prepare(
      `SELECT id, name, phone, city_id as cityId, warehouse_id as warehouseId, vehicle_type as vehicleType,
              max_load_kg as maxLoadKg, online, active
       FROM riders WHERE active = 1 AND city_id = ? AND (? = 0 OR online = 1) AND COALESCE(is_test, 0) = ?`,
    )
    .all(input.cityId, input.onlineOnly ? 1 : 0, input.testOnly ? 1 : 0) as RiderCandidate[];
  const needed = vehicleForLoadKg(input.loadKg);
  const eligible = rows.filter((rider) => isVehicle(rider.vehicleType) && canCarry(rider.vehicleType, rider.maxLoadKg, input.loadKg));
  eligible.sort((a, b) => {
    const classGap = vehicleRank(a.vehicleType) - vehicleRank(needed) - (vehicleRank(b.vehicleType) - vehicleRank(needed));
    if (classGap !== 0) return classGap;
    const zoneA = input.warehouseId && a.warehouseId === input.warehouseId ? 0 : 1;
    const zoneB = input.warehouseId && b.warehouseId === input.warehouseId ? 0 : 1;
    if (zoneA !== zoneB) return zoneA - zoneB;
    if (a.maxLoadKg !== b.maxLoadKg) return a.maxLoadKg - b.maxLoadKg;
    return a.id - b.id;
  });
  return eligible[0] || null;
}

export function nearestFreeRider(input: {
  cityId: number;
  loadKg: number;
  warehouseId: number | null;
  orderId: number;
  exclude?: Set<number>;
  testOnly?: boolean;
}): (RiderCandidate & { distanceKm: number }) | null {
  const sqlite = getSqlite();
  const target = input.warehouseId
    ? (sqlite.prepare("SELECT lat, lon FROM warehouses WHERE id = ?").get(input.warehouseId) as { lat: number | null; lon: number | null } | undefined)
    : undefined;
  const rows = sqlite
    .prepare(
      `SELECT r.id, r.name, r.phone, r.city_id as cityId, r.warehouse_id as warehouseId, r.vehicle_type as vehicleType,
              r.max_load_kg as maxLoadKg, r.online, r.active, r.last_lat as lastLat, r.last_lon as lastLon,
              w.lat as baseLat, w.lon as baseLon
       FROM riders r LEFT JOIN warehouses w ON w.id = r.warehouse_id
       WHERE r.active = 1 AND r.online = 1 AND r.city_id = ? AND COALESCE(r.is_test, 0) = ?`,
    )
    .all(input.cityId, input.testOnly ? 1 : 0) as (RiderCandidate & { lastLat: number | null; lastLon: number | null; baseLat: number | null; baseLon: number | null })[];
  const busy = new Set(
    (
      sqlite
        .prepare(
          `SELECT delivery_rider_id as riderId FROM orders
           WHERE delivery_rider_id IS NOT NULL AND id != ?
             AND status != 'cancelled'
             AND delivery_status IN ('ASSIGNED', 'ACCEPTED', 'AT_WAREHOUSE', 'PICKED_UP', 'OUT_FOR_DELIVERY')`,
        )
        .all(input.orderId) as { riderId: number }[]
    ).map((row) => row.riderId),
  );
  const exclude = input.exclude || new Set<number>();
  const ranked = rows
    .filter((rider) => isVehicle(rider.vehicleType) && canCarry(rider.vehicleType, rider.maxLoadKg, input.loadKg) && !busy.has(rider.id) && !exclude.has(rider.id))
    .map((rider) => {
      const lat = rider.lastLat ?? rider.baseLat;
      const lon = rider.lastLon ?? rider.baseLon;
      const distanceKm =
        lat != null && lon != null && target?.lat != null && target.lon != null ? haversineKm(lat, lon, target.lat, target.lon) : 9999;
      return { ...rider, distanceKm };
    });
  ranked.sort((a, b) => a.distanceKm - b.distanceKm || a.id - b.id);
  return ranked[0] || null;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = (value: number) => (value * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function etaMinutes(from: { lat: number; lon: number } | null, to: { lat: number; lon: number } | null, leg: "pickup" | "drop"): number {
  const pad = leg === "drop" ? 8 : 18;
  if (!from || !to) return leg === "drop" ? 25 : 45;
  const minutes = Math.round((haversineKm(from.lat, from.lon, to.lat, to.lon) / 22) * 60) + pad;
  return Math.max(8, Math.min(180, minutes));
}
