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
  const online = facts.onlineOn ? "Online payment is switched on." : "Payment is cash on delivery for now.";
  let timing = "Fast delivery";
  try {
    const { getSetting } = require("./settings") as typeof import("./settings");
    timing = getSetting("delivery_timing") || timing;
  } catch {
    /* chat can still answer if settings are not open */
  }
  const feeLine = deliveryFeeChatLine(citySlug, "en");
  return [
    "Customer operations facts. Answer in the customer's language: English, Hindi, or Hinglish.",
    "Payment is cash on delivery for now.",
    "For your security, the rider's live location is shown only while your order is on the way.",
    `Delivery timing is ${timing}.`,
    feeLine,
    "Every order pays the delivery fee. There is no free-delivery threshold.",
    lateFeeWaiverChatLine(),
    cod,
    online,
    `At delivery the customer must share the delivery OTP with the rider. After ${facts.attempts} wrong tries the delivery OTP locks for ${facts.lockMinutes} minutes.`,
    "Delivery photos are private. Only the customer can see them in their order.",
    `Double tapping Place order does not create two orders. The same checkout is reused for ${facts.checkoutWindowSeconds} seconds.`,
    "A refund is never more than what was paid. 3 din ke andar exchange; damage 12 ghante ke andar report karein. Exchange within 3 days; report damage within 12 hours. Read return_damage_window_hours and return_change_of_mind_window_hours live. Damage after the damage window gets no return or refund. Change of mind needs original packing intact. Refunds go to the Conmart Wallet. Do not share a support phone number; point to Need help.",
    walletChatLine("en"),
    "You can cancel from Track until handover. If the order is late, you can still cancel for a full wallet refund, or keep it with the delivery charge waived. Cancel always asks for a reason. If a dispatched order is on time, it is not cancelled; wrong material becomes an exchange and a wrong address can be corrected with an extra rider fee.",
    "Some products may not have a photo yet; the details and price are correct.",
    "For help with an order, open the order and tap Need help. Do not share a support phone number.",
    "Delivery across Lucknow, anywhere.",
    "GST invoice will be available once billing details are finalised.",
    "If an item is short at the warehouse, our team will contact you; we do not send partial orders.",
    "Stock answers use sellable quantity and exclude quarantined stock.",
    "Hindi: अभी भुगतान कैश ऑन डिलीवरी है। आपकी सुरक्षा के लिए राइडर की लाइव लोकेशन केवल तब दिखती है जब ऑर्डर रास्ते में हो। " +
      `${deliveryFeeChatLine(citySlug, "hi")} COD पर डिलीवरी के समय राइडर को नकद दें, राइडर राशि दर्ज करता है। डिलीवरी OTP राइडर को दें। गलत OTP ` +
      `${facts.attempts} बार के बाद ${facts.lockMinutes} मिनट लॉक होता है। डिलीवरी फ़ोटो निजी हैं, केवल ग्राहक अपने ऑर्डर में देख सकता है। Place order दो बार दबाने से दो ऑर्डर नहीं बनते। रिफंड भुगतान से अधिक नहीं होता। रिफंड कॉनमार्ट वॉलेट में जुड़ते हैं, बैंक में नहीं जाते। Track से ऑर्डर तब तक रद्द कर सकते हैं जब तक वह राइडर को नहीं सौंपा गया। वेयरहाउस में आइटम कम हो तो टीम संपर्क करेगी; अधूरा ऑर्डर नहीं भेजा जाता। स्टॉक जवाब में क्वारंटाइन माल शामिल नहीं होता। मदद के लिए ऑर्डर खोलकर Need help दबाएँ।`,
    "Hinglish: Payment is cash on delivery for now. Aapki security ke liye rider ki live location sirf tab dikhti hai jab order raaste mein ho. " +
      `${deliveryFeeChatLine(citySlug, "hinglish")} COD par delivery ke time rider ko cash do, rider amount record karta hai. Delivery OTP rider ko do. Galat OTP ` +
      `${facts.attempts} baar ke baad ${facts.lockMinutes} minute lock hota hai. Delivery photo private hai, sirf customer apne order mein dekh sakta hai. Place order double tap se do order nahi bante. Refund paid amount se zyada nahi hota. Refund Conmart Wallet mein add hote hain, bank mein nahi jaate. Track se order tab tak cancel kar sakte ho jab tak rider ko handover nahi hua. Warehouse mein item short ho to team contact karegi; partial order nahi bhejte. Stock jawab mein quarantine maal nahi aata. Help ke liye order kholo aur Need help dabao.`,
  ].join(" ");
}

