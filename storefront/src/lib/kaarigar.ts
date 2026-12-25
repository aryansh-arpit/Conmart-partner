import { getSqlite, nowIso } from "./db";
import { commissionPaise } from "./phase23";
import { randomId } from "./passwords";
import { normalizePhone } from "./phone";
import { intSetting } from "./settings";
import { lookupPin, lucknowId } from "./read";
import { sellableForCity } from "./sellable";
import { addCartVariant, clearCartItems } from "./cart-write";
import { absoluteImageUrl, publicBaseUrl } from "./site-url";
import { whatsappHref } from "./whatsapp";
import type { CouponSpec } from "./pricing";

export type KaarigarPartner = {
  id: number;
  name: string;
  phone: string;
  cityId: number | null;
  code: string;
  discountBps: number;
  commissionBps: number;
  active: number;
};

export type KaarigarAttribution = {
  partner: KaarigarPartner;
  source: "quote" | "code" | "coupon" | "cart";
  quoteId: number | null;
  quoteToken: string;
};

export type DiscountPick = {
  discountPaise: number;
  coupon: { id: number; code: string; spec: CouponSpec } | null;
  kaarigarDiscountPaise: number;
  applied: "none" | "coupon" | "kaarigar";
  attribution: KaarigarAttribution | null;
  couponError?: string;
};

export type QuoteItemInput = {
  variantId: number;
  qty: number;
  shadeId?: number | null;
  shadeCode?: string;
  shadeName?: string;
  shadeHex?: string;
};

const PARTNER_SELECT = `SELECT id, name, phone, city_id as cityId, code, discount_bps as discountBps, commission_bps as commissionBps, active FROM kaarigar_partners`;

function tableReady(name: string): boolean {
  const row = getSqlite().prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) as { name: string } | undefined;
  return Boolean(row);
}

function columnReady(table: string, column: string): boolean {
  const cols = getSqlite().pragma(`table_info(${table})`) as { name: string }[];
  return cols.some((col) => col.name === column);
}

export function phonesMatch(a: string, b: string): boolean {
  const left = normalizePhone(a) || a.replace(/\D/g, "");
  const right = normalizePhone(b) || b.replace(/\D/g, "");
  if (!left || !right) return false;
  return left === right || left.slice(-10) === right.slice(-10);
}

export function quoteExpiryDays(): number {
  const days = intSetting("kaarigar_quote_expiry_days", 7);
  return days > 0 && days <= 90 ? days : 7;
}

export function findPartnerByCode(code: string): KaarigarPartner | null {
  const normalized = code.trim().toUpperCase();
  if (!normalized || !tableReady("kaarigar_partners")) return null;
  const row = getSqlite().prepare(`${PARTNER_SELECT} WHERE code = ? COLLATE NOCASE`).get(normalized) as KaarigarPartner | undefined;
  return row || null;
}

export function findActivePartnerByCode(code: string, cityId?: number | null): KaarigarPartner | null {
  const partner = findPartnerByCode(code);
  if (!partner || !partner.active) return null;
  if (partner.cityId && cityId && partner.cityId !== cityId) return null;
  return partner;
}

export function findActivePartnerByPhone(phone: string): KaarigarPartner | null {
  if (!tableReady("kaarigar_partners")) return null;
  const rows = getSqlite().prepare(`${PARTNER_SELECT} WHERE active = 1`).all() as KaarigarPartner[];
  return rows.find((row) => phonesMatch(row.phone, phone)) || null;
}

export function percentFromBps(bps: number): string {
  const value = Math.max(0, bps) / 100;
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, "");
}

export function kaarigarDiscountPaise(subtotalPaise: number, discountBps: number): number {
  return Math.max(0, Math.min(subtotalPaise, Math.round((Math.max(0, subtotalPaise) * Math.max(0, discountBps)) / 10000)));
}

function couponDiscountPaise(subtotalPaise: number, spec: CouponSpec): number {
  let discount = spec.type === "percent" ? Math.round((subtotalPaise * spec.value) / 10000) : spec.value;
  if (spec.maxDiscountPaise != null) discount = Math.min(discount, spec.maxDiscountPaise);
  return Math.max(0, Math.min(discount, subtotalPaise));
}

export function readCartAttribution(cartId: string | null | undefined): { code: string; quoteToken: string } {
  if (!cartId || !columnReady("carts", "kaarigar_code")) return { code: "", quoteToken: "" };
  const row = getSqlite().prepare("SELECT kaarigar_code as code, kaarigar_quote_token as quoteToken FROM carts WHERE id = ?").get(cartId) as
    | { code: string; quoteToken: string }
    | undefined;
  return { code: row?.code || "", quoteToken: row?.quoteToken || "" };
}

