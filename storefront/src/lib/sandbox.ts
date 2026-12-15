import { ordersAccepted } from "./accept-orders";
import { normalizePhone } from "./phone";

type Env = Record<string, string | undefined>;

export function testPhoneSet(env: Env = process.env): Set<string> {
  const phones = new Set<string>();
  for (const part of (env.TEST_PHONE_NUMBERS || "").split(",")) {
    const phone = normalizePhone(part);
    if (phone) phones.add(phone);
  }
  return phones;
}

export function isTestPhone(phone: string | null | undefined, env: Env = process.env): boolean {
  const normalized = normalizePhone(phone || "");
  if (!normalized) return false;
  return testPhoneSet(env).has(normalized);
}

/** Fixed 6-digit OTP for TEST_PHONE_NUMBERS. Null when the env value is missing or not 6 digits. */
export function testOtpCode(env: Env = process.env): string | null {
  const code = (env.TEST_OTP_CODE || "").replace(/\D/g, "");
  return /^\d{6}$/.test(code) ? code : null;
}

export function sandboxOrdersEnabled(env: Env = process.env): boolean {
  return (env.SANDBOX_ORDERS || "").trim().toLowerCase() === "true";
}

/**
 * Live checkout still follows accept_orders.
 * A test phone can place while accept_orders is off only when SANDBOX_ORDERS=true.
 */
export function canPlaceOrder(phone: string | null | undefined, env: Env = process.env): boolean {
  if (ordersAccepted()) return true;
  return sandboxOrdersEnabled(env) && isTestPhone(phone, env);
}
