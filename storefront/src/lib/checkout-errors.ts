import { lookupPin, type PinJudge } from "./read";
import { normalizePhone, validGstin, normalizeGstin } from "./phone";
import { checkoutSchema } from "./validate";

/** Checkout copy stays in this map so it can move into the i18n dictionary later. */
export type CheckoutLang = "en" | "hi" | "hinglish";

export const CHECKOUT_FIELDS = [
  "name",
  "phone",
  "email",
  "address",
  "area",
  "landmark",
  "gstin",
  "note",
  "coupon",
  "pincode",
  "payment",
] as const;

export type CheckoutField = (typeof CHECKOUT_FIELDS)[number];

type Copy = Record<CheckoutLang, string>;

export const CHECKOUT_FIELD_MESSAGES: Record<CheckoutField, Copy> = {
  name: {
    en: "Enter your name (at least 2 letters)",
    hi: "अपना नाम डालें (कम से कम 2 अक्षर)",
    hinglish: "Apna naam daalein (kam se kam 2 letters)",
  },
  phone: {
    en: "Enter a valid 10-digit mobile number",
    hi: "सही 10 अंकों का मोबाइल नंबर डालें",
    hinglish: "Sahi 10-digit mobile number daalein",
  },
  email: {
    en: "Enter a valid email address",
    hi: "सही ईमेल पता डालें",
    hinglish: "Sahi email address daalein",
  },
  address: {
    en: "Enter house/site no. and street (at least 8 characters)",
    hi: "मकान/साइट नंबर और गली डालें (कम से कम 8 अक्षर)",
    hinglish: "House/site no. aur street daalein (kam se kam 8 characters)",
  },
  area: {
    en: "Area can be at most 80 characters",
    hi: "एरिया 80 अक्षर से लंबा नहीं हो सकता",
    hinglish: "Area 80 characters se lamba nahi ho sakta",
  },
  landmark: {
    en: "Landmark can be at most 80 characters",
    hi: "लैंडमार्क 80 अक्षर से लंबा नहीं हो सकता",
    hinglish: "Landmark 80 characters se lamba nahi ho sakta",
  },
  gstin: {
    en: "Enter a valid GSTIN, or leave it blank",
    hi: "सही GSTIN डालें, या खाली छोड़ दें",
    hinglish: "Sahi GSTIN daalein, ya khaali chhod dein",
  },
  note: {
    en: "Note can be at most 300 characters",
    hi: "नोट 300 अक्षर से लंबा नहीं हो सकता",
    hinglish: "Note 300 characters se lamba nahi ho sakta",
  },
  coupon: {
    en: "Coupon can be at most 32 characters",
    hi: "कूपन 32 अक्षर से लंबा नहीं हो सकता",
    hinglish: "Coupon 32 characters se lamba nahi ho sakta",
  },
  pincode: {
    en: "Enter a valid 6-digit pincode",
    hi: "सही 6 अंकों का पिनकोड डालें",
    hinglish: "Sahi 6-digit pincode daalein",
  },
  payment: {
    en: "Choose a payment method",
    hi: "भुगतान का तरीका चुनें",
    hinglish: "Payment method chunein",
  },
};

export const CHECKOUT_SUMMARY: Copy = {
  en: "Check the highlighted fields and try again.",
  hi: "चिह्नित फ़ील्ड जाँचें और फिर कोशिश करें।",
  hinglish: "Highlighted fields check karke dobara try karein.",
};