export function setCartAttribution(cartId: string, input: { code?: string; quoteToken?: string }): void {
  if (!cartId || !columnReady("carts", "kaarigar_code")) return;
  const sqlite = getSqlite();
  const existing = sqlite.prepare("SELECT id FROM carts WHERE id = ?").get(cartId) as { id: string } | undefined;
  if (!existing) {
    sqlite.prepare("INSERT INTO carts (id, customer_id, updated_at, kaarigar_code, kaarigar_quote_token) VALUES (?, NULL, ?, ?, ?)").run(
      cartId,
      nowIso(),
      (input.code || "").trim().toUpperCase(),
      (input.quoteToken || "").trim(),
    );
    return;
  }
  sqlite
    .prepare("UPDATE carts SET kaarigar_code = ?, kaarigar_quote_token = ?, updated_at = ? WHERE id = ?")
    .run((input.code || "").trim().toUpperCase(), (input.quoteToken || "").trim(), nowIso(), cartId);
}

export function clearCartAttribution(cartId: string): void {
  if (!cartId || !columnReady("carts", "kaarigar_code")) return;
  getSqlite().prepare("UPDATE carts SET kaarigar_code = '', kaarigar_quote_token = '', updated_at = ? WHERE id = ?").run(nowIso(), cartId);
}

type QuoteRow = {
  id: number;
  partnerId: number;
  token: string;
  customerName: string;
  customerPhone: string;
  siteNote: string;
  cityId: number | null;
  status: string;
  expiresAt: string;
  openedAt: string | null;
  orderedAt: string | null;
  orderId: number | null;
  createdAt: string;
  updatedAt: string;
};

const QUOTE_SELECT = `SELECT id, partner_id as partnerId, token, customer_name as customerName, customer_phone as customerPhone,
  site_note as siteNote, city_id as cityId, status, expires_at as expiresAt, opened_at as openedAt, ordered_at as orderedAt,
  order_id as orderId, created_at as createdAt, updated_at as updatedAt FROM kaarigar_quotes`;

export function loadQuoteByToken(token: string): QuoteRow | null {
  const value = token.trim();
  if (!value || !tableReady("kaarigar_quotes")) return null;
  return (getSqlite().prepare(`${QUOTE_SELECT} WHERE token = ?`).get(value) as QuoteRow | undefined) || null;
}

export function quoteIsExpired(quote: { expiresAt: string; status: string }, now = nowIso()): boolean {
  if (quote.status === "ordered") return false;
  return quote.expiresAt < now || quote.status === "expired";
}

export function refreshQuoteStatus(quote: QuoteRow): QuoteRow {
  if (quote.status === "ordered") return quote;
  if (quoteIsExpired(quote) && quote.status !== "expired") {
    getSqlite().prepare("UPDATE kaarigar_quotes SET status = 'expired', updated_at = ? WHERE id = ? AND status != 'ordered'").run(nowIso(), quote.id);
    return { ...quote, status: "expired" };
  }
  return quote;
}

export function resolveAttribution(input: {
  cityId: number;
  cartId?: string | null;
  kaarigarCode?: string;
  quoteToken?: string;
  couponCode?: string;
}): KaarigarAttribution | null {
  const cart = readCartAttribution(input.cartId);
  const quoteToken = (input.quoteToken || cart.quoteToken || "").trim();
  if (quoteToken) {
    const quote = loadQuoteByToken(quoteToken);
    if (quote) {
      const fresh = refreshQuoteStatus(quote);
      if (!quoteIsExpired(fresh)) {
        const partner = getSqlite().prepare(`${PARTNER_SELECT} WHERE id = ?`).get(fresh.partnerId) as KaarigarPartner | undefined;
        if (partner?.active && (!partner.cityId || partner.cityId === input.cityId) && (!fresh.cityId || fresh.cityId === input.cityId)) {
          return { partner, source: "quote", quoteId: fresh.id, quoteToken: fresh.token };
        }
      }
    }
  }
  const code = (input.kaarigarCode || cart.code || "").trim();
  if (code) {
    const partner = findActivePartnerByCode(code, input.cityId);
    if (partner) return { partner, source: input.kaarigarCode ? "code" : "cart", quoteId: null, quoteToken: "" };
  }
  const coupon = (input.couponCode || "").trim();
  if (coupon) {
    const partner = findActivePartnerByCode(coupon, input.cityId);
    if (partner) return { partner, source: "coupon", quoteId: null, quoteToken: "" };
  }
  return null;
}

