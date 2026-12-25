import { POD_OTP_MAX_ATTEMPTS, podOtpLockMinutes } from "./pod-otp-limits";
import { CHECKOUT_WINDOW_MS } from "./checkout-guard";

export type ChatLang = "en" | "hi" | "hinglish";

export type OpsChatFacts = {
  attempts: number;
  lockMinutes: number;
  checkoutWindowSeconds: number;
  codOn: boolean;
  onlineOn: boolean;
};

function cityIdForSlug(citySlug: string): number {
  try {
    const { getSqlite } = require("./db") as typeof import("./db");
    const row = getSqlite().prepare("SELECT id FROM cities WHERE slug = ?").get(citySlug) as { id: number } | undefined;
    return row?.id || 0;
  } catch {
    return 0;
  }
}

/** Live checkout and payment flags, plus the same OTP lock constants the delivery code uses. */
export function liveOpsChatFacts(citySlug = "lucknow"): OpsChatFacts {
  let codOn = true;
  let onlineOn = false;
  try {
    const { paymentFlags } = require("./phase23-read") as typeof import("./phase23-read");
    const flags = paymentFlags(cityIdForSlug(citySlug));
    codOn = flags.cod;
    onlineOn = flags.online;
  } catch {
    /* chat can still answer from the code constants if the database is not open */
  }
  return {
    attempts: POD_OTP_MAX_ATTEMPTS,
    lockMinutes: podOtpLockMinutes(),
    checkoutWindowSeconds: Math.round(CHECKOUT_WINDOW_MS / 1000),
    codOn,
    onlineOn,
  };
}

export function opsKnowledgeForPrompt(citySlug = "lucknow"): string {
  const facts = liveOpsChatFacts(citySlug);
  const cod = facts.codOn
    ? "Cash on delivery is on: the customer pays the rider in cash at delivery, and the rider records the amount."
    : "Cash on delivery is currently switched off for this city.";
  const online = facts.onlineOn ? "Online payment is switched on." : "Online payment shows only when it is switched on.";
  return [
    "Customer operations facts. Answer in the customer's language: English, Hindi, or Hinglish.",
    cod,
    online,
    `At delivery the customer must share the delivery OTP with the rider. After ${facts.attempts} wrong tries the delivery OTP locks for ${facts.lockMinutes} minutes.`,
    "Delivery photos are private. Only the customer can see them in their order.",
    `Double tapping Place order does not create two orders. The same checkout is reused for ${facts.checkoutWindowSeconds} seconds.`,
    "A refund is never more than what was paid.",
    "Hindi: COD पर डिलीवरी के समय राइडर को नकद दें, राइडर राशि दर्ज करता है। डिलीवरी OTP राइडर को दें। गलत OTP " +
      `${facts.attempts} बार के बाद ${facts.lockMinutes} मिनट लॉक होता है। डिलीवरी फ़ोटो निजी हैं, केवल ग्राहक अपने ऑर्डर में देख सकता है। Place order दो बार दबाने से दो ऑर्डर नहीं बनते। रिफंड भुगतान से अधिक नहीं होता।`,
    "Hinglish: COD par delivery ke time rider ko cash do, rider amount record karta hai. Delivery OTP rider ko do. Galat OTP " +
      `${facts.attempts} baar ke baad ${facts.lockMinutes} minute lock hota hai. Delivery photo private hai, sirf customer apne order mein dekh sakta hai. Place order double tap se do order nahi bante. Refund paid amount se zyada nahi hota.`,
  ].join(" ");
}

const OTP_QUESTION = /delivery otp|otp.*(deliver|rider|door)|deliver.*otp|डिलीवरी.{0,12}ओटीपी|ओटीपी.{0,16}(डिलीवरी|राइडर)|otp lock|wrong otp|galat otp/i;
const PHOTO_QUESTION = /delivery photo|pod photo|proof of delivery|delivery picture|डिलीवरी.{0,12}(फ़ोटो|फोटो)|photo.*(private|order)|delivery pic/i;
const DOUBLE_ORDER = /double tap|double-tap|place.?order twice|two orders|duplicate order|do baar.*(order|place)|दो बार.{0,12}ऑर्डर|place order.*(again|twice)/i;
const REFUND_CAP = /refund|wapas|रिफंड|वापस/i;
const COD_QUESTION = /cash on delivery|\bcod\b|pay.*(rider|cash)|cash.*(rider|delivery)|नकद|कैश ऑन|rider ko cash|cod pe/i;

