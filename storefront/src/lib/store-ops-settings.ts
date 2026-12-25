import { getSetting, intSetting } from "./settings";
import { getSqlite } from "./db";
import type { LangMessages } from "./api-errors";

export const DELIVERY_ACROSS_LUCKNOW = "Delivery across Lucknow, anywhere";

export const HOURS_CLOSED: LangMessages = {
  en: "The store is not taking orders at this hour.",
  hi: "इस समय स्टोर ऑर्डर नहीं ले रहा है।",
  hinglish: "Is time store order nahi le raha.",
};

export const CAPACITY_FULL: LangMessages = {
  en: "The store has reached its order capacity for this hour. Please try again later.",
  hi: "इस घंटे की ऑर्डर क्षमता पूरी हो गई है। कृपया बाद में कोशिश करें।",
  hinglish: "Is ghante ki order capacity poori ho gayi hai. Baad mein try karein.",
};

export function servedPinEnforcement(): string {
  return (getSetting("served_pin_enforcement") || "all_lucknow").trim() || "all_lucknow";
}

export function allLucknowOpen(): boolean {
  return servedPinEnforcement() === "all_lucknow";
}

export function isLucknowPin(code: string): boolean {
  return /^(226|227)\d{3}$/.test(code);
}

export function hoursEnforced(): boolean {
  return getSetting("hours_enforced") === "true";
}

export function cutoffText(): string {
  return (getSetting("order_cutoff_text") || "").trim();
}

export function unloadingNoteEnabled(): boolean {
  return getSetting("unloading_note_enabled") === "true";
}

export function smsNotificationsOn(): boolean {
  return getSetting("sms_notifications") === "true";
}

export function inAppNotificationsOn(): boolean {
  return getSetting("in_app_notifications") !== "false";
}

export function vehicleMaxLengthCm(vehicleClass: string): number {
  const raw = (getSetting("vehicle_max_length_cm") || "").trim();
  if (!raw) return 0;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const value = Number(parsed[vehicleClass] ?? parsed.default ?? 0);
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? value : 0;
  }
}

function minutesNowIst(now = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === "hour")?.value || 0);
  const minute = Number(parts.find((part) => part.type === "minute")?.value || 0);
  return hour * 60 + minute;
}

function parseHm(value: string): number | null {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

export function hoursBlock(now = new Date()): LangMessages | null {
  if (!hoursEnforced()) return null;
  const open = parseHm(getSetting("store_hours_open"));
  const close = parseHm(getSetting("store_hours_close"));
  if (open == null || close == null) return null;
  const nowMin = minutesNowIst(now);
  const inside = open <= close ? nowMin >= open && nowMin < close : nowMin >= open || nowMin < close;
  return inside ? null : HOURS_CLOSED;
}

export function capacityBlock(now = new Date()): LangMessages | null {
  const cap = intSetting("capacity_orders_per_hour", 0);
  if (cap <= 0) return null;
  const since = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  const row = getSqlite()
    .prepare("SELECT COUNT(*) as n FROM orders WHERE created_at >= ? AND COALESCE(is_test, 0) = 0 AND status != 'cancelled'")
    .get(since) as { n: number };
  return row.n >= cap ? CAPACITY_FULL : null;
}

export function checkoutOpsBlock(now = new Date()): { code: string; messages: LangMessages } | null {
  const hours = hoursBlock(now);
  if (hours) return { code: "HOURS_CLOSED", messages: hours };
  const capacity = capacityBlock(now);
  if (capacity) return { code: "CAPACITY_FULL", messages: capacity };
  return null;
}

export function publicOpsConfig() {
  return {
    deliveryCopy: DELIVERY_ACROSS_LUCKNOW,
    servedPinEnforcement: servedPinEnforcement(),
    hoursEnforced: hoursEnforced(),
    hoursOpen: getSetting("store_hours_open") || "",
    hoursClose: getSetting("store_hours_close") || "",
    cutoffText: cutoffText(),
    capacityOrdersPerHour: intSetting("capacity_orders_per_hour", 0),
    unloadingNoteEnabled: unloadingNoteEnabled(),
    smsNotifications: smsNotificationsOn(),
    inAppNotifications: inAppNotificationsOn(),
  };
}