export function pickCheckoutDiscount(input: {
  subtotalPaise: number;
  attribution: KaarigarAttribution | null;
  coupon: { id: number; code: string; spec: CouponSpec } | null;
  couponError?: string;
}): DiscountPick {
  const kaarigarOff = input.attribution ? kaarigarDiscountPaise(input.subtotalPaise, input.attribution.partner.discountBps) : 0;
  const couponIsKaarigar = Boolean(input.coupon && input.attribution && input.coupon.code.toUpperCase() === input.attribution.partner.code.toUpperCase());
  const otherCoupon = input.coupon && !couponIsKaarigar ? input.coupon : null;
  if (otherCoupon && input.subtotalPaise < otherCoupon.spec.minOrderPaise) {
    if (kaarigarOff > 0) {
      return { discountPaise: kaarigarOff, coupon: null, kaarigarDiscountPaise: kaarigarOff, applied: "kaarigar", attribution: input.attribution };
    }
    return { discountPaise: 0, coupon: null, kaarigarDiscountPaise: 0, applied: "none", attribution: input.attribution, couponError: "This coupon needs a higher order value." };
  }
  const couponOff = otherCoupon ? couponDiscountPaise(input.subtotalPaise, otherCoupon.spec) : 0;
  if (otherCoupon && couponOff > kaarigarOff) {
    return { discountPaise: couponOff, coupon: otherCoupon, kaarigarDiscountPaise: 0, applied: "coupon", attribution: input.attribution };
  }
  if (kaarigarOff > 0 && input.attribution) {
    const kaarigarCoupon = couponIsKaarigar ? input.coupon : null;
    return { discountPaise: kaarigarOff, coupon: kaarigarCoupon, kaarigarDiscountPaise: kaarigarOff, applied: "kaarigar", attribution: input.attribution };
  }
  if (otherCoupon) {
    return { discountPaise: couponOff, coupon: otherCoupon, kaarigarDiscountPaise: 0, applied: "coupon", attribution: input.attribution };
  }
  if (input.coupon && couponIsKaarigar) {
    const off = couponDiscountPaise(input.subtotalPaise, input.coupon.spec);
    return { discountPaise: off, coupon: input.coupon, kaarigarDiscountPaise: off, applied: "kaarigar", attribution: input.attribution };
  }
  if (input.coupon) {
    const off = couponDiscountPaise(input.subtotalPaise, input.coupon.spec);
    return { discountPaise: off, coupon: input.coupon, kaarigarDiscountPaise: 0, applied: "coupon", attribution: input.attribution };
  }
  return { discountPaise: 0, coupon: null, kaarigarDiscountPaise: 0, applied: "none", attribution: input.attribution, couponError: input.couponError };
}

export function stampOrderAttribution(
  orderId: number,
  pick: DiscountPick,
  extra?: { phone?: string; customerId?: number | null },
): void {
  if (!columnReady("orders", "kaarigar_code")) return;
  const attribution = pick.attribution;
  const sqlite = getSqlite();
  if (!attribution) {
    sqlite
      .prepare("UPDATE orders SET kaarigar_partner_id = NULL, kaarigar_code = '', kaarigar_quote_id = NULL, kaarigar_discount_paise = 0, kaarigar_attribution = '' WHERE id = ?")
      .run(orderId);
    return;
  }
  sqlite
    .prepare(
      `UPDATE orders SET kaarigar_partner_id = ?, kaarigar_code = ?, kaarigar_quote_id = ?, kaarigar_discount_paise = ?, kaarigar_attribution = ? WHERE id = ?`,
    )
    .run(attribution.partner.id, attribution.partner.code, attribution.quoteId, pick.kaarigarDiscountPaise, attribution.source, orderId);
  if (attribution.quoteId) {
    sqlite
      .prepare("UPDATE kaarigar_quotes SET status = 'ordered', ordered_at = ?, order_id = ?, updated_at = ? WHERE id = ?")
      .run(nowIso(), orderId, nowIso(), attribution.quoteId);
  }
  creditPendingCommission(orderId, extra);
}

