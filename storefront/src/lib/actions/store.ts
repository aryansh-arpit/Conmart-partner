"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  cartId,
  currentCustomer,
  ensureCartId,
  loginCustomer,
  logoutCustomer,
  razorpayEnabled,
  readCheckoutLang,
  readPin,
  setLang,
  setPin,
} from "../auth";
import { ordersAccepted, ORDERS_CLOSED_MESSAGE } from "../accept-orders";
import { canPlaceOrder, isTestPhone } from "../sandbox";
import { assertStock, prepareCheckout } from "../checkout";
import { persistOrderFee } from "../delivery-fee";
import { capturePromisedEta } from "../late-fee-waiver";
import { saveOrderPlan } from "../fleet";
import { customPrice, type CustomMeasure } from "../custom-pricing";
import type { CustomConfig } from "../catalog-import";
import { gstFromInclusive } from "../pricing";
import { lookupPin, lucknowId } from "../read";
import { addCartVariant, clearCartItems, decrementCartByVariant as decrementCartVariant, restoreCartItems, setCartQtyByItem, setCartQtyByVariant as writeCartQtyByVariant, type CartSnapshotLine } from "../cart-write";
import { getDb, getSqlite, nowIso, one, sql } from "../db";
import { inCheckoutTx } from "../checkout";
import { sweepExpiredRazorpayOrders } from "../payment-expiry";
import { createRazorpayOrder } from "../payments";
import { assertSameOrigin, clientIp, rateLimit, razorpaySignature, signaturesMatch } from "../security";
import { issueCustomerOtp, verifyCustomerOtp } from "../otp";
import { checkoutSchema } from "../validate";
import { scheduleStaffHooterStart } from "../fcm-hooter";
import { checkoutText } from "../checkout-copy";
import { sanitizeCustomerError, validateCheckoutFields } from "../checkout-validate";
import { getAddressDto, rememberOrderAddress } from "../saved-addresses";
import { nearestPincode } from "../nearest-pin";
import { setExplicitDrop } from "../drop-point";
import { allocateLineDiscounts, snapshotFields } from "../order-snapshot";
import { unloadingNoteEnabled } from "../store-ops-settings";
import { enqueueOrderNotifications, processNotificationOutbox } from "../notification-outbox";
import {
  cartItems,
  carts,
  coupons,
  customers,
  khataEntries,
  orderEvents,
  orderItems,
  orders,
  products,
} from "../db/schema";
import { normalizeGstin, normalizePhone } from "../phone";
import { randomId } from "../passwords";
import { notifyOrder } from "../notify";
import { getSetting } from "../settings";
import { opsAfterOrderPlaced } from "../ops/reservations";

export async function setLanguage(formData: FormData) {
  const lang = formData.get("lang") === "hi" ? "hi" : "en";
  await setLang(lang);
  revalidatePath("/", "layout");
}

export async function checkPincode(formData: FormData) {
  const pin = String(formData.get("pincode") || "");
  await setPin(pin.replace(/\D/g, "").slice(0, 6));
  revalidatePath("/", "layout");
}

export async function addToCartForm(formData: FormData) {
  const variantId = Number(formData.get("variantId"));
  const qty = Number(formData.get("qty") || 1);
  if (variantId) await addToCart(variantId, qty);
}

async function shopCityId(): Promise<number> {
  const pinRaw = await readPin();
  const pin = pinRaw ? lookupPin(pinRaw) : null;
  return pin?.status === "ok" ? pin.cityId : lucknowId();
}

