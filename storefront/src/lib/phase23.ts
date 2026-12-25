import { canCarry, haversineKm, isVehicle } from "./fleet";
import { deliveryFee, type CityCharge } from "./pricing";
import { deliveryFeeEngineOn, quoteCheckoutFee, type LoadLine } from "./delivery-fee";

export const BLOCKED_MESSAGE = "This account is blocked and cannot place orders.";
export const MAINTENANCE_DEFAULT = "We'll be back shortly. The store is paused for maintenance.";

export type FeeBasis = "order_value" | "weight" | "distance";

export type FeeSlab = {
  basis: FeeBasis;
  minValue: number;
  maxValue: number | null;
  feePaise: number;
  enabled: boolean;
};

export type CouponCheck = {
  active: boolean;
  cityId: number | null;
  orderCityId: number;
  usageLimit: number | null;
  usedCount: number;
  startsAt: string | null;
  endsAt: string | null;
  now: string;
  perCustomerLimit: number | null;
  customerUses: number;
  hasCustomer: boolean;
};

export function couponDecision(input: CouponCheck): { ok: true } | { ok: false; error: string } {
  if (!input.active) return { ok: false, error: "That coupon is not active." };
  if (input.cityId && input.cityId !== input.orderCityId) return { ok: false, error: "That coupon is for another city." };
  if (input.usageLimit != null && input.usedCount >= input.usageLimit) return { ok: false, error: "That coupon is used up." };
  if (input.startsAt && input.startsAt > input.now) return { ok: false, error: "That coupon has not started." };
  if (input.endsAt && input.endsAt < input.now) return { ok: false, error: "That coupon has expired." };
  if (input.perCustomerLimit != null) {
    if (!input.hasCustomer) return { ok: false, error: "Log in to use this coupon." };
    if (input.customerUses >= input.perCustomerLimit) return { ok: false, error: "You have already used this coupon." };
  }
  return { ok: true };
}

export function matchingSlab(slabs: FeeSlab[], basis: FeeBasis, value: number): FeeSlab | null {
  const hits = slabs.filter(
    (slab) => slab.enabled && slab.basis === basis && value >= slab.minValue && (slab.maxValue == null || value <= slab.maxValue),
  );
  hits.sort((a, b) => b.minValue - a.minValue || a.feePaise - b.feePaise);
  return hits[0] || null;
}

/** Null means no slabs or slot fee, so the city default formula should be used unchanged. */
export function deliveryCharge(input: {
  subtotalPaise: number;
  weightGrams: number;
  distanceKm: number;
  city: CityCharge;
  slabs: FeeSlab[];
  slotFeePaise?: number;
  cityId?: number;
  pincode?: string;
  lines?: LoadLine[];
  dropLat?: number | null;
  dropLon?: number | null;
}): number | null {
  if (input.cityId && deliveryFeeEngineOn(input.cityId)) {
    const quoted = quoteCheckoutFee({
      cityId: input.cityId,
      pincode: input.pincode || "",
      lines: input.lines || [],
      dropLat: input.dropLat,
      dropLon: input.dropLon,
      slotFeePaise: input.slotFeePaise,
      flatBasePaise: input.city.deliveryBasePaise,
    });
    return quoted.ok ? quoted.deliveryPaise : null;
  }
  const active = input.slabs.filter((slab) => slab.enabled);
  const slot = Math.max(0, Math.round(input.slotFeePaise || 0));
  if (!active.length && slot === 0) return null;
  const metrics: Record<FeeBasis, number> = {
    order_value: input.subtotalPaise,
    weight: input.weightGrams,
    distance: input.distanceKm,
  };
  let fee = 0;
  let matched = false;
  for (const basis of ["order_value", "weight", "distance"] as const) {
    const hit = matchingSlab(active, basis, metrics[basis]);
    if (!hit) continue;
    fee += hit.feePaise;
    matched = true;
  }
  if (!matched) {
    fee = deliveryFee({
      subtotalPaise: input.subtotalPaise,
      weightGrams: input.weightGrams,
      distanceKm: input.distanceKm,
      city: input.city,
    });
  } else {
    fee = Math.round((fee * (100 + Math.max(0, input.city.surgePercent))) / 100);
  }
  return Math.max(0, fee + slot);
}

