import { randomInt } from "node:crypto";
import { getSqlite, nowIso } from "./db";
import { VEHICLE_MAX_KG, type VehicleType } from "./fleet";
import { hashPin } from "./rider-auth";
import { normalizePhone } from "./phone";

export const DEMO_RIDER_PIN = "2468";

const WAREHOUSES = [
  {
    slug: "lucknow",
    code: "LKO-GOMTI",
    name: "Lucknow Gomti Nagar Godown",
    address: "Gomti Nagar, Lucknow, Uttar Pradesh",
    lat: 26.8501,
    lon: 80.9762,
    pincodes: "226001,226010,226016,226018,226020",
    zones: "Gomti Nagar",
  },
  {
    slug: "lucknow",
    code: "LKO-ALAM",
    name: "Lucknow Alambagh Godown",
    address: "Alambagh, Lucknow, Uttar Pradesh",
    lat: 26.8042,
    lon: 80.9048,
    pincodes: "226004,226005,226012,226023",
    zones: "Alambagh",
  },
  {
    slug: "kanpur",
    code: "KNP-CIVIL",
    name: "Kanpur Civil Lines Godown",
    address: "Civil Lines, Kanpur, Uttar Pradesh",
    lat: 26.472,
    lon: 80.346,
    pincodes: "208001,208002,208003,208004,208011,208012",
    zones: "Civil Lines",
  },
];

const RIDERS: { phone: string; name: string; vehicle: VehicleType; city: string; warehouse: string }[] = [
  { phone: "9000000001", name: "DEMO Bike · Lucknow", vehicle: "bike", city: "lucknow", warehouse: "LKO-GOMTI" },
  { phone: "9000000002", name: "DEMO Loader · Lucknow", vehicle: "loader", city: "lucknow", warehouse: "LKO-ALAM" },
  { phone: "9000000003", name: "DEMO Tempo · Kanpur", vehicle: "tempo", city: "kanpur", warehouse: "KNP-CIVIL" },
  { phone: "9000000004", name: "DEMO E-rickshaw · Lucknow", vehicle: "e_rickshaw", city: "lucknow", warehouse: "LKO-GOMTI" },
];

function devLogin(): boolean {
  const env = (process.env.ENV || "development").toLowerCase();
  return env === "development" && process.env.OTP_DEV_MODE !== "false";
}

export function seedPhase2(): void {
  const sqlite = getSqlite();
  const now = nowIso();
  const cityId = (slug: string) => (sqlite.prepare("SELECT id FROM cities WHERE slug = ?").get(slug) as { id: number } | undefined)?.id ?? null;
  const warehouseCount = sqlite.prepare("SELECT COUNT(*) as n FROM warehouses").get() as { n: number };
  const createdWarehouses = warehouseCount.n === 0;
  if (createdWarehouses) {
    const insert = sqlite.prepare(
      `INSERT INTO warehouses (city_id, name, code, address, lat, lon, pincodes, zones, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    );
    for (const warehouse of WAREHOUSES) {
      const id = cityId(warehouse.slug);
      if (!id) continue;
      insert.run(id, warehouse.name, warehouse.code, warehouse.address, warehouse.lat, warehouse.lon, warehouse.pincodes, warehouse.zones, now);
    }
  }
  const riderCount = sqlite.prepare("SELECT COUNT(*) as n FROM riders").get() as { n: number };
  if (riderCount.n === 0) {
    const dev = devLogin();
    const pin = dev ? DEMO_RIDER_PIN : String(randomInt(100000, 999999));
    const insert = sqlite.prepare(
      `INSERT INTO riders (name, phone, pin_hash, city_id, warehouse_id, vehicle_type, max_load_kg, online, active, demo, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 1, ?)`,
    );
    for (const rider of RIDERS) {
      const phone = normalizePhone(rider.phone);
      const city = cityId(rider.city);
      const warehouse = sqlite.prepare("SELECT id FROM warehouses WHERE code = ?").get(rider.warehouse) as { id: number } | undefined;
      if (!phone || !city || !warehouse) continue;
      insert.run(rider.name, phone, hashPin(pin), city, warehouse.id, rider.vehicle, VEHICLE_MAX_KG[rider.vehicle], dev ? 1 : 0, now);
    }
  }
  const stockCount = sqlite.prepare("SELECT COUNT(*) as n FROM warehouse_inventory").get() as { n: number };
  if (stockCount.n === 0 && createdWarehouses) {
    const products = sqlite.prepare("SELECT id FROM products WHERE enabled = 1 ORDER BY id LIMIT 24").all() as { id: number }[];
    const warehouses = sqlite.prepare("SELECT id FROM warehouses WHERE active = 1").all() as { id: number }[];
    const insert = sqlite.prepare(
      `INSERT INTO warehouse_inventory (warehouse_id, product_id, stock_qty, low_stock_threshold, updated_at) VALUES (?, ?, 40, 5, ?)`,
    );
    for (const warehouse of warehouses) {
      for (const product of products) insert.run(warehouse.id, product.id, now);
    }
  }
}
