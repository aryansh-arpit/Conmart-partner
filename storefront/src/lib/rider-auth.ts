import { hashOtp, newOtpCode, otpDevMode, safeEqual } from "./auth";
import { getSqlite, nowIso } from "./db";
import { isVehicle, type VehicleType } from "./fleet";
import { randomId } from "./passwords";
import { normalizePhone } from "./phone";
import { isTestPhone, testOtpCode } from "./sandbox";
import { deleteFcmTokensForRider } from "./fcm-tokens";

const PIN_PEPPER = "rider-pin";

export function hashPin(pin: string): string {
  return hashOtp(`${PIN_PEPPER}:${pin}`);
}

export function pinMatches(pin: string, stored: string): boolean {
  return safeEqual(hashPin(pin), stored);
}

export type RiderPublic = {
  id: number;
  name: string;
  phone: string;
  cityId: number | null;
  warehouseId: number | null;
  vehicleType: VehicleType;
  maxLoadKg: number;
  online: boolean;
  active: boolean;
  demo: boolean;
  test: boolean;
  lastLat: number | null;
  lastLon: number | null;
  lastPingAt: string | null;
  cityName: string;
};

type RiderRow = {
  id: number;
  name: string;
  phone: string;
  pin_hash: string;
  city_id: number | null;
  warehouse_id: number | null;
  vehicle_type: string;
  max_load_kg: number;
  online: number;
  active: number;
  demo: number;
  is_test?: number;
  last_lat: number | null;
  last_lon: number | null;
  last_ping_at: string | null;
};

function cityNameFor(cityId: number | null): string {
  if (!cityId) return "";
  const city = getSqlite().prepare("SELECT name FROM cities WHERE id = ?").get(cityId) as { name: string } | undefined;
  return city?.name || "";
}

function publicRider(row: RiderRow): RiderPublic {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    cityId: row.city_id,
    warehouseId: row.warehouse_id,
    vehicleType: isVehicle(row.vehicle_type) ? row.vehicle_type : "bike",
    maxLoadKg: row.max_load_kg,
    online: row.online === 1,
    active: row.active === 1,
    demo: row.demo === 1,
    test: row.is_test === 1,
    lastLat: row.last_lat,
    lastLon: row.last_lon,
    lastPingAt: row.last_ping_at,
    cityName: cityNameFor(row.city_id),
  };
}

export function riderFromToken(token: string | null | undefined): (RiderPublic & { token: string }) | null {
  if (!token) return null;
  const row = getSqlite()
    .prepare(
      `SELECT r.* FROM rider_sessions s JOIN riders r ON r.id = s.rider_id
       WHERE s.id = ? AND s.expires_at > ? AND r.active = 1`,
    )
    .get(token, nowIso()) as RiderRow | undefined;
  if (!row) return null;
  return { ...publicRider(row), token };
}

function sessionFor(riderId: number): string {
  const token = randomId();
  const expires = new Date(Date.now() + 1000 * 60 * 60 * 24 * 14).toISOString();
  getSqlite().prepare("INSERT INTO rider_sessions (id, rider_id, expires_at, created_at) VALUES (?, ?, ?, ?)").run(token, riderId, expires, nowIso());
  return token;
}

function consumeRiderOtp(phone: string, code: string): boolean {
  if (!otpDevMode() || code.length < 4) return false;
  const sqlite = getSqlite();
  const challenge = sqlite
    .prepare(
      `SELECT id, code_hash as codeHash, attempts, expires_at as expiresAt FROM otp_challenges
       WHERE channel = 'rider' AND destination = ? AND consumed_at IS NULL ORDER BY id DESC LIMIT 1`,
    )
    .get(phone) as { id: number; codeHash: string; attempts: number; expiresAt: string } | undefined;
  if (!challenge || challenge.expiresAt < nowIso() || challenge.attempts >= 5) return false;
  if (!safeEqual(challenge.codeHash, hashOtp(code))) {
    sqlite.prepare("UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ?").run(challenge.id);
    return false;
  }
  sqlite.prepare("UPDATE otp_challenges SET consumed_at = ? WHERE id = ?").run(nowIso(), challenge.id);
  return true;
}

