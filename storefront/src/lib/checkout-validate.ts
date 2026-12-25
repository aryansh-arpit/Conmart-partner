import { checkoutText, type CheckoutCopyKey, type CheckoutLang } from "./checkout-copy";
import { normalizeGstin, normalizePhone, validGstin } from "./phone";

export const PIN_RE = /^[1-9]\d{5}$/;
export const ADDRESS_LIMIT = 10;

export type CheckoutField =
  | "name"
  | "phone"
  | "email"
  | "address"
  | "area"
  | "landmark"
  | "gstin"
  | "note"
  | "coupon"
  | "pincode"
  | "payment"
  | "addressId"
  | "label"
  | "lat"
  | "lon";

export type FieldErrors = Partial<Record<CheckoutField, string>>;

export type ParsedCheckout = {
  name: string;
  phone: string;
  email: string;
  address: string;
  area: string;
  landmark: string;
  gstin: string;
  note: string;
  coupon: string;
  pincode: string;
  payment: "cod" | "razorpay" | "khata" | "upi";
  addressId: number | null;
  saveAddress: boolean;
};

const FIELD_KEYS: Record<CheckoutField, CheckoutCopyKey> = {
  name: "err_name",
  phone: "err_phone",
  email: "err_email",
  address: "err_address",
  area: "err_area",
  landmark: "err_landmark",
  gstin: "err_gstin",
  note: "err_note",
  coupon: "err_coupon",
  pincode: "err_pincode",
  payment: "err_payment",
  addressId: "err_address_id",
  label: "err_label",
  lat: "err_lat",
  lon: "err_lon",
};

const RAW_ZOD = /invalid string|must match pattern|too small|too big|invalid enum|invalid_type|expected string|zod/i;

export function asCheckoutLang(value: string | null | undefined): CheckoutLang {
  if (value === "hi" || value === "hinglish" || value === "en") return value;
  return "en";
}

export function friendlyFieldMessage(field: CheckoutField, lang: string = "en"): string {
  return checkoutText(asCheckoutLang(lang), FIELD_KEYS[field]);
}

export function looksLikeRawValidation(message: string): boolean {
  return RAW_ZOD.test(message) || /\/\^\[1-9\]/.test(message);
}

export function sanitizeCustomerError(message: string, lang: string = "en"): string {
  if (!message) return checkoutText(asCheckoutLang(lang), "err_form");
  if (looksLikeRawValidation(message)) return checkoutText(asCheckoutLang(lang), "err_pincode");
  return message;
}

function emailOk(value: string): boolean {
  if (!value) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 120;
}

function paymentOf(value: string, allowUpi: boolean): ParsedCheckout["payment"] | null {
  if (!value || value === "cod") return "cod";
  if (value === "razorpay" || value === "khata") return value;
  if (value === "upi" && allowUpi) return "upi";
  return null;
}

function present(input: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(input, key) && input[key] != null && String(input[key]).trim() !== "";
}

