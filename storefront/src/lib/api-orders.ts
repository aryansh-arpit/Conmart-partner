import { eq } from "drizzle-orm";
import { ORDERS_CLOSED_MESSAGE } from "./accept-orders";
import { canPlaceOrder, isTestPhone } from "./sandbox";
import { assertStock, fulfillingStore } from "./checkout";
import { getDb, getSqlite, nowIso } from "./db";
import { inCheckoutTx } from "./checkout";
import { sweepExpiredRazorpayOrders } from "./payment-expiry";
import { setExplicitDrop } from "./drop-point";
import { coupons, customers, khataEntries, orderEvents, orderItems, orders } from "./db/schema";
import { saveOrderPlan } from "./fleet";
import { createRazorpayOrder, razorpayCheckout, type RazorpayCheckout } from "./payments";
import { randomId } from "./passwords";
import { normalizePhone } from "./phone";
import { opsAfterOrderPlaced } from "./ops/reservations";
import { quote } from "./pricing";
import { loadCoupon } from "./checkout";
import { feeContractFromQuote, persistOrderFee, quoteCheckoutFee } from "./delivery-fee";
import { resolveSlotFee } from "./phase23-read";
import { PAYMENT_METHOD_UNAVAILABLE } from "./api-messages";
import { lookupPin } from "./read";
import { intSetting } from "./settings";
import { resolveShadeChoice } from "./paint-shades";
import { scheduleStaffHooterStart } from "./fcm-hooter";
import { loadOrderCard, shortProductName } from "./order-display";
import { facingStatusForOrderId } from "./order-tracking";
import type { UiLang } from "./i18n";
import { allocateLineDiscounts, snapshotFields } from "./order-snapshot";
import { checkoutOpsBlock } from "./store-ops-settings";
import { enqueueOrderNotifications, processNotificationOutbox } from "./notification-outbox";

export type ApiPayment = "cod" | "razorpay" | "upi" | "khata";

export type ApiOrderInput = {
  customerId?: number | null;
  name: string;
  phone: string;
  address: string;
  area?: string;
  landmark?: string;
  pincode: string;
  note?: string;
  payment?: string;
  email?: string;
  gstin?: string;
  dropLat?: number;
  dropLon?: number;
  saveAddress?: boolean;
  lines: { variantId: number; qty: number; shadeId?: number | null; shadeCode?: string; shadeName?: string; shadeHex?: string }[];
  idempotencyKey?: string;
  coupon?: string;
  slotId?: number | null;
  slotDate?: string;
  kaarigarCode?: string;
  quoteToken?: string;
  cartId?: string | null;
  useWallet?: boolean;
  walletAmountPaise?: number | null;
};

function paymentOf(value: string | undefined): ApiPayment | null {
  if (!value || value === "cod") return "cod";
  if (value === "razorpay" || value === "upi" || value === "khata") return value;
  return null;
}

export async function createApiOrder(
  input: ApiOrderInput,
): Promise<
  | { ok: true; orderId: number; number: string; token: string; totalPaise: number; walletPaidPaise: number; duePaise: number; paymentMethod: ApiPayment; paymentStatus: string; razorpay: RazorpayCheckout | null; items: unknown[]; itemsSummary: string; etaText: string; savedAddressId: number | null; deliveryFee: ReturnType<typeof feeContractFromQuote>; kaarigarDiscountPaise: number; kaarigar: { name: string; code: string } | null }
  | { ok: false; code: string; error: string; messages?: { en: string; hi: string; hinglish: string } }
