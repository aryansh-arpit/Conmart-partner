import { getSqlite, nowIso } from "./db";
import { pincodeCentre } from "./drop-point";
import {
  VEHICLES,
  VEHICLE_MAX_KG,
  cementBagCount,
  haversineKm,
  isVehicle,
  lineKilograms,
  vehicleForLoadKg,
  type VehicleType,
} from "./fleet";
import { recordRefund } from "./refunds";
import { flag, getSetting, setSetting } from "./settings";
import type { LangMessages } from "./api-errors";

/** Owner fare names mapped onto the existing dispatch vehicle classes. Auto-dispatch ranks stay unchanged. */
export const FARE_VEHICLE_LABELS: Record<VehicleType, string> = {
  bike: "Bike",
  e_rickshaw: "E-loader",
  loader: "3-wheeler",
  tempo: "Tata Ace (dala)",
  tractor: "Pickup",
};

export type VehicleRate = {
  vehicleClass: VehicleType;
  basePaise: number;
  includedKm: number;
  perKmPaise: number;
  enabled: boolean;
};

export const DEFAULT_VEHICLE_RATES: Record<VehicleType, Omit<VehicleRate, "vehicleClass">> = {
  bike: { basePaise: 4000, includedKm: 2, perKmPaise: 1000, enabled: true },
  e_rickshaw: { basePaise: 7000, includedKm: 1, perKmPaise: 1200, enabled: true },
  loader: { basePaise: 6500, includedKm: 0, perKmPaise: 1200, enabled: true },
  tempo: { basePaise: 30000, includedKm: 0, perKmPaise: 1700, enabled: true },
  tractor: { basePaise: 45000, includedKm: 0, perKmPaise: 2100, enabled: true },
};

export const LOAD_NOT_SERVICEABLE: LangMessages = {
  en: "This order is heavier than the largest vehicle we can send. Reduce the load or split the order.",
  hi: "यह ऑर्डर हमारे सबसे बड़े वाहन से भारी है। वजन कम करें या ऑर्डर बाँटें।",
  hinglish: "Yeh order hamare sabse bade vehicle se bhaari hai. Load kam karein ya order split karein.",
};

export const DELIVERY_MAX_NOTE =
  "Delivery charge (maximum) ₹X. If your order is delivered together with nearby orders, this can be lower and your cash amount will be reduced.";

export type DeliveryFeeQuote = {
  quotedPaise: number;
  maxPaise: number;
  finalPaise: number;
  adjustmentPaise: number;
  isMaximum: boolean;
  vehicleClass: VehicleType | "";
  distanceKm: number;
  engineEnabled: boolean;
  provisional: boolean;
  loadKg: number;
  loadEstimated: boolean;
};

export type LoadLine = {
  name: string;
  unit?: string;
  qty: number;
  weightGrams?: number | null;
};

export type CityFeeSettings = {
  cityId: number;
  slug: string;
  godownLat: number | null;
  godownLon: number | null;
  marginBps: number;
  roadFactor: number;
  minFeePaise: number;
  roundToRupee: boolean;
  provisional: boolean;
  rates: VehicleRate[];
};

/** Round half up to an integer. Works for positive paise amounts. */
export function roundHalfUp(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.floor(value + 0.5);
}

export function vehicleFarePaise(rate: Pick<VehicleRate, "basePaise" | "includedKm" | "perKmPaise">, distanceKm: number): number {
  const km = Number.isFinite(distanceKm) ? Math.max(0, distanceKm) : 0;
  const extra = Math.max(0, km - Math.max(0, rate.includedKm));
  return Math.max(0, roundHalfUp(rate.basePaise + extra * rate.perKmPaise));
}

export function customerFeePaise(input: {
  farePaise: number;
  marginBps: number;
  minFeePaise?: number;
  roundToRupee?: boolean;
}): number {
  const margin = Math.max(0, Math.round(input.marginBps));
  let fee = roundHalfUp((Math.max(0, input.farePaise) * (10000 + margin)) / 10000);
  if (input.roundToRupee) fee = roundHalfUp(fee / 100) * 100;
  const minFee = Math.max(0, Math.round(input.minFeePaise || 0));
  return Math.max(minFee, fee);
}

function citySlug(cityId: number): string {
  try {
    const row = getSqlite().prepare("SELECT slug FROM cities WHERE id = ?").get(cityId) as { slug: string } | undefined;
    return row?.slug || "";
  } catch {
    return "";
  }
}