const OTP_QUESTION = /delivery otp|otp.*(deliver|rider|door)|deliver.*otp|डिलीवरी.{0,12}ओटीपी|ओटीपी.{0,16}(डिलीवरी|राइडर)|otp lock|wrong otp|galat otp/i;
const PHOTO_QUESTION = /delivery photo|pod photo|proof of delivery|delivery picture|डिलीवरी.{0,12}(फ़ोटो|फोटो)|photo.*(private|order)|delivery pic/i;
const DOUBLE_ORDER = /double tap|double-tap|place.?order twice|two orders|duplicate order|do baar.*(order|place)|दो बार.{0,12}ऑर्डर|place order.*(again|twice)/i;
const REFUND_CAP = /refund|wapas|रिफंड|वापस/i;
const WALLET_QUESTION = /wallet|conmart wallet|वॉलेट|wallet balance|mera wallet|wallet kitna/i;
const COD_QUESTION = /cash on delivery|\bcod\b|pay.*(rider|cash)|cash.*(rider|delivery)|नकद|कैश ऑन|rider ko cash|cod pe|payment|pay\b|upi|razorpay|online pay|पेमेंट|भुगतान|कैसे करें/i;
const LOCATION_QUESTION = /live location|rider location|rider.?s location|where is the rider|rider kahan|लाइव लोकेशन|राइडर.{0,12}लोकेशन|location of the rider/i;
const FREE_DELIVERY_QUESTION = /free delivery|delivery free|muft delivery|मुफ्त डिलीवरी|1499|1,499/i;
const DELIVERY_FEE_QUESTION = /delivery (fee|charge|cost)|how much.*(deliver|fee)|deliver.*(charge|fee|cost)|delivery kitna|डिलीवरी.{0,16}(शुल्क|चार्ज|फीस)|kitna delivery/i;

function lateFeeWaiverChatLine(): string {
  let enabled = true;
  try {
    const { lateFeeWaiverEnabled } = require("./late-fee-waiver") as typeof import("./late-fee-waiver");
    enabled = lateFeeWaiverEnabled();
  } catch {
    enabled = true;
  }
  if (!enabled) return "Late delivery fee waiver is switched off.";
  return "If an order is late past its promised delivery time, apologise and say the delivery fee has been waived when the live order shows deliveryFeeWaivedPaise greater than zero. Read the live order. Do not share a support phone number. For help, open the order and tap Need help.";
}

function deliveryFeeChatLine(citySlug: string, lang: ChatLang): string {
  let engineOn = false;
  let flatPaise = 4900;
  try {
    const { liveDeliveryFeeChatFacts } = require("./delivery-fee") as typeof import("./delivery-fee");
    const facts = liveDeliveryFeeChatFacts(citySlug);
    engineOn = facts.engineOn;
    flatPaise = facts.flatPaise;
  } catch {
    /* chat can still answer from the live city default */
  }
  const rupees = (flatPaise / 100).toFixed(flatPaise % 100 === 0 ? 0 : 2);
  if (engineOn) {
    if (lang === "hi") return "डिलीवरी शुल्क दूरी और वाहन पर आधारित है। चेकआउट पर अधिकतम राशि दिखती है। अगर ऑर्डर आस-पास के ऑर्डर के साथ डिलीवर हो, तो शुल्क कम हो सकता है और नकद राशि घट जाएगी।";
    if (lang === "hinglish") return "Delivery charge distance aur vehicle par based hai. Checkout par maximum amount dikhta hai. Agar order paas ke orders ke saath deliver ho, to charge kam ho sakta hai aur cash amount kam ho jayega.";
    return "The delivery charge is based on distance and the vehicle for the load. Checkout shows the maximum. If your order is delivered together with nearby orders, this can be lower and your cash amount will be reduced.";
  }
  if (lang === "hi") return `हर ऑर्डर पर फ्लैट डिलीवरी शुल्क ₹${rupees} लगता है।`;
  if (lang === "hinglish") return `Har order par flat delivery fee ₹${rupees} lagti hai.`;
  return `Every order pays a flat delivery fee of ₹${rupees}. There is no free-delivery threshold.`;
}
const CANCEL_QUESTION = /cancel|radd|रद्द|cancel order|order cancel/i;
const SHORT_QUESTION = /short pick|partial order|item short|kam item|आइटम कम|short at the warehouse|missing item/i;
const STOCK_QUESTION = /in stock|available|stock|kitna maal|स्टॉक|उपलब्ध/i;

