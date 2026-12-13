"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  cartId,
  currentCustomer,
  ensureCartId,
  hashOtp,
  loginCustomer,
  logoutCustomer,
  newOtpCode,
  otpDevMode,
  razorpayEnabled,
  readPin,
  recentOtpCount,
  safeEqual,
  setLang,
  setPin,
} from "../auth";
import { ordersAccepted, ORDERS_CLOSED_MESSAGE } from "../accept-orders";
import { prepareCheckout, takeStock } from "../checkout";
import { saveOrderPlan } from "../fleet";
import { customPrice, type CustomMeasure } from "../custom-pricing";
import type { CustomConfig } from "../catalog-import";
import { gstFromInclusive } from "../pricing";
import { lookupPin } from "../read";
import { getDb, nowIso, one, sql } from "../db";
import { assertSameOrigin, clientIp, rateLimit, razorpaySignature, signaturesMatch } from "../security";
import { checkoutSchema, otpRequestSchema } from "../validate";
import {
  cartItems,
  carts,
  coupons,
  customers,
  khataEntries,
  orderEvents,
  orderItems,
  orders,
  otpChallenges,
  products,
} from "../db/schema";
import { normalizeGstin, normalizePhone, validGstin } from "../phone";
import { randomId } from "../passwords";
import { notifyOrder } from "../notify";
import { getSetting } from "../settings";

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

export async function addToCart(variantId: number, qty = 1) {
  const id = await ensureCartId();
  const db = getDb();
  const existingCart = db.select().from(carts).where(eq(carts.id, id)).get();
  if (!existingCart) {
    const customer = await currentCustomer();
    db.insert(carts).values({ id, customerId: customer?.id ?? null, updatedAt: nowIso() }).run();
  }
  const amount = Math.min(999, Math.max(1, Math.floor(qty) || 1));
  const existing = db.select().from(cartItems).where(eq(cartItems.cartId, id)).all().find((row) => row.variantId === variantId);
  if (existing) {
    db.update(cartItems).set({ qty: Math.min(999, existing.qty + amount) }).where(eq(cartItems.id, existing.id)).run();
  } else {
    db.insert(cartItems).values({ cartId: id, variantId, qty: amount }).run();
  }
  db.update(carts).set({ updatedAt: nowIso() }).where(eq(carts.id, id)).run();
  revalidatePath("/", "layout");
}

export async function updateCartItem(formData: FormData) {
  const id = await cartId();
  if (!id) return;
  const itemId = Number(formData.get("itemId"));
  const qty = Number(formData.get("qty"));
  const db = getDb();
  const item = db.select().from(cartItems).where(eq(cartItems.id, itemId)).get();
  if (!item || item.cartId !== id) return;
  if (!Number.isFinite(qty) || qty <= 0) db.delete(cartItems).where(eq(cartItems.id, itemId)).run();
  else db.update(cartItems).set({ qty: Math.min(999, Math.floor(qty)) }).where(eq(cartItems.id, itemId)).run();
  revalidatePath("/cart");
}

export async function requestOtp(formData: FormData): Promise<{ error?: string; sent?: boolean }> {
  await assertSameOrigin();
  if (!rateLimit(`otp-ip:${await clientIp()}`, 10, 60 * 60 * 1000)) return { error: "Too many codes from this network. Try again later." };
  const parsed = otpRequestSchema.safeParse({
    channel: String(formData.get("channel") || "sms"),
    phone: String(formData.get("phone") || ""),
    email: String(formData.get("email") || ""),
  });
  if (!parsed.success) return { error: "Check the phone or email and try again." };
  const channel = parsed.data.channel;
  const phone = normalizePhone(parsed.data.phone || "");
  const email = (parsed.data.email || "").trim().toLowerCase();
  const destination = channel === "email" ? email : phone;
  if (channel === "email") {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Enter a valid email." };
    if (!otpDevMode() && !process.env.RESEND_API_KEY) return { error: "Email OTP is not configured." };
  } else if (!phone) {
    return { error: "Enter a 10-digit Indian mobile number." };
  }
  if (!destination) return { error: "Enter a phone or email." };
  if (recentOtpCount(destination) >= 5) return { error: "Too many codes. Try again in an hour." };
  const code = newOtpCode();
  const dev = otpDevMode();
  getDb()
    .insert(otpChallenges)
    .values({
      channel,
      destination,
      codeHash: hashOtp(code),
      devCode: dev ? code : null,
      attempts: 0,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      createdAt: nowIso(),
    })
    .run();
  if (channel === "sms" && process.env.MSG91_AUTHKEY && process.env.MSG91_OTP_TEMPLATE_ID && phone) {
    const url = new URL("https://control.msg91.com/api/v5/otp");
    url.searchParams.set("template_id", process.env.MSG91_OTP_TEMPLATE_ID);
    url.searchParams.set("mobile", phone);
    url.searchParams.set("otp", code);
    url.searchParams.set("otp_expiry", "10");
    const response = await fetch(url, { method: "POST", headers: { authkey: process.env.MSG91_AUTHKEY } });
    if (!response.ok && !dev) return { error: "Could not send the SMS code." };
  } else if (channel === "email" && process.env.RESEND_API_KEY && process.env.EMAIL_FROM) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM,
        to: [email],
        subject: "Your Conmart code",
        text: `Your Conmart login code is ${code}. It expires in 10 minutes.`,
      }),
    });
    if (!response.ok && !dev) return { error: "Could not send the email code." };
  } else if (!dev) {
    return { error: "OTP is not configured yet. Set MSG91 or turn on OTP_DEV_MODE." };
  }
  return { sent: true };
}