function orderCommissionContext(orderId: number) {
  const sqlite = getSqlite();
  const cols = sqlite.pragma("table_info(orders)") as { name: string }[];
  const hasAttr = cols.some((col) => col.name === "kaarigar_partner_id");
  const order = sqlite
    .prepare(
      `SELECT id, status, coupon_code as coupon, subtotal_paise as subtotal, discount_paise as discount, guest_phone as phone,
              customer_id as customerId, COALESCE(is_test, 0) as isTest, COALESCE(refund_paise, 0) as refundPaise, total_paise as total
              ${hasAttr ? ", kaarigar_partner_id as partnerId, kaarigar_code as kaarigarCode" : ", NULL as partnerId, '' as kaarigarCode"}
       FROM orders WHERE id = ?`,
    )
    .get(orderId) as
    | {
        id: number;
        status: string;
        coupon: string | null;
        subtotal: number;
        discount: number;
        phone: string;
        customerId: number | null;
        isTest: number;
        refundPaise: number;
        total: number;
        partnerId: number | null;
        kaarigarCode: string;
      }
    | undefined;
  if (!order) return null;
  let partner: KaarigarPartner | null = null;
  if (order.partnerId) partner = (sqlite.prepare(`${PARTNER_SELECT} WHERE id = ?`).get(order.partnerId) as KaarigarPartner | undefined) || null;
  if (!partner && order.kaarigarCode) partner = findPartnerByCode(order.kaarigarCode);
  if (!partner && order.coupon) partner = findPartnerByCode(order.coupon);
  return { order, partner };
}

function isSelfOrder(partner: KaarigarPartner, phone: string, customerId?: number | null): boolean {
  if (phonesMatch(partner.phone, phone)) return true;
  if (customerId) {
    const customer = getSqlite().prepare("SELECT phone FROM customers WHERE id = ?").get(customerId) as { phone: string | null } | undefined;
    if (customer?.phone && phonesMatch(partner.phone, customer.phone)) return true;
  }
  return false;
}

function eligibleGoodsPaise(order: { subtotal: number; discount: number; refundPaise: number; total: number }): number {
  const goods = Math.max(0, order.subtotal - order.discount);
  if (order.refundPaise > 0 && order.total > 0) {
    const remaining = Math.max(0, order.total - order.refundPaise);
    return Math.round((goods * remaining) / order.total);
  }
  return goods;
}

export function creditPendingCommission(orderId: number, extra?: { phone?: string; customerId?: number | null }): void {
  try {
    if (!tableReady("kaarigar_ledger") || !columnReady("kaarigar_ledger", "status")) return;
    const ctx = orderCommissionContext(orderId);
    if (!ctx?.partner || !ctx.partner.active) return;
    if (ctx.order.isTest) return;
    if (ctx.order.status === "cancelled") return;
    const phone = extra?.phone || ctx.order.phone;
    if (isSelfOrder(ctx.partner, phone, extra?.customerId ?? ctx.order.customerId)) return;
    const amount = commissionPaise(eligibleGoodsPaise(ctx.order), ctx.partner.commissionBps);
    if (amount <= 0) return;
    getSqlite()
      .prepare(
        `INSERT OR IGNORE INTO kaarigar_ledger (partner_id, order_id, kind, amount_paise, note, actor, created_at, status)
         VALUES (?, ?, 'commission', ?, 'Pending on order', 'checkout', ?, 'pending')`,
      )
      .run(ctx.partner.id, orderId, amount, nowIso());
  } catch (error) {
    console.error("kaarigar pending commission", error instanceof Error ? error.message : "error");
  }
}

export function approveCommissionOnDelivery(orderId: number): void {
  try {
    if (!tableReady("kaarigar_ledger")) return;
    const ctx = orderCommissionContext(orderId);
    if (!ctx?.partner) return;
    if (ctx.order.status !== "delivered") return;
    if (ctx.order.isTest || isSelfOrder(ctx.partner, ctx.order.phone, ctx.order.customerId) || !ctx.partner.active) {
      reverseCommission(orderId, "Not eligible");
      return;
    }
    const amount = commissionPaise(eligibleGoodsPaise(ctx.order), ctx.partner.commissionBps);
    const sqlite = getSqlite();
    const existing = sqlite
      .prepare("SELECT id, status FROM kaarigar_ledger WHERE partner_id = ? AND order_id = ? AND kind = 'commission'")
      .get(ctx.partner.id, orderId) as { id: number; status: string } | undefined;
    if (amount <= 0) {
      reverseCommission(orderId, "Return adjustment");
      return;
    }
    if (existing) {
      sqlite.prepare("UPDATE kaarigar_ledger SET amount_paise = ?, status = 'approved', note = 'Delivered order' WHERE id = ?").run(amount, existing.id);
      return;
    }
    sqlite
      .prepare(
        `INSERT OR IGNORE INTO kaarigar_ledger (partner_id, order_id, kind, amount_paise, note, actor, created_at, status)
         VALUES (?, ?, 'commission', ?, 'Delivered order', 'delivery', ?, 'approved')`,
      )
      .run(ctx.partner.id, orderId, amount, nowIso());
  } catch (error) {
    console.error("kaarigar approve commission", error instanceof Error ? error.message : "error");
  }
}

