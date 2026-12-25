import { and, eq, gte, sql } from "drizzle-orm";
import { getDb, many, one } from "./db";
import { coupons, inventory } from "./db/schema";
import { deliveryFee, quote, type CouponSpec } from "./pricing";
import { cartLines, lookupPin, type CartLine, type PinJudge } from "./read";
import { flag, getSetting, intSetting } from "./settings";
import { BLOCKED_MESSAGE, couponDecision, deliveryCharge } from "./phase23";
import { customerBlocked, customerCouponUses, loadSlabs, maintenanceState, resolveSlotFee } from "./phase23-read";
import { sellableForStore } from "./sellable";
import { getSqlite } from "./db";

/** Immediate transaction so two last-unit checkouts cannot both reserve the same unit. */
export function inCheckoutTx<T>(fn: () => T): T {
  const sqlite = getSqlite();
  if (sqlite.inTransaction) return fn();
  return sqlite.transaction(fn).immediate();
}

export type ReadyCheckout = {
  ok: true;
  pin: Extract<PinJudge, { status: "ok" }>;
  lines: CartLine[];
  store: { id: number; name: string };
  coupon: { id: number; code: string; spec: CouponSpec } | null;
  quote: Extract<ReturnType<typeof quote>, { ok: true }>;
};

export function loadCoupon(code: string, cityId: number, customerId?: number | null): { coupon: { id: number; code: string; spec: CouponSpec } | null; error?: string } {
  const normalized = code.trim().toUpperCase();
  if (!normalized) return { coupon: null };
  const row = getDb().select().from(coupons).where(eq(coupons.code, normalized)).get();
  if (!row) return { coupon: null, error: "That coupon is not active." };
  const now = new Date().toISOString();
  const decision = couponDecision({
    active: row.active,
    cityId: row.cityId,
    orderCityId: cityId,
    usageLimit: row.usageLimit,
    usedCount: row.usedCount,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    now,
    perCustomerLimit: row.perCustomerLimit,
    customerUses: customerId ? customerCouponUses(customerId, row.code) : 0,
    hasCustomer: Boolean(customerId),
  });
  if (!decision.ok) return { coupon: null, error: decision.error };
  return {
    coupon: {
      id: row.id,
      code: row.code,
      spec: {
        type: row.type === "flat" ? "flat" : "percent",
        value: row.value,
        minOrderPaise: row.minOrderPaise,
        maxDiscountPaise: row.maxDiscountPaise,
      },
    },
  };
}

export function fulfillingStore(cityId: number, lines: { variantId: number; qty: number }[]) {
  const candidates = many<{ id: number; name: string }>(
    sql`SELECT id, name FROM stores WHERE city_id = ${cityId} AND enabled = 1 ORDER BY id`,
  );
  for (const store of candidates) {
    const ok = lines.every((line) => sellableForStore(store.id, line.variantId) >= line.qty);
    if (ok) return store;
  }
  return null;
}

export function distanceFeeEngineOn(): boolean {
  return getSetting("distance_fee_engine") === "true" || flag("distance_fee_engine");
}

export function chargedDeliveryPaise(input: {
  subtotalPaise: number;
  weightGrams: number;
  distanceKm: number;
  city: { minOrderPaise: number; deliveryBasePaise: number; freeDeliveryAbovePaise: number | null; perKmPaise: number; includedKm: number; perKgPaise: number; surgePercent: number };
  cityId: number;
  slotFeePaise?: number;
}): number {
  const slot = Math.max(0, Math.round(input.slotFeePaise || 0));
  if (!distanceFeeEngineOn()) return Math.max(0, input.city.deliveryBasePaise) + slot;
  const custom = deliveryCharge({
    subtotalPaise: input.subtotalPaise,
    weightGrams: input.weightGrams,
    distanceKm: input.distanceKm,
    city: input.city,
    slabs: loadSlabs(input.cityId),
    slotFeePaise: slot,
  });
  if (custom != null) return custom;
  return deliveryFee({ subtotalPaise: input.subtotalPaise, weightGrams: input.weightGrams, distanceKm: input.distanceKm, city: input.city }) + slot;
}

