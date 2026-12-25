import { eq } from "drizzle-orm";
import { ordersAccepted, ORDERS_CLOSED_MESSAGE } from "./accept-orders";
import { canPlaceOrder, isTestPhone } from "./sandbox";
import { createApiOrder } from "./api-orders";
import { prepareCheckout } from "./checkout";
import type { CustomConfig } from "./catalog-import";
import { customPrice, type CustomMeasure } from "./custom-pricing";
import { getDb, getSqlite, nowIso } from "./db";
import { cartItems, carts, customers, orderEvents, orderItems, orders } from "./db/schema";
import { addCartVariant } from "./cart-write";
import { lookupPin, lucknowId } from "./read";
import { saveOrderPlan } from "./fleet";
import { gstFromInclusive } from "./pricing";
import { randomId } from "./passwords";
import { normalizePhone } from "./phone";
import { getSetting } from "./settings";
import { chatWelcomeAll } from "./chat-welcome";
import { returnWindowCopy } from "./return-policy";
import { scheduleStaffHooterStart } from "./fcm-hooter";
import { CART_NOT_FOUND } from "./api-messages";
import type { LangMessages } from "./api-errors";

export function storeConfig() {
  const acceptOrders = ordersAccepted();
  return {
    acceptOrders,
    closedMessage: acceptOrders ? "" : ORDERS_CLOSED_MESSAGE,
    storeName: getSetting("store_name"),
    tagline: getSetting("tagline"),
    phone: getSetting("phone"),
    deliveryTiming: getSetting("delivery_timing"),
    walletEnabled: getSetting("wallet_enabled") !== "false",
    lateFeeWaiverEnabled: getSetting("late_fee_waiver_enabled") !== "false",
    lateFeeWaiverGraceMin: Math.max(0, Number(getSetting("late_fee_waiver_grace_min") || 0) || 0),
    chatWelcome: chatWelcomeAll(),
    returnDamageWindowHours: Math.max(1, Number(getSetting("return_damage_window_hours") || 12) || 12),
    returnChangeOfMindWindowHours: Math.max(1, Number(getSetting("return_change_of_mind_window_hours") || 72) || 72),
    returnWindowCopy: {
      en: returnWindowCopy("en"),
      hi: returnWindowCopy("hi"),
      hinglish: returnWindowCopy("hinglish"),
    },
    refundMethod: {
      en: getSetting("refund_method_en") || "",
      hi: getSetting("refund_method_hi") || "",
      hinglish: getSetting("refund_method_hinglish") || "",
    },
    ...(awaitOpsConfig()),
  };
}

function awaitOpsConfig() {
  const { publicOpsConfig } = require("./store-ops-settings") as typeof import("./store-ops-settings");
  return publicOpsConfig();
}

export function listCities() {
  return getSqlite()
    .prepare(
      `SELECT id, slug, name, enabled, delivery_time_text as deliveryTimeText, service_radius_km as serviceRadiusKm,
              min_order_paise as minOrderPaise
       FROM cities ORDER BY name`,
    )
    .all() as {
    id: number;
    slug: string;
    name: string;
    enabled: number;
    deliveryTimeText: string;
    serviceRadiusKm: number;
    minOrderPaise: number;
  }[];
}

export function ensureApiCart(input: { cartId?: string | null; customerId?: number | null }):
  | { ok: true; cartId: string }
  | { ok: false; code: "CART_NOT_FOUND"; messages: LangMessages } {
  const sqlite = getSqlite();
  if (input.cartId) {
    const requested = sqlite.prepare("SELECT id, customer_id as customerId FROM carts WHERE id = ?").get(input.cartId) as { id: string; customerId: number | null } | undefined;
    if (requested?.customerId && requested.customerId !== input.customerId) {
      return { ok: false, code: "CART_NOT_FOUND", messages: CART_NOT_FOUND };
    }
  }
  if (input.customerId) {
    const owned = sqlite.prepare("SELECT id FROM carts WHERE customer_id = ? ORDER BY updated_at DESC LIMIT 1").get(input.customerId) as { id: string } | undefined;
    if (owned) return { ok: true, cartId: owned.id };
  }
  if (input.cartId) {
    const row = sqlite.prepare("SELECT id, customer_id as customerId FROM carts WHERE id = ?").get(input.cartId) as { id: string; customerId: number | null } | undefined;
    if (row) {
      if (input.customerId && !row.customerId) {
        sqlite.prepare("UPDATE carts SET customer_id = ?, updated_at = ? WHERE id = ?").run(input.customerId, nowIso(), row.id);
      }
      return { ok: true, cartId: row.id };
    }
  }
  const id = randomId(16);
  sqlite.prepare("INSERT INTO carts (id, customer_id, updated_at) VALUES (?, ?, ?)").run(id, input.customerId ?? null, nowIso());
  return { ok: true, cartId: id };
}