export function validateCheckoutFields(
  input: Record<string, unknown>,
  options?: { lang?: string; requirePhone?: boolean; allowUpi?: boolean; requireAddress?: boolean },
): { ok: true; data: ParsedCheckout } | { ok: false; error: string; fieldErrors: FieldErrors } {
  const lang = asCheckoutLang(options?.lang);
  const fieldErrors: FieldErrors = {};
  const name = String(input.name || "").trim();
  const phoneRaw = String(input.phone || "").trim();
  const email = String(input.email || "").trim();
  const address = String(input.address || "").trim();
  const area = String(input.area || "").trim();
  const landmark = String(input.landmark || "").trim();
  const gstin = normalizeGstin(String(input.gstin || ""));
  const note = String(input.note || "").trim();
  const coupon = String(input.coupon || "").trim();
  const pincode = String(input.pincode || "").replace(/\D/g, "").slice(0, 6);
  const paymentRaw = String(input.payment || input.paymentMethod || "cod").trim();
  const addressIdRaw = input.addressId;
  const addressId = addressIdRaw == null || addressIdRaw === "" ? null : Number(addressIdRaw);
  if (name.length < 2 || name.length > 80) fieldErrors.name = friendlyFieldMessage("name", lang);
  const phone = normalizePhone(phoneRaw);
  if (options?.requirePhone !== false && !phone) fieldErrors.phone = friendlyFieldMessage("phone", lang);
  if (!emailOk(email)) fieldErrors.email = friendlyFieldMessage("email", lang);
  if (options?.requireAddress !== false && (address.length < 8 || address.length > 300)) fieldErrors.address = friendlyFieldMessage("address", lang);
  if (area.length > 80) fieldErrors.area = friendlyFieldMessage("area", lang);
  if (landmark.length > 80) fieldErrors.landmark = friendlyFieldMessage("landmark", lang);
  if (gstin && (!validGstin(gstin) || gstin.length > 15)) fieldErrors.gstin = friendlyFieldMessage("gstin", lang);
  if (note.length > 300) fieldErrors.note = friendlyFieldMessage("note", lang);
  if (coupon.length > 32) fieldErrors.coupon = friendlyFieldMessage("coupon", lang);
  if (!PIN_RE.test(pincode)) fieldErrors.pincode = friendlyFieldMessage("pincode", lang);
  const payment = paymentOf(paymentRaw, options?.allowUpi !== false);
  if (!payment) fieldErrors.payment = friendlyFieldMessage("payment", lang);
  if (addressId != null && (!Number.isInteger(addressId) || addressId <= 0)) fieldErrors.addressId = friendlyFieldMessage("addressId", lang);
  const keys = Object.keys(fieldErrors) as CheckoutField[];
  if (keys.length) {
    return { ok: false, error: fieldErrors[keys[0]] || checkoutText(lang, "err_form"), fieldErrors };
  }
  return {
    ok: true,
    data: {
      name,
      phone: phone || phoneRaw,
      email,
      address,
      area,
      landmark,
      gstin,
      note,
      coupon,
      pincode,
      payment: payment || "cod",
      addressId: addressId && Number.isInteger(addressId) ? addressId : null,
      saveAddress: input.saveAddress === false || input.saveAddress === "false" ? false : true,
    },
  };
}

export function validateQuotePin(pincodeRaw: string, lang: string = "en"): { ok: true; pincode: string } | { ok: false; error: string; fieldErrors: FieldErrors } {
  const pincode = String(pincodeRaw || "").replace(/\D/g, "").slice(0, 6);
  if (!PIN_RE.test(pincode)) {
    const message = friendlyFieldMessage("pincode", lang);
    return { ok: false, error: message, fieldErrors: { pincode: message } };
  }
  return { ok: true, pincode };
}

export function validateProfilePatch(
  input: Record<string, unknown>,
  lang: string = "en",
): { ok: true; data: { name?: string; email?: string; gstin?: string } } | { ok: false; error: string; fieldErrors: FieldErrors } {
  const fieldErrors: FieldErrors = {};
  const data: { name?: string; email?: string; gstin?: string } = {};
  if (present(input, "name") || input.name === "") {
    const name = String(input.name || "").trim();
    if (name.length < 2 || name.length > 80) fieldErrors.name = friendlyFieldMessage("name", lang);
    else data.name = name;
  }
  if (Object.prototype.hasOwnProperty.call(input, "email")) {
    const email = String(input.email || "").trim();
    if (!emailOk(email)) fieldErrors.email = friendlyFieldMessage("email", lang);
    else data.email = email;
  }
  if (Object.prototype.hasOwnProperty.call(input, "gstin")) {
    const gstin = normalizeGstin(String(input.gstin || ""));
    if (gstin && !validGstin(gstin)) fieldErrors.gstin = friendlyFieldMessage("gstin", lang);
    else data.gstin = gstin;
  }
  const keys = Object.keys(fieldErrors) as CheckoutField[];
  if (keys.length) return { ok: false, error: fieldErrors[keys[0]] || checkoutText(asCheckoutLang(lang), "err_form"), fieldErrors };
  return { ok: true, data };
}