export function isOpsSupportQuestion(question: string): boolean {
  return OTP_QUESTION.test(question) || PHOTO_QUESTION.test(question) || DOUBLE_ORDER.test(question) || REFUND_CAP.test(question) || WALLET_QUESTION.test(question) || COD_QUESTION.test(question) || LOCATION_QUESTION.test(question) || FREE_DELIVERY_QUESTION.test(question) || DELIVERY_FEE_QUESTION.test(question) || CANCEL_QUESTION.test(question) || SHORT_QUESTION.test(question);
}

function walletChatLine(lang: ChatLang): string {
  let enabled = true;
  try {
    const { walletEnabled } = require("./wallet") as typeof import("./wallet");
    enabled = walletEnabled();
  } catch {
    enabled = true;
  }
  if (!enabled) {
    if (lang === "hi") return "कॉनमार्ट वॉलेट अभी चेकआउट पर बंद है। रिफंड फिर भी वॉलेट में जुड़ते हैं, बैंक में नहीं जाते।";
    if (lang === "hinglish") return "Conmart Wallet checkout par abhi band hai. Refund phir bhi wallet mein add hote hain, bank mein nahi jaate.";
    return "Conmart Wallet checkout is switched off. Refunds still credit the wallet and are not sent to a bank, card, or UPI.";
  }
  if (lang === "hi") return "रिफंड बैंक, कार्ड या UPI में नहीं जाते। राशि आपके कॉनमार्ट वॉलेट में जुड़ती है और अगले ऑर्डर पर इस्तेमाल हो सकती है। वॉलेट से पैसे निकाल नहीं सकते। डिलीवरी शुल्क फिर भी लगता है। मदद के लिए ऑर्डर खोलकर Need help दबाएँ।";
  if (lang === "hinglish") return "Refund bank, card ya UPI mein nahi jaate. Amount aapke Conmart Wallet mein add hota hai aur agle order par use ho sakta hai. Wallet se paise withdraw nahi kar sakte. Delivery charge phir bhi lagta hai. Help ke liye order kholo aur Need help dabao.";
  return "Refunds are not sent to a bank, card, or UPI. The amount is added to your Conmart Wallet and can be used on a later order. Wallet money cannot be withdrawn. Delivery is still charged. For help, open the order and tap Need help.";
}

export function walletBalanceChatReply(customerId: number | null | undefined, lang: ChatLang): string {
  if (!customerId) {
    if (lang === "hi") return `${walletChatLine(lang)} बैलेंस देखने के लिए OTP से लॉगिन करें।`;
    if (lang === "hinglish") return `${walletChatLine(lang)} Balance dekhne ke liye OTP se login karo.`;
    return `${walletChatLine(lang)} Log in with OTP to see your wallet balance.`;
  }
  let balance = 0;
  try {
    const { walletBalancePaise } = require("./wallet") as typeof import("./wallet");
    balance = walletBalancePaise(customerId);
  } catch {
    balance = 0;
  }
  const rupees = (balance / 100).toFixed(balance % 100 === 0 ? 0 : 2);
  if (lang === "hi") return `आपके कॉनमार्ट वॉलेट में ₹${rupees} हैं। ${walletChatLine(lang)}`;
  if (lang === "hinglish") return `Aapke Conmart Wallet mein ₹${rupees} hain. ${walletChatLine(lang)}`;
  return `Your Conmart Wallet balance is ₹${rupees}. ${walletChatLine(lang)}`;
}