> {
  const method = paymentOf(input.payment);
  if (!method) return { ok: false, code: "invalid", error: "Payment must be cod, razorpay, upi, or khata." };
  const { findByIdempotencyKey, findRecentDuplicate, cartFingerprint, stampCheckoutGuard } = await import("./checkout-guard");
  sweepExpiredRazorpayOrders();
  const replay = findByIdempotencyKey(input.idempotencyKey || "");
  if (replay) return replayPlacedOrder(replay.orderId);
  if (!canPlaceOrder(input.phone)) return { ok: false, code: "orders_closed", error: ORDERS_CLOSED_MESSAGE };
  const { customerBlocked, maintenanceState, paymentFlags } = await import("./phase23-read");
  const { BLOCKED_MESSAGE } = await import("./phase23");
  if (maintenanceState().on) return { ok: false, code: "maintenance", error: "The store is in maintenance." };
  if (customerBlocked(input.customerId)) return { ok: false, code: "blocked", error: BLOCKED_MESSAGE };
  const name = input.name.trim();
  const phone = normalizePhone(input.phone);
  const address = input.address.trim();
  if (name.length < 2) return { ok: false, code: "invalid", error: "Add the name for the delivery." };
  if (!phone) return { ok: false, code: "invalid", error: "Add a 10-digit mobile number." };
  if (address.length < 8) return { ok: false, code: "invalid", error: "Add the site or house address." };
  if (!input.lines.length || input.lines.length > 30) return { ok: false, code: "invalid", error: "Add between 1 and 30 lines." };
  const pin = lookupPin(input.pincode);
  if (pin.status !== "ok") return { ok: false, code: "pincode", error: "That pincode is not open for delivery." };
  const ops = checkoutOpsBlock();
  if (ops) return { ok: false, code: ops.code, error: ops.messages.en, messages: ops.messages };
  const sqlite = getSqlite();
  const pricedLines: {
    variantId: number;
    productId: number;
    name: string;
    listing: string;
    gstRateBps: number;
    weightGrams: number;
    variantName: string;
    unitPaise: number;
    qty: number;
    shadeId: number | null;
    shadeCode: string;
    shadeName: string;
    shadeHex: string;
  }[] = [];
  for (const line of input.lines) {
    const qty = Math.floor(Number(line.qty));
    if (!Number.isInteger(qty) || qty < 1 || qty > 999) return { ok: false, code: "invalid", error: "Quantity must be between 1 and 999." };
    const variant = sqlite
      .prepare(
        `SELECT v.id as variantId, p.id as productId, p.name, p.listing, p.gst_rate_bps as gstRateBps, p.weight_grams as weightGrams,
                v.name as variantName, COALESCE(cp.price_paise, v.price_paise) as unitPaise
         FROM variants v JOIN products p ON p.id = v.product_id
         LEFT JOIN city_prices cp ON cp.variant_id = v.id AND cp.city_id = ?
         WHERE v.id = ? AND v.enabled = 1 AND p.enabled = 1 AND p.deleted_at IS NULL`,
      )
      .get(pin.cityId, line.variantId) as
      | {
          variantId: number;
          productId: number;
          name: string;
          listing: string;
          gstRateBps: number;
          weightGrams: number;
          variantName: string;
          unitPaise: number;
        }
      | undefined;
    if (!variant) return { ok: false, code: "invalid", error: "A product in this order is not available." };
    if (variant.listing === "custom") return { ok: false, code: "invalid", error: `${variant.name} is made to order.` };
    const shade = resolveShadeChoice({
      productId: variant.productId,
      shadeId: line.shadeId,
      shadeCode: line.shadeCode,
      shadeName: line.shadeName,
      shadeHex: line.shadeHex,
    });
    if (!shade.ok) return { ok: false, code: "invalid", error: shade.error };
    pricedLines.push({
      ...variant,
      qty,
      unitPaise: shade.unitPaise ?? variant.unitPaise,
      shadeId: shade.shade.shadeId,
      shadeCode: shade.shade.shadeCode,
      shadeName: shade.shade.shadeName,
      shadeHex: shade.shade.shadeHex,
    });
  }
  const store = fulfillingStore(
    pin.cityId,
    pricedLines.map((line) => ({ variantId: line.variantId, qty: line.qty })),
  );
  if (!store) return { ok: false, code: "stock", error: "No single dark store can cover this order." };
  const fingerprint = cartFingerprint(pricedLines.map((line) => ({ variantId: line.variantId, qty: line.qty, shadeCode: line.shadeCode })));
  const duplicate = findRecentDuplicate({ phone, fingerprint, payment: method });
  if (duplicate) return replayPlacedOrder(duplicate.orderId);
  const flags = paymentFlags(pin.cityId);
  if ((method === "cod" || method === "upi") && !flags.cod) return { ok: false, code: "payment", error: "Cash on delivery is turned off for this city." };
  if ((method === "razorpay" || method === "upi") && !flags.online) {
    return { ok: false, code: "PAYMENT_METHOD_UNAVAILABLE", error: PAYMENT_METHOD_UNAVAILABLE.en };
  }
  const subtotalPaise = pricedLines.reduce((sum, line) => sum + line.unitPaise * line.qty, 0);
  const weightGrams = pricedLines.reduce((sum, line) => sum + line.weightGrams * line.qty, 0);
  const slot = resolveSlotFee(input.slotId, pin.cityId, input.slotDate);
  if (!slot.ok) return { ok: false, code: "SLOT_INVALID", error: slot.messages.en };
  const { pickCheckoutDiscount, resolveAttribution, stampOrderAttribution } = await import("./kaarigar");
  const attribution = resolveAttribution({
    cityId: pin.cityId,
    cartId: input.cartId,
    kaarigarCode: input.kaarigarCode,
    quoteToken: input.quoteToken,
    couponCode: input.coupon,
  });
  const loadedCoupon = loadCoupon(input.coupon || "", pin.cityId, input.customerId);
  if (loadedCoupon.error && !attribution) return { ok: false, code: "invalid", error: loadedCoupon.error };
  if (loadedCoupon.error && attribution && (input.coupon || "").trim() && loadedCoupon.error) {
    const same = attribution.partner.code.toUpperCase() === (input.coupon || "").trim().toUpperCase();
    if (!same) return { ok: false, code: "invalid", error: loadedCoupon.error };
  }
  const discountPick = pickCheckoutDiscount({
    subtotalPaise,
    attribution,
    coupon: loadedCoupon.coupon,
    couponError: loadedCoupon.error,
  });
  if (discountPick.couponError && !discountPick.discountPaise) return { ok: false, code: "invalid", error: discountPick.couponError };
  const quoted = quoteCheckoutFee({
    cityId: pin.cityId,
    pincode: pin.code,
    lines: pricedLines.map((line) => ({ name: line.name, unit: line.variantName, qty: line.qty, weightGrams: line.weightGrams })),
    dropLat: input.dropLat,
    dropLon: input.dropLon,
    slotFeePaise: slot.fee,
    flatBasePaise: pin.charge.deliveryBasePaise,
  });
  if (!quoted.ok) return { ok: false, code: quoted.code, error: quoted.error, messages: quoted.messages };
  const deliveryPaise = quoted.deliveryPaise;
  const priced = quote({
    lines: pricedLines.map((line) => ({
      unitPaise: line.unitPaise,
      qty: line.qty,
      gstRateBps: line.gstRateBps,
      weightGrams: line.weightGrams,
    })),
    coupon: discountPick.coupon?.spec ?? null,
    city: pin.charge,
    distanceKm: pin.distanceKm,
    deliveryGstBps: intSetting("delivery_gst_bps", 1800),
    deliveryPaise,
    discountPaise: discountPick.discountPaise,
  });
  if (!priced.ok) return { ok: false, code: "invalid", error: priced.error };
  const db = getDb();
  const { quoteWalletApply, debitWalletForOrder } = await import("./wallet");
  const walletQuote = quoteWalletApply({
    customerId: input.customerId,
    totalPaise: priced.totalPaise,
    useWallet: Boolean(input.useWallet),
    walletAmountPaise: input.walletAmountPaise,
    isTest: isTestPhone(phone),
  });
  if (!walletQuote.ok) return { ok: false, code: walletQuote.code, error: walletQuote.messages.en, messages: walletQuote.messages };
  const duePaise = walletQuote.duePaise;
  let khataCustomer: { id: number; khataLimitPaise: number; khataBalancePaise: number } | null = null;
  if (method === "khata") {
    const accountId = input.customerId || null;
    const account = accountId ? db.select().from(customers).where(eq(customers.id, accountId)).get() : undefined;
    if (!account || account.khataLimitPaise <= 0) return { ok: false, code: "khata", error: "No khata limit is set on this account." };
    if (account.khataBalancePaise + duePaise > account.khataLimitPaise) {
      return { ok: false, code: "khata", error: "This order would cross the khata limit." };
    }
    khataCustomer = account;
  }
  const numberRow = sqlite
    .prepare("UPDATE settings SET value = CAST(value AS INTEGER) + 1 WHERE key = 'order_seq' RETURNING value")
    .get() as { value: string } | undefined;
  const number = `CM${numberRow?.value || "10001"}`;
  const token = randomId(12);
  let orderId = 0;
  try {
    inCheckoutTx(() => {
      const tx = getDb();
      assertStock(
        store.id,
        pricedLines.map((line) => ({ variantId: line.variantId, qty: line.qty })),
      );
      let customerId = input.customerId ?? null;
      const byPhone = tx.select().from(customers).where(eq(customers.phone, phone)).get();
      if (byPhone) customerId = byPhone.id;
      else if (!customerId) {
        const inserted = tx.insert(customers).values({ phone, email: "", name, gstin: "", createdAt: nowIso() }).run();
        customerId = Number(inserted.lastInsertRowid);
      }
      const inserted = tx
        .insert(orders)
        .values({
          number,
          publicToken: token,
          customerId,
          guestName: name,
          guestPhone: phone,
          guestEmail: "",
          cityId: pin.cityId,
          storeId: store.id,
          addressLine: address,
          area: input.area || "",
          pincode: pin.code,
          landmark: input.landmark || "",
          status: "placed",
          paymentMethod: method,
          paymentStatus: duePaise <= 0 ? "paid" : method === "khata" ? "credit" : "pending",
          subtotalPaise: priced.subtotalPaise,
          discountPaise: priced.discountPaise,
          deliveryPaise: priced.deliveryPaise,
          taxPaise: priced.taxPaise,
          totalPaise: priced.totalPaise,
          walletPaidPaise: walletQuote.walletPaidPaise,
          couponCode: discountPick.coupon?.code || (discountPick.applied === "kaarigar" ? discountPick.attribution?.partner.code ?? null : null),
          deliverySlotId: input.slotId || null,
          note: (input.note || "").slice(0, 400),
          isTest: isTestPhone(phone),
          createdAt: nowIso(),
          updatedAt: nowIso(),
        })
        .run();
      orderId = Number(inserted.lastInsertRowid);
      const discounts = allocateLineDiscounts(pricedLines, priced.discountPaise);
      pricedLines.forEach((line, index) => {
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
            shadeCode: line.shadeCode,
            shadeName: line.shadeName,
            shadeHex: line.shadeHex,
            hsn: snap.hsn,
            discountPaise: snap.discountPaise,
          })
          .run();
      });
      tx.insert(orderEvents).values({ orderId, status: "placed", note: "api", actor: name, createdAt: nowIso() }).run();
      opsAfterOrderPlaced(orderId);
      stampCheckoutGuard(orderId, input.idempotencyKey || "", fingerprint);
      persistOrderFee(orderId, quoted.fee);
      stampOrderAttribution(orderId, discountPick, { phone, customerId });
      const { capturePromisedEta } = require("./late-fee-waiver") as typeof import("./late-fee-waiver");
      capturePromisedEta(orderId);
      if (customerId) {
        const walletDebit = debitWalletForOrder({
          customerId,
          orderId,
          amountPaise: walletQuote.walletPaidPaise,
          isTest: isTestPhone(phone),
        });
        if (!walletDebit.ok) throw new Error(walletDebit.messages.en);
      } else if (walletQuote.walletPaidPaise > 0) {
        throw new Error("Log in to use Conmart Wallet.");
      }
      if (discountPick.coupon) {
        const row = tx.select().from(coupons).where(eq(coupons.id, discountPick.coupon.id)).get();
        if (row) tx.update(coupons).set({ usedCount: row.usedCount + 1 }).where(eq(coupons.id, row.id)).run();
      }
      if (method === "khata" && khataCustomer && duePaise > 0) {
        const account = tx.select().from(customers).where(eq(customers.id, khataCustomer.id)).get();
        if (account) {
          tx.update(customers)
            .set({ khataBalancePaise: account.khataBalancePaise + duePaise })
            .where(eq(customers.id, account.id))
            .run();
          tx.insert(khataEntries)
            .values({ customerId: account.id, orderId, amountPaise: duePaise, note: `Order ${number}`, createdAt: nowIso() })
            .run();
        }
      }
    });
  } catch (error) {
    return { ok: false, code: "stock", error: error instanceof Error ? error.message : "Could not place the order." };
  }
  scheduleStaffHooterStart(orderId);
  if (input.dropLat != null && input.dropLon != null) setExplicitDrop(orderId, input.dropLat, input.dropLon);
  try {
    saveOrderPlan(orderId);
  } catch (error) {
    console.error("logistics annotate failed", error instanceof Error ? error.message : "error");
  }
  let razorpay: RazorpayCheckout | null = null;
  if ((method === "razorpay" || method === "upi") && duePaise > 0) {
    const gateway = await createRazorpayOrder(number, duePaise);
    if (gateway) {
      getDb().update(orders).set({ razorpayOrderId: gateway.orderId }).where(eq(orders.id, orderId)).run();
      razorpay = razorpayCheckout(gateway.orderId, duePaise);
    }
  }
  const card = loadOrderCard(orderId, { absoluteImages: true });
  const items = card.items.map((item) => ({
    variantId: item.variantId,
    name: item.name,
    qty: item.qty,
    unitPaise: item.unitPaise,
    price: item.price,
    imageUrl: item.imageUrl,
    shadeCode: item.shadeCode,
    shadeName: item.shadeName,
    shadeHex: item.shadeHex,
  }));
  let savedAddressId: number | null = null;
  if (input.customerId) {
    const { rememberOrderAddress } = await import("./saved-addresses");
    savedAddressId = rememberOrderAddress({
      customerId: input.customerId,
      name,
      phone,
      email: (input.email || "").trim(),
      gstin: (input.gstin || "").trim(),
      address,
      area: input.area || "",
      landmark: input.landmark || "",
      pincode: pin.code,
      cityId: pin.cityId,
      lat: input.dropLat ?? null,
      lon: input.dropLon ?? null,
      saveAddress: input.saveAddress !== false,
    });
  }
  enqueueOrderNotifications(orderId, "placed");
  void processNotificationOutbox();
  const { orderKaarigarFields } = await import("./kaarigar");
  const kaarigarFields = orderKaarigarFields(orderId);
  return { ok: true, orderId, number, token, totalPaise: priced.totalPaise, walletPaidPaise: walletQuote.walletPaidPaise, duePaise, paymentMethod: method, paymentStatus: duePaise <= 0 ? "paid" : method === "khata" ? "credit" : "pending", razorpay, items, itemsSummary: card.itemsSummary, etaText: card.etaText, savedAddressId, deliveryFee: feeContractFromQuote(quoted.fee), ...kaarigarFields };
}

