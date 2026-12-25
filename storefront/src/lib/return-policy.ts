import { getSqlite } from "./db";
import { istDay } from "./money";
import { loadCms } from "./phase23-read";

export const DEFAULT_REFUND_POLICY = [
  "Damaged, wrong, or short-delivered material can be reported the same day with photos. We will replace the item or refund the affected amount after the store checks it.",
  "Opened cement, paint, adhesives and cut-to-size material may not be returnable once the seal is broken, unless we sent the wrong product.",
  "Custom-made frames, doors, grills, gates, windows and shutters are made to the size you confirm. They are not returned for a change of mind after production starts.",
  "Cash-on-delivery refunds are paid back by the method the store agrees with you. Online payments, when enabled, are refunded to the original method.",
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

export function withinReturnWindow(orderId: number, now = new Date()): boolean {
  const policy = liveReturnPolicy();
  if (!policy.sameDayWindow) return true;
  const stamp = deliveredStamp(orderId);
  if (!stamp) return false;
  return istDay(new Date(stamp)) === istDay(now);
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

export function refundDestinationCopy(lang: "en" | "hi" | "hinglish", paymentMethod: string): string {
  const policy = liveReturnPolicy();
  if (policy.walletEnabled) {
    if (lang === "hi") return "अगर स्टोर रिफंड मंज़ूर करता है, तो राशि आपके Conmart Wallet में जाएगी। रिफंड कभी भी भुगतान की गई राशि से अधिक नहीं होता।";
    if (lang === "hinglish") return "Agar store refund approve karta hai, to amount aapke Conmart Wallet mein jayega. Refund kabhi bhi paid amount se zyada nahi hota.";
    return "If the store approves a refund, it will go to your Conmart Wallet. A refund is never more than what was paid.";
  }
  if (paymentMethod === "cod") {
    if (lang === "hi") return "कैश-ऑन-डिलीवरी रिफंड उसी तरीके से दिया जाता है जिस पर स्टोर आपसे सहमत हो। रिफंड कभी भी भुगतान की गई राशि से अधिक नहीं होता।";
    if (lang === "hinglish") return "Cash-on-delivery refund usi tareeke se hota hai jis par store aapse agree kare. Refund kabhi bhi paid amount se zyada nahi hota.";
    return "Cash-on-delivery refunds are paid back by the method the store agrees with you. A refund is never more than what was paid.";
  }
  if (lang === "hi") return "स्टोर जाँच के बाद आइटम बदल सकता है या प्रभावित राशि रिफंड कर सकता है। रिफंड कभी भी भुगतान की गई राशि से अधिक नहीं होता।";
  if (lang === "hinglish") return "Store check ke baad item replace ho sakta hai ya affected amount refund ho sakta hai. Refund kabhi bhi paid amount se zyada nahi hota.";
  return "We will replace the item or refund the affected amount after the store checks it. A refund is never more than what was paid.";
}
