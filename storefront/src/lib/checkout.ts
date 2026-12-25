import { and, eq, gte, sql } from "drizzle-orm";
import { getDb, many, one } from "./db";
import { coupons, inventory } from "./db/schema";
import { quote, type CouponSpec } from "./pricing";
import { cartLines, lookupPin, type CartLine, type PinJudge } from "./read";
import { intSetting } from "./settings";
import { BLOCKED_MESSAGE, couponDecision, deliveryCharge } from "./phase23";
import { customerBlocked, customerCouponUses, loadSlabs, maintenanceState, slotFeePaise } from "./phase23-read";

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
    const ok = lines.every((line) => {
      const row = getDb()
        .select({ qty: inventory.qty, inStock: inventory.inStock })
        .from(inventory)
        .where(and(eq(inventory.variantId, line.variantId), eq(inventory.storeId, store.id)))
        .get();
      return Boolean(row && row.inStock && row.qty >= line.qty);
    });
    if (ok) return store;
  }
  return null;
}

export function prepareCheckout(input: { cartId: string | null; pinRaw: string; couponCode: string; customerId?: number | null; slotId?: number | null }): ReadyCheckout | { ok: false; error: string } {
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
  const customDelivery = deliveryCharge({
    subtotalPaise,
    weightGrams,
    distanceKm: pin.distanceKm,
    city: pin.charge,
    slabs: loadSlabs(pin.cityId),
    slotFeePaise: slotFeePaise(input.slotId),
  });
  const priced = quote({
    lines: quoteLines,
    coupon: loaded.coupon?.spec ?? null,
    city: pin.charge,
    distanceKm: pin.distanceKm,
    deliveryGstBps: intSetting("delivery_gst_bps", 1800),
    deliveryPaise: customDelivery ?? undefined,
  });
  if (!priced.ok) return priced;
  return { ok: true, pin, lines, store, coupon: loaded.coupon, quote: priced };
}

export function assertStock(storeId: number, lines: { variantId: number; qty: number }[]) {
  const db = getDb();
  for (const line of lines) {
    const row = db
      .select({ qty: inventory.qty, inStock: inventory.inStock })
      .from(inventory)
      .where(and(eq(inventory.variantId, line.variantId), eq(inventory.storeId, storeId)))
      .get();
    if (!row || !row.inStock || row.qty < line.qty) throw new Error("Stock changed while placing the order. Please try again.");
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