export function loginRider(phoneRaw: string, secret: string): { ok: true; token: string; rider: RiderPublic } | { ok: false; error: string } {
  const phone = normalizePhone(phoneRaw);
  const code = secret.replace(/\D/g, "");
  if (!phone || code.length < 4 || code.length > 8) return { ok: false, error: "Phone or PIN did not match." };
  const row = getSqlite().prepare("SELECT * FROM riders WHERE phone = ?").get(phone) as RiderRow | undefined;
  if (!row || row.active !== 1) return { ok: false, error: "Phone or PIN did not match." };
  const pinOk = pinMatches(code, row.pin_hash);
  const otpOk = !pinOk && consumeRiderOtp(phone, code);
  if (!pinOk && !otpOk) return { ok: false, error: "Phone or PIN did not match." };
  const token = sessionFor(row.id);
  return { ok: true, token, rider: publicRider(row) };
}

export function requestRiderOtp(phoneRaw: string): { ok: true; devCode?: string } | { ok: false; error: string } {
  const phone = normalizePhone(phoneRaw);
  if (!phone) return { ok: false, error: "Enter a valid mobile number." };
  const test = isTestPhone(phone);
  if (!otpDevMode() && !test) return { ok: false, error: "Rider OTP messages are not enabled." };
  const rider = getSqlite().prepare("SELECT id FROM riders WHERE phone = ? AND active = 1").get(phone) as { id: number } | undefined;
  if (!rider) return { ok: false, error: "Phone or PIN did not match." };
  const fixed = test ? testOtpCode() : null;
  if (test && !fixed) return { ok: false, error: "Test OTP is not configured." };
  const code = fixed || newOtpCode();
  getSqlite()
    .prepare(
      `INSERT INTO otp_challenges (channel, destination, code_hash, dev_code, attempts, expires_at, created_at)
       VALUES ('rider', ?, ?, ?, 0, ?, ?)`,
    )
    .run(phone, hashOtp(code), test ? null : code, new Date(Date.now() + 10 * 60 * 1000).toISOString(), nowIso());
  return test ? { ok: true } : { ok: true, devCode: code };
}

export function logoutRider(token: string | null): void {
  if (!token) return;
  getSqlite().prepare("DELETE FROM rider_sessions WHERE id = ?").run(token);
}

export function loadRider(id: number): RiderPublic | null {
  const row = getSqlite().prepare("SELECT * FROM riders WHERE id = ?").get(id) as RiderRow | undefined;
  return row ? publicRider(row) : null;
}

