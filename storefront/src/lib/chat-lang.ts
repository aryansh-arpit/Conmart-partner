export type ChatLang = "en" | "hi" | "hinglish";

const HINGLISH =
  /\b(mera|mere|meri|mujhe|kya|kab|kaise|kahan|kahaan|hai|hain|karo|karoon|karun|karna|nahi|nahin|haan|han|aap|aapka|aapke|apna|apni|kitne|kitna|wala|wali|kal|aaj|subah|shaam|dopahar|matlab|samjhao|batao|chahiye|milega|aayega|dikhao|wapas|galat|maal|aaya)\b/i;

const HINGLISH_STRONG =
  /\b(mera|mere|meri|mujhe|kahan|kahaan|kitne|kar do|karo|haan|nahi|matlab|kal wala|aaj subah|cancel kar|kab aayega|kab tak|return karna|wapas karna|galat maal)\b/i;

export function asChatLang(value: string | undefined | null): ChatLang | null {
  const lang = String(value || "")
    .trim()
    .toLowerCase();
  if (lang === "en" || lang === "hi" || lang === "hinglish") return lang;
  return null;
}

export function detectChatLang(question: string, siteLang?: string | null, historyLang?: ChatLang | null): ChatLang {
  const text = question.trim();
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  if (/^(?:(?:track|cancel|return|status)\s+)?cm[a-z0-9]+$/i.test(text) || /^(cm[a-z0-9]+|\d+|yes|no|haan|han|nahi|nahin|\?+|ok|okay|skip|skip karein|skip karo|स्किप करें|damaged|damaged\/toota-phoota|defective\/kaam nahi kar raha|pasand nahi aaya \/ kuch aur chahiye|other \(likho\)|other \(write\)|wrong item|galat item|quality issue|extra \/ not needed|other|kharab)$/i.test(text)) {
    return historyLang || asChatLang(siteLang) || "en";
  }
  if (HINGLISH_STRONG.test(text) || (HINGLISH.test(text) && /\b(hai|hain|kar|karo|kya|kab|mera|mere)\b/i.test(text))) return "hinglish";
  if (/[a-z]/i.test(text) && !HINGLISH_STRONG.test(text)) {
    const words = text.toLowerCase().match(/[a-z]+/g) || [];
    const hinglishHits = words.filter((word) => HINGLISH.test(word)).length;
    if (hinglishHits >= 2) return "hinglish";
    if (words.length) return "en";
  }
  return asChatLang(siteLang) || historyLang || "en";
}

export function isAmbiguousFollowUp(question: string): boolean {
  const text = question.trim().toLowerCase();
  if (!text) return false;
  if (/^[?？]+$/.test(text)) return true;
  return /^(kya|kya\?|matlab|matlab\?|huh|what|what\?|and|aur|phir|then|ok\?|hmm+)$/i.test(text);
}

export function isConfirmText(question: string): boolean {
  return /^(yes|y|yeah|yep|confirm|ok|okay|haan|han|ha|ji|theek|theek hai|kar do|cancel kar do|हाँ|हां|जी|ठीक है)\b/i.test(question.trim());
}

export function isDeclineText(question: string): boolean {
  return /^(no|n|nah|nope|nahi|nahin|mat|rehne do|cancel mat|नहीं|मत)\b/i.test(question.trim());
}
