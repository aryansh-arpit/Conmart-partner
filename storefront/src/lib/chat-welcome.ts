import type { ChatLang } from "./chat-lang";

export const CHAT_WELCOME: Record<ChatLang, string> = {
  en: "Namaste! Ask about an order, product, or delivery — in English, Hindi, or Hinglish.",
  hi: "नमस्ते! ऑर्डर, प्रोडक्ट या डिलीवरी के बारे में पूछिए — English, हिंदी या Hinglish में।",
  hinglish: "Namaste! Order, product ya delivery ke baare mein poochiye — English, Hindi ya Hinglish mein.",
};

export function chatWelcome(lang: ChatLang = "hinglish"): string {
  return CHAT_WELCOME[lang] || CHAT_WELCOME.hinglish;
}

export function chatWelcomeAll() {
  return { ...CHAT_WELCOME };
}