export function reverseCommission(orderId: number, note = "Cancelled or returned"): void {
  try {
    if (!tableReady("kaarigar_ledger") || !columnReady("kaarigar_ledger", "status")) return;
    getSqlite()
      .prepare("UPDATE kaarigar_ledger SET status = 'reversed', amount_paise = 0, note = ? WHERE order_id = ? AND kind = 'commission' AND status != 'reversed'")
      .run(note.slice(0, 240), orderId);
  } catch (error) {
    console.error("kaarigar reverse commission", error instanceof Error ? error.message : "error");
  }
}

export function adjustCommissionAfterRefund(orderId: number): void {
  const ctx = orderCommissionContext(orderId);
  if (!ctx) return;
  if (ctx.order.status === "cancelled") {
    reverseCommission(orderId, "Cancelled");
    return;
  }
  if (ctx.order.refundPaise > 0 && ctx.order.total > 0 && ctx.order.refundPaise >= ctx.order.total) {
    reverseCommission(orderId, "Refunded");
    return;
  }
  if (ctx.order.status === "delivered") approveCommissionOnDelivery(orderId);
  else if (ctx.partner) {
    const amount = commissionPaise(eligibleGoodsPaise(ctx.order), ctx.partner.commissionBps);
    getSqlite()
      .prepare("UPDATE kaarigar_ledger SET amount_paise = ? WHERE order_id = ? AND kind = 'commission' AND status = 'pending'")
      .run(Math.max(0, amount), orderId);
  }
}

export function ledgerForPartner(partnerId: number) {
  const sqlite = getSqlite();
  const hasStatus = columnReady("kaarigar_ledger", "status");
  const rows = sqlite
    .prepare(
      `SELECT id, order_id as orderId, kind, amount_paise as amountPaise, note, actor, created_at as createdAt,
              ${hasStatus ? "status" : "'approved' as status"}
       FROM kaarigar_ledger WHERE partner_id = ? ORDER BY id DESC LIMIT 100`,
    )
    .all(partnerId) as { id: number; orderId: number | null; kind: string; amountPaise: number; note: string; actor: string; createdAt: string; status: string }[];
  const pendingPaise = rows.filter((row) => row.kind === "commission" && row.status === "pending").reduce((sum, row) => sum + row.amountPaise, 0);
  const approvedPaise = rows.filter((row) => row.kind === "commission" && (row.status === "approved" || !row.status)).reduce((sum, row) => sum + row.amountPaise, 0);
  const paidPaise = rows.filter((row) => row.kind === "payout").reduce((sum, row) => sum + row.amountPaise, 0);
  return {
    entries: rows.map((row) => ({
      ...row,
      status: row.kind === "payout" ? "paid" : row.status || "approved",
    })),
    totals: {
      pendingPaise,
      approvedPaise,
      paidPaise,
      payablePaise: Math.max(0, approvedPaise - paidPaise),
    },
  };
}

function cityIdForQuote(cityId?: number | null, pincode?: string): number {
  if (cityId && cityId > 0) return cityId;
  if (pincode) {
    const pin = lookupPin(pincode);
    if (pin.status === "ok") return pin.cityId;
  }
  return lucknowId();
}

function liveVariant(variantId: number, cityId: number) {
  return getSqlite()
    .prepare(
      `SELECT v.id as variantId, p.id as productId, p.name, p.slug, p.listing, p.shade_required as shadeRequired, p.shade_picker as shadePicker,
              v.name as variantName, COALESCE(cp.price_paise, v.price_paise) as unitPaise, v.compare_paise as mrpPaise,
              (SELECT COALESCE(NULLIF(pi.thumb_url, ''), pi.url) FROM product_images pi WHERE pi.product_id = p.id AND TRIM(COALESCE(pi.url, '')) != '' ORDER BY pi.is_cover DESC LIMIT 1) as image
       FROM variants v JOIN products p ON p.id = v.product_id
       LEFT JOIN city_prices cp ON cp.variant_id = v.id AND cp.city_id = ?
       WHERE v.id = ? AND v.enabled = 1 AND p.enabled = 1 AND p.deleted_at IS NULL`,
    )
    .get(cityId, variantId) as
    | {
        variantId: number;
        productId: number;
        name: string;
        slug: string;
        listing: string;
        shadeRequired: number;
        shadePicker: string;
        variantName: string;
        unitPaise: number;
        mrpPaise: number | null;
        image: string | null;
      }
    | undefined;
}