export function opsSupportReply(question: string, lang: ChatLang, citySlug = "lucknow", customerId?: number | null): string | null {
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
  if (WALLET_QUESTION.test(question) || REFUND_CAP.test(question)) {
    if (WALLET_QUESTION.test(question) || /balance|kitna|बैलेंस/i.test(question)) return walletBalanceChatReply(customerId, lang);
    if (lang === "hi") return `रिफंड कभी भी भुगतान की गई राशि से अधिक नहीं होता। ${walletChatLine(lang)} 3 दिन के अंदर एक्सचेंज; डैमेज 12 घंटे के अंदर रिपोर्ट करें।`;
    if (lang === "hinglish") return `Refund kabhi bhi paid amount se zyada nahi hota. ${walletChatLine(lang)} 3 din ke andar exchange; damage 12 ghante ke andar report karein.`;
    return `A refund is never more than what was paid. ${walletChatLine(lang)} Exchange within 3 days; report damage within 12 hours.`;
  }
  if (LOCATION_QUESTION.test(question)) {
    if (lang === "hi") return "आपकी सुरक्षा के लिए राइडर की लाइव लोकेशन केवल तब दिखती है जब आपका ऑर्डर रास्ते में हो।";
    if (lang === "hinglish") return "Aapki security ke liye rider ki live location sirf tab dikhti hai jab aapka order raaste mein ho.";
    return "For your security, the rider's live location is shown only while your order is on the way.";
  }
  if (FREE_DELIVERY_QUESTION.test(question) || DELIVERY_FEE_QUESTION.test(question)) {
    const line = deliveryFeeChatLine(citySlug, lang);
    if (FREE_DELIVERY_QUESTION.test(question)) {
      if (lang === "hi") return `${line} फ्री-डिलीवरी की कोई सीमा नहीं है।`;
      if (lang === "hinglish") return `${line} Free-delivery ki koi threshold nahi hai.`;
      return /no free-delivery threshold/i.test(line) ? line : `${line} There is no free-delivery threshold.`;
    }
    return line;
  }
  if (CANCEL_QUESTION.test(question)) {
    if (lang === "hi") return "Track से रद्द करने पर पहले कारण पूछा जाता है। लेट ऑर्डर रद्द हो सकता है, पूरा पैसा वॉलेट में। समय पर डिस्पैच ऑर्डर रद्द नहीं होता। मदद के लिए Need help खोलें।";
    if (lang === "hinglish") return "Track se cancel karne par pehle reason poocha jata hai. Late order cancel ho sakta hai, poora paisa wallet mein. Time par dispatch order cancel nahi hota. Madad ke liye Need help kholo.";
    return "Cancel always asks for a reason. A late order can still be cancelled with a full wallet refund. An on-time dispatched order is not cancelled. For help, open Need help.";
  }
  if (SHORT_QUESTION.test(question)) {
    if (lang === "hi") return "अगर वेयरहाउस में कोई आइटम कम है, तो हमारी टीम आपसे संपर्क करेगी। हम अधूरा ऑर्डर नहीं भेजते।";
    if (lang === "hinglish") return "Agar warehouse mein koi item short hai, to hamari team aapse contact karegi. Hum partial order nahi bhejte.";
    return "If an item is short at the warehouse, our team will contact you; we do not send partial orders.";
  }
  if (COD_QUESTION.test(question)) {
    if (!facts.codOn) {
      if (lang === "hi") return "इस शहर में कैश ऑन डिलीवरी अभी बंद है।";
      if (lang === "hinglish") return "Is city mein cash on delivery abhi band hai.";
      return "Cash on delivery is currently switched off for this city.";
    }
    if (!facts.onlineOn) {
      if (lang === "hi") return "अभी भुगतान कैश ऑन डिलीवरी है। डिलीवरी के समय राइडर को नकद दें। राइडर ली गई राशि दर्ज करता है।";
      if (lang === "hinglish") return "Payment is cash on delivery for now. Delivery ke time rider ko cash do. Rider li gayi amount record karta hai.";
      return "Payment is cash on delivery for now.";
    }
    if (lang === "hi") return "कैश ऑन डिलीवरी पर डिलीवरी के समय राइडर को नकद दें। राइडर ली गई राशि दर्ज करता है। ऑनलाइन भुगतान चालू है।";
    if (lang === "hinglish") return "Cash on delivery par delivery ke time rider ko cash do. Rider li gayi amount record karta hai. Online payment on hai.";
    return "For cash on delivery, pay the rider in cash at delivery. The rider records the amount. Online payment is switched on.";
  }
  return null;
}
