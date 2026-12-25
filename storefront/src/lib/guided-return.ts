import fs from "node:fs";
import path from "node:path";
import { getSqlite, nowIso } from "./db";
import { randomId } from "./passwords";
import { recordRefundSync } from "./refunds";
import { createSupportCase } from "./support-cases";
import { deliveredStamp, returnWindowHours, withinReturnWindow } from "./return-policy";
import { resolveOrderItemImage } from "./order-display";
import { formatChatWhen } from "./money";
import { startWarehouseReturn } from "./ops/returns";
import { extraTripFeePaise } from "./order-cancel-flow";
import { refundMethodCopy } from "./chat-refunds";
import { postWalletEntry } from "./wallet";
import type { LangMessages } from "./api-errors";

export type GuidedReason = "damaged" | "defective" | "change_of_mind" | "other";

export function mapGuidedReason(raw: string): GuidedReason {
  const text = raw.toLowerCase();
  if (/defect|kaam nahi|quality/.test(text)) return "defective";
  if (/damage|toota|kharab|torn/.test(text)) return "damaged";
  if (/pasand|change|kuch aur|not needed|extra/.test(text)) return "change_of_mind";
  return "other";
}

function reasonKind(reason: GuidedReason): "damage" | "change_of_mind" {
  return reason === "change_of_mind" ? "change_of_mind" : "damage";
}

export function listDeliveredReturnItems(customerId: number) {
  const rows = getSqlite()
    .prepare(
      `SELECT oi.id as itemId, oi.order_id as orderId, o.number as orderNumber, oi.name, oi.qty, oi.unit_paise as unitPaise, oi.variant_id as variantId,
              COALESCE(o.delivered_at, o.updated_at) as deliveredAt
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.customer_id = ? AND (o.status = 'delivered' OR o.delivery_status = 'DELIVERED')
       ORDER BY o.id DESC, oi.id LIMIT 40`,
    )
    .all(customerId) as {
    itemId: number;
    orderId: number;
    orderNumber: string;
    name: string;
    qty: number;
    unitPaise: number;
    variantId: number | null;
    deliveredAt: string;
    imageUrl: string | null;
  }[];
  return rows.map((row) => ({
    ...row,
    imageUrl: resolveOrderItemImage(row.variantId, row.name),
    deliveredAtLabel: formatChatWhen(row.deliveredAt, "hinglish"),
  }));
}

