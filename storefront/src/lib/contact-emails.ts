/** Public Conmart addresses. Keep this the only source for the contact page and Ask Conmart AI. */
export const CONMART_EMAILS = {
  support: "support@conmart.in",
  info: "info@conmart.in",
  sales: "sales@conmart.in",
} as const;

export const CONMART_EMAIL_LIST = [CONMART_EMAILS.support, CONMART_EMAILS.info, CONMART_EMAILS.sales] as const;

export function conmartEmailReply(): string {
  return `You can email Conmart at ${CONMART_EMAILS.support}.`;
}

export function looksLikeConmartEmailQuestion(question: string): boolean {
  const text = question.trim();
  if (!text) return false;
  if (/[ईइ][-– ]?मेल|ईमेल|इमेल/.test(text)) return true;
  const lower = text.toLowerCase();
  if (/\b(e-?mails?|email ids?|e-mail ids?|email address(?:es)?|e-mail address(?:es)?|mail ids?)\b/.test(lower)) return true;
  if (/\bmail\b/.test(lower) && /\b(conmart|store|support|kaise|kya|id|address|karo|karein|karna|bhej|bhejo|likh|likho|do|send)\b/.test(lower)) {
    return true;
  }
  return false;
}