export type PincodeRow = { code: string; distanceKm: number; etaMinutes: number | null; enabled: boolean };

export function parsePincodeImport(rows: Record<string, string>[]): { ok: PincodeRow[]; errors: string[] } {
  const ok: PincodeRow[] = [];
  const errors: string[] = [];
  rows.forEach((row, index) => {
    const code = String(row.code || row.pincode || "").replace(/\D/g, "");
    if (!/^[1-9]\d{5}$/.test(code)) {
      errors.push(`Row ${index + 2}: pincode must be 6 digits.`);
      return;
    }
    const distanceRaw = row.distance_km || row.distance || row.km || "";
    const distanceKm = distanceRaw.trim() ? Number(distanceRaw) : 6;
    if (!Number.isFinite(distanceKm) || distanceKm < 0 || distanceKm > 200) {
      errors.push(`Row ${index + 2}: distance is invalid.`);
      return;
    }
    const etaRaw = (row.eta_minutes || row.eta || "").trim();
    const etaMinutes = etaRaw ? Math.round(Number(etaRaw)) : null;
    if (etaMinutes != null && (!Number.isFinite(etaMinutes) || etaMinutes <= 0 || etaMinutes > 24 * 60)) {
      errors.push(`Row ${index + 2}: ETA is invalid.`);
      return;
    }
    const flag = (row.enabled || "").trim().toLowerCase();
    const enabled = flag ? !["0", "false", "no", "off"].includes(flag) : true;
    ok.push({ code, distanceKm, etaMinutes, enabled });
  });
  return { ok, errors };
}

export type AssignCandidate = {
  id: number;
  online: boolean;
  active: boolean;
  vehicleType: string;
  maxLoadKg: number;
  lat: number | null;
  lon: number | null;
  activeOrders: number;
};

export function triggerMatches(orderStatus: string, fulfilStatus: string, trigger: string): boolean {
  if (trigger === "placed") return orderStatus === "placed";
  if (trigger === "confirmed") return orderStatus === "confirmed" || orderStatus === "packing";
  if (trigger === "packed") return orderStatus === "packing" || orderStatus === "packed" || orderStatus === "dispatched" || fulfilStatus === "packed" || fulfilStatus === "dispatched";
  return false;
}

export function rankAutoAssign(input: {
  loadKg: number;
  pickup: { lat: number; lon: number } | null;
  riders: AssignCandidate[];
  maxRadiusKm: number;
  maxActiveOrders: number;
  matchVehicle: boolean;
  cityId?: number | null;
  cementBags?: number;
}): { id: number; distanceKm: number } | null {
  const radius = Number.isFinite(input.maxRadiusKm) && input.maxRadiusKm > 0 ? input.maxRadiusKm : Number.POSITIVE_INFINITY;
  const cap = Math.max(1, Math.floor(input.maxActiveOrders || 1));
  const ranked: { id: number; distanceKm: number }[] = [];
  for (const rider of input.riders) {
    if (!rider.active || !rider.online) continue;
    if (rider.activeOrders >= cap) continue;
    if (input.matchVehicle) {
      if (!isVehicle(rider.vehicleType) || !canCarry(rider.vehicleType, rider.maxLoadKg, input.loadKg, { cityId: input.cityId, cementBags: input.cementBags })) continue;
    }
    let distanceKm = 0;
    if (input.pickup && rider.lat != null && rider.lon != null) {
      distanceKm = haversineKm(rider.lat, rider.lon, input.pickup.lat, input.pickup.lon);
    } else if (input.pickup) {
      distanceKm = Number.POSITIVE_INFINITY;
    }
    if (distanceKm > radius) continue;
    ranked.push({ id: rider.id, distanceKm: Math.round(distanceKm * 1000) / 1000 });
  }
  ranked.sort((a, b) => a.distanceKm - b.distanceKm || a.id - b.id);
  return ranked[0] || null;
}

export const TASK_FLOW = ["created", "assigned", "picked_up", "delivered", "cancelled"] as const;

