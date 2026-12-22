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

function foldEmailQuestion(question: string): string {
  return question
    .trim()
    .toLowerCase()
    .replace(/[?!.,"“”]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function mentionsEmailOrMail(raw: string, folded: string): boolean {
  if (/ईमेल|इमेल|ई-मेल/.test(raw)) return true;
  return /\b(?:e-?mails?|mails?)\b/.test(folded);
}

/** Send-to-customer, invoice, login, or product-price mail is not a request for Conmart's address. */
function looksLikeCustomerMailTask(raw: string, folded: string): boolean {
  if (/\b(?:e-?mail|mail)\s+me\b/.test(folded)) return true;
  if (/\bon\s+(?:e-?mail|mail)\b/.test(folded)) return true;
  if (/\b(?:e-?mail|mail)\s+(?:pe|par|mein|main)\b/.test(folded)) return true;
  if (/ईमेल\s*पर|इमेल\s*पर/.test(raw)) return true;
  if (/\b(?:invoice|invoices|bill|bills|confirmation|login|password|otp|price|prices|rate|rates)\b/.test(folded)) return true;
  if (/\b(?:cement|tile|tiles|paint|order|orders)\b/.test(folded)) return true;
  if (/बिल|कीमत|रेट/.test(raw)) return true;
  if (/\b(?:nahi|nahin)\s+aaya\b/.test(folded) || /नहीं\s*आया/.test(raw)) return true;
  if (/\bchange\b/.test(folded) || /बदल/.test(raw)) return true;
  return false;
}

function asksForConmartEmailAddress(raw: string, folded: string): boolean {
  if (/^(?:e-?mail|e-?mail id|e-?mail address|mail id)$/.test(folded)) return true;
  if (/\b(?:your|conmart'?s|support|store)\s+(?:e-?mail|mail)(?:\s+(?:id|address))?\b/.test(folded)) return true;
  if (/\be-?mail\s+(?:id|address)\b/.test(folded) || /\bmail\s+id\b/.test(folded)) return true;
  if (/\b(?:what(?:'s| is)|whats)\s+(?:your\s+)?(?:e-?mail|mail)(?:\s+address)?\b/.test(folded)) return true;
  if (/\b(?:e-?mail|mail)(?:\s+id)?\s+kya\s+hai\b/.test(folded)) return true;
  if (/\bconmart\s+ka\s+(?:e-?mail|mail)\b/.test(folded)) return true;
  if (/ईमेल\s*आईडी|इमेल\s*आईडी|आपका\s*ईमेल|आपका\s*इमेल|ईमेल\s*क्या\s*है/.test(raw)) return true;
  return false;
}

function asksHowToEmailConmart(raw: string, folded: string): boolean {
  if (/\bhow\s+(?:do\s+i|to|can\s+i|can\s+we)\s+(?:e-?mail|mail)\b/.test(folded)) return true;
  if (/\b(?:e-?mail|mail)\s+conmart\b/.test(folded)) return true;
  if (/\b(?:aapko|apko|tumhe)\s+(?:e-?mail|mail)\s+kaise\b/.test(folded)) return true;
  if (/\b(?:conmart|store)\s+ko\s+(?:e-?mail|mail)\b/.test(folded)) return true;
  if (/\bmail\s+kaise\s+kare/.test(folded) || /\bmail\s+kahan\b/.test(folded)) return true;
  if (/ईमेल\s*कैसे|इमेल\s*कैसे/.test(raw)) return true;
  return false;
}

/** True only when the customer asks for Conmart's email address or how to email Conmart. */
export function looksLikeConmartEmailQuestion(question: string): boolean {
  const raw = question.trim();
  if (!raw) return false;
  const folded = foldEmailQuestion(raw);
  if (!mentionsEmailOrMail(raw, folded)) return false;
  if (looksLikeCustomerMailTask(raw, folded)) return false;
  return asksForConmartEmailAddress(raw, folded) || asksHowToEmailConmart(raw, folded);
}