export function logReturnAttempt(input: { orderId: number; itemId?: number | null; customerId?: number | null; reason: string; reasonText?: string; note: string }) {
  const deliveredAt = deliveredStamp(input.orderId);
  getSqlite()
    .prepare(
      `INSERT INTO return_attempts (order_id, order_item_id, customer_id, reason_code, reason_text, delivered_at, window_hours, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(input.orderId, input.itemId || null, input.customerId || null, input.reason, input.reasonText || "", deliveredAt, input.reason === "return" ? returnWindowHours("any") : returnWindowHours(reasonKind(mapGuidedReason(input.reason))), input.note.slice(0, 300), nowIso());
}

export function openGuidedReturn(input: {
  orderId: number;
  customerId: number;
  itemId: number;
  qty: number;
  reason: GuidedReason;
  reasonText?: string;
  photoUrl?: string;
}):
  | { ok: true; caseId: number; returnCaseId: number; kind: string; withinWindow: boolean; riderFeePaise: number; guidance: LangMessages }
  | { ok: false; code: string; messages: LangMessages; status: number; logged: boolean } {
  const order = getSqlite()
    .prepare(`SELECT id, number, customer_id as customerId, status, delivery_status as deliveryStatus, city_id as cityId, pincode, delivery_paise as deliveryPaise, payment_method as paymentMethod FROM orders WHERE id = ?`)
    .get(input.orderId) as
    | { id: number; number: string; customerId: number | null; status: string; deliveryStatus: string; cityId: number; pincode: string; deliveryPaise: number; paymentMethod: string }
    | undefined;
  if (!order || order.customerId !== input.customerId) {
    return { ok: false, code: "not_found", messages: { en: "Order not found.", hi: "ऑर्डर नहीं मिला।", hinglish: "Order nahi mila." }, status: 404, logged: false };
  }
  if (order.status !== "delivered" && order.deliveryStatus !== "DELIVERED") {
    return { ok: false, code: "NOT_DELIVERED", messages: { en: "This order is not delivered yet.", hi: "यह ऑर्डर अभी डिलीवर नहीं हुआ।", hinglish: "Yeh order abhi deliver nahi hua." }, status: 409, logged: false };
  }
  const kind = reasonKind(input.reason);
  const hours = returnWindowHours(kind);
  const deliveredAt = deliveredStamp(order.id);
  const within = withinReturnWindow(order.id, new Date(), kind);
  if (!within) {
    logReturnAttempt({ orderId: order.id, itemId: input.itemId, customerId: input.customerId, reason: input.reason, reasonText: input.reasonText, note: "outside window" });
    return {
      ok: false,
      code: "RETURN_WINDOW_CLOSED",
      messages: {
        en: `This request is outside the ${hours}-hour window after delivery, so it is not eligible. Open Need help if you want the team to check.`,
        hi: `यह अनुरोध डिलीवरी के ${hours} घंटे की विंडो के बाहर है, इसलिए पात्र नहीं है। टीम से जाँच के लिए Need help खोलें।`,
        hinglish: `Yeh request delivery ke ${hours} ghante ki window ke bahar hai, isliye eligible nahi. Team se check ke liye Need help kholo.`,
      },
      status: 409,
      logged: true,
    };
  }
  const item = getSqlite().prepare(`SELECT id, name, qty, unit_paise as unitPaise, variant_id as variantId FROM order_items WHERE id = ? AND order_id = ?`).get(input.itemId, order.id) as
    | { id: number; name: string; qty: number; unitPaise: number; variantId: number | null }
    | undefined;
  if (!item) return { ok: false, code: "VALIDATION", messages: { en: "Pick an item from this order.", hi: "इस ऑर्डर का आइटम चुनें।", hinglish: "Is order ka item choose karo." }, status: 400, logged: false };
  const qty = Math.max(1, Math.min(item.qty, Math.floor(input.qty) || 1));
  const fee = kind === "change_of_mind" ? extraTripFeePaise({ cityId: order.cityId, pincode: order.pincode, deliveryPaise: order.deliveryPaise }, "exchange") : 0;
  const created = createSupportCase({
    orderId: order.id,
    customerId: input.customerId,
    subject: kind === "change_of_mind" ? "exchange" : "return",
    message: `${kind === "change_of_mind" ? "Exchange" : "Return"} for ${order.number}. Item: ${item.name} x ${qty}. Reason: ${input.reason}${input.reasonText ? ` (${input.reasonText})` : ""}. Photo: ${input.photoUrl || "none"}.`,
  });
  if (!created.ok) return { ok: false, code: created.code, messages: created.messages, status: created.status, logged: false };
  try {
    startWarehouseReturn(order.id, "exchange");
  } catch {
    /* warehouse link may be missing in tests */
  }
  const inserted = getSqlite()
    .prepare(
      `INSERT INTO return_cases (order_id, order_item_id, customer_id, support_case_id, kind, reason_code, reason_text, qty, photo_url, delivered_at, window_hours, within_window, status, qc_status, rider_fee_paise, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'open', 'pending', ?, ?)`,
    )
    .run(order.id, item.id, input.customerId, created.case.id, kind === "change_of_mind" ? "exchange" : "refund", input.reason, input.reasonText || "", qty, input.photoUrl || "", deliveredAt, hours, fee, nowIso());
  const method = refundMethodCopy("hinglish");
  const guidance: LangMessages =
    kind === "change_of_mind"
      ? {
          en: `Exchange is open for ${order.number}. Keep the original packing intact; pickup is QC-checked. Rider fee ₹${Math.round(fee / 100)}. Pick a replacement from the category. The rider delivers the new item and collects the old one on the same trip.`,
          hi: `${order.number} का एक्सचेंज खुला है। ओरिजिनल पैकिंग सही रखें; पिकअप QC होगा। राइडर शुल्क ₹${Math.round(fee / 100)}। कैटेगरी से नया आइटम चुनें। राइडर नया सामान देगा और पुराना उसी ट्रिप पर लेगा।`,
          hinglish: `${order.number} ka exchange khula hai. Original packing intact rakho; pickup QC hoga. Rider fee ₹${Math.round(fee / 100)}. Category se naya item choose karo. Rider naya item dega aur purana usi trip par lega.`,
        }
      : {
          en: `Return case for ${order.number} is open. A rider will pick up the item, warehouse QC follows, then the refund. ${method}`,
          hi: `${order.number} का रिटर्न केस खुला है। राइडर आइटम पिकअप करेगा, वेयरहाउस QC होगा, फिर रिफंड। ${method}`,
          hinglish: `${order.number} ka return case khula hai. Rider item pickup karega, warehouse QC hoga, phir refund. ${method}`,
        };
  return { ok: true, caseId: created.case.id, returnCaseId: Number(inserted.lastInsertRowid), kind: kind === "change_of_mind" ? "exchange" : "refund", withinWindow: true, riderFeePaise: fee, guidance };
}

export function createExchangeOrder(input: {
  returnCaseId: number;
  customerId: number;
  replacementVariantId: number;
  qty: number;
}): { ok: true; orderId: number; number: string; priceDiffPaise: number; duePaise: number; riderFeePaise: number } | { ok: false; code: string; messages: LangMessages; status: number } {
  const row = getSqlite().prepare(`SELECT * FROM return_cases WHERE id = ?`).get(input.returnCaseId) as
    | { id: number; order_id: number; order_item_id: number; customer_id: number; kind: string; qty: number; rider_fee_paise: number }
    | undefined;
  if (!row || row.customer_id !== input.customerId || row.kind !== "exchange") {
    return { ok: false, code: "not_found", messages: { en: "Exchange case not found.", hi: "एक्सचेंज केस नहीं मिला।", hinglish: "Exchange case nahi mila." }, status: 404 };
  }
  const original = getSqlite().prepare(`SELECT * FROM orders WHERE id = ?`).get(row.order_id) as Record<string, unknown>;
  const oldItem = getSqlite().prepare(`SELECT unit_paise as unitPaise, qty FROM order_items WHERE id = ?`).get(row.order_item_id) as { unitPaise: number; qty: number };
  const variant = getSqlite()
    .prepare(`SELECT v.id, v.price_paise as pricePaise, p.name FROM variants v JOIN products p ON p.id = v.product_id WHERE v.id = ?`)
    .get(input.replacementVariantId) as { id: number; pricePaise: number; name: string } | undefined;
  if (!variant) return { ok: false, code: "VALIDATION", messages: { en: "Pick a replacement product.", hi: "बदलाव वाला प्रोडक्ट चुनें।", hinglish: "Replacement product choose karo." }, status: 400 };
  const qty = Math.max(1, Math.floor(input.qty) || row.qty || 1);
  const newTotal = variant.pricePaise * qty + (row.rider_fee_paise || 0);
  const oldValue = (oldItem?.unitPaise || 0) * qty;
  const diff = newTotal - (row.rider_fee_paise || 0) - oldValue;
  const seq = getSqlite().prepare("SELECT value FROM settings WHERE key = 'order_seq'").get() as { value: string } | undefined;
  const next = String(Number(seq?.value || "10001") + 1);
  getSqlite().prepare("INSERT INTO settings (key, value) VALUES ('order_seq', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(next);
  const number = `CM${next}`;
  const now = nowIso();
  const orderId = Number(
    getSqlite()
      .prepare(
        `INSERT INTO orders (number, public_token, customer_id, guest_name, guest_phone, city_id, address_line, area, landmark, pincode, status, payment_method, payment_status,
          subtotal_paise, discount_paise, delivery_paise, tax_paise, total_paise, exchange_of_order_id, exchange_of_item_id, extra_rider_fee_paise, extra_rider_fee_kind, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'placed', 'cod', 'pending', ?, 0, ?, 0, ?, ?, ?, ?, 'exchange', ?, ?)`,
      )
      .run(
        number,
        `ex-${number}-${Date.now()}`,
        input.customerId,
        String(original.guest_name || ""),
        String(original.guest_phone || ""),
        Number(original.city_id),
        String(original.address_line || ""),
        String(original.area || ""),
        String(original.landmark || ""),
        String(original.pincode || ""),
        variant.pricePaise * qty,
        row.rider_fee_paise || 0,
        newTotal,
        row.order_id,
        row.order_item_id,
        row.rider_fee_paise || 0,
        now,
        now,
      ).lastInsertRowid,
  );
  getSqlite().prepare(`INSERT INTO order_items (order_id, variant_id, name, qty, unit_paise) VALUES (?, ?, ?, ?, ?)`).run(orderId, variant.id, variant.name, qty, variant.pricePaise);
  getSqlite().prepare(`UPDATE return_cases SET exchange_order_id = ?, price_diff_paise = ? WHERE id = ?`).run(orderId, diff, row.id);
  return { ok: true, orderId, number, priceDiffPaise: diff, duePaise: Math.max(0, diff) + (row.rider_fee_paise || 0), riderFeePaise: row.rider_fee_paise || 0 };
}

export function settleExchangeAfterQc(returnCaseId: number): { ok: true; walletCreditedPaise: number } | { ok: false; error: string } {
  const row = getSqlite().prepare(`SELECT * FROM return_cases WHERE id = ?`).get(returnCaseId) as
    | { id: number; customer_id: number; order_id: number; price_diff_paise: number; wallet_refund_paise: number; qc_status: string }
    | undefined;
  if (!row) return { ok: false, error: "missing" };
  if (row.qc_status === "passed" && row.wallet_refund_paise > 0) return { ok: true, walletCreditedPaise: row.wallet_refund_paise };
  const credit = row.price_diff_paise < 0 ? Math.abs(row.price_diff_paise) : 0;
  if (credit > 0 && row.customer_id) {
    const posted = postWalletEntry({
      customerId: row.customer_id,
      type: "credit",
      amountPaise: credit,
      reason: "refund",
      orderId: row.order_id,
      note: "Exchange price difference after QC",
      idempotencyKey: `exchange-diff-${row.id}`,
    });
    if (!posted.ok) return { ok: false, error: posted.code };
  }
  getSqlite().prepare(`UPDATE return_cases SET qc_status = 'passed', wallet_refund_paise = ?, status = 'qc_done' WHERE id = ?`).run(credit, row.id);
  return { ok: true, walletCreditedPaise: credit };
}

function returnPhotoDir(): string {
  return path.join(/*turbopackIgnore: true*/ process.cwd(), "data", "return-photos");
}

export function saveReturnPhoto(input: { customerId: number; photoBase64: string; contentType: string }): { ok: true; photoUrl: string } | { ok: false; code: string } {
  const mime = input.contentType.trim().toLowerCase();
  const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : mime === "image/jpeg" || mime === "image/jpg" ? "jpg" : "";
  if (!ext) return { ok: false, code: "VALIDATION" };
  const raw = input.photoBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "");
  let buf: Buffer;
  try {
    buf = Buffer.from(raw, "base64");
  } catch {
    return { ok: false, code: "VALIDATION" };
  }
  if (buf.length < 24 || buf.length > 4 * 1024 * 1024) return { ok: false, code: "VALIDATION" };
  const name = `${input.customerId}-${randomId(12)}.${ext}`;
  const dir = returnPhotoDir();
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(/*turbopackIgnore: true*/ dir, name), buf);
  return { ok: true, photoUrl: `/api/v1/returns/photos/${name}` };
}

export function returnPhotoFile(name: string): string | null {
  if (!/^\d+-[a-f0-9]{24}\.(jpg|png|webp)$/.test(name)) return null;
  const file = path.resolve(/*turbopackIgnore: true*/ returnPhotoDir(), name);
  if (!file.startsWith(path.resolve(/*turbopackIgnore: true*/ returnPhotoDir()))) return null;
  return fs.existsSync(file) ? file : null;
}

export function settleGuidedReturnsAfterQc(orderId: number): void {
  const rows = getSqlite()
    .prepare(`SELECT id, kind, order_item_id as itemId, qty, customer_id as customerId, qc_status as qcStatus FROM return_cases WHERE order_id = ?`)
    .all(orderId) as { id: number; kind: string; itemId: number | null; qty: number; customerId: number | null; qcStatus: string }[];
  for (const row of rows) {
    if (row.qcStatus === "passed") continue;
    if (row.kind === "exchange") {
      settleExchangeAfterQc(row.id);
      continue;
    }
    const item = row.itemId
      ? (getSqlite().prepare(`SELECT unit_paise as unitPaise FROM order_items WHERE id = ?`).get(row.itemId) as { unitPaise: number } | undefined)
      : undefined;
    const amount = Math.max(0, (item?.unitPaise || 0) * Math.max(1, row.qty || 1));
    let credited = 0;
    if (amount > 0) {
      const refunded = recordRefundSync({
        orderId,
        amountPaise: amount,
        reason: "Return QC passed; refund credited to Conmart Wallet",
        actor: "qc",
        idempotencyKey: `return-qc-${row.id}`,
        returnId: row.id,
      });
      if (refunded.ok) credited = refunded.walletCreditedPaise;
    }
    getSqlite().prepare(`UPDATE return_cases SET qc_status = 'passed', wallet_refund_paise = ?, status = 'qc_done' WHERE id = ?`).run(credited, row.id);
  }
}

export function listReturnCasesAdmin() {
  try {
    return getSqlite()
      .prepare(
        `SELECT rc.id, rc.order_id as orderId, o.number as orderNumber, rc.reason_code as reasonCode, rc.reason_text as reasonText, rc.photo_url as photoUrl,
                rc.delivered_at as deliveredAt, rc.window_hours as windowHours, rc.within_window as withinWindow, rc.kind, rc.qc_status as qcStatus,
                rc.exchange_order_id as exchangeOrderId, rc.rider_fee_paise as riderFeePaise, rc.status, rc.created_at as createdAt
         FROM return_cases rc JOIN orders o ON o.id = rc.order_id ORDER BY rc.id DESC LIMIT 200`,
      )
      .all() as Record<string, unknown>[];
  } catch {
    return [];
  }
}

export function riderPickupForOrder(orderId: number) {
  try {
    const exchange = getSqlite().prepare(`SELECT exchange_of_order_id as originalId, exchange_of_item_id as itemId FROM orders WHERE id = ?`).get(orderId) as
      | { originalId: number | null; itemId: number | null }
      | undefined;
    if (!exchange?.originalId || !exchange.itemId) return null;
    const item = getSqlite().prepare(`SELECT name, qty FROM order_items WHERE id = ?`).get(exchange.itemId) as { name: string; qty: number } | undefined;
    const original = getSqlite().prepare(`SELECT number FROM orders WHERE id = ?`).get(exchange.originalId) as { number: string } | undefined;
    if (!item) return null;
    return { orderNumber: original?.number || "", name: item.name, qty: item.qty, note: "Collect this item. Check original packing." };
  } catch {
    return null;
  }
}