export function addCartItem(
  cartId: string,
  variantId: number,
  qty: number,
  shade?: { shadeId?: number | null; shadeCode?: string | null; shadeName?: string | null; shadeHex?: string | null },
  cityId?: number,
): { ok: true } | { ok: false; error: string } {
  const amount = Math.floor(Number(qty));
  if (!Number.isInteger(variantId) || variantId <= 0) return { ok: false, error: "Choose a product." };
  if (!Number.isInteger(amount) || amount < 1 || amount > 999) return { ok: false, error: "Quantity must be between 1 and 999." };
  const variant = getSqlite().prepare("SELECT id FROM variants WHERE id = ? AND enabled = 1").get(variantId);
  if (!variant) return { ok: false, error: "That product is not available." };
  const added = addCartVariant({
    cartId,
    variantId,
    qty: amount,
    cityId: cityId || lucknowId(),
    shadeId: shade?.shadeId,
    shadeCode: shade?.shadeCode,
    shadeName: shade?.shadeName,
    shadeHex: shade?.shadeHex,
  });
  if (!added.ok) return added;
  return { ok: true };
}

export function setCartQty(cartId: string, itemId: number, qty: number): { ok: true } | { ok: false; error: string } {
  const db = getDb();
  const item = db.select().from(cartItems).where(eq(cartItems.id, itemId)).get();
  if (!item || item.cartId !== cartId) return { ok: false, error: "That cart line was not found." };
  if (!Number.isFinite(qty) || qty <= 0) db.delete(cartItems).where(eq(cartItems.id, itemId)).run();
  else db.update(cartItems).set({ qty: Math.min(999, Math.floor(qty)) }).where(eq(cartItems.id, itemId)).run();
  db.update(carts).set({ updatedAt: nowIso() }).where(eq(carts.id, cartId)).run();
  return { ok: true };
}

export function clearCart(cartId: string): void {
  getSqlite().prepare("DELETE FROM cart_items WHERE cart_id = ?").run(cartId);
  getSqlite().prepare("UPDATE carts SET updated_at = ? WHERE id = ?").run(nowIso(), cartId);
  try {
    const { clearCartAttribution } = require("./kaarigar") as typeof import("./kaarigar");
    clearCartAttribution(cartId);
  } catch {
    /* attribution columns are additive */
  }
}

function readCustom(slug: string): { product: { id: number; name: string; slug: string; sku: string; hsn: string; gstRateBps: number }; config: CustomConfig } | { error: string } {
  const product = getSqlite()
    .prepare("SELECT id, name, slug, sku, COALESCE(hsn, '') as hsn, gst_rate_bps as gstRateBps, listing, custom_config as customConfig FROM products WHERE slug = ? AND enabled = 1 AND deleted_at IS NULL")
    .get(slug) as { id: number; name: string; slug: string; sku: string; hsn: string; gstRateBps: number; listing: string; customConfig: string } | undefined;
  if (!product || product.listing !== "custom" || !product.customConfig) return { error: "That made-to-order product was not found." };
  const config = JSON.parse(product.customConfig) as CustomConfig;
  return { product, config };
}

export function quoteCustom(input: { slug: string; rate: string; width: number; height: number; length: number; sides: string }) {
  const loaded = readCustom(input.slug);
  if ("error" in loaded) return { ok: false as const, error: loaded.error };
  const { config } = loaded;
  const rate = config.rates.find((item) => item.code === input.rate) || config.rates[0];
  if (!rate) return { ok: false as const, error: "No rate is set." };
  const measure: CustomMeasure = config.measure === "frame3" && input.sides === "4" ? "frame4" : config.measure;
  const priced = customPrice({
    enabled: config.formulaEnabled,
    measure,
    ratePaise: rate.ratePaise,
    widthFt: input.width,
    heightFt: input.height,
    lengthFt: input.length || input.width,
    addonsPaise: 0,
  });
  return {
    ok: true as const,
    acceptOrders: ordersAccepted(),
    closedMessage: ordersAccepted() ? "" : ORDERS_CLOSED_MESSAGE,
    product: loaded.product.name,
    rate: rate.label,
    measure,
    priced,
  };
}