export function isOpsSupportQuestion(question: string): boolean {
  return OTP_QUESTION.test(question) || PHOTO_QUESTION.test(question) || DOUBLE_ORDER.test(question) || REFUND_CAP.test(question) || COD_QUESTION.test(question);
}

export function opsSupportReply(question: string, lang: ChatLang, citySlug = "lucknow"): string | null {
  const facts = liveOpsChatFacts(citySlug);
  if (OTP_QUESTION.test(question)) {
    if (lang === "hi") return `डिलीवरी पर राइडर को डिलीवरी OTP दें। ${facts.attempts} बार गलत OTP डालने पर OTP ${facts.lockMinutes} मिनट के लिए लॉक हो जाता है।`;
    if (lang === "hinglish") return `Delivery par rider ko delivery OTP do. ${facts.attempts} baar galat OTP dalne par OTP ${facts.lockMinutes} minute ke liye lock ho jata hai.`;
    return `At delivery, share the delivery OTP with the rider. After ${facts.attempts} wrong tries, the delivery OTP locks for ${facts.lockMinutes} minutes.`;
  }
  if (PHOTO_QUESTION.test(question)) {
    if (lang === "hi") return "डिलीवरी फ़ोटो निजी हैं। केवल आप अपने ऑर्डर में उन्हें देख सकते हैं।";
    if (lang === "hinglish") return "Delivery photos private hain. Sirf aap apne order mein unhe dekh sakte ho.";
    return "Delivery photos are private. Only you can see them in your order.";
  }
  if (DOUBLE_ORDER.test(question)) {
    if (lang === "hi") return "Place order दो बार दबाने से दो ऑर्डर नहीं बनते। वही ऑर्डर रहता है।";
    if (lang === "hinglish") return "Place order double tap karne se do order nahi bante. Wahi order rehta hai.";
    return "Double tapping Place order will not create two orders.";
  }
  if (REFUND_CAP.test(question)) {
    if (lang === "hi") return "रिफंड कभी भी भुगतान की गई राशि से अधिक नहीं होता। खराब या गलत सामान उसी दिन बताया जा सकता है।";
    if (lang === "hinglish") return "Refund kabhi bhi paid amount se zyada nahi hota. Damaged ya galat material usi din bata sakte ho.";
    return "A refund is never more than what was paid. Damaged or wrong material can be reported the same day.";
  }
  if (COD_QUESTION.test(question)) {
    if (!facts.codOn) {
      if (lang === "hi") return "इस शहर में कैश ऑन डिलीवरी अभी बंद है।";
      if (lang === "hinglish") return "Is city mein cash on delivery abhi band hai.";
      return "Cash on delivery is currently switched off for this city.";
    }
    const online =
      facts.onlineOn
        ? lang === "hi"
          ? " ऑनलाइन भुगतान चालू है।"
          : lang === "hinglish"
            ? " Online payment on hai."
            : " Online payment is switched on."
        : lang === "hi"
          ? " ऑनलाइन भुगतान तभी दिखता है जब वह चालू हो।"
          : lang === "hinglish"
            ? " Online payment tabhi dikhta hai jab woh on ho."
            : " Online payment shows only when it is switched on.";
    if (lang === "hi") return `कैश ऑन डिलीवरी पर डिलीवरी के समय राइडर को नकद दें। राइडर ली गई राशि दर्ज करता है।${online}`;
    if (lang === "hinglish") return `Cash on delivery par delivery ke time rider ko cash do. Rider li gayi amount record karta hai.${online}`;
    return `For cash on delivery, pay the rider in cash at delivery. The rider records the amount.${online}`;
  }
  return null;
}
