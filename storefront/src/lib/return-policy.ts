import { getSqlite } from "./db";
import { istDay } from "./money";
import { loadCms } from "./phase23-read";

export const DEFAULT_REFUND_POLICY = [
  "3 din ke andar exchange; damage 12 ghante ke andar report karein. Exchange within 3 days; report damage within 12 hours. Damaged or defective items can be returned within 12 hours of delivery. Change of mind can be exchanged within 3 days if original packing is intact. We will replace the item or refund the affected amount after the store checks it.",
  "Opened cement, paint, adhesives and cut-to-size material may not be returnable once the seal is broken, unless we sent the wrong product.",
  "Custom-made frames, doors, grills, gates, windows and shutters are made to the size you confirm. They are not returned for a change of mind after production starts.",
  "Approved refunds are credited to the Conmart Wallet. They are not sent to a bank, card, or UPI.",
].join("\n");

export type ReturnReasonId = "damaged" | "wrong_item" | "quality_issue" | "extra_not_needed" | "other";

export type ReturnPolicyFacts = {
  text: string;
  sameDayWindow: boolean;
  photosMentioned: boolean;
  sealedChangeOfMindBlocked: boolean;
  customChangeOfMindBlocked: boolean;
  walletEnabled: boolean;
};

const SEALED_ITEM = /\b(cement|paint|adhesive|cut[- ]to[- ]size)\b/i;
const CUSTOM_ITEM = /\b(frames?|doors?|grills?|gates?|windows?|shutters?)\b/i;

export function refundPolicyText(): string {
  const cms = loadCms("refunds");
  const body = (cms?.body || "").trim();
  return body || DEFAULT_REFUND_POLICY;
}

export function walletEnabled(): boolean {
  const row = getSqlite().prepare("SELECT value FROM settings WHERE key = 'wallet_enabled'").get() as { value: string } | undefined;
  return Boolean(row && String(row.value).trim().toLowerCase() === "true");
}

export function liveReturnPolicy(): ReturnPolicyFacts {
  const text = refundPolicyText();
  return {
    text,
    sameDayWindow: /same day|usi din|उसी दिन/i.test(text),
    photosMentioned: /photo/i.test(text),
    sealedChangeOfMindBlocked: /cement|paint|adhesive|cut-to-size/i.test(text) && /not be returnable|unless we sent the wrong/i.test(text),
    customChangeOfMindBlocked: /custom-made|made to the size/i.test(text) && /not returned for a change of mind/i.test(text),
    walletEnabled: walletEnabled(),
  };
}

export function deliveredStamp(orderId: number): string | null {
  const row = getSqlite()
    .prepare(
      `SELECT delivered_at as deliveredAt, updated_at as updatedAt,
              (SELECT e.created_at FROM order_events e WHERE e.order_id = orders.id AND e.status = 'delivered' ORDER BY e.id DESC LIMIT 1) as eventAt
       FROM orders WHERE id = ?`,
    )
    .get(orderId) as { deliveredAt: string | null; updatedAt: string; eventAt: string | null } | undefined;
  if (!row) return null;
  return row.deliveredAt || row.eventAt || row.updatedAt || null;
}

export function returnWindowHours(reason: "damage" | "change_of_mind" | "any" = "any"): number {
  const damage = Math.max(1, Number(getSqlite().prepare("SELECT value FROM settings WHERE key = 'return_damage_window_hours'").get() as { value?: string } | undefined ? (getSqlite().prepare("SELECT value FROM settings WHERE key = 'return_damage_window_hours'").get() as { value: string }).value : 12) || 12);
  const change = Math.max(1, Number((getSqlite().prepare("SELECT value FROM settings WHERE key = 'return_change_of_mind_window_hours'").get() as { value: string } | undefined)?.value || 72) || 72);
  if (reason === "damage") return damage;
  if (reason === "change_of_mind") return change;
  return Math.max(damage, change);
}