export async function verifyOtp(formData: FormData): Promise<{ error?: string }> {
  await assertSameOrigin();
  if (!rateLimit(`otp-verify:${await clientIp()}`, 20, 60 * 60 * 1000)) return { error: "Too many attempts. Try again later." };
  const channel = String(formData.get("channel") || "sms");
  const phone = normalizePhone(String(formData.get("phone") || ""));
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const destination = channel === "email" ? email : phone;
  const code = String(formData.get("code") || "").replace(/\D/g, "");
  if (!destination || code.length !== 6) return { error: "Enter the 6-digit code." };
  const db = getDb();
  const challenge = db
    .select()
    .from(otpChallenges)
    .all()
    .filter((row) => row.destination === destination && !row.consumedAt)
    .sort((a, b) => b.id - a.id)[0];
  if (!challenge || challenge.expiresAt < nowIso()) return { error: "That code has expired. Request a new one." };
  if (challenge.attempts >= 5) return { error: "Too many tries. Request a new code." };
  if (!safeEqual(challenge.codeHash, hashOtp(code))) {
    db.update(otpChallenges).set({ attempts: challenge.attempts + 1 }).where(eq(otpChallenges.id, challenge.id)).run();
    return { error: "That code does not match." };
  }
  db.update(otpChallenges).set({ consumedAt: nowIso() }).where(eq(otpChallenges.id, challenge.id)).run();
  let customer = phone
    ? db.select().from(customers).where(eq(customers.phone, phone)).get()
    : db.select().from(customers).all().find((row) => row.email === email);
  if (!customer) {
    const inserted = db
      .insert(customers)
      .values({
        phone: phone || null,
        email: email || "",
        name: "",
        createdAt: nowIso(),
      })
      .run();
    customer = db.select().from(customers).where(eq(customers.id, Number(inserted.lastInsertRowid))).get();
  }
  if (!customer) return { error: "Could not open the account." };
  await loginCustomer(customer.id);
  const id = await cartId();
  if (id) db.update(carts).set({ customerId: customer.id }).where(eq(carts.id, id)).run();
  redirect("/account/orders");
}

export async function logout() {
  await logoutCustomer();
  redirect("/");
}