function replayPlacedOrder(orderId: number):
  | { ok: true; orderId: number; number: string; token: string; totalPaise: number; walletPaidPaise: number; duePaise: number; paymentMethod: ApiPayment; paymentStatus: string; razorpay: RazorpayCheckout | null; items: unknown[]; itemsSummary: string; etaText: string; savedAddressId: number | null; deliveryFee: ReturnType<typeof feeContractFromQuote>; kaarigarDiscountPaise: number; kaarigar: { name: string; code: string } | null }
  | { ok: false; code: string; error: string } {
  const { orderKaarigarFields } = require("./kaarigar") as typeof import("./kaarigar");
  const cols = new Set((getSqlite().pragma("table_info(orders)") as { name: string }[]).map((row) => row.name));
  const walletExpr = cols.has("wallet_paid_paise") ? "COALESCE(wallet_paid_paise, 0)" : "0";
  const order = getSqlite()
    .prepare(`SELECT id, number, public_token as token, total_paise as totalPaise, ${walletExpr} as walletPaidPaise, payment_method as paymentMethod, payment_status as paymentStatus, razorpay_order_id as razorpayOrderId FROM orders WHERE id = ?`)
    .get(orderId) as { id: number; number: string; token: string; totalPaise: number; walletPaidPaise: number; paymentMethod: ApiPayment; paymentStatus: string; razorpayOrderId: string | null } | undefined;
  if (!order) return { ok: false, code: "invalid", error: "Could not place the order." };
  const card = loadOrderCard(order.id, { absoluteImages: true });
  const { feeContractFromQuote, flatDeliveryQuote, orderFeeContract } = require("./delivery-fee") as typeof import("./delivery-fee");
  const stored = orderFeeContract(order.id);
  const duePaise = Math.max(0, order.totalPaise - (order.walletPaidPaise || 0));
  return {
    ok: true,
    orderId: order.id,
    number: order.number,
    token: order.token,
    totalPaise: order.totalPaise,
    walletPaidPaise: order.walletPaidPaise || 0,
    duePaise,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    razorpay: order.razorpayOrderId ? razorpayCheckout(order.razorpayOrderId, duePaise) : null,
    items: card.items,
    itemsSummary: card.itemsSummary,
    etaText: card.etaText,
    savedAddressId: null,
    deliveryFee: feeContractFromQuote(stored || flatDeliveryQuote(0)),
    ...orderKaarigarFields(order.id),
  };
}