/** Live exchange rider fee. Stored as `exchange_rider_fee_paise` (default ₹49). */
export function exchangeRiderFeePaise(): number {
  const row = getSqlite().prepare("SELECT value FROM settings WHERE key = 'exchange_rider_fee_paise'").get() as { value?: string } | undefined;
  const parsed = Number(row?.value || 4900);
  return Math.max(0, Number.isFinite(parsed) ? parsed : 4900);
}

export function withinReturnWindow(orderId: number, now = new Date(), reason: "damage" | "change_of_mind" | "any" = "any"): boolean {
  const stamp = deliveredStamp(orderId);
  if (!stamp) return false;
  const delivered = Date.parse(stamp);
  if (!Number.isFinite(delivered)) return false;
  return now.getTime() - delivered <= returnWindowHours(reason) * 60 * 60 * 1000;
}

export function itemChangeOfMindBlocked(itemName: string): boolean {
  const policy = liveReturnPolicy();
  if (policy.sealedChangeOfMindBlocked && SEALED_ITEM.test(itemName)) return true;
  if (policy.customChangeOfMindBlocked && CUSTOM_ITEM.test(itemName)) return true;
  return false;
}

export function reasonAllowedForItem(reason: ReturnReasonId, itemName: string): boolean {
  if (reason === "wrong_item" || reason === "damaged" || reason === "quality_issue" || reason === "other") return true;
  return !itemChangeOfMindBlocked(itemName);
}

export function returnWindowCopy(lang: "en" | "hi" | "hinglish"): string {
  const damage = returnWindowHours("damage");
  const change = returnWindowHours("change_of_mind");
  const days = change % 24 === 0 ? change / 24 : null;
  if (lang === "hi") {
    return days
      ? `${days} दिन के अंदर एक्सचेंज; डैमेज ${damage} घंटे के अंदर रिपोर्ट करें।`
      : `${change} घंटे के अंदर एक्सचेंज; डैमेज ${damage} घंटे के अंदर रिपोर्ट करें।`;
  }
  if (lang === "hinglish") {
    return days === 3 && damage === 12
      ? "3 din ke andar exchange; damage 12 ghante ke andar report karein."
      : `${days ? `${days} din` : `${change} ghante`} ke andar exchange; damage ${damage} ghante ke andar report karein.`;
  }
  return days
    ? `Exchange within ${days} days; report damage within ${damage} hours.`
    : `Exchange within ${change} hours; report damage within ${damage} hours.`;
}

export function refundDestinationCopy(lang: "en" | "hi" | "hinglish", paymentMethod: string): string {
  const policy = liveReturnPolicy();
  if (policy.walletEnabled) {
    if (lang === "hi") return "अगर स्टोर रिफंड मंज़ूर करता है, तो राशि आपके Conmart Wallet में जाएगी। रिफंड कभी भी भुगतान की गई राशि से अधिक नहीं होता।";
    if (lang === "hinglish") return "Agar store refund approve karta hai, to amount aapke Conmart Wallet mein jayega. Refund kabhi bhi paid amount se zyada nahi hota.";
    return "If the store approves a refund, it will go to your Conmart Wallet. A refund is never more than what was paid.";
  }
  if (paymentMethod === "cod") {
    if (lang === "hi") return "रिफंड Conmart Wallet में जुड़ता है। रिफंड कभी भी भुगतान की गई राशि से अधिक नहीं होता।";
    if (lang === "hinglish") return "Refund Conmart Wallet mein credit hota hai. Refund kabhi bhi paid amount se zyada nahi hota.";
    return "The refund is credited to the Conmart Wallet. A refund is never more than what was paid.";
  }
  if (lang === "hi") return "स्टोर जाँच के बाद आइटम बदल सकता है या प्रभावित राशि रिफंड कर सकता है। रिफंड कभी भी भुगतान की गई राशि से अधिक नहीं होता।";
  if (lang === "hinglish") return "Store check ke baad item replace ho sakta hai ya affected amount refund ho sakta hai. Refund kabhi bhi paid amount se zyada nahi hota.";
  return "We will replace the item or refund the affected amount after the store checks it. A refund is never more than what was paid.";
}