export function priceQuoteItems(items: QuoteItemInput[], cityId: number, discountBps: number) {
  const lines = [];
  for (const item of items) {
    const qty = Math.min(999, Math.max(1, Math.floor(item.qty || 1)));
    const variant = liveVariant(item.variantId, cityId);
    if (!variant) continue;
    const stock = sellableForCity(cityId, variant.variantId);
    const linePaise = variant.unitPaise * qty;
    const discountPaise = kaarigarDiscountPaise(linePaise, discountBps);
    lines.push({
      variantId: variant.variantId,
      productId: variant.productId,
      name: variant.variantName && variant.variantName !== "Standard" ? `${variant.name} · ${variant.variantName}` : variant.name,
      slug: variant.slug,
      listing: variant.listing,
      qty,
      unitPaise: variant.unitPaise,
      mrpPaise: variant.mrpPaise,
      linePaise,
      discountPaise,
      netPaise: linePaise - discountPaise,
      stock,
      inStock: stock >= qty && variant.listing !== "custom",
      shadeId: item.shadeId ?? null,
      shadeCode: item.shadeCode || "",
      shadeName: item.shadeName || "",
      shadeHex: item.shadeHex || "",
      shadeRequired: Boolean(variant.shadeRequired),
      imageUrl: absoluteImageUrl(variant.image),
    });
  }
  const subtotalPaise = lines.reduce((sum, line) => sum + line.linePaise, 0);
  const discountPaise = kaarigarDiscountPaise(subtotalPaise, discountBps);
  return { lines, subtotalPaise, discountPaise, totalPaise: subtotalPaise - discountPaise };
}

export function createQuote(input: {
  partner: KaarigarPartner;
  items: QuoteItemInput[];
  customerName?: string;
  customerPhone?: string;
  siteNote?: string;
  cityId?: number | null;
  pincode?: string;
}): { ok: true; quote: ReturnType<typeof quotePayload> } | { ok: false; error: string } {
  if (!input.items.length) return { ok: false, error: "Add at least one item." };
  if (input.items.length > 30) return { ok: false, error: "A quote can have up to 30 items." };
  const cityId = cityIdForQuote(input.cityId ?? input.partner.cityId, input.pincode);
  if (input.partner.cityId && input.partner.cityId !== cityId) return { ok: false, error: "This partner code is for another city." };
  const priced = priceQuoteItems(input.items, cityId, input.partner.discountBps);
  if (!priced.lines.length) return { ok: false, error: "None of those products are available." };
  for (const line of priced.lines) {
    if (line.listing === "custom") return { ok: false, error: `${line.name} is made to order. Use the product calculator instead.` };
    if (line.shadeRequired && !line.shadeCode) return { ok: false, error: `${line.name}: select a shade first.` };
  }
  const now = nowIso();
  const expires = new Date(Date.now() + quoteExpiryDays() * 24 * 60 * 60 * 1000).toISOString();
  const token = randomId(16);
  const sqlite = getSqlite();
  const inserted = sqlite
    .prepare(
      `INSERT INTO kaarigar_quotes (partner_id, token, customer_name, customer_phone, site_note, city_id, status, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'sent', ?, ?, ?)`,
    )
    .run(
      input.partner.id,
      token,
      (input.customerName || "").trim().slice(0, 80),
      (input.customerPhone || "").trim().slice(0, 20),
      (input.siteNote || "").trim().slice(0, 240),
      cityId,
      expires,
      now,
      now,
    );
  const quoteId = Number(inserted.lastInsertRowid);
  const insertItem = sqlite.prepare(
    `INSERT INTO kaarigar_quote_items (quote_id, variant_id, product_id, qty, shade_id, shade_code, shade_name, shade_hex, name, unit_paise, mrp_paise)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const line of priced.lines) {
    insertItem.run(quoteId, line.variantId, line.productId, line.qty, line.shadeId, line.shadeCode, line.shadeName, line.shadeHex, line.name, line.unitPaise, line.mrpPaise);
  }
  const quote = loadQuoteByToken(token);
  if (!quote) return { ok: false, error: "Could not save the quote." };
  return { ok: true, quote: quotePayload(quote, { markOpened: false }) };
}

export function updateQuote(
  partnerId: number,
  quoteId: number,
  input: { items?: QuoteItemInput[]; customerName?: string; customerPhone?: string; siteNote?: string },
): { ok: true; quote: ReturnType<typeof quotePayload> } | { ok: false; error: string } {
  const quote = getSqlite().prepare(`${QUOTE_SELECT} WHERE id = ? AND partner_id = ?`).get(quoteId, partnerId) as QuoteRow | undefined;
  if (!quote) return { ok: false, error: "Quote not found." };
  const fresh = refreshQuoteStatus(quote);
  if (fresh.status === "ordered") return { ok: false, error: "This quote already became an order." };
  if (quoteIsExpired(fresh)) return { ok: false, error: "This quote has expired." };
  const cityId = fresh.cityId || lucknowId();
  const partner = getSqlite().prepare(`${PARTNER_SELECT} WHERE id = ?`).get(partnerId) as KaarigarPartner;
  if (input.items) {
    if (!input.items.length) return { ok: false, error: "Add at least one item." };
    const priced = priceQuoteItems(input.items, cityId, partner.discountBps);
    if (!priced.lines.length) return { ok: false, error: "None of those products are available." };
    const sqlite = getSqlite();
    sqlite.prepare("DELETE FROM kaarigar_quote_items WHERE quote_id = ?").run(quoteId);
    const insertItem = sqlite.prepare(
      `INSERT INTO kaarigar_quote_items (quote_id, variant_id, product_id, qty, shade_id, shade_code, shade_name, shade_hex, name, unit_paise, mrp_paise)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const line of priced.lines) {
      insertItem.run(quoteId, line.variantId, line.productId, line.qty, line.shadeId, line.shadeCode, line.shadeName, line.shadeHex, line.name, line.unitPaise, line.mrpPaise);
    }
  }
  getSqlite()
    .prepare("UPDATE kaarigar_quotes SET customer_name = ?, customer_phone = ?, site_note = ?, updated_at = ? WHERE id = ?")
    .run(
      input.customerName != null ? input.customerName.trim().slice(0, 80) : fresh.customerName,
      input.customerPhone != null ? input.customerPhone.trim().slice(0, 20) : fresh.customerPhone,
      input.siteNote != null ? input.siteNote.trim().slice(0, 240) : fresh.siteNote,
      nowIso(),
      quoteId,
    );
  const updated = getSqlite().prepare(`${QUOTE_SELECT} WHERE id = ?`).get(quoteId) as QuoteRow;
  return { ok: true, quote: quotePayload(updated, { markOpened: false }) };
}

