import { detectChatLang, type ChatLang } from "./chat-lang";
import type { ChatClientAction, ChatOrderResult } from "./chat-orders";
import { exchangeRiderFeePaise, returnWindowHours } from "./return-policy";

const RETURN_POLICY_TOPIC =
  /\breturn\b|returns|exchange|refund|wapas|वापस|रिटर्न|एक्सचेंज|रिफंड|नीति|policy/i;
const RETURN_POLICY_ASK =
  /policy|policies|rules?|window|niyam|niti|नीति|नियम|kitne din|kitne ghante|how many days|how long|how soon|within how|kya hai|kya hain|what is|what are|batao|samjhao|explain|fees?|rider fee|charge|kaise milta|kaise milega|kaise hota|how (do|does|is|are)|refund method/i;
const ACTIONABLE_RETURN =
  /i want to return|want to return|need to return|please return|return my |return this|return the |start (a |the )?return|return karna|return kar do|return karun|wapas karna|wapas kar do|wapas chahiye|exchange karna|exchange kar do|exchange chahiye|want to exchange|mera order.{0,80}(return|wapas|exchange|damaged|damage)|order wapas|item.{0,24}(damaged|damage|toota|kharab)|damaged aaya|damage aaya|toota.?phoota|kharab aaya|galat maal aaya|item damaged/i;
const ORDER_SPECIFIC_ASK = /\bCM[A-Z0-9]{3,}\b|\b(my order|mera order|apna order|this order|is order|yeh order|us order)\b/i;

function windowPhrase(hours: number, lang: ChatLang): { hours: string; days: string | null } {
  const days = hours % 24 === 0 ? hours / 24 : null;
  if (lang === "hi") {
    return { hours: `${hours} घंटे`, days: days ? `${days} दिन` : null };
  }
  if (lang === "hinglish") {
    return { hours: `${hours} ghante`, days: days ? `${days} din` : null };
  }
  return { hours: `${hours} hours`, days: days ? `${days} days` : null };
}

function feeLabel(paise: number): string {
  const rupees = paise / 100;
  return `₹${rupees % 1 === 0 ? rupees.toFixed(0) : rupees.toFixed(2)}`;
}

export function isActionableReturnRequest(question: string): boolean {
  return ACTIONABLE_RETURN.test(question);
}

export function isReturnPolicyQuestion(question: string): boolean {
  const text = question.trim();
  if (!text) return false;
  if (isActionableReturnRequest(text)) return false;
  if (ORDER_SPECIFIC_ASK.test(text) && !/policy|window|kitne din|rules?|fees?/i.test(text)) return false;
  if (/(return|exchange|refund)\s+policy|policy\s+(for\s+)?(return|exchange|refund)|रिटर्न.{0,12}नीति|एक्सचेंज.{0,12}नीति/i.test(text)) return true;
  if (/^returns?\s*(&|and)\s*refunds?$/i.test(text)) return true;
  return RETURN_POLICY_TOPIC.test(text) && RETURN_POLICY_ASK.test(text);
}

export function returnPolicyChatReply(lang: ChatLang, loggedIn: boolean): string {
  const damage = windowPhrase(returnWindowHours("damage"), lang);
  const changeHours = returnWindowHours("change_of_mind");
  const change = windowPhrase(changeHours, lang);
  const fee = feeLabel(exchangeRiderFeePaise());
  const changeWindow = change.days ? `${change.days} (${change.hours})` : change.hours;
  if (lang === "hi") {
    const start = loggedIn
      ? "डिलीवर ऑर्डर का रिटर्न या एक्सचेंज शुरू करने के लिए गाइडेड रिटर्न फ़्लो खोलें, या लिखें कि रिटर्न करना है।"
      : "डिलीवर ऑर्डर का रिटर्न या एक्सचेंज शुरू करने के लिए OTP से लॉगिन करें।";
    return [
      `डैमेज या खराब आइटम: डिलीवरी के ${damage.hours} के अंदर फ़ोटो के साथ रिपोर्ट करें। राइडर आइटम पिकअप करता है, वेयरहाउस QC होता है, फिर रिफंड Conmart Wallet में जाता है। रिफंड बैंक, कार्ड या UPI में नहीं जाता। वॉलेट से पैसे निकाल नहीं सकते; राशि अगले ऑर्डर पर इस्तेमाल हो सकती है।`,
      `मन बदलने या एक्सचेंज: डिलीवरी के ${changeWindow} के अंदर, ओरिजिनल पैकिंग सही हो। लिंक किया गया एक्सचेंज ऑर्डर खुलता है और राइडर उसी ट्रिप पर सामान बदलता है। राइडर शुल्क ${fee} है। कीमत का अंतर QC के बाद तय होता है।`,
      `${start} और मदद के लिए ऑर्डर खोलकर Need help दबाएँ।`,
    ].join(" ");
  }
  if (lang === "hinglish") {
    const start = loggedIn
      ? "Delivered order ka return ya exchange start karne ke liye guided return flow kholo, ya likho ki return karna hai."
      : "Delivered order ka return ya exchange start karne ke liye OTP se login karo.";
    return [
      `Damaged ya defective item: delivery ke ${damage.hours} ke andar photo ke saath report karo. Rider item pickup karta hai, warehouse QC hota hai, phir refund Conmart Wallet mein jata hai. Refund bank, card ya UPI mein nahi jata. Wallet se paise withdraw nahi kar sakte; amount agle order par use ho sakta hai.`,
      `Change of mind ya exchange: delivery ke ${changeWindow} ke andar, original packing intact ho. Linked exchange order khulta hai aur rider usi trip par item swap karta hai. Rider fee ${fee} hai. Price difference QC ke baad settle hota hai.`,
      `${start} Aur madad ke liye order kholo aur Need help dabao.`,
    ].join(" ");
  }
  const start = loggedIn
    ? "To start a return or exchange for a delivered order, open the guided return flow or say that you want to return it."
    : "To start a return or exchange for a delivered order, sign in with OTP.";
  return [
    `Damaged or defective items: report within ${damage.hours} of delivery and send a photo. A rider picks up the item, warehouse QC checks it, then the refund goes to your Conmart Wallet. Refunds are not sent to a bank, card, or UPI. Wallet money cannot be withdrawn and can be used on a later order.`,
    `Change of mind or exchange: within ${changeWindow} of delivery if the original packing is intact. We open a linked exchange order and the rider swaps the item on the same trip. The rider fee is ${fee}. Any price difference is settled after QC.`,
    `${start} For more help, open the order and tap Need help.`,
  ].join(" ");
}

export function answerReturnPolicyChat(input: {
  question: string;
  lang?: string;
  customerId?: number | null;
  action?: ChatClientAction | null;
}): ChatOrderResult | null {
  if (input.action?.type && /return/.test(input.action.type)) return null;
  if (!isReturnPolicyQuestion(input.question)) return null;
  const lang = detectChatLang(input.question, input.lang, null);
  const reply = returnPolicyChatReply(lang, Boolean(input.customerId));
  return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: null, lang } };
}
