import { t, type Lang } from "../i18n";
import type { MessageKey } from "../i18n/en";

export class OpsError extends Error {
  code: string;

  constructor(code: string) {
    super(code);
    this.name = "OpsError";
    this.code = code;
  }
}

const OPS_ERROR_KEYS: Record<string, MessageKey> = {
  bad_pin: "ops_err_bad_pin",
  locked: "ops_err_locked",
  inactive: "ops_err_inactive",
  no_warehouse: "ops_err_no_warehouse",
  rate: "ops_err_rate",
  not_allowed: "ops_err_not_allowed",
  warehouse: "ops_err_warehouse",
  status: "ops_err_status",
  empty: "ops_err_empty",
  qty: "ops_err_qty",
  supplier: "ops_err_supplier",
  location: "ops_err_location",
  reason: "ops_err_reason",
  scan: "ops_err_scan",
  missing: "ops_err_missing",
  photo: "ops_err_photo",
  idle: "ops_err_idle",
  code_taken: "ops_err_code_taken",
  pin_mismatch: "ops_err_pin_mismatch",
  pin_format: "ops_err_pin_format",
  last_manager: "ops_err_last_manager",
  self: "ops_err_self",
  name: "ops_err_name",
  code: "ops_err_code",
  city: "ops_err_city",
  no_store: "ops_err_no_store",
  store_taken: "ops_err_store_taken",
  no_orders: "ops_err_no_orders",
  order_status: "ops_err_order_status",
  unpaid: "ops_err_unpaid",
  bin: "ops_err_bin",
  bin_stock: "ops_err_bin_stock",
  product_mismatch: "ops_err_product_mismatch",
  scan_needed: "ops_err_scan_needed",
  short_reason: "ops_err_short_reason",
  not_picked: "ops_err_not_picked",
  nothing_picked: "ops_err_nothing_picked",
  short_ack: "ops_err_short_ack",
  weight: "ops_err_weight",
  driver: "ops_err_driver",
  phone: "ops_err_phone",
  vehicle: "ops_err_vehicle",
  same_warehouse: "ops_err_same_warehouse",
  available: "ops_err_available",
  variance_reason: "ops_err_variance_reason",
  negative: "ops_err_negative",
  failed: "ops_err_failed",
};

/** Default stays Hinglish so existing ops screens keep today's wording until a language cookie is set. */
export function opsErrorText(code: string | undefined, lang: Lang = "hinglish"): string {
  if (!code) return "";
  const key = OPS_ERROR_KEYS[code];
  if (key) return t(lang, key);
  return t(lang, "ops_err_failed");
}