export function saveRiderRecord(input: {
  id?: number;
  name: string;
  phone: string;
  pin?: string;
  cityId: number | null;
  warehouseId: number | null;
  vehicleType: VehicleType;
  maxLoadKg: number;
  online: boolean;
  active: boolean;
  test?: boolean;
}): { ok: true; id: number } | { ok: false; error: string } {
  const phone = normalizePhone(input.phone);
  if (!phone) return { ok: false, error: "Enter a 10-digit mobile number." };
  if (input.name.trim().length < 2) return { ok: false, error: "Add the rider's name." };
  if (!isVehicle(input.vehicleType)) return { ok: false, error: "Choose a vehicle type." };
  if (!Number.isFinite(input.maxLoadKg) || input.maxLoadKg < 1 || input.maxLoadKg > 20000) {
    return { ok: false, error: "Max load must be between 1 and 20000 kg." };
  }
  const sqlite = getSqlite();
  if (input.cityId) {
    const city = sqlite.prepare("SELECT id FROM cities WHERE id = ?").get(input.cityId);
    if (!city) return { ok: false, error: "That city is not in the directory." };
  }
  if (input.warehouseId) {
    const warehouse = sqlite.prepare("SELECT city_id as cityId FROM warehouses WHERE id = ?").get(input.warehouseId) as { cityId: number } | undefined;
    if (!warehouse) return { ok: false, error: "That warehouse was not found." };
    if (input.cityId && warehouse.cityId !== input.cityId) return { ok: false, error: "The warehouse is in a different city." };
  }
  const pin = (input.pin || "").replace(/\D/g, "");
  if (!input.id && (pin.length < 4 || pin.length > 8)) return { ok: false, error: "Set a 4 to 8 digit PIN." };
  if (input.id && input.pin && (pin.length < 4 || pin.length > 8)) return { ok: false, error: "PIN must be 4 to 8 digits." };
  const clash = sqlite.prepare("SELECT id FROM riders WHERE phone = ? AND id != ?").get(phone, input.id || 0) as { id: number } | undefined;
  if (clash) return { ok: false, error: "That phone is already used by a rider." };
  if (!input.id) {
    const inserted = sqlite
      .prepare(
        `INSERT INTO riders (name, phone, pin_hash, city_id, warehouse_id, vehicle_type, max_load_kg, online, active, demo, is_test, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .run(
        input.name.trim(),
        phone,
        hashPin(pin),
        input.cityId,
        input.warehouseId,
        input.vehicleType,
        Math.round(input.maxLoadKg),
        input.online ? 1 : 0,
        input.active ? 1 : 0,
        input.test ? 1 : 0,
        nowIso(),
      );
    return { ok: true, id: Number(inserted.lastInsertRowid) };
  }
  if (pin) {
    sqlite
      .prepare(
        `UPDATE riders SET name = ?, phone = ?, pin_hash = ?, city_id = ?, warehouse_id = ?, vehicle_type = ?,
         max_load_kg = ?, online = ?, active = ?, is_test = ? WHERE id = ?`,
      )
      .run(
        input.name.trim(),
        phone,
        hashPin(pin),
        input.cityId,
        input.warehouseId,
        input.vehicleType,
        Math.round(input.maxLoadKg),
        input.online ? 1 : 0,
        input.active ? 1 : 0,
        input.test ? 1 : 0,
        input.id,
      );
  } else {
    sqlite
      .prepare(
        `UPDATE riders SET name = ?, phone = ?, city_id = ?, warehouse_id = ?, vehicle_type = ?,
         max_load_kg = ?, online = ?, active = ?, is_test = ? WHERE id = ?`,
      )
      .run(
        input.name.trim(),
        phone,
        input.cityId,
        input.warehouseId,
        input.vehicleType,
        Math.round(input.maxLoadKg),
        input.online ? 1 : 0,
        input.active ? 1 : 0,
        input.test ? 1 : 0,
        input.id,
      );
  }
  return { ok: true, id: input.id };
}

export function removeRider(id: number): { ok: true; removed: "deleted" | "deactivated" } | { ok: false; error: string } {
  const sqlite = getSqlite();
  const row = sqlite.prepare("SELECT id FROM riders WHERE id = ?").get(id);
  if (!row) return { ok: false, error: "Rider not found." };
  const used = sqlite.prepare("SELECT COUNT(*) as n FROM orders WHERE delivery_rider_id = ?").get(id) as { n: number };
  if (used.n > 0) {
    sqlite.prepare("UPDATE riders SET active = 0, online = 0 WHERE id = ?").run(id);
    return { ok: true, removed: "deactivated" };
  }
  sqlite.prepare("DELETE FROM rider_sessions WHERE rider_id = ?").run(id);
  sqlite.prepare("DELETE FROM rider_locations WHERE rider_id = ?").run(id);
  deleteFcmTokensForRider(id);
  sqlite.prepare("DELETE FROM riders WHERE id = ?").run(id);
  return { ok: true, removed: "deleted" };
}

export function completedDeliveries(riderId: number): number {
  const row = getSqlite()
    .prepare("SELECT COUNT(*) as n FROM orders WHERE delivery_rider_id = ? AND delivery_status = 'DELIVERED' AND COALESCE(is_test, 0) = 0")
    .get(riderId) as { n: number };
  return row.n;
}

export function devPinHint(pinHash: string): string | null {
  if (!otpDevMode()) return null;
  return pinMatches("2468", pinHash) ? "2468" : null;
}