const TASK_NEXT: Record<string, string[]> = {
  created: ["assigned", "cancelled"],
  assigned: ["picked_up", "cancelled", "created"],
  picked_up: ["delivered", "cancelled"],
  delivered: [],
  cancelled: [],
};

export function canAdvanceTask(
  from: string,
  to: string,
  rule: { proofPickup: boolean; proofDelivery: boolean },
  proof: { pickup: string; delivery: string },
): { ok: true } | { ok: false; error: string } {
  if (!(TASK_NEXT[from] || []).includes(to)) return { ok: false, error: "That status change is not available." };
  if (to === "picked_up" && rule.proofPickup && !proof.pickup.trim()) return { ok: false, error: "Proof of pickup is required." };
  if (to === "delivered" && rule.proofDelivery && !proof.delivery.trim()) return { ok: false, error: "Proof of delivery is required." };
  return { ok: true };
}

export function pickupAllowed(input: {
  orderStatus: string;
  fulfilStatus: string;
  restrict: boolean;
  proofRequired: boolean;
  hasProof: boolean;
  next: string;
}): { ok: true } | { ok: false; error: string } {
  if (input.next !== "PICKED_UP") return { ok: true };
  if (input.restrict) {
    const ready = input.orderStatus === "packing" || input.orderStatus === "packed" || input.orderStatus === "dispatched" || input.orderStatus === "picked_up" || input.orderStatus === "out_for_delivery" || input.fulfilStatus === "packed" || input.fulfilStatus === "dispatched";
    if (!ready) return { ok: false, error: "Pickup is restricted until the order is packed." };
  }
  if (input.proofRequired && !input.hasProof) return { ok: false, error: "Proof of pickup is required." };
  return { ok: true };
}

export type IncentiveRule = {
  kind: "distance" | "time" | "tier";
  enabled: boolean;
  threshold: number;
  amountPaise: number;
  perUnit: boolean;
  peakStart: string;
  peakEnd: string;
};

export function clockInZone(iso: string, timeZone = "Asia/Kolkata"): { minutes: number; day: string } {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { minutes: 0, day: "" };
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value || "00";
  return { minutes: Number(get("hour")) * 60 + Number(get("minute")), day: `${get("year")}-${get("month")}-${get("day")}` };
}