export const PIN_NOT_SERVICEABLE_MESSAGE: Copy = {
  en: "We don't deliver to this pincode yet.",
  hi: "इस पिनकोड पर अभी डिलीवरी नहीं है।",
  hinglish: "Is pincode par abhi delivery nahi hai.",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PIN_RE = /^[1-9]\d{5}$/;

export function parseCheckoutLang(raw: string | null | undefined): CheckoutLang {
  const value = String(raw || "").trim().toLowerCase();
  if (value === "hi" || value === "hinglish") return value;
  return "en";
}

export function cookieValue(header: string | null | undefined, name: string): string {
  for (const part of String(header || "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

export function checkoutLangFromRequest(request: Request, cookieLang?: string | null): CheckoutLang {
  const header = request.headers.get("x-conmart-lang");
  if (header && header.trim()) return parseCheckoutLang(header);
  return parseCheckoutLang(cookieLang || cookieValue(request.headers.get("cookie"), "cm_lang"));
}

export function checkoutFieldMessage(field: CheckoutField, lang: CheckoutLang): string {
  return CHECKOUT_FIELD_MESSAGES[field][lang] || CHECKOUT_FIELD_MESSAGES[field].en;
}

export function checkoutSummary(lang: CheckoutLang): string {
  return CHECKOUT_SUMMARY[lang] || CHECKOUT_SUMMARY.en;
}

export function pinNotServiceableMessage(lang: CheckoutLang, pin?: PinJudge): string {
  if (pin?.status === "soon") {
    if (lang === "hi") return `${pin.cityName} अभी डिलीवरी के लिए खुला नहीं है।`;
    if (lang === "hinglish") return `${pin.cityName} abhi delivery ke liye open nahi hai.`;
    return `${pin.cityName} is listed, but delivery is not open there yet.`;
  }
  return PIN_NOT_SERVICEABLE_MESSAGE[lang] || PIN_NOT_SERVICEABLE_MESSAGE.en;
}

export function looksLikeRawValidatorMessage(message: string): boolean {
  return /invalid string|must match pattern|too small|too big|invalid enum|zod|regex|\^\[/i.test(message);
}

export function friendlyCustomerMessage(message: string, lang: CheckoutLang = "en"): string {
  if (!message || looksLikeRawValidatorMessage(message)) return checkoutSummary(lang);
  return message;
}

function isCheckoutField(value: string): value is CheckoutField {
  return (CHECKOUT_FIELDS as readonly string[]).includes(value);
}

export type CheckoutFieldErrors = Partial<Record<CheckoutField, string>>;

export type CheckoutInput = {
  name?: string;
  phone?: string;
  email?: string;
  address?: string;
  area?: string;
  landmark?: string;
  gstin?: string;
  note?: string;
  coupon?: string;
  pincode?: string;
  payment?: string;
};

export function fieldErrorsFromZod(issues: { path: PropertyKey[]; message: string }[], lang: CheckoutLang): CheckoutFieldErrors {
  const fieldErrors: CheckoutFieldErrors = {};
  for (const issue of issues) {
    const key = String(issue.path[0] || "");
    if (!isCheckoutField(key) || fieldErrors[key]) continue;
    fieldErrors[key] = checkoutFieldMessage(key, lang);
  }
  return fieldErrors;
}

export function validateCheckoutFields(
  input: CheckoutInput,
  lang: CheckoutLang,
  mode: "web" | "order" | "quote" = "web",
): { ok: true; data: CheckoutInput } | { ok: false; error: string; fieldErrors: CheckoutFieldErrors } {
  const fieldErrors: CheckoutFieldErrors = {};
  const name = String(input.name || "");
  const phone = String(input.phone || "");
  const email = String(input.email || "");
  const address = String(input.address || "");
  const area = String(input.area || "");
  const landmark = String(input.landmark || "");
  const gstin = String(input.gstin || "");
  const note = String(input.note || "");
  const coupon = String(input.coupon || "");
  const pincode = String(input.pincode || "");
  const payment = String(input.payment || (mode === "web" ? "cod" : input.payment || "cod"));

  if (mode !== "quote") {
    const parsed = checkoutSchema.safeParse({
      name,
      phone,
      email,
      address,
      area,
      landmark,
      gstin,
      note,
      coupon,
      pincode,
      payment: payment === "upi" ? "razorpay" : payment,
    });
    if (!parsed.success) Object.assign(fieldErrors, fieldErrorsFromZod(parsed.error.issues, lang));
    if (!fieldErrors.phone && !normalizePhone(phone)) fieldErrors.phone = checkoutFieldMessage("phone", lang);
    if (!fieldErrors.email && email.trim() && (email.trim().length > 120 || !EMAIL_RE.test(email.trim()))) {
      fieldErrors.email = checkoutFieldMessage("email", lang);
    }
    if (!fieldErrors.gstin && gstin.trim() && !validGstin(normalizeGstin(gstin))) {
      fieldErrors.gstin = checkoutFieldMessage("gstin", lang);
    }
    if (mode === "order" && payment && !["cod", "razorpay", "upi", "khata"].includes(payment)) {
      fieldErrors.payment = checkoutFieldMessage("payment", lang);
    }
  } else {
    if (coupon.trim().length > 32) fieldErrors.coupon = checkoutFieldMessage("coupon", lang);
  }

  if (!PIN_RE.test(pincode.replace(/\D/g, "").slice(0, 6)) || !PIN_RE.test(pincode.trim())) {
    fieldErrors.pincode = checkoutFieldMessage("pincode", lang);
  }

  if (Object.keys(fieldErrors).length) {
    return { ok: false, error: checkoutSummary(lang), fieldErrors };
  }
  return {
    ok: true,
    data: { name, phone, email, address, area, landmark, gstin, note, coupon, pincode: pincode.trim(), payment },
  };
}

export function judgeCheckoutPin(
  pincode: string,
  lang: CheckoutLang,
): { ok: true; pin: Extract<PinJudge, { status: "ok" }> } | { ok: false; status: 400 | 422; code: "VALIDATION" | "PIN_NOT_SERVICEABLE"; error: string; fieldErrors: CheckoutFieldErrors } {
  const trimmed = pincode.trim();
  if (!PIN_RE.test(trimmed)) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION",
      error: checkoutSummary(lang),
      fieldErrors: { pincode: checkoutFieldMessage("pincode", lang) },
    };
  }
  const pin = lookupPin(trimmed);
  if (pin.status !== "ok") {
    return {
      ok: false,
      status: 422,
      code: "PIN_NOT_SERVICEABLE",
      error: pinNotServiceableMessage(lang, pin),
      fieldErrors: { pincode: pinNotServiceableMessage(lang, pin) },
    };
  }
  return { ok: true, pin };
}