export function listCustomerOrders(customerId: number, lang: UiLang = "en") {
  const sqlite = getSqlite();
  const orders = sqlite
    .prepare(
      `SELECT id, number, status, delivery_status as deliveryStatus, total_paise as totalPaise, created_at as createdAt, public_token as token
       FROM orders WHERE customer_id = ? ORDER BY id DESC LIMIT 50`,
    )
    .all(customerId) as {
    id: number;
    number: string;
    status: string;
    deliveryStatus: string;
    totalPaise: number;
    createdAt: string;
    token: string;
  }[];
  return orders.map((order) => {
    const card = loadOrderCard(order.id, { absoluteImages: true });
    const first = card.items[0];
    const facing = facingStatusForOrderId(order.id, lang);
    const walletPaidPaise = (() => {
      try {
        const cols = new Set((sqlite.pragma("table_info(orders)") as { name: string }[]).map((row) => row.name));
        if (!cols.has("wallet_paid_paise")) return 0;
        const row = sqlite.prepare("SELECT COALESCE(wallet_paid_paise, 0) as walletPaidPaise FROM orders WHERE id = ?").get(order.id) as { walletPaidPaise: number };
        return row.walletPaidPaise || 0;
      } catch {
        return 0;
      }
    })();
    let deliveryFeeWaivedPaise = 0;
    let deliveryFeeWaiverReason: string | null = null;
    let deliveryFeeWaivedAt: string | null = null;
    let totalPaise = order.totalPaise;
    try {
      const { waiverApiFields } = require("./late-fee-waiver") as typeof import("./late-fee-waiver");
      const waiver = waiverApiFields(order.id);
      deliveryFeeWaivedPaise = waiver.deliveryFeeWaivedPaise;
      deliveryFeeWaiverReason = waiver.deliveryFeeWaiverReason;
      deliveryFeeWaivedAt = waiver.deliveryFeeWaivedAt;
      const fresh = sqlite.prepare("SELECT total_paise as totalPaise FROM orders WHERE id = ?").get(order.id) as { totalPaise: number } | undefined;
      if (fresh) totalPaise = fresh.totalPaise;
    } catch {
      /* list stays readable if waiver columns are missing */
    }
    return {
      ...order,
      totalPaise,
      deliveryFeeWaivedPaise,
      deliveryFeeWaiverReason,
      deliveryFeeWaivedAt,
      walletPaidPaise,
      itemsSummary: card.itemsSummary,
      statusLabel: facing?.statusLabel || "",
      etaText: facing?.etaText || "",
      etaState: facing?.etaState || "none",
      isLate: Boolean(facing?.isLate),
      firstItemName: first ? shortProductName(first.name) : "",
      firstItemImage: first?.imageUrl || null,
      moreCount: Math.max(0, card.items.length - 1),
      items: card.items.map((item) => ({
        variantId: item.variantId,
        name: item.name,
        qty: item.qty,
        unitPaise: item.unitPaise,
        price: item.price,
        imageUrl: item.imageUrl,
        shadeCode: item.shadeCode,
        shadeName: item.shadeName,
        shadeHex: item.shadeHex,
      })),
    };
  });
}