export function prepareCheckout(input: { cartId: string | null; pinRaw: string; couponCode: string; customerId?: number | null; slotId?: number | null; slotDate?: string }): ReadyCheckout | { ok: false; error: string; code?: string } {
  const pin = lookupPin(input.pinRaw);
  if (pin.status === "invalid") return { ok: false, error: "Enter a 6-digit pincode we can check." };
  if (pin.status === "unknown") return { ok: false, error: "That pincode is outside our delivery map." };
  if (pin.status === "soon") return { ok: false, error: `${pin.cityName} is listed, but delivery is not open there yet.` };
  if (maintenanceState().on) return { ok: false, error: "The store is in maintenance. Please try again later." };
  if (customerBlocked(input.customerId)) return { ok: false, error: BLOCKED_MESSAGE };
  if (!input.cartId) return { ok: false, error: "Your cart is empty." };
  const lines = cartLines(input.cartId, pin.cityId);
  if (!lines.length) return { ok: false, error: "Your cart is empty." };
  for (const line of lines) {
    if (line.listing === "custom") return { ok: false, error: `${line.name} is made to order. Open the product and use the size calculator or request a quote.` };
    if (line.qty > line.stock) return { ok: false, error: `${line.name} has only ${line.stock} in stock for this city.` };
    const shadeRequired = one<{ shadeRequired: number }>(sql`SELECT shade_required as shadeRequired FROM products WHERE id = ${line.productId}`);
    if (shadeRequired?.shadeRequired && !line.shadeCode) return { ok: false, error: `${line.name}: select a shade first.` };
    const minQty = line.minOrderQty && line.minOrderQty > 0 ? line.minOrderQty : 1;
    const maxQty = line.maxOrderQty && line.maxOrderQty > 0 ? Math.min(line.maxOrderQty, 999) : 999;
    if (line.qty < minQty) return { ok: false, error: `${line.name} minimum order is ${minQty}.` };
    if (line.qty > maxQty) return { ok: false, error: `${line.name} quantity cannot be more than ${maxQty}.` };
  }
  const store = fulfillingStore(pin.cityId, lines);
  if (!store) return { ok: false, error: "No single dark store can cover this cart. Reduce quantities or split the order." };
  const loaded = loadCoupon(input.couponCode, pin.cityId, input.customerId);
  if (loaded.error) return { ok: false, error: loaded.error };
  const quoteLines = lines.map((line) => ({
    unitPaise: line.unitPaise,
    qty: line.qty,
    gstRateBps: line.gstRateBps,
    weightGrams: line.weightGrams,
  }));
  const subtotalPaise = quoteLines.reduce((sum, line) => sum + line.unitPaise * line.qty, 0);
  const weightGrams = quoteLines.reduce((sum, line) => sum + line.weightGrams * line.qty, 0);
  const slot = resolveSlotFee(input.slotId, pin.cityId, input.slotDate);
  if (!slot.ok) return { ok: false, error: slot.messages.en, code: "SLOT_INVALID" };
  const deliveryPaise = chargedDeliveryPaise({
    subtotalPaise,
    weightGrams,
    distanceKm: pin.distanceKm,
    city: pin.charge,
    cityId: pin.cityId,
    slotFeePaise: slot.fee,
  });
  const priced = quote({
    lines: quoteLines,
    coupon: loaded.coupon?.spec ?? null,
    city: pin.charge,
    distanceKm: pin.distanceKm,
    deliveryGstBps: intSetting("delivery_gst_bps", 1800),
    deliveryPaise,
  });
  if (!priced.ok) return priced;
  return { ok: true, pin, lines, store, coupon: loaded.coupon, quote: priced };
}

export function assertStock(storeId: number, lines: { variantId: number; qty: number }[]) {
  for (const line of lines) {
    if (sellableForStore(storeId, line.variantId) < line.qty) throw new Error("Stock changed while placing the order. Please try again.");
  }
}

export function takeStock(storeId: number, lines: { variantId: number; qty: number }[]) {
  const db = getDb();
  for (const line of lines) {
    const result = db
      .update(inventory)
      .set({ qty: sql`${inventory.qty} - ${line.qty}` })
      .where(
        and(
          eq(inventory.variantId, line.variantId),
          eq(inventory.storeId, storeId),
          eq(inventory.inStock, true),
          gte(inventory.qty, line.qty),
        ),
      )
      .run();
    if (result.changes !== 1) throw new Error("Stock changed while placing the order. Please try again.");
  }
}

export function returnStock(storeId: number, lines: { variantId: number | null; qty: number }[]) {
  const db = getDb();
  for (const line of lines) {
    if (!line.variantId) continue;
    db.update(inventory)
      .set({ qty: sql`${inventory.qty} + ${line.qty}` })
      .where(and(eq(inventory.variantId, line.variantId), eq(inventory.storeId, storeId)))
      .run();
  }
}