export function listQuotes(partnerId: number) {
  if (!tableReady("kaarigar_quotes")) return [];
  const rows = getSqlite().prepare(`${QUOTE_SELECT} WHERE partner_id = ? ORDER BY id DESC LIMIT 50`).all(partnerId) as QuoteRow[];
  return rows.map((row) => quotePayload(refreshQuoteStatus(row), { markOpened: false, includeItems: false }));
}

export function quoteItems(quoteId: number) {
  return getSqlite()
    .prepare(
      `SELECT variant_id as variantId, product_id as productId, qty, shade_id as shadeId, shade_code as shadeCode, shade_name as shadeName, shade_hex as shadeHex, name, unit_paise as unitPaise, mrp_paise as mrpPaise
       FROM kaarigar_quote_items WHERE quote_id = ? ORDER BY id`,
    )
    .all(quoteId) as QuoteItemInput[] & { productId: number; name: string; unitPaise: number; mrpPaise: number | null }[];
}

export function quotePayload(quote: QuoteRow, options?: { markOpened?: boolean; includeItems?: boolean; publicView?: boolean }) {
  const partner = getSqlite().prepare(`${PARTNER_SELECT} WHERE id = ?`).get(quote.partnerId) as KaarigarPartner;
  const cityId = quote.cityId || partner.cityId || lucknowId();
  const stored = quoteItems(quote.id);
  const priced = priceQuoteItems(stored, cityId, partner.discountBps);
  const status = refreshQuoteStatus(quote).status;
  if (options?.markOpened && status !== "ordered" && status !== "expired" && quote.status === "sent") {
    getSqlite().prepare("UPDATE kaarigar_quotes SET status = 'opened', opened_at = ?, updated_at = ? WHERE id = ? AND status = 'sent'").run(nowIso(), nowIso(), quote.id);
  }
  const shareUrl = `${publicBaseUrl()}/q/${quote.token}`;
  const discountLabel = percentFromBps(partner.discountBps);
  const shareText = `Main aapko Conmart link bhej raha hoon. Isse loge to ${discountLabel}% sasta milega. ${shareUrl}`;
  const payload = {
    id: quote.id,
    token: quote.token,
    status: options?.markOpened && status === "sent" ? "opened" : status,
    customerName: quote.customerName,
    customerPhone: options?.publicView ? "" : quote.customerPhone,
    siteNote: quote.siteNote,
    cityId,
    expiresAt: quote.expiresAt,
    createdAt: quote.createdAt,
    shareUrl,
    sharePath: `/q/${quote.token}`,
    whatsappUrl: whatsappHref(quote.customerPhone, shareText) || `https://wa.me/?text=${encodeURIComponent(shareText)}`,
    kaarigar: { name: partner.name, code: partner.code, discountBps: partner.discountBps, discountPercent: Number(discountLabel) },
    discountBps: partner.discountBps,
    items: options?.includeItems === false ? undefined : priced.lines,
    subtotalPaise: priced.subtotalPaise,
    discountPaise: priced.discountPaise,
    kaarigarDiscountPaise: priced.discountPaise,
    deliveryNote: "Delivery fee is always charged and is calculated at checkout.",
    totalPaise: priced.totalPaise,
    expired: status === "expired",
  };
  return payload;
}

