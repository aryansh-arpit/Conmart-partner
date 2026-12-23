import type Database from "better-sqlite3";
import { ADDRESS_LIMIT } from "./checkout-validate";
import { getSqlite, nowIso } from "./db";
import { lookupPin } from "./read";

export type AddressDto = {
  id: number;
  label: string;
  name: string;
  phone: string;
  address: string;
  area: string;
  landmark: string;
  pincode: string;
  cityId: number | null;
  citySlug: string | null;
  cityName: string | null;
  lat: number | null;
  lon: number | null;
  isDefault: boolean;
  serviceable: boolean;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AddressWrite = {
  label?: string;
  name: string;
  phone: string;
  address: string;
  area?: string;
  landmark?: string;
  pincode: string;
  lat?: number | null;
  lon?: number | null;
  isDefault?: boolean;
};

type AddressRow = {
  id: number;
  customerId: number;
  label: string;
  name: string;
  phone: string;
  line: string;
  area: string;
  landmark: string;
  pincode: string;
  cityId: number | null;
  citySlug: string | null;
  cityName: string | null;
  lat: number | null;
  lon: number | null;
  isDefault: number;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

const SELECT = `SELECT a.id, a.customer_id as customerId, a.label,
  COALESCE(a.name, '') as name, COALESCE(a.phone, '') as phone,
  a.line, a.area, a.landmark, a.pincode, a.city_id as cityId,
  c.slug as citySlug, COALESCE(NULLIF(a.city, ''), c.name) as cityName,
  a.lat, a.lon, COALESCE(a.is_default, 0) as isDefault,
  a.last_used_at as lastUsedAt, a.created_at as createdAt,
  COALESCE(a.updated_at, a.created_at) as updatedAt
  FROM customer_addresses a
  LEFT JOIN cities c ON c.id = a.city_id`;

const LIVE = "(a.deleted_at IS NULL OR a.deleted_at = '')";

function tableReady(sqlite: Database.Database): boolean {
  const row = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'customer_addresses'").get() as { name: string } | undefined;
  return Boolean(row);
}

function columns(sqlite: Database.Database): Set<string> {
  if (!tableReady(sqlite)) return new Set();
  return new Set((sqlite.pragma("table_info(customer_addresses)") as { name: string }[]).map((row) => row.name));
}

function ready(): boolean {
  const cols = columns(getSqlite());
  return cols.has("is_default") && cols.has("name") && cols.has("lon") && cols.has("deleted_at");
}

export function normalizeAddressKey(address: string, pincode: string): string {
  const line = address
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
  return `${line}|${pincode.replace(/\D/g, "").slice(0, 6)}`;
}

function findAddressByKey(customerId: number, address: string, pincode: string): number | null {
  const key = normalizeAddressKey(address, pincode);
  const rows = getSqlite()
    .prepare("SELECT id, line, pincode, deleted_at as deletedAt FROM customer_addresses WHERE customer_id = ? ORDER BY CASE WHEN deleted_at IS NULL OR deleted_at = '' THEN 0 ELSE 1 END, id")
    .all(customerId) as { id: number; line: string; pincode: string; deletedAt: string | null }[];
  return rows.find((row) => normalizeAddressKey(row.line, row.pincode) === key)?.id ?? null;
}

function cityForPin(pincode: string): { cityId: number | null; city: string } {
  const pin = lookupPin(pincode);
  if (pin.status === "ok") return { cityId: pin.cityId, city: pin.cityName };
  if (pin.status === "soon") {
    const row = getSqlite().prepare("SELECT id, name FROM cities WHERE slug = ?").get(pin.citySlug) as { id: number; name: string } | undefined;
    return { cityId: row?.id ?? null, city: pin.cityName };
  }
  return { cityId: null, city: "" };
}

function toDto(row: AddressRow): AddressDto {
  const pin = lookupPin(row.pincode);
  return {
    id: row.id,
    label: row.label || "",
    name: row.name || "",
    phone: row.phone || "",
    address: row.line || "",
    area: row.area || "",
    landmark: row.landmark || "",
    pincode: row.pincode || "",
    cityId: row.cityId,
    citySlug: row.citySlug,
    cityName: row.cityName,
    lat: row.lat,
    lon: row.lon,
    isDefault: Boolean(row.isDefault),
    serviceable: pin.status === "ok",
    lastUsedAt: row.lastUsedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function listAddressDtos(customerId: number): AddressDto[] {
  if (!ready()) return [];
  const rows = getSqlite()
    .prepare(`${SELECT} WHERE a.customer_id = ? AND ${LIVE} ORDER BY a.is_default DESC, COALESCE(a.last_used_at, '') DESC, a.id DESC`)
    .all(customerId) as AddressRow[];
  return rows.map(toDto);
}

export function getAddressDto(id: number, customerId: number): AddressDto | null {
  if (!ready()) return null;
  const row = getSqlite().prepare(`${SELECT} WHERE a.id = ? AND a.customer_id = ? AND ${LIVE}`).get(id, customerId) as AddressRow | undefined;
  return row ? toDto(row) : null;
}

export function defaultAddressDto(customerId: number): AddressDto | null {
  const rows = listAddressDtos(customerId);
  return rows.find((row) => row.isDefault) || rows[0] || null;
}

function clearDefault(sqlite: Database.Database, customerId: number) {
  sqlite.prepare("UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ?").run(customerId);
}

function promoteMostRecentlyUsed(sqlite: Database.Database, customerId: number) {
  const current = sqlite.prepare("SELECT id FROM customer_addresses WHERE customer_id = ? AND is_default = 1 AND (deleted_at IS NULL OR deleted_at = '') LIMIT 1").get(customerId) as { id: number } | undefined;
  if (current) return;
  const rows = sqlite
    .prepare("SELECT id, pincode FROM customer_addresses WHERE customer_id = ? AND (deleted_at IS NULL OR deleted_at = '') ORDER BY COALESCE(last_used_at, '') DESC, id DESC")
    .all(customerId) as { id: number; pincode: string }[];
  const next = rows.find((row) => lookupPin(row.pincode).status === "ok");
  if (next) sqlite.prepare("UPDATE customer_addresses SET is_default = 1, updated_at = ? WHERE id = ?").run(nowIso(), next.id);
}

export function countAddresses(customerId: number): number {
  if (!ready()) return 0;
  return (getSqlite().prepare("SELECT COUNT(*) as n FROM customer_addresses WHERE customer_id = ? AND (deleted_at IS NULL OR deleted_at = '')").get(customerId) as { n: number }).n;
}

export function createAddress(
  customerId: number,
  input: AddressWrite,
): { ok: true; address: AddressDto } | { ok: false; code: "ADDRESS_LIMIT" | "VALIDATION"; error: string } {
  if (!ready()) return { ok: false, code: "VALIDATION", error: "Saved addresses are not ready." };
  const existingId = findAddressByKey(customerId, input.address, input.pincode);
  if (existingId) {
    const pinOk = lookupPin(input.pincode).status === "ok";
    const updated = updateAddress(existingId, customerId, { ...input, isDefault: pinOk && (input.isDefault ?? countAddresses(customerId) === 0) });
    if (!updated.ok) return { ok: false, code: "VALIDATION", error: updated.error };
    fillEmptyProfile(customerId, { name: updated.address.name, email: "", gstin: "" });
    return { ok: true, address: updated.address };
  }
  if (countAddresses(customerId) >= ADDRESS_LIMIT) {
    return { ok: false, code: "ADDRESS_LIMIT", error: "You can save up to 10 addresses." };
  }
  const sqlite = getSqlite();
  const pin = input.pincode.replace(/\D/g, "").slice(0, 6);
  const city = cityForPin(pin);
  const now = nowIso();
  const existing = countAddresses(customerId);
  const serviceable = lookupPin(pin).status === "ok";
  const currentDefault = sqlite.prepare("SELECT id FROM customer_addresses WHERE customer_id = ? AND is_default = 1 AND (deleted_at IS NULL OR deleted_at = '') LIMIT 1").get(customerId) as { id: number } | undefined;
  const makeDefault = serviceable && (input.isDefault === true || existing === 0 || !currentDefault);
  if (makeDefault) clearDefault(sqlite, customerId);
  const inserted = sqlite
    .prepare(
      `INSERT INTO customer_addresses
        (customer_id, label, name, phone, line, area, pincode, landmark, city_id, city, lat, lon, is_default, last_used_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      customerId,
      (input.label || "").trim().slice(0, 30),
      input.name.trim().slice(0, 80),
      input.phone,
      input.address.trim().slice(0, 300),
      (input.area || "").trim().slice(0, 80),
      pin,
      (input.landmark || "").trim().slice(0, 80),
      city.cityId,
      city.city,
      input.lat ?? null,
      input.lon ?? null,
      makeDefault ? 1 : 0,
      null,
      now,
      now,
    );
  const address = getAddressDto(Number(inserted.lastInsertRowid), customerId);
  if (!address) return { ok: false, code: "VALIDATION", error: "Could not save that address." };
  fillEmptyProfile(customerId, { name: address.name, email: "", gstin: "" });
  return { ok: true, address };
}

export function updateAddress(
  id: number,
  customerId: number,
  input: Partial<AddressWrite>,
): { ok: true; address: AddressDto } | { ok: false; error: string } {
  const sqlite = getSqlite();
  const tombstone = sqlite.prepare("SELECT id FROM customer_addresses WHERE id = ? AND customer_id = ?").get(id, customerId) as { id: number } | undefined;
  if (!tombstone) return { ok: false, error: "That address was not found." };
  sqlite.prepare("UPDATE customer_addresses SET deleted_at = NULL WHERE id = ? AND customer_id = ?").run(id, customerId);
  const current = getAddressDto(id, customerId);
  if (!current) return { ok: false, error: "That address was not found." };
  const pin = (input.pincode ?? current.pincode).replace(/\D/g, "").slice(0, 6);
  const city = cityForPin(pin);
  const nextPin = (input.pincode ?? current.pincode).replace(/\D/g, "").slice(0, 6);
  const wantsDefault = Boolean(input.isDefault) && lookupPin(nextPin).status === "ok";
  if (wantsDefault) clearDefault(sqlite, customerId);
  sqlite
    .prepare(
      `UPDATE customer_addresses
       SET label = ?, name = ?, phone = ?, line = ?, area = ?, pincode = ?, landmark = ?, city_id = ?, city = ?, lat = ?, lon = ?, is_default = ?, updated_at = ?
       WHERE id = ? AND customer_id = ?`,
    )
    .run(
      (input.label ?? current.label).trim().slice(0, 30),
      (input.name ?? current.name).trim().slice(0, 80),
      input.phone ?? current.phone,
      (input.address ?? current.address).trim().slice(0, 300),
      (input.area ?? current.area).trim().slice(0, 80),
      pin,
      (input.landmark ?? current.landmark).trim().slice(0, 80),
      city.cityId,
      city.city,
      input.lat === undefined ? current.lat : input.lat,
      input.lon === undefined ? current.lon : input.lon,
      wantsDefault || (current.isDefault && lookupPin(nextPin).status === "ok") ? 1 : 0,
      nowIso(),
      id,
      customerId,
    );
  promoteMostRecentlyUsed(sqlite, customerId);
  const address = getAddressDto(id, customerId);
  if (!address) return { ok: false, error: "Could not save that address." };
  fillEmptyProfile(customerId, { name: address.name, email: "", gstin: "" });
  return { ok: true, address };
}

export function deleteAddress(id: number, customerId: number): { ok: true } | { ok: false; error: string } {
  const current = getAddressDto(id, customerId);
  if (!current) return { ok: false, error: "That address was not found." };
  const sqlite = getSqlite();
  sqlite.prepare("UPDATE customer_addresses SET deleted_at = ?, is_default = 0, updated_at = ? WHERE id = ? AND customer_id = ?").run(nowIso(), nowIso(), id, customerId);
  promoteMostRecentlyUsed(sqlite, customerId);
  return { ok: true };
}

export function setDefaultAddress(id: number, customerId: number): { ok: true; address: AddressDto } | { ok: false; error: string } {
  const current = getAddressDto(id, customerId);
  if (!current) return { ok: false, error: "That address was not found." };
  const sqlite = getSqlite();
  if (lookupPin(current.pincode).status !== "ok") return { ok: false, error: "Choose a serviceable address as the default." };
  clearDefault(sqlite, customerId);
  sqlite.prepare("UPDATE customer_addresses SET is_default = 1, updated_at = ? WHERE id = ? AND customer_id = ?").run(nowIso(), id, customerId);
  const address = getAddressDto(id, customerId);
  if (!address) return { ok: false, error: "That address was not found." };
  return { ok: true, address };
}

export function customerProfile(customerId: number): { name: string; email: string; gstin: string } | null {
  const row = getSqlite().prepare("SELECT name, email, gstin FROM customers WHERE id = ?").get(customerId) as
    | { name: string; email: string; gstin: string }
    | undefined;
  return row || null;
}

export function patchCustomerProfile(customerId: number, patch: { name?: string; email?: string; gstin?: string }): { name: string; email: string; gstin: string } | null {
  const current = customerProfile(customerId);
  if (!current) return null;
  getSqlite()
    .prepare("UPDATE customers SET name = ?, email = ?, gstin = ? WHERE id = ?")
    .run(patch.name ?? current.name ?? "", patch.email ?? current.email ?? "", patch.gstin ?? current.gstin ?? "", customerId);
  return customerProfile(customerId);
}

export function fillEmptyProfile(customerId: number, input: { name: string; email: string; gstin: string; cityId?: number | null }): void {
  const current = customerProfile(customerId);
  if (!current) return;
  getSqlite()
    .prepare("UPDATE customers SET name = ?, email = ?, gstin = ?, city_id = COALESCE(?, city_id) WHERE id = ?")
    .run(current.name || input.name, current.email || input.email, current.gstin || input.gstin, input.cityId ?? null, customerId);
}

export function rememberOrderAddress(input: {
  customerId: number;
  name: string;
  phone: string;
  email: string;
  gstin: string;
  address: string;
  area: string;
  landmark: string;
  pincode: string;
  cityId: number;
  lat?: number | null;
  lon?: number | null;
  saveAddress: boolean;
}): number | null {
  fillEmptyProfile(input.customerId, { name: input.name, email: input.email, gstin: input.gstin, cityId: input.cityId });
  if (!input.saveAddress || !ready()) return null;
  const sqlite = getSqlite();
  const key = normalizeAddressKey(input.address, input.pincode);
  const rows = sqlite.prepare("SELECT id, line, pincode FROM customer_addresses WHERE customer_id = ? AND (deleted_at IS NULL OR deleted_at = '')").all(input.customerId) as { id: number; line: string; pincode: string }[];
  const match = rows.find((row) => normalizeAddressKey(row.line, row.pincode) === key);
  const now = nowIso();
  if (match) {
    sqlite
      .prepare(
        `UPDATE customer_addresses
         SET name = ?, phone = ?, area = ?, landmark = ?, lat = COALESCE(?, lat), lon = COALESCE(?, lon), last_used_at = ?, updated_at = ?
         WHERE id = ? AND customer_id = ?`,
      )
      .run(input.name, input.phone, input.area, input.landmark, input.lat ?? null, input.lon ?? null, now, now, match.id, input.customerId);
    const hasDefault = sqlite.prepare("SELECT id FROM customer_addresses WHERE customer_id = ? AND is_default = 1 AND (deleted_at IS NULL OR deleted_at = '') LIMIT 1").get(input.customerId);
    if (!hasDefault && lookupPin(input.pincode).status === "ok") sqlite.prepare("UPDATE customer_addresses SET is_default = 1 WHERE id = ?").run(match.id);
    return match.id;
  }
  if (countAddresses(input.customerId) >= ADDRESS_LIMIT) return null;
  const created = createAddress(input.customerId, {
    name: input.name,
    phone: input.phone,
    address: input.address,
    area: input.area,
    landmark: input.landmark,
    pincode: input.pincode,
    lat: input.lat,
    lon: input.lon,
    isDefault: countAddresses(input.customerId) === 0 && lookupPin(input.pincode).status === "ok",
  });
  if (!created.ok) return null;
  sqlite.prepare("UPDATE customer_addresses SET last_used_at = ?, updated_at = ? WHERE id = ?").run(now, now, created.address.id);
  return created.address.id;
}

/** Guest phone lookup must never return another customer's saved details. */
export function guestPrefillForPhone(_phone: string): { name: string; email: string; gstin: string; addresses: AddressDto[] } {
  return { name: "", email: "", gstin: "", addresses: [] };
}

export function checkoutPrefill(input: { customerId?: number | null; phone?: string | null }): {
  authenticated: boolean;
  profile: { name: string; email: string; gstin: string } | null;
  addresses: AddressDto[];
} {
  if (input.customerId) {
    return { authenticated: true, profile: customerProfile(input.customerId), addresses: listAddressDtos(input.customerId) };
  }
  void input.phone;
  return { authenticated: false, profile: null, addresses: [] };
}

export { ADDRESS_LIMIT };
export { backfillSavedAddresses } from "./additive-migrate";