export async function placeOrder(_prev: { error: string }, formData: FormData): Promise<{ error: string; razorpay?: RazorpayPayload }> {
  await assertSameOrigin();
  if (!rateLimit(`checkout:${await clientIp()}`, 8, 10 * 60 * 1000)) {
    return { error: "Too many checkout attempts. Wait a few minutes." };
  }
  if (!ordersAccepted()) return { error: ORDERS_CLOSED_MESSAGE };
  const checkoutCartId = await cartId();
  const parsed = checkoutSchema.safeParse({
    name: String(formData.get("name") || ""),
    phone: String(formData.get("phone") || ""),
    email: String(formData.get("email") || ""),
    address: String(formData.get("address") || ""),
    area: String(formData.get("area") || ""),
    landmark: String(formData.get("landmark") || ""),
    gstin: String(formData.get("gstin") || ""),
    note: String(formData.get("note") || ""),
    coupon: String(formData.get("coupon") || ""),
    pincode: String(formData.get("pincode") || (await readPin())),
    payment: String(formData.get("payment") || "cod"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message || "Check the form and try again." };
  const prepared = prepareCheckout({
    cartId: checkoutCartId,
    pinRaw: parsed.data.pincode,
    couponCode: parsed.data.coupon || "",
  });
  if (!prepared.ok) return { error: prepared.error };
  const name = parsed.data.name;
  const phone = normalizePhone(parsed.data.phone);
  const email = parsed.data.email || "";
  const address = parsed.data.address;
  const area = parsed.data.area || "";
  const landmark = parsed.data.landmark || "";
  const gstin = normalizeGstin(parsed.data.gstin || "");
  const note = parsed.data.note || "";
  const method = parsed.data.payment;
  if (name.length < 2) return { error: "Add the name for the delivery." };
  if (!phone) return { error: "Add a 10-digit mobile number." };
  if (address.length < 8) return { error: "Add the site or house address." };
  if (!validGstin(gstin)) return { error: "That GSTIN does not look valid." };
  if (method === "razorpay" && !razorpayEnabled()) return { error: "Online payment is not switched on." };
  const customer = await currentCustomer();
  if (method === "khata") {
    if (!customer) return { error: "Khata is available after you log in." };
    if (customer.khataLimitPaise <= 0) return { error: "No khata limit is set on this account." };
    if (customer.khataBalancePaise + prepared.quote.totalPaise > customer.khataLimitPaise) {
      return { error: "This order would cross the khata limit." };
    }
  }
  const db = getDb();
  const number = nextOrderNumber();
  const token = randomId(12);
  let orderId = 0;
  try {
    db.transaction((tx) => {
      takeStock(prepared.store.id, prepared.lines);
      let customerId = customer?.id ?? null;
      const byPhone = tx.select().from(customers).where(eq(customers.phone, phone)).get();
      if (byPhone) {
        customerId = byPhone.id;
        tx.update(customers)
          .set({
            name: name || byPhone.name,
            email: email || byPhone.email,
            gstin: gstin || byPhone.gstin,
          })
          .where(eq(customers.id, byPhone.id))
          .run();
      } else if (!customerId) {
        const inserted = tx
          .insert(customers)
          .values({ phone, email, name, gstin, createdAt: nowIso() })
          .run();
        customerId = Number(inserted.lastInsertRowid);
      }
      const paymentStatus = method === "cod" ? "pending" : method === "khata" ? "credit" : "pending";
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
          couponCode: prepared.coupon?.code ?? null,
          subtotalPaise: prepared.quote.subtotalPaise,
          discountPaise: prepared.quote.discountPaise,
          deliveryPaise: prepared.quote.deliveryPaise,
          taxPaise: prepared.quote.taxPaise,
          totalPaise: prepared.quote.totalPaise,
          note,
          createdAt: nowIso(),
          updatedAt: nowIso(),
        })
        .run();
      orderId = Number(inserted.lastInsertRowid);
      for (const line of prepared.lines) {
        tx.insert(orderItems)
          .values({
            orderId,
            variantId: line.variantId,
            name: line.variantName && line.variantName !== "Standard" ? `${line.name} · ${line.variantName}` : line.name,
            sku: "",
            qty: line.qty,
            unitPaise: line.unitPaise,
            gstRateBps: line.gstRateBps,
            weightGrams: line.weightGrams,
          })
          .run();
      }
      tx.insert(orderEvents)
        .values({ orderId, status: "placed", note: method, actor: name, createdAt: nowIso() })
        .run();
      if (prepared.coupon) {
        const row = tx.select().from(coupons).where(eq(coupons.id, prepared.coupon.id)).get();
        if (row) tx.update(coupons).set({ usedCount: row.usedCount + 1 }).where(eq(coupons.id, row.id)).run();
      }
      if (method === "khata" && customerId) {
        const account = tx.select().from(customers).where(eq(customers.id, customerId)).get();
        if (account) {
          tx.update(customers)
            .set({ khataBalancePaise: account.khataBalancePaise + prepared.quote.totalPaise })
            .where(eq(customers.id, customerId))
            .run();
          tx.insert(khataEntries)
            .values({
              customerId,
              orderId,
              amountPaise: prepared.quote.totalPaise,
              note: `Order ${number}`,
              createdAt: nowIso(),
            })
            .run();
        }
      }
      if (checkoutCartId) tx.delete(cartItems).where(eq(cartItems.cartId, checkoutCartId)).run();
    });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not place the order." };
  }
  try {
    saveOrderPlan(orderId);
  } catch (error) {
    console.error("logistics annotate failed", error instanceof Error ? error.message : "error");
  }
  if (method === "razorpay") {
    const gateway = await createRazorpayOrder(number, prepared.quote.totalPaise);
    if (!gateway) return { error: "Online payment could not be started. The order is saved as unpaid." };
    getDb().update(orders).set({ razorpayOrderId: gateway.orderId }).where(eq(orders.id, orderId)).run();
    return {
      error: "",
      razorpay: {
        key: process.env.RAZORPAY_KEY_ID || "",
        orderId: gateway.orderId,
        amount: prepared.quote.totalPaise,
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
  revalidatePath("/", "layout");
  redirect(`/order/${number}?t=${token}`);
}

function nextOrderNumber(): string {
  const row = one<{ value: string }>(sql`UPDATE settings SET value = CAST(value AS INTEGER) + 1 WHERE key = 'order_seq' RETURNING value`);
  return `CM${row?.value || "10001"}`;
}

async function createRazorpayOrder(receipt: string, amount: number): Promise<{ orderId: string } | null> {
  const key = process.env.RAZORPAY_KEY_ID;
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!key || !secret) return null;
  const response = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString("base64")}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ amount, currency: "INR", receipt }),
  });
  if (!response.ok) return null;
  const body = (await response.json()) as { id?: string };
  return body.id ? { orderId: body.id } : null;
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
  if (payment.order_id !== razorpayOrderId || Number(payment.amount) !== order.totalPaise) {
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
  if (!ordersAccepted()) redirect(`/p/${product.slug}?error=closed`);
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
  const intent = String(formData.get("intent") || "quote") === "order" ? "order" : "quote";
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
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })
    .run();
  const orderId = Number(inserted.lastInsertRowid);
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
  await notifyOrder(orderId);
  redirect(`/order/${number}?t=${token}`);
}