export async function addToCart(
  variantId: number,
  qty = 1,
  shade?: { shadeId?: number | null; shadeCode?: string | null; shadeName?: string | null; shadeHex?: string | null },
) {
  const id = await ensureCartId();
  const customer = await currentCustomer();
  const result = addCartVariant({
    cartId: id,
    variantId,
    qty,
    cityId: await shopCityId(),
    customerId: customer?.id ?? null,
    shadeId: shade?.shadeId,
    shadeCode: shade?.shadeCode,
    shadeName: shade?.shadeName,
    shadeHex: shade?.shadeHex,
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function updateCartItem(formData: FormData) {
  const id = await cartId();
  if (!id) return { ok: false as const, error: "Cart not found." };
  const itemId = Number(formData.get("itemId"));
  const qty = Number(formData.get("qty"));
  const result = setCartQtyByItem({ cartId: id, itemId, qty, cityId: await shopCityId() });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function setCartQtyByVariant(variantId: number, qty: number) {
  const id = await cartId();
  if (!id) return { ok: false as const, error: "Cart not found." };
  const result = writeCartQtyByVariant({ cartId: id, variantId, qty, cityId: await shopCityId() });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function decrementCartByVariant(variantId: number) {
  const id = await cartId();
  if (!id) return { ok: false as const, error: "Cart not found." };
  const result = decrementCartVariant({ cartId: id, variantId, cityId: await shopCityId() });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function clearCustomerCart(): Promise<
  { ok: true; lines: CartSnapshotLine[]; count: number } | { ok: false; error: string }
> {
  const id = await cartId();
  if (!id) return { ok: true, lines: [], count: 0 };
  const lines = clearCartItems(id);
  revalidatePath("/", "layout");
  return { ok: true, lines, count: 0 };
}

export async function restoreCustomerCart(
  lines: CartSnapshotLine[],
): Promise<{ ok: true; lines: CartSnapshotLine[]; count: number } | { ok: false; error: string }> {
  const id = await ensureCartId();
  const customer = await currentCustomer();
  const result = restoreCartItems({ cartId: id, lines, customerId: customer?.id ?? null });
  if (!result.ok) return result;
  revalidatePath("/", "layout");
  const count = result.lines.reduce((sum, line) => sum + line.qty, 0);
  return { ok: true, lines: result.lines, count };
}

export async function requestOtp(formData: FormData): Promise<{ error?: string; sent?: boolean; dev?: boolean; devCode?: string }> {
  await assertSameOrigin();
  const result = await issueCustomerOtp({
    phoneRaw: String(formData.get("phone") || ""),
    ip: await clientIp(),
  });
  if (!result.ok) return { error: result.error };
  if (result.devCode) return { sent: true, dev: true, devCode: result.devCode };
  return { sent: true };
}

export async function verifyOtp(formData: FormData): Promise<{ error?: string; ok?: boolean }> {
  await assertSameOrigin();
  const result = verifyCustomerOtp({
    phoneRaw: String(formData.get("phone") || ""),
    code: String(formData.get("code") || ""),
  });
  if (!result.ok) return { error: result.error };
  const { customerBlocked } = await import("../phase23-read");
  const { BLOCKED_MESSAGE } = await import("../phase23");
  if (customerBlocked(result.customerId)) return { error: BLOCKED_MESSAGE };
  await loginCustomer(result.customerId);
  const id = await cartId();
  if (id) getDb().update(carts).set({ customerId: result.customerId }).where(eq(carts.id, id)).run();
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function logout() {
  await logoutCustomer();
  redirect("/");
}

export async function applyCheckoutPin(pincode: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const pin = lookupPin(pincode);
  if (pin.status !== "ok") return { ok: false, error: pin.status === "invalid" ? "Enter a valid 6-digit pincode" : "This pincode is not serviceable." };
  await setPin(pin.code);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function resolveCurrentLocation(lat: number, lon: number) {
  const found = nearestPincode(lat, lon);
  if (!found) return { ok: false as const, error: "No serviceable pincode is within the delivery radius. Enter the pincode." };
  await setPin(found.pincode);
  revalidatePath("/", "layout");
  return { ok: true as const, ...found, serviceable: found.pin.status === "ok", timing: found.pin.status === "ok" ? found.pin.timing : "" };
}

export async function placeOrder(_prev: { error: string; fieldErrors?: Record<string, string> }, formData: FormData): Promise<{ error: string; fieldErrors?: Record<string, string>; razorpay?: RazorpayPayload }> {
  await assertSameOrigin();
  if (!rateLimit(`checkout:${await clientIp()}`, 8, 10 * 60 * 1000)) {
    return { error: "Too many checkout attempts. Wait a few minutes." };
  }
  const checkoutCartId = await cartId();
  const customerEarly = await currentCustomer();
  const lang = await readCheckoutLang();
  const addressId = Number(formData.get("addressId") || 0) || null;
  const saved = customerEarly && addressId ? getAddressDto(addressId, customerEarly.id) : null;
  let pinRaw = String(formData.get("pincode") || saved?.pincode || "");
  if (saved?.serviceable) pinRaw = saved.pincode;
  if (!pinRaw) {
    const headerPin = await readPin();
    if (lookupPin(headerPin).status === "ok") pinRaw = headerPin;
  }
  const parsed = validateCheckoutFields({
    name: String(formData.get("name") || saved?.name || customerEarly?.name || ""),
    phone: String(formData.get("phone") || saved?.phone || customerEarly?.phone || ""),
    email: String(formData.get("email") || ""),
    address: String(formData.get("address") || saved?.address || ""),
    area: String(formData.get("area") || saved?.area || ""),
    landmark: String(formData.get("landmark") || saved?.landmark || ""),
    gstin: String(formData.get("gstin") || ""),
    note: String(formData.get("note") || ""),
    coupon: String(formData.get("coupon") || ""),
    pincode: pinRaw,
    payment: String(formData.get("payment") || "cod"),
    addressId: String(formData.get("addressId") || ""),
  }, { allowUpi: false, lang });
  if (!parsed.ok) return { error: parsed.error, fieldErrors: parsed.fieldErrors };
  const judged = lookupPin(parsed.data.pincode);
  if (judged.status !== "ok") {
    const message = judged.status === "invalid" ? checkoutText(lang, "err_pincode") : checkoutText(lang, "pincode_block");
    return { error: message, fieldErrors: { pincode: message } };
  }
  const slotId = Number(formData.get("slot") || 0) || null;
  const idempotencyKey = String(formData.get("idempotencyKey") || "");
  const dropLatPreview = Number(formData.get("dropLat") || "");
  const dropLonPreview = Number(formData.get("dropLon") || "");
  const prepared = prepareCheckout({
    cartId: checkoutCartId,
    pinRaw: parsed.data.pincode,
    couponCode: parsed.data.coupon || "",
    customerId: customerEarly?.id,
    slotId,
    dropLat: Number.isFinite(dropLatPreview) ? dropLatPreview : null,
    dropLon: Number.isFinite(dropLonPreview) ? dropLonPreview : null,
    kaarigarCode: String(formData.get("kaarigarCode") || ""),
    quoteToken: String(formData.get("quoteToken") || ""),
  });
  if (!prepared.ok) return { error: sanitizeCustomerError(prepared.error, lang), fieldErrors: /pincode|deliver|pin/i.test(prepared.error) ? { pincode: checkoutText(lang, "pincode_block") } : undefined };
  await setPin(prepared.pin.code);
  const name = parsed.data.name;
  const email = parsed.data.email || "";
  const address = parsed.data.address;
  const area = parsed.data.area || "";
  const landmark = parsed.data.landmark || "";
  const gstin = normalizeGstin(parsed.data.gstin || "");
  const note = parsed.data.note || "";
  const unloadingNote = unloadingNoteEnabled() ? String(formData.get("unloadingNote") || "").trim().slice(0, 240) : "";
  const method = parsed.data.payment === "upi" ? "cod" : parsed.data.payment;
  const useWallet = String(formData.get("useWallet") || "") === "on" || String(formData.get("useWallet") || "") === "true";
  const walletAmountRaw = String(formData.get("walletAmountPaise") || "").trim();
  const walletAmountPaise = walletAmountRaw ? Number(walletAmountRaw) : null;
  const dropLat = Number(formData.get("dropLat") || "");
  const dropLon = Number(formData.get("dropLon") || "");
  if ((method === "razorpay" || parsed.data.payment === "upi") && !razorpayEnabled()) return { error: "Online payment is not switched on." };
  const customer = customerEarly;
  if (!customer) return { error: "Order place karne se pehle mobile number se login karein." };
  const { paymentFlags } = await import("../phase23-read");
  const flags = paymentFlags(prepared.pin.cityId);
  if (method === "cod" && !flags.cod) return { error: "Cash on delivery is turned off for this city." };
  if ((method === "razorpay" || parsed.data.payment === "upi") && !flags.online) return { error: "Payment is cash on delivery for now." };
  const phone = normalizePhone(customer.phone);
  if (!canPlaceOrder(phone)) return { error: ORDERS_CLOSED_MESSAGE };
  if (!phone) return { error: "Add a 10-digit mobile number." };
  const { quoteWalletApply, debitWalletForOrder } = await import("../wallet");
  const walletQuote = quoteWalletApply({
    customerId: customer.id,
    totalPaise: prepared.quote.totalPaise,
    useWallet,
    walletAmountPaise,
    isTest: isTestPhone(customer.phone),
  });
  if (!walletQuote.ok) return { error: walletQuote.messages.en };
  const duePaise = walletQuote.duePaise;
  if (method === "khata") {
    if (customer.khataLimitPaise <= 0) return { error: "No khata limit is set on this account." };
    if (customer.khataBalancePaise + duePaise > customer.khataLimitPaise) {
      return { error: "This order would cross the khata limit." };
    }
  }
  const { findByIdempotencyKey, findRecentDuplicate, cartFingerprint, stampCheckoutGuard } = await import("../checkout-guard");
  const fingerprint = cartFingerprint(prepared.lines.map((line) => ({ variantId: line.variantId, qty: line.qty, shadeCode: line.shadeCode })));
  const duplicate = findByIdempotencyKey(idempotencyKey) || findRecentDuplicate({ phone, fingerprint, payment: method });
  if (duplicate) {
    const existing = getDb().select().from(orders).where(eq(orders.id, duplicate.orderId)).get();
    if (existing) {
      if (existing.paymentMethod === "razorpay" && existing.razorpayOrderId) {
        return {
          error: "",
          razorpay: {
            key: process.env.RAZORPAY_KEY_ID || "",
            orderId: existing.razorpayOrderId,
            amount: Math.max(0, existing.totalPaise - (existing.walletPaidPaise || 0)),
            currency: "INR",
            name: getSetting("store_name"),
            description: existing.number,
            number: existing.number,
            token: existing.publicToken,
            phone: existing.guestPhone,
            email: existing.guestEmail,
          },
        };
      }
      redirect(`/order/${existing.number}?t=${existing.publicToken}`);
    }
  }
  const db = getDb();
  sweepExpiredRazorpayOrders();
  const number = nextOrderNumber();
  const token = randomId(12);
  let orderId = 0;
  try {
    inCheckoutTx(() => {
      const tx = getDb();
      assertStock(prepared.store.id, prepared.lines);
      const customerId = customer.id;
      tx.update(customers)
        .set({
          name: name || customer.name,
          email: email || customer.email,
          gstin: gstin || customer.gstin,
          cityId: prepared.pin.cityId,
        })
        .where(eq(customers.id, customerId))
        .run();
      const paymentStatus = duePaise <= 0 ? "paid" : method === "cod" ? "pending" : method === "khata" ? "credit" : "pending";
      const inserted = tx
        .insert(orders)
        .values({
          number,
          publicToken: token,
          customerId,
          guestName: name,
          guestPhone: phone,
          guestEmail: email,
          gstin,
          cityId: prepared.pin.cityId,
          storeId: prepared.store.id,
          addressLine: address,
          area,
          pincode: prepared.pin.code,
          landmark,
          status: "placed",
          paymentMethod: method,
          paymentStatus,
          couponCode: prepared.coupon?.code ?? (prepared.discountPick.applied === "kaarigar" ? prepared.attribution?.partner.code ?? null : null),
          subtotalPaise: prepared.quote.subtotalPaise,
          discountPaise: prepared.quote.discountPaise,
          deliveryPaise: prepared.quote.deliveryPaise,
          taxPaise: prepared.quote.taxPaise,
          totalPaise: prepared.quote.totalPaise,
          walletPaidPaise: walletQuote.walletPaidPaise,
          note,
          unloadingNote,
          isTest: isTestPhone(phone),
          deliverySlotId: slotId,
          createdAt: nowIso(),
          updatedAt: nowIso(),
        })
        .run();
      orderId = Number(inserted.lastInsertRowid);
      const discounts = allocateLineDiscounts(prepared.lines, prepared.quote.discountPaise);
      prepared.lines.forEach((line, index) => {
        const snap = snapshotFields(
          { variantId: line.variantId, productId: line.productId, gstRateBps: line.gstRateBps, unitPaise: line.unitPaise, qty: line.qty },
          discounts[index] || 0,
        );
        tx.insert(orderItems)
          .values({
            orderId,
            variantId: line.variantId,
            name: line.variantName && line.variantName !== "Standard" ? `${line.name} · ${line.variantName}` : line.name,
            sku: snap.sku,
            qty: line.qty,
            unitPaise: line.unitPaise,
            gstRateBps: snap.gstRateBps,
            weightGrams: line.weightGrams,
            shadeCode: line.shadeCode || "",
            shadeName: line.shadeName || "",
            shadeHex: line.shadeHex || "",
            hsn: snap.hsn,
            discountPaise: snap.discountPaise,
          })
          .run();
      });
      tx.insert(orderEvents)
        .values({ orderId, status: "placed", note: method, actor: name, createdAt: nowIso() })
        .run();
      // Warehouse ops: reserve stock when this store is served by an ops warehouse. No-op otherwise.
      opsAfterOrderPlaced(orderId);
      stampCheckoutGuard(orderId, idempotencyKey, fingerprint);
      persistOrderFee(orderId, prepared.deliveryFee);
      const { stampOrderAttribution } = require("../kaarigar") as typeof import("../kaarigar");
      stampOrderAttribution(orderId, prepared.discountPick, { phone, customerId });
      capturePromisedEta(orderId);
      const walletDebit = debitWalletForOrder({
        customerId,
        orderId,
        amountPaise: walletQuote.walletPaidPaise,
        isTest: isTestPhone(phone),
      });
      if (!walletDebit.ok) throw new Error(walletDebit.messages.en);
      if (prepared.coupon) {
        const row = tx.select().from(coupons).where(eq(coupons.id, prepared.coupon.id)).get();
        if (row) tx.update(coupons).set({ usedCount: row.usedCount + 1 }).where(eq(coupons.id, row.id)).run();
      }
      if (method === "khata" && customerId && duePaise > 0) {
        const account = tx.select().from(customers).where(eq(customers.id, customerId)).get();
        if (account) {
          tx.update(customers)
            .set({ khataBalancePaise: account.khataBalancePaise + duePaise })
            .where(eq(customers.id, customerId))
            .run();
          tx.insert(khataEntries)
            .values({
              customerId,
              orderId,
              amountPaise: duePaise,
              note: `Order ${number}`,
              createdAt: nowIso(),
            })
            .run();
        }
      }
      if (checkoutCartId) {
        tx.delete(cartItems).where(eq(cartItems.cartId, checkoutCartId)).run();
        const { clearCartAttribution } = require("../kaarigar") as typeof import("../kaarigar");
        clearCartAttribution(checkoutCartId);
      }
    });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not place the order." };
  }
  scheduleStaffHooterStart(orderId);
  if (Number.isFinite(dropLat) && Number.isFinite(dropLon)) setExplicitDrop(orderId, dropLat, dropLon);
  rememberOrderAddress({
    customerId: customer.id,
    name,
    phone,
    email,
    gstin,
    address,
    area,
    landmark,
    pincode: prepared.pin.code,
    cityId: prepared.pin.cityId,
    lat: Number.isFinite(dropLat) ? dropLat : null,
    lon: Number.isFinite(dropLon) ? dropLon : null,
    saveAddress: true,
  });
  try {
    saveOrderPlan(orderId);
    const { runAutoDispatch } = await import("../phase23-data");
    runAutoDispatch(orderId, "checkout");
  } catch (error) {
    console.error("logistics annotate failed", error instanceof Error ? error.message : "error");
  }
  if (method === "razorpay" && duePaise > 0) {
    const gateway = await createRazorpayOrder(number, duePaise);
    if (!gateway) return { error: "Online payment could not be started. The order is saved as unpaid." };
    getDb().update(orders).set({ razorpayOrderId: gateway.orderId }).where(eq(orders.id, orderId)).run();
    return {
      error: "",
      razorpay: {
        key: process.env.RAZORPAY_KEY_ID || "",
        orderId: gateway.orderId,
        amount: duePaise,
        currency: "INR",
        name: getSetting("store_name"),
        description: number,
        number,
        token,
        phone,
        email,
      },
    };
  }
  await notifyOrder(orderId);
  enqueueOrderNotifications(orderId, "placed");
  await processNotificationOutbox();
  revalidatePath("/", "layout");
  redirect(`/order/${number}?t=${token}`);
}

function nextOrderNumber(): string {
  const row = one<{ value: string }>(sql`UPDATE settings SET value = CAST(value AS INTEGER) + 1 WHERE key = 'order_seq' RETURNING value`);
  return `CM${row?.value || "10001"}`;
}

export type RazorpayPayload = {
  key: string;
  orderId: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  number: string;
  token: string;
  phone: string;
  email: string;
};

export async function confirmRazorpay(formData: FormData): Promise<{ error?: string }> {
  await assertSameOrigin();
  const number = String(formData.get("number") || "");
  const paymentId = String(formData.get("paymentId") || "");
  const razorpayOrderId = String(formData.get("razorpayOrderId") || "");
  const signature = String(formData.get("signature") || "");
  const secret = process.env.RAZORPAY_KEY_SECRET;
  const key = process.env.RAZORPAY_KEY_ID;
  if (!secret || !key) return { error: "Online payment is not configured." };
  const expected = razorpaySignature(`${razorpayOrderId}|${paymentId}`, secret);
  if (!signaturesMatch(expected, signature)) return { error: "Payment signature did not match." };
  const order = getDb().select().from(orders).where(eq(orders.number, number)).get();
  if (!order || order.razorpayOrderId !== razorpayOrderId) return { error: "Order not found for this payment." };
  const paymentResponse = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString("base64")}` },
  });
  if (!paymentResponse.ok) return { error: "Could not confirm the payment with Razorpay." };
  const payment = (await paymentResponse.json()) as { amount?: number; order_id?: string; status?: string };
  const duePaise = Math.max(0, order.totalPaise - (order.walletPaidPaise || 0));
  if (payment.order_id !== razorpayOrderId || Number(payment.amount) !== duePaise) {
    return { error: "Paid amount does not match this order." };
  }
  if (payment.status !== "captured" && payment.status !== "authorized") return { error: "Payment is not complete." };
  getDb()
    .update(orders)
    .set({ paymentStatus: "paid", razorpayPaymentId: paymentId, updatedAt: nowIso() })
    .where(eq(orders.id, order.id))
    .run();
  await notifyOrder(order.id);
  redirect(`/order/${number}?t=${order.publicToken}`);
}

export async function placeCustomOrder(formData: FormData) {
  await assertSameOrigin();
  if (!rateLimit(`custom:${await clientIp()}`, 8, 10 * 60 * 1000)) {
    redirect("/checkout?error=rate");
  }
  const productId = Number(formData.get("productId"));
  const product = getDb().select().from(products).where(eq(products.id, productId)).get();
  if (!product || product.listing !== "custom" || !product.customConfig) redirect("/");
  const intent = String(formData.get("intent") || "quote") === "order" ? "order" : "quote";
  const phoneRaw = String(formData.get("phone") || "");
  if (!ordersAccepted() && !(intent === "order" && canPlaceOrder(phoneRaw))) redirect(`/p/${product.slug}?error=closed`);
  const config = JSON.parse(product.customConfig) as CustomConfig;
  const rate = config.rates.find((item) => item.code === String(formData.get("rate") || ""));
  const preset = String(formData.get("presetSize") || "");
  const [presetW, presetH] = preset.split("x").map((part) => Number(part));
  const width = Number(formData.get("width") || 0) || (Number.isFinite(presetW) ? presetW : 0);
  const height = Number(formData.get("height") || 0) || (Number.isFinite(presetH) ? presetH : 0);
  const length = Number(formData.get("length") || 0);
  const sides = String(formData.get("sides") || "") === "4" ? "frame4" : config.measure;
  const measure: CustomMeasure = config.measure === "frame3" && sides === "frame4" ? "frame4" : config.measure;
  const priced = customPrice({
    enabled: config.formulaEnabled,
    measure,
    ratePaise: rate?.ratePaise || 0,
    widthFt: width,
    heightFt: height,
    lengthFt: length || width,
    addonsPaise: 0,
  });
  const pin = lookupPin(String(formData.get("pincode") || ""));
  const name = String(formData.get("name") || "").trim();
  const phone = normalizePhone(String(formData.get("phone") || ""));
  const address = String(formData.get("address") || "").trim();
  if (pin.status !== "ok") redirect(`/p/${product.slug}?error=pin`);
  if (name.length < 2 || !phone || address.length < 8) redirect(`/p/${product.slug}?error=details`);
  if (intent === "order" && !priced.ok) redirect(`/p/${product.slug}?error=rate`);
  const provisional = priced.ok ? priced.totalPaise : 0;
  const note = [
    `${rate?.label || "Custom"} · ${measure}`,
    width || length ? `${width || length} ft × ${height || 0} ft` : "",
    priced.ok ? `Provisional ${provisional / 100} INR` : "Quote only",
    config.confirmed ? "" : "Default rate, Arpit has not confirmed it.",
    String(formData.get("note") || "").slice(0, 400),
  ]
    .filter(Boolean)
    .join(". ");
  const totalPaise = intent === "quote" ? 0 : provisional;
  const taxPaise = gstFromInclusive(totalPaise, product.gstRateBps);
  const db = getDb();
  const number = nextOrderNumber();
  const token = randomId(12);
  let customerId: number | null = null;
  const byPhone = db.select().from(customers).where(eq(customers.phone, phone)).get();
  if (byPhone) customerId = byPhone.id;
  else {
    const inserted = db.insert(customers).values({ phone, email: "", name, createdAt: nowIso() }).run();
    customerId = Number(inserted.lastInsertRowid);
  }
  const inserted = db
    .insert(orders)
    .values({
      number,
      publicToken: token,
      customerId,
      guestName: name,
      guestPhone: phone,
      guestEmail: "",
      cityId: pin.cityId,
      addressLine: address,
      area: String(formData.get("area") || ""),
      pincode: pin.code,
      status: intent === "quote" ? "quote" : "placed",
      paymentMethod: intent === "quote" ? "quote" : "cod",
      paymentStatus: "pending",
      subtotalPaise: totalPaise,
      deliveryPaise: 0,
      taxPaise,
      totalPaise,
      note,
      isTest: isTestPhone(phone),
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })
    .run();
  const orderId = Number(inserted.lastInsertRowid);
  capturePromisedEta(orderId);
  db.insert(orderItems)
    .values({
      orderId,
      variantId: null,
      name: `${product.name} · ${rate?.label || "custom"}`,
      sku: product.sku,
      qty: 1,
      unitPaise: totalPaise,
      gstRateBps: product.gstRateBps,
      weightGrams: 0,
      hsn: product.hsn || "",
      discountPaise: 0,
    })
    .run();
  db.insert(orderEvents)
    .values({
      orderId,
      status: intent === "quote" ? "quote" : "placed",
      note,
      actor: name,
      createdAt: nowIso(),
    })
    .run();
  try {
    saveOrderPlan(orderId);
  } catch (error) {
    console.error("logistics annotate failed", error instanceof Error ? error.message : "error");
  }
  if (intent !== "quote") scheduleStaffHooterStart(orderId);
  await notifyOrder(orderId);
  redirect(`/order/${number}?t=${token}`);
}