export function publicQuote(token: string) {
  const quote = loadQuoteByToken(token);
  if (!quote) return null;
  const fresh = refreshQuoteStatus(quote);
  return quotePayload(fresh, { markOpened: true, publicView: true });
}

export function addQuoteToCart(input: { token: string; cartId: string; cityId: number; customerId?: number | null }) {
  const quote = loadQuoteByToken(input.token);
  if (!quote) return { ok: false as const, error: "That quote was not found.", status: 404 };
  const fresh = refreshQuoteStatus(quote);
  if (quoteIsExpired(fresh)) return { ok: false as const, error: "This quote has expired.", status: 410 };
  const partner = getSqlite().prepare(`${PARTNER_SELECT} WHERE id = ?`).get(fresh.partnerId) as KaarigarPartner | undefined;
  if (!partner?.active) return { ok: false as const, error: "This Kaarigar link is no longer active.", status: 410 };
  if (partner.cityId && partner.cityId !== input.cityId) return { ok: false as const, error: "This Kaarigar link is for another city.", status: 409 };
  clearCartItems(input.cartId);
  const skipped: { variantId: number; reason: string }[] = [];
  for (const item of quoteItems(fresh.id)) {
    const added = addCartVariant({
      cartId: input.cartId,
      variantId: item.variantId,
      qty: item.qty,
      cityId: input.cityId,
      customerId: input.customerId,
      shadeId: item.shadeId,
      shadeCode: item.shadeCode,
      shadeName: item.shadeName,
      shadeHex: item.shadeHex,
    });
    if (!added.ok) skipped.push({ variantId: item.variantId, reason: added.error });
  }
  setCartAttribution(input.cartId, { code: partner.code, quoteToken: fresh.token });
  return { ok: true as const, cartId: input.cartId, kaarigarCode: partner.code, quoteToken: fresh.token, skipped };
}

export function applyReferralCode(input: { code: string; cartId: string; cityId: number }) {
  const partner = findActivePartnerByCode(input.code, input.cityId);
  if (!partner) return { ok: false as const, error: "That Kaarigar code is not active.", status: 404 };
  setCartAttribution(input.cartId, { code: partner.code, quoteToken: "" });
  return { ok: true as const, kaarigar: { name: partner.name, code: partner.code }, discountBps: partner.discountBps };
}

export function orderKaarigarFields(orderId: number): { kaarigarDiscountPaise: number; kaarigar: { name: string; code: string } | null } {
  if (!columnReady("orders", "kaarigar_code")) return { kaarigarDiscountPaise: 0, kaarigar: null };
  const row = getSqlite()
    .prepare("SELECT kaarigar_code as code, kaarigar_discount_paise as discount, kaarigar_partner_id as partnerId FROM orders WHERE id = ?")
    .get(orderId) as { code: string; discount: number; partnerId: number | null } | undefined;
  if (!row?.code) return { kaarigarDiscountPaise: 0, kaarigar: null };
  const partner = row.partnerId
    ? (getSqlite().prepare("SELECT name, code FROM kaarigar_partners WHERE id = ?").get(row.partnerId) as { name: string; code: string } | undefined)
    : findPartnerByCode(row.code);
  return {
    kaarigarDiscountPaise: row.discount || 0,
    kaarigar: partner ? { name: partner.name, code: partner.code } : { name: "", code: row.code },
  };
}

export function liveProgramPercents(): { discountBps: number; commissionBps: number; discountPercent: string; commissionPercent: string } {
  const row = tableReady("kaarigar_partners")
    ? (getSqlite().prepare("SELECT discount_bps as discountBps, commission_bps as commissionBps FROM kaarigar_partners WHERE active = 1 ORDER BY id LIMIT 1").get() as
        | { discountBps: number; commissionBps: number }
        | undefined)
    : undefined;
  const discountBps = row?.discountBps || 150;
  const commissionBps = row?.commissionBps || 100;
  return { discountBps, commissionBps, discountPercent: percentFromBps(discountBps), commissionPercent: percentFromBps(commissionBps) };
}
