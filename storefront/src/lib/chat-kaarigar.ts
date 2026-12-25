import { liveProgramPercents } from "./kaarigar";

const KAARIGAR_QUESTION =
  /kaarigar|karigar|mistri|contractor link|partner link|referral link|1\.5\s*%|डेढ़|कारीगर|मिस्त्री|link bhej|quote link|\/kaarigar|partner program/i;

export function isKaarigarQuestion(question: string): boolean {
  return KAARIGAR_QUESTION.test(question);
}

export function kaarigarChatReply(question: string, lang: "en" | "hi" | "hinglish" = "en"): string | null {
  if (!isKaarigarQuestion(question)) return null;
  let discount = "1.5";
  let commission = "1";
  try {
    const live = liveProgramPercents();
    discount = live.discountPercent;
    commission = live.commissionPercent;
  } catch {
    discount = "1.5";
    commission = "1";
  }
  if (lang === "hi") {
    return `कारीगर पार्टनर अपने ग्राहक को Conmart कोट लिंक भेज सकते हैं। लिंक से खरीदने पर ग्राहक को सामान पर ${discount}% छूट मिलती है। डिलीवरी शुल्क अलग लगता है। कारीगर पोर्टल /kaarigar पर मोबाइल OTP से लॉगिन करके कोट बना सकते हैं। डिलीवर ऑर्डर पर पार्टनर को ${commission}% कमीशन मिलता है। किसी और कूपन के साथ यह छूट नहीं जुड़ती; जो बेहतर हो वही लगता है।`;
  }
  if (lang === "hinglish") {
    return `Kaarigar partner apne customer ko Conmart quote link bhej sakte hain. Link se kharidne par customer ko items par ${discount}% off milta hai. Delivery fee alag lagti hai. Kaarigar /kaarigar par mobile OTP se login karke quote bana sakte hain. Delivered order par partner ko ${commission}% commission milta hai. Doosre coupon ke saath yeh discount stack nahi hota; jo better ho wahi lagta hai.`;
  }
  return `A Kaarigar partner can send a Conmart quote link to a customer. If the customer buys through that link, they get ${discount}% off the item subtotal. Delivery fee is still charged. Kaarigars can register with the store and sign in at /kaarigar with the same mobile OTP used for customer login. After the order is delivered, the partner earns ${commission}% commission. This discount does not stack with another coupon; checkout keeps the better one.`;
}