export function validateAddressBody(
  input: Record<string, unknown>,
  options?: { lang?: string; partial?: boolean; current?: { name: string; phone: string; address: string; pincode: string } },
):
  | { ok: true; data: { label?: string; name?: string; phone?: string; address?: string; area?: string; landmark?: string; pincode?: string; lat?: number | null; lon?: number | null; isDefault?: boolean } }
  | { ok: false; error: string; fieldErrors: FieldErrors } {
  const lang = asCheckoutLang(options?.lang);
  const partial = Boolean(options?.partial);
  const fieldErrors: FieldErrors = {};
  const data: { label?: string; name?: string; phone?: string; address?: string; area?: string; landmark?: string; pincode?: string; lat?: number | null; lon?: number | null; isDefault?: boolean } = {};
  const need = (key: string) => !partial || Object.prototype.hasOwnProperty.call(input, key);

  if (need("label") || input.label != null) {
    const label = String(input.label || "").trim();
    if (label.length > 30) fieldErrors.label = friendlyFieldMessage("label", lang);
    else data.label = label;
  }
  if (need("name")) {
    const name = String(input.name ?? options?.current?.name ?? "").trim();
    if (name.length < 2 || name.length > 80) fieldErrors.name = friendlyFieldMessage("name", lang);
    else data.name = name;
  }
  if (need("phone")) {
    const phone = normalizePhone(String(input.phone ?? options?.current?.phone ?? ""));
    if (!phone) fieldErrors.phone = friendlyFieldMessage("phone", lang);
    else data.phone = phone;
  }
  if (need("address")) {
    const address = String(input.address ?? options?.current?.address ?? "").trim();
    if (address.length < 8 || address.length > 300) fieldErrors.address = friendlyFieldMessage("address", lang);
    else data.address = address;
  }
  if (need("area") || input.area != null) {
    const area = String(input.area || "").trim();
    if (area.length > 80) fieldErrors.area = friendlyFieldMessage("area", lang);
    else data.area = area;
  }
  if (need("landmark") || input.landmark != null) {
    const landmark = String(input.landmark || "").trim();
    if (landmark.length > 80) fieldErrors.landmark = friendlyFieldMessage("landmark", lang);
    else data.landmark = landmark;
  }
  if (need("pincode")) {
    const pincode = String(input.pincode ?? options?.current?.pincode ?? "").replace(/\D/g, "").slice(0, 6);
    if (!PIN_RE.test(pincode)) fieldErrors.pincode = friendlyFieldMessage("pincode", lang);
    else data.pincode = pincode;
  }
  if (Object.prototype.hasOwnProperty.call(input, "lat")) {
    if (input.lat == null || input.lat === "") data.lat = null;
    else if (!Number.isFinite(Number(input.lat))) fieldErrors.lat = friendlyFieldMessage("lat", lang);
    else data.lat = Number(input.lat);
  }
  if (Object.prototype.hasOwnProperty.call(input, "lon")) {
    if (input.lon == null || input.lon === "") data.lon = null;
    else if (!Number.isFinite(Number(input.lon))) fieldErrors.lon = friendlyFieldMessage("lon", lang);
    else data.lon = Number(input.lon);
  }
  if (Object.prototype.hasOwnProperty.call(input, "isDefault")) data.isDefault = input.isDefault === true || input.isDefault === "true" || input.isDefault === 1;
  const keys = Object.keys(fieldErrors) as CheckoutField[];
  if (keys.length) return { ok: false, error: fieldErrors[keys[0]] || checkoutText(lang, "err_form"), fieldErrors };
  return { ok: true, data };
}

export function pinNotServiceableMessage(pincode: string, lang: string = "en"): string {
  return checkoutText(asCheckoutLang(lang), "pincode_no", { pin: pincode });
}
