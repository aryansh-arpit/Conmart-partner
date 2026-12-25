import type { LangMessages } from "./api-errors";

export const CART_NOT_FOUND: LangMessages = {
  en: "That cart was not found.",
  hi: "वह कार्ट नहीं मिली।",
  hinglish: "Woh cart nahi mili.",
};

export const LOGIN_REQUIRED: LangMessages = {
  en: "Sign in with your mobile number to place an order.",
  hi: "ऑर्डर देने के लिए मोबाइल नंबर से लॉगिन करें।",
  hinglish: "Order dene ke liye mobile number se login karein.",
};

export const PAYMENT_METHOD_UNAVAILABLE: LangMessages = {
  en: "That payment method is not available. Payment is cash on delivery for now.",
  hi: "यह भुगतान तरीका उपलब्ध नहीं है। अभी भुगतान कैश ऑन डिलीवरी है।",
  hinglish: "Yeh payment method available nahi hai. Abhi payment cash on delivery hai.",
};

export const SLOT_INVALID: LangMessages = {
  en: "That delivery slot is not available.",
  hi: "वह डिलीवरी स्लॉट उपलब्ध नहीं है।",
  hinglish: "Woh delivery slot available nahi hai.",
};

export const ORDER_SCOPE_DENIED: LangMessages = {
  en: "That order is outside your store.",
  hi: "यह ऑर्डर आपके स्टोर का नहीं है।",
  hinglish: "Yeh order aapke store ka nahi hai.",
};