function cityKey(cityId: number, key: string): string {
  const slug = citySlug(cityId);
  return slug ? `city.${slug}.${key}` : `city.${cityId}.${key}`;
}

function readCityOrGlobal(cityId: number, key: string, fallback: string): string {
  const city = getSetting(cityKey(cityId, key));
  if (city != null && String(city).trim() !== "") return String(city);
  const global = getSetting(key);
  if (global != null && String(global).trim() !== "") return String(global);
  return fallback;
}

function parseCoord(value: string): number | null {
  if (!value.trim()) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function godownCoords(cityId: number): { lat: number; lon: number } | null {
  const lat = parseCoord(readCityOrGlobal(cityId, "godown_lat", ""));
  const lon = parseCoord(readCityOrGlobal(cityId, "godown_lon", ""));
  if (lat == null || lon == null) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

/** One source of truth with batch 2: distance_fee_engine. delivery_fee_engine_enabled is kept in sync. */
export function deliveryFeeEngineRequested(): boolean {
  return getSetting("distance_fee_engine") === "true" || flag("distance_fee_engine") || getSetting("delivery_fee_engine_enabled") === "true";
}

export function deliveryFeeEngineOn(cityId: number): boolean {
  return deliveryFeeEngineRequested() && godownCoords(cityId) != null;
}

export function engineEnableBlockReason(cityId: number): string {
  if (godownCoords(cityId)) return "";
  return "Godown latitude and longitude are empty. Set both before the delivery fee engine can be turned on.";
}

export function setDeliveryFeeEngineEnabled(on: boolean, cityId?: number): { ok: true } | { ok: false; error: string } {
  if (on) {
    const cities = cityId
      ? [{ id: cityId }]
      : (getSqlite().prepare("SELECT id FROM cities WHERE enabled = 1").all() as { id: number }[]);
    const blocked = cities.find((city) => !godownCoords(city.id));
    if (blocked) return { ok: false, error: engineEnableBlockReason(blocked.id) };
  }
  const value = on ? "true" : "false";
  setSetting("distance_fee_engine", value);
  setSetting("delivery_fee_engine_enabled", value);
  return { ok: true };
}

function tableReady(name: string): boolean {
  try {
    const row = getSqlite().prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) as { name: string } | undefined;
    return Boolean(row);
  } catch {
    return false;
  }
}

export function loadVehicleRates(cityId: number): VehicleRate[] {
  const stored = new Map<string, VehicleRate>();
  if (tableReady("delivery_vehicle_rates")) {
    const rows = getSqlite()
      .prepare(
        `SELECT vehicle_class as vehicleClass, base_paise as basePaise, included_km as includedKm,
                per_km_paise as perKmPaise, enabled
         FROM delivery_vehicle_rates WHERE city_id = ?`,
      )
      .all(cityId) as { vehicleClass: string; basePaise: number; includedKm: number; perKmPaise: number; enabled: number }[];
    for (const row of rows) {
      if (!isVehicle(row.vehicleClass)) continue;
      stored.set(row.vehicleClass, {
        vehicleClass: row.vehicleClass,
        basePaise: Math.max(0, Math.round(row.basePaise)),
        includedKm: Math.max(0, Number(row.includedKm) || 0),
        perKmPaise: Math.max(0, Math.round(row.perKmPaise)),
        enabled: Boolean(row.enabled),
      });
    }
  }
  return VEHICLES.map((vehicle) => stored.get(vehicle) || { vehicleClass: vehicle, ...DEFAULT_VEHICLE_RATES[vehicle] });
}

export function cityFeeSettings(cityId: number): CityFeeSettings {
  const margin = Number(readCityOrGlobal(cityId, "delivery_margin_bps", "2000"));
  const road = Number(readCityOrGlobal(cityId, "delivery_road_factor", "1.3"));
  const minFee = Number(readCityOrGlobal(cityId, "delivery_min_fee_paise", "0"));
  return {
    cityId,
    slug: citySlug(cityId),
    godownLat: parseCoord(readCityOrGlobal(cityId, "godown_lat", "")),
    godownLon: parseCoord(readCityOrGlobal(cityId, "godown_lon", "")),
    marginBps: Number.isFinite(margin) ? Math.max(0, Math.round(margin)) : 2000,
    roadFactor: Number.isFinite(road) && road > 0 ? road : 1.3,
    minFeePaise: Number.isFinite(minFee) ? Math.max(0, Math.round(minFee)) : 0,
    roundToRupee: readCityOrGlobal(cityId, "delivery_round_to_rupee", "false") === "true",
    provisional: readCityOrGlobal(cityId, "delivery_rates_provisional", "true") !== "false",
    rates: loadVehicleRates(cityId),
  };
}

export function saveCityFeeSettings(input: {
  cityId: number;
  godownLat?: string;
  godownLon?: string;
  marginBps?: number;
  roadFactor?: number;
  minFeePaise?: number;
  roundToRupee?: boolean;
  provisional?: boolean;
  rates?: Partial<VehicleRate>[];
}): void {
  const slug = citySlug(input.cityId);
  if (!slug) return;
  if (input.godownLat != null) setSetting(`city.${slug}.godown_lat`, String(input.godownLat).trim());
  if (input.godownLon != null) setSetting(`city.${slug}.godown_lon`, String(input.godownLon).trim());
  if (input.marginBps != null && Number.isFinite(input.marginBps)) setSetting(`city.${slug}.delivery_margin_bps`, String(Math.max(0, Math.round(input.marginBps))));
  if (input.roadFactor != null && Number.isFinite(input.roadFactor) && input.roadFactor > 0) {
    setSetting(`city.${slug}.delivery_road_factor`, String(input.roadFactor));
  }
  if (input.minFeePaise != null && Number.isFinite(input.minFeePaise)) {
    setSetting(`city.${slug}.delivery_min_fee_paise`, String(Math.max(0, Math.round(input.minFeePaise))));
  }
  if (input.roundToRupee != null) setSetting(`city.${slug}.delivery_round_to_rupee`, input.roundToRupee ? "true" : "false");
  if (input.provisional != null) setSetting(`city.${slug}.delivery_rates_provisional`, input.provisional ? "true" : "false");
  if (!tableReady("delivery_vehicle_rates") || !input.rates) return;
  const upsert = getSqlite().prepare(
    `INSERT INTO delivery_vehicle_rates (city_id, vehicle_class, base_paise, included_km, per_km_paise, enabled)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(city_id, vehicle_class) DO UPDATE SET
       base_paise = excluded.base_paise,
       included_km = excluded.included_km,
       per_km_paise = excluded.per_km_paise,
       enabled = excluded.enabled`,
  );
  const current = new Map(loadVehicleRates(input.cityId).map((rate) => [rate.vehicleClass, rate]));
  for (const patch of input.rates) {
    if (!patch.vehicleClass || !isVehicle(patch.vehicleClass)) continue;
    const prev = current.get(patch.vehicleClass) || { vehicleClass: patch.vehicleClass, ...DEFAULT_VEHICLE_RATES[patch.vehicleClass] };
    upsert.run(
      input.cityId,
      patch.vehicleClass,
      patch.basePaise != null ? Math.max(0, Math.round(patch.basePaise)) : prev.basePaise,
      patch.includedKm != null ? Math.max(0, Number(patch.includedKm) || 0) : prev.includedKm,
      patch.perKmPaise != null ? Math.max(0, Math.round(patch.perKmPaise)) : prev.perKmPaise,
      patch.enabled == null ? (prev.enabled ? 1 : 0) : patch.enabled ? 1 : 0,
    );
  }
}

export function orderLoad(lines: LoadLine[]): { kg: number; estimated: boolean; cementBags: number } {
  let kg = 0;
  let estimated = false;
  for (const line of lines) {
    const grams = line.weightGrams || 0;
    if (grams <= 0) estimated = true;
    kg += lineKilograms({ name: line.name, unit: line.unit, qty: line.qty, weightGrams: grams });
  }
  return { kg, estimated, cementBags: cementBagCount(lines.map((line) => ({ name: line.name, qty: line.qty, weightGrams: line.weightGrams }))) };
}

export function largestEnabledVehicle(cityId: number): VehicleType | null {
  const enabled = loadVehicleRates(cityId).filter((rate) => rate.enabled);
  if (!enabled.length) return null;
  return enabled[enabled.length - 1].vehicleClass;
}

export function chooseVehicleForLoad(kg: number, cityId: number, cementBags = 0): { vehicle: VehicleType | null; oversize: boolean } {
  const preferred = vehicleForLoadKg(kg, cityId, cementBags);
  const rates = loadVehicleRates(cityId);
  const enabled = rates.filter((rate) => rate.enabled).map((rate) => rate.vehicleClass);
  if (!enabled.length) return { vehicle: null, oversize: true };
  const largest = enabled[enabled.length - 1];
  if (kg > VEHICLE_MAX_KG[largest] + 1e-9) return { vehicle: null, oversize: true };
  if (enabled.includes(preferred) && kg <= VEHICLE_MAX_KG[preferred] + 1e-9) return { vehicle: preferred, oversize: false };
  const next = enabled.find((vehicle) => VEHICLES.indexOf(vehicle) >= VEHICLES.indexOf(preferred) && kg <= VEHICLE_MAX_KG[vehicle] + 1e-9);
  if (next) return { vehicle: next, oversize: false };
  return { vehicle: null, oversize: true };
}

export function dropPoint(input: { lat?: number | null; lon?: number | null; pincode: string; cityId: number }): { lat: number; lon: number } | null {
  if (input.lat != null && input.lon != null && Number.isFinite(input.lat) && Number.isFinite(input.lon)) {
    return { lat: input.lat, lon: input.lon };
  }
  return pincodeCentre(input.pincode, input.cityId);
}

export function roadDistanceKm(from: { lat: number; lon: number }, to: { lat: number; lon: number }, roadFactor: number): number {
  const factor = Number.isFinite(roadFactor) && roadFactor > 0 ? roadFactor : 1.3;
  return haversineKm(from.lat, from.lon, to.lat, to.lon) * factor;
}

function rateFor(cityId: number, vehicle: VehicleType): VehicleRate {
  return loadVehicleRates(cityId).find((rate) => rate.vehicleClass === vehicle) || { vehicleClass: vehicle, ...DEFAULT_VEHICLE_RATES[vehicle] };
}

export function feeForDistance(cityId: number, vehicle: VehicleType, distanceKm: number): number {
  const settings = cityFeeSettings(cityId);
  const fare = vehicleFarePaise(rateFor(cityId, vehicle), distanceKm);
  return customerFeePaise({
    farePaise: fare,
    marginBps: settings.marginBps,
    minFeePaise: settings.minFeePaise,
    roundToRupee: settings.roundToRupee,
  });
}

export function flatDeliveryQuote(basePaise: number, slotFeePaise = 0): DeliveryFeeQuote {
  const fee = Math.max(0, Math.round(basePaise)) + Math.max(0, Math.round(slotFeePaise || 0));
  return {
    quotedPaise: fee,
    maxPaise: fee,
    finalPaise: fee,
    adjustmentPaise: 0,
    isMaximum: false,
    vehicleClass: "",
    distanceKm: 0,
    engineEnabled: false,
    provisional: false,
    loadKg: 0,
    loadEstimated: false,
  };
}

export function quoteCheckoutFee(input: {
  cityId: number;
  pincode: string;
  lines: LoadLine[];
  dropLat?: number | null;
  dropLon?: number | null;
  slotFeePaise?: number;
  flatBasePaise: number;
}): { ok: true; fee: DeliveryFeeQuote; deliveryPaise: number } | { ok: false; code: "LOAD_NOT_SERVICEABLE"; messages: LangMessages; error: string } {
  const slot = Math.max(0, Math.round(input.slotFeePaise || 0));
  if (!deliveryFeeEngineOn(input.cityId)) {
    const fee = flatDeliveryQuote(input.flatBasePaise, slot);
    return { ok: true, fee, deliveryPaise: fee.quotedPaise };
  }
  const load = orderLoad(input.lines);
  const chosen = chooseVehicleForLoad(load.kg, input.cityId, load.cementBags);
  if (chosen.oversize || !chosen.vehicle) {
    return { ok: false, code: "LOAD_NOT_SERVICEABLE", messages: LOAD_NOT_SERVICEABLE, error: LOAD_NOT_SERVICEABLE.en };
  }
  const godown = godownCoords(input.cityId);
  const drop = dropPoint({ lat: input.dropLat, lon: input.dropLon, pincode: input.pincode, cityId: input.cityId });
  const settings = cityFeeSettings(input.cityId);
  const distanceKm = godown && drop ? roadDistanceKm(godown, drop, settings.roadFactor) : 0;
  const maxPaise = feeForDistance(input.cityId, chosen.vehicle, distanceKm) + slot;
  const fee: DeliveryFeeQuote = {
    quotedPaise: maxPaise,
    maxPaise,
    finalPaise: maxPaise,
    adjustmentPaise: 0,
    isMaximum: true,
    vehicleClass: chosen.vehicle,
    distanceKm: roundHalfUp(distanceKm * 1000) / 1000,
    engineEnabled: true,
    provisional: settings.provisional,
    loadKg: load.kg,
    loadEstimated: load.estimated,
  };
  return { ok: true, fee, deliveryPaise: maxPaise };
}

export function persistOrderFee(orderId: number, fee: DeliveryFeeQuote): void {
  const sqlite = getSqlite();
  const cols = sqlite.pragma("table_info(orders)") as { name: string }[];
  if (!cols.some((col) => col.name === "delivery_fee_quoted_paise")) return;
  sqlite
    .prepare(
      `UPDATE orders SET delivery_fee_quoted_paise = ?, delivery_fee_final_paise = ?, delivery_fee_adjustment_paise = ?,
         delivery_distance_km = ?, delivery_load_estimated = ?, vehicle_class = COALESCE(NULLIF(?, ''), vehicle_class)
       WHERE id = ?`,
    )
    .run(fee.quotedPaise, fee.finalPaise, fee.adjustmentPaise, fee.distanceKm || null, fee.loadEstimated ? 1 : 0, fee.vehicleClass, orderId);
}

export function orderFeeContract(orderId: number): DeliveryFeeQuote | null {
  const sqlite = getSqlite();
  const cols = sqlite.pragma("table_info(orders)") as { name: string }[];
  if (!cols.some((col) => col.name === "delivery_fee_quoted_paise")) return null;
  const row = sqlite
    .prepare(
      `SELECT city_id as cityId, delivery_paise as deliveryPaise, vehicle_class as vehicleClass,
              delivery_fee_quoted_paise as quoted, delivery_fee_final_paise as finalFee,
              delivery_fee_adjustment_paise as adjustment, delivery_distance_km as distanceKm,
              delivery_load_estimated as estimated
       FROM orders WHERE id = ?`,
    )
    .get(orderId) as
    | {
        cityId: number;
        deliveryPaise: number;
        vehicleClass: string;
        quoted: number | null;
        finalFee: number | null;
        adjustment: number | null;
        distanceKm: number | null;
        estimated: number;
      }
    | undefined;
  if (!row) return null;
  const engineEnabled = deliveryFeeEngineOn(row.cityId);
  const quoted = row.quoted ?? row.deliveryPaise;
  const finalFee = row.finalFee ?? row.deliveryPaise;
  return {
    quotedPaise: quoted,
    maxPaise: quoted,
    finalPaise: finalFee,
    adjustmentPaise: row.adjustment ?? quoted - finalFee,
    isMaximum: engineEnabled && (row.adjustment == null || row.adjustment === 0) && finalFee === quoted,
    vehicleClass: isVehicle(row.vehicleClass) ? row.vehicleClass : "",
    distanceKm: row.distanceKm || 0,
    engineEnabled,
    provisional: engineEnabled ? cityFeeSettings(row.cityId).provisional : false,
    loadKg: 0,
    loadEstimated: Boolean(row.estimated),
  };
}

export function feeContractFromQuote(fee: DeliveryFeeQuote) {
  return {
    quotedPaise: fee.quotedPaise,
    maxPaise: fee.maxPaise,
    finalPaise: fee.finalPaise,
    adjustmentPaise: fee.adjustmentPaise,
    isMaximum: fee.isMaximum,
    vehicleClass: fee.vehicleClass,
    distanceKm: fee.distanceKm,
    engineEnabled: fee.engineEnabled,
    provisional: fee.provisional,
  };
}

type TripStopInput = { orderId: number; lat: number; lon: number; quotedPaise: number };

export function splitTripFares(input: {
  tripFarePaise: number;
  legs: { orderId: number; legKm: number; maxPaise: number }[];
}): { orderId: number; sharePaise: number; finalPaise: number; adjustmentPaise: number }[] {
  const totalKm = input.legs.reduce((sum, leg) => sum + Math.max(0, leg.legKm), 0);
  const n = input.legs.length || 1;
  const raw = input.legs.map((leg) => {
    const ratio = totalKm > 0 ? Math.max(0, leg.legKm) / totalKm : 1 / n;
    return { ...leg, sharePaise: roundHalfUp(input.tripFarePaise * ratio) };
  });
  const drift = input.tripFarePaise - raw.reduce((sum, row) => sum + row.sharePaise, 0);
  if (raw.length) raw[raw.length - 1].sharePaise += drift;
  return raw.map((row) => {
    const finalPaise = Math.min(row.maxPaise, Math.max(0, row.sharePaise));
    return {
      orderId: row.orderId,
      sharePaise: row.sharePaise,
      finalPaise,
      adjustmentPaise: row.maxPaise - finalPaise,
    };
  });
}

function orderDrop(orderId: number): { cityId: number; pincode: string; lat: number | null; lon: number | null; quoted: number; loadGrams: number } | null {
  const sqlite = getSqlite();
  const cols = sqlite.pragma("table_info(orders)") as { name: string }[];
  const quotedCol = cols.some((col) => col.name === "delivery_fee_quoted_paise") ? "COALESCE(delivery_fee_quoted_paise, delivery_paise)" : "delivery_paise";
  return (
    (sqlite
      .prepare(
        `SELECT city_id as cityId, pincode, drop_lat as lat, drop_lon as lon, ${quotedCol} as quoted, COALESCE(load_grams, 0) as loadGrams
         FROM orders WHERE id = ?`,
      )
      .get(orderId) as { cityId: number; pincode: string; lat: number | null; lon: number | null; quoted: number; loadGrams: number } | undefined) || null
  );
}

function orderLines(orderId: number): LoadLine[] {
  return getSqlite()
    .prepare("SELECT name, qty, weight_grams as weightGrams FROM order_items WHERE order_id = ?")
    .all(orderId) as LoadLine[];
}

export function previewTrip(input: { cityId: number; orderIds: number[] }):
  | {
      ok: true;
      vehicleClass: VehicleType;
      tripKm: number;
      tripFarePaise: number;
      provisional: boolean;
      stops: { orderId: number; stopOrder: number; lat: number; lon: number; legKm: number; quotedPaise: number; sharePaise: number; finalPaise: number; adjustmentPaise: number }[];
    }
  | { ok: false; error: string } {
  if (!deliveryFeeEngineOn(input.cityId)) return { ok: false, error: "The delivery fee engine is off for this city." };
  const godown = godownCoords(input.cityId);
  if (!godown) return { ok: false, error: engineEnableBlockReason(input.cityId) };
  if (input.orderIds.length < 1) return { ok: false, error: "Add at least one order to the trip." };
  const settings = cityFeeSettings(input.cityId);
  const stops: TripStopInput[] = [];
  let loadKg = 0;
  let cementBags = 0;
  for (const orderId of input.orderIds) {
    const order = orderDrop(orderId);
    if (!order || order.cityId !== input.cityId) return { ok: false, error: `Order ${orderId} is not in this city.` };
    const drop = dropPoint({ lat: order.lat, lon: order.lon, pincode: order.pincode, cityId: order.cityId });
    if (!drop) return { ok: false, error: `Order ${orderId} has no drop coordinates.` };
    const load = orderLoad(orderLines(orderId));
    loadKg += load.kg;
    cementBags += load.cementBags;
    stops.push({ orderId, lat: drop.lat, lon: drop.lon, quotedPaise: order.quoted });
  }
  const chosen = chooseVehicleForLoad(loadKg, input.cityId, cementBags);
  if (!chosen.vehicle) return { ok: false, error: LOAD_NOT_SERVICEABLE.en };
  let prev = godown;
  const legs: { orderId: number; legKm: number; maxPaise: number; lat: number; lon: number }[] = [];
  for (const stop of stops) {
    const legKm = roadDistanceKm(prev, { lat: stop.lat, lon: stop.lon }, settings.roadFactor);
    legs.push({ orderId: stop.orderId, legKm, maxPaise: stop.quotedPaise, lat: stop.lat, lon: stop.lon });
    prev = { lat: stop.lat, lon: stop.lon };
  }
  const tripKm = legs.reduce((sum, leg) => sum + leg.legKm, 0);
  const tripFarePaise = feeForDistance(input.cityId, chosen.vehicle, tripKm);
  const split = splitTripFares({
    tripFarePaise,
    legs: legs.map((leg) => ({ orderId: leg.orderId, legKm: leg.legKm, maxPaise: leg.maxPaise })),
  });
  return {
    ok: true,
    vehicleClass: chosen.vehicle,
    tripKm: roundHalfUp(tripKm * 1000) / 1000,
    tripFarePaise,
    provisional: settings.provisional,
    stops: legs.map((leg, index) => ({
      orderId: leg.orderId,
      stopOrder: index + 1,
      lat: leg.lat,
      lon: leg.lon,
      legKm: roundHalfUp(leg.legKm * 1000) / 1000,
      quotedPaise: leg.maxPaise,
      sharePaise: split[index].sharePaise,
      finalPaise: split[index].finalPaise,
      adjustmentPaise: split[index].adjustmentPaise,
    })),
  };
}

export function createTrip(input: { cityId: number; orderIds: number[]; actor: string }): { ok: true; tripId: number } | { ok: false; error: string } {
  const preview = previewTrip(input);
  if (!preview.ok) return preview;
  const sqlite = getSqlite();
  const godown = godownCoords(input.cityId);
  const now = nowIso();
  const tripId = sqlite.transaction(() => {
    const inserted = sqlite
      .prepare(
        `INSERT INTO delivery_trips (city_id, status, vehicle_class, godown_lat, godown_lon, trip_km, trip_fare_paise, created_at, actor)
         VALUES (?, 'draft', ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(input.cityId, preview.vehicleClass, godown?.lat ?? null, godown?.lon ?? null, preview.tripKm, preview.tripFarePaise, now, input.actor.slice(0, 80));
    const id = Number(inserted.lastInsertRowid);
    const insertStop = sqlite.prepare(
      `INSERT INTO delivery_trip_stops (trip_id, order_id, stop_order, lat, lon, leg_km, quoted_paise, share_paise, final_paise, adjustment_paise)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const stop of preview.stops) {
      insertStop.run(id, stop.orderId, stop.stopOrder, stop.lat, stop.lon, stop.legKm, stop.quotedPaise, stop.sharePaise, stop.finalPaise, stop.adjustmentPaise);
    }
    return id;
  })();
  return { ok: true, tripId };
}

export function listTrips(cityId = 0) {
  if (!tableReady("delivery_trips")) return [];
  const sqlite = getSqlite();
  const trips = sqlite
    .prepare(
      `SELECT id, city_id as cityId, status, vehicle_class as vehicleClass, trip_km as tripKm, trip_fare_paise as tripFarePaise,
              created_at as createdAt, finalized_at as finalizedAt, actor
       FROM delivery_trips WHERE (? = 0 OR city_id = ?) ORDER BY id DESC LIMIT 50`,
    )
    .all(cityId, cityId) as {
    id: number;
    cityId: number;
    status: string;
    vehicleClass: string;
    tripKm: number;
    tripFarePaise: number;
    createdAt: string;
    finalizedAt: string | null;
    actor: string;
  }[];
  const stops = sqlite.prepare(
    `SELECT trip_id as tripId, order_id as orderId, stop_order as stopOrder, lat, lon, leg_km as legKm,
            quoted_paise as quotedPaise, share_paise as sharePaise, final_paise as finalPaise, adjustment_paise as adjustmentPaise
     FROM delivery_trip_stops WHERE trip_id = ? ORDER BY stop_order, id`,
  );
  return trips.map((trip) => ({ ...trip, stops: stops.all(trip.id) }));
}

export function loadTrip(tripId: number) {
  if (!tableReady("delivery_trips")) return null;
  const trip = getSqlite()
    .prepare(
      `SELECT id, city_id as cityId, status, vehicle_class as vehicleClass, trip_km as tripKm, trip_fare_paise as tripFarePaise,
              created_at as createdAt, finalized_at as finalizedAt, actor
       FROM delivery_trips WHERE id = ?`,
    )
    .get(tripId) as { id: number; cityId: number; status: string; vehicleClass: string; tripKm: number; tripFarePaise: number } | undefined;
  if (!trip) return null;
  const stops = getSqlite()
    .prepare(`SELECT order_id as orderId FROM delivery_trip_stops WHERE trip_id = ? ORDER BY stop_order, id`)
    .all(tripId) as { orderId: number }[];
  return { ...trip, orderIds: stops.map((stop) => stop.orderId) };
}

async function creditCollectedDifference(orderId: number, amountPaise: number, tripId: number, actor: string): Promise<void> {
  if (amountPaise <= 0) return;
  await recordRefund({
    orderId,
    amountPaise,
    reason: "Delivery fee reduced after batched trip",
    actor,
    idempotencyKey: `delivery-fee-trip-${tripId}-order-${orderId}`,
  });
}

export async function finalizeTrip(tripId: number, actor: string): Promise<{ ok: true; trip: ReturnType<typeof listTrips>[number] } | { ok: false; error: string }> {
  const trip = loadTrip(tripId);
  if (!trip) return { ok: false, error: "Trip not found." };
  if (trip.status === "finalized") {
    const listed = listTrips(trip.cityId).find((row) => Number(row.id) === tripId);
    return listed ? { ok: true, trip: listed } : { ok: false, error: "Trip not found." };
  }
  const preview = previewTrip({ cityId: trip.cityId, orderIds: trip.orderIds });
  if (!preview.ok) return preview;
  const sqlite = getSqlite();
  const now = nowIso();
  sqlite.transaction(() => {
    sqlite
      .prepare(`UPDATE delivery_trips SET status = 'finalized', vehicle_class = ?, trip_km = ?, trip_fare_paise = ?, finalized_at = ?, actor = ? WHERE id = ?`)
      .run(preview.vehicleClass, preview.tripKm, preview.tripFarePaise, now, actor.slice(0, 80), tripId);
    const updateStop = sqlite.prepare(
      `UPDATE delivery_trip_stops SET lat = ?, lon = ?, leg_km = ?, quoted_paise = ?, share_paise = ?, final_paise = ?, adjustment_paise = ? WHERE trip_id = ? AND order_id = ?`,
    );
    for (const stop of preview.stops) {
      updateStop.run(stop.lat, stop.lon, stop.legKm, stop.quotedPaise, stop.sharePaise, stop.finalPaise, stop.adjustmentPaise, tripId, stop.orderId);
      const order = sqlite
        .prepare(
          `SELECT delivery_paise as deliveryPaise, total_paise as totalPaise, payment_method as paymentMethod, payment_status as paymentStatus,
                  COALESCE(cod_collected_paise, 0) as collectedPaise
           FROM orders WHERE id = ?`,
        )
        .get(stop.orderId) as
        | { deliveryPaise: number; totalPaise: number; paymentMethod: string; paymentStatus: string; collectedPaise: number }
        | undefined;
      if (!order) continue;
      const nextDelivery = stop.finalPaise;
      const nextTotal = Math.max(0, order.totalPaise - stop.adjustmentPaise);
      sqlite
        .prepare(
          `UPDATE orders SET delivery_paise = ?, total_paise = ?, delivery_fee_quoted_paise = ?, delivery_fee_final_paise = ?,
             delivery_fee_adjustment_paise = ?, delivery_trip_id = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(nextDelivery, nextTotal, stop.quotedPaise, stop.finalPaise, stop.adjustmentPaise, tripId, now, stop.orderId);
    }
  })();
  for (const stop of preview.stops) {
    if (stop.adjustmentPaise <= 0) continue;
    const order = sqlite
      .prepare(`SELECT payment_method as paymentMethod, payment_status as paymentStatus, COALESCE(cod_collected_paise, 0) as collectedPaise, total_paise as totalPaise FROM orders WHERE id = ?`)
      .get(stop.orderId) as { paymentMethod: string; paymentStatus: string; collectedPaise: number; totalPaise: number } | undefined;
    if (!order) continue;
    const collected = order.paymentStatus === "collected" || order.paymentStatus === "paid" || order.collectedPaise > 0;
    if (collected && order.collectedPaise > order.totalPaise) {
      await creditCollectedDifference(stop.orderId, order.collectedPaise - order.totalPaise, tripId, actor);
    }
  }
  const listed = listTrips(trip.cityId).find((row) => Number(row.id) === tripId);
  return listed ? { ok: true, trip: listed } : { ok: false, error: "Trip not found." };
}

export function checkoutMaxCopy(feePaise: number): string {
  return DELIVERY_MAX_NOTE.replace("₹X", `₹${(feePaise / 100).toFixed(feePaise % 100 === 0 ? 0 : 2)}`);
}

export function liveDeliveryFeeChatFacts(citySlug = "lucknow"): { engineOn: boolean; flatPaise: number; cityName: string } {
  try {
    const city = getSqlite().prepare("SELECT id, name, delivery_base_paise as base FROM cities WHERE slug = ?").get(citySlug) as
      | { id: number; name: string; base: number }
      | undefined;
    if (!city) return { engineOn: false, flatPaise: 4900, cityName: "Lucknow" };
    return { engineOn: deliveryFeeEngineOn(city.id), flatPaise: city.base || 4900, cityName: city.name };
  } catch {
    return { engineOn: false, flatPaise: 4900, cityName: "Lucknow" };
  }
}