export function placeCustomApiOrder(input: {
  slug: string;
  rate: string;
  width: number;
  height: number;
  length: number;
  sides: string;
  name: string;
  phone: string;
  address: string;
  area?: string;
  pincode: string;
  note?: string;
  intent: "quote" | "order";
  customerId?: number | null;
}): { ok: true; orderId: number; number: string; token: string } | { ok: false; code: string; error: string } {
  if (input.intent !== "quote" && !canPlaceOrder(input.phone)) return { ok: false, code: "orders_closed", error: ORDERS_CLOSED_MESSAGE };
  const loaded = readCustom(input.slug);
  if ("error" in loaded) return { ok: false, code: "invalid", error: loaded.error };
  const quote = quoteCustom(input);
  if (!quote.ok || !("priced" in quote)) return { ok: false, code: "invalid", error: "error" in quote ? quote.error : "Could not price that size." };
  const pin = lookupPin(input.pincode);
  if (pin.status !== "ok") return { ok: false, code: "pincode", error: "That pincode is not open for delivery." };
  const phone = normalizePhone(input.phone);
  const name = input.name.trim();
  const address = input.address.trim();
  if (name.length < 2 || !phone || address.length < 8) return { ok: false, code: "invalid", error: "Add a name, mobile and address." };
  if (input.intent === "order" && !quote.priced.ok) return { ok: false, code: "invalid", error: quote.priced.error };
  const totalPaise = input.intent === "quote" || !quote.priced.ok ? 0 : quote.priced.totalPaise;
  const db = getDb();
  const numberRow = getSqlite().prepare("UPDATE settings SET value = CAST(value AS INTEGER) + 1 WHERE key = 'order_seq' RETURNING value").get() as { value: string } | undefined;
  const number = `CM${numberRow?.value || "10001"}`;
  const token = randomId(12);
  let customerId = input.customerId ?? null;
  const byPhone = db.select().from(customers).where(eq(customers.phone, phone)).get();
  if (byPhone) customerId = byPhone.id;
  else if (!customerId) {
    const inserted = db.insert(customers).values({ phone, email: "", name, createdAt: nowIso() }).run();
    customerId = Number(inserted.lastInsertRowid);
  }
  const note = [quote.rate, quote.measure, input.note || ""].filter(Boolean).join(". ").slice(0, 400);
  const inserted = db
    .insert(orders)
    .values({
      number,
      publicToken: token,
      customerId,
      guestName: name,
      guestPhone: phone,
      cityId: pin.cityId,
      addressLine: address,
      area: input.area || "",
      pincode: pin.code,
      status: input.intent === "quote" ? "quote" : "placed",
      paymentMethod: input.intent === "quote" ? "quote" : "cod",
      paymentStatus: "pending",
      subtotalPaise: totalPaise,
      taxPaise: gstFromInclusive(totalPaise, loaded.product.gstRateBps),
      totalPaise,
      note,
      isTest: isTestPhone(phone),
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })
    .run();
  const orderId = Number(inserted.lastInsertRowid);
  db.insert(orderItems)
    .values({
      orderId,
      variantId: null,
      name: `${loaded.product.name} · ${quote.rate}`,
      sku: loaded.product.sku,
      qty: 1,
      unitPaise: totalPaise,
      gstRateBps: loaded.product.gstRateBps,
      weightGrams: 0,
      hsn: loaded.product.hsn || "",
      discountPaise: 0,
    })
    .run();
  db.insert(orderEvents).values({ orderId, status: input.intent === "quote" ? "quote" : "placed", note, actor: name, createdAt: nowIso() }).run();
  try {
    saveOrderPlan(orderId);
  } catch (error) {
    console.error("logistics annotate failed", error instanceof Error ? error.message : "error");
  }
  if (input.intent !== "quote") scheduleStaffHooterStart(orderId);
  return { ok: true, orderId, number, token };
}

export async function placeCartOrder(input: {
  cartId: string;
  customerId?: number | null;
  name: string;
  phone: string;
  address: string;
  area?: string;
  landmark?: string;
  pincode: string;
  coupon?: string;
  note?: string;
  payment?: string;
  email?: string;
  gstin?: string;
  dropLat?: number;
  dropLon?: number;
  saveAddress?: boolean;
  idempotencyKey?: string;
  slotId?: number | null;
  slotDate?: string;
  kaarigarCode?: string;
  quoteToken?: string;
  useWallet?: boolean;
  walletAmountPaise?: number | null;
}) {
  if (!canPlaceOrder(input.phone)) return { ok: false as const, code: "orders_closed", error: ORDERS_CLOSED_MESSAGE };
  const prepared = prepareCheckout({ cartId: input.cartId, pinRaw: input.pincode, couponCode: input.coupon || "", customerId: input.customerId, slotId: input.slotId, slotDate: input.slotDate, dropLat: input.dropLat, dropLon: input.dropLon, kaarigarCode: input.kaarigarCode, quoteToken: input.quoteToken });
  if (!prepared.ok) return { ok: false as const, code: prepared.code || "invalid", error: prepared.error, messages: prepared.messages };
  const placed = await createApiOrder({
    customerId: input.customerId,
    name: input.name,
    phone: input.phone,
    address: input.address,
    area: input.area,
    landmark: input.landmark,
    pincode: input.pincode,
    note: input.note,
    payment: input.payment,
    email: input.email,
    gstin: input.gstin,
    dropLat: input.dropLat,
    dropLon: input.dropLon,
    saveAddress: input.saveAddress,
    idempotencyKey: input.idempotencyKey,
    coupon: input.coupon,
    slotId: input.slotId,
    slotDate: input.slotDate,
    kaarigarCode: input.kaarigarCode,
    quoteToken: input.quoteToken,
    cartId: input.cartId,
    useWallet: input.useWallet,
    walletAmountPaise: input.walletAmountPaise,
    lines: prepared.lines.map((line) => ({
      variantId: line.variantId,
      qty: line.qty,
      shadeId: line.shadeId,
      shadeCode: line.shadeCode,
      shadeName: line.shadeName,
      shadeHex: line.shadeHex,
    })),
  });
  if (!placed.ok) return placed;
  clearCart(input.cartId);
  return placed;
}