function parseHm(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

export function inPeak(minutes: number, start: string, end: string): boolean {
  const from = parseHm(start);
  const to = parseHm(end);
  if (from == null || to == null || from === to) return false;
  if (from < to) return minutes >= from && minutes < to;
  return minutes >= from || minutes < to;
}

export function incentiveForDeliveries(input: {
  basePaise: number;
  deliveries: { km: number; at: string }[];
  rules: IncentiveRule[];
  timeZone?: string;
}): { base: number; distance: number; time: number; tier: number; total: number } {
  const rules = input.rules.filter((rule) => rule.enabled);
  let distance = 0;
  let time = 0;
  const perDay = new Map<string, number>();
  for (const delivery of input.deliveries) {
    const clock = clockInZone(delivery.at, input.timeZone);
    perDay.set(clock.day, (perDay.get(clock.day) || 0) + 1);
    for (const rule of rules) {
      if (rule.kind === "distance" && delivery.km > rule.threshold) {
        const extra = delivery.km - rule.threshold;
        distance += rule.perUnit ? Math.round(extra * rule.amountPaise) : rule.amountPaise;
      }
      if (rule.kind === "time" && inPeak(clock.minutes, rule.peakStart, rule.peakEnd)) time += rule.amountPaise;
    }
  }
  let tier = 0;
  for (const count of perDay.values()) {
    for (const rule of rules) {
      if (rule.kind === "tier" && count >= rule.threshold) tier += rule.amountPaise;
    }
  }
  const base = Math.max(0, input.basePaise) * input.deliveries.length;
  return { base, distance, time, tier, total: base + distance + time + tier };
}

export function cashInHand(entries: { kind: string; amountPaise: number }[]): number {
  return entries.reduce((sum, entry) => sum + (entry.kind === "handover" ? -entry.amountPaise : entry.kind === "collected" ? entry.amountPaise : 0), 0);
}

export function payoutDue(earnedPaise: number, paidPaise: number): number {
  return earnedPaise - paidPaise;
}

export function commissionPaise(netGoodsPaise: number, bps: number): number {
  const rate = Math.max(0, Math.round(bps));
  return Math.round((Math.max(0, netGoodsPaise) * rate) / 10000);
}

export type GstLine = {
  hsn: string;
  rateBps: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
};

export type GstBucket = GstLine & { key: string; totalTaxPaise: number };

export function summarizeGst(lines: GstLine[]): { byHsn: GstBucket[]; byRate: GstBucket[] } {
  const hsn = new Map<string, GstLine>();
  const rate = new Map<string, GstLine>();
  const add = (map: Map<string, GstLine>, key: string, line: GstLine) => {
    const current = map.get(key) || { hsn: line.hsn, rateBps: line.rateBps, taxablePaise: 0, cgstPaise: 0, sgstPaise: 0, igstPaise: 0 };
    current.taxablePaise += line.taxablePaise;
    current.cgstPaise += line.cgstPaise;
    current.sgstPaise += line.sgstPaise;
    current.igstPaise += line.igstPaise;
    map.set(key, current);
  };
  for (const line of lines) {
    add(hsn, line.hsn || "NA", line);
    add(rate, String(line.rateBps), line);
  }
  const list = (map: Map<string, GstLine>) =>
    [...map.entries()]
      .map(([key, value]) => ({ ...value, key, totalTaxPaise: value.cgstPaise + value.sgstPaise + value.igstPaise }))
      .sort((a, b) => a.key.localeCompare(b.key));
  return { byHsn: list(hsn), byRate: list(rate) };
}

export type LegalBits = { legalName: string; gstin: string; address: string; stateCode: string };

export function sellerLegal(input: { store: Partial<LegalBits> | null; city: Partial<LegalBits> | null; global: LegalBits }): LegalBits {
  const pick = (storeValue: string | undefined, cityValue: string | undefined, globalValue: string) =>
    (storeValue || "").trim() || (cityValue || "").trim() || globalValue.trim();
  return {
    legalName: pick(input.store?.legalName, input.city?.legalName, input.global.legalName),
    gstin: pick(input.store?.gstin, input.city?.gstin, input.global.gstin),
    address: pick(input.store?.address, input.city?.address, input.global.address),
    stateCode: pick(input.store?.stateCode, input.city?.stateCode, input.global.stateCode),
  };
}

export function razorpayKeysPresent(): boolean {
  return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

export function resolvePaymentFlags(
  site: { cod: boolean; online: boolean } | null,
  city: { cod: boolean; online: boolean } | null,
  razorpayReady = razorpayKeysPresent(),
): { cod: boolean; online: boolean } {
  const flags = city ? { cod: city.cod, online: city.online } : site ? { cod: site.cod, online: site.online } : { cod: true, online: true };
  return { cod: flags.cod, online: Boolean(flags.online && razorpayReady) };
}

export function maintenanceFrom(value: string | undefined, message: string | undefined): { on: boolean; message: string } {
  const on = value === "true" || value === "1" || value === "on";
  const text = (message || "").trim();
  return { on, message: text || MAINTENANCE_DEFAULT };
}

export function resolveCms(
  stored: { title: string; body: string; seoTitle: string; metaDescription: string } | null,
  fallback: { title: string; body: string[] },
): { title: string; paragraphs: string[]; seoTitle: string; description: string; fromDb: boolean } {
  const body = stored?.body.trim() || "";
  if (!body) {
    return {
      title: fallback.title,
      paragraphs: fallback.body,
      seoTitle: fallback.title,
      description: "Draft policy for Arpit Agarwal to review.",
      fromDb: false,
    };
  }
  const paragraphs = body.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
  return {
    title: (stored?.title || "").trim() || fallback.title,
    paragraphs,
    seoTitle: (stored?.seoTitle || "").trim() || (stored?.title || "").trim() || fallback.title,
    description: (stored?.metaDescription || "").trim(),
    fromDb: true,
  };
}

export { whatsappHref } from "./whatsapp";
