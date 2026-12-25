import { getSqlite } from "./db";
import { can, type Role } from "./permissions";
import { maintenanceFrom, resolvePaymentFlags, type FeeSlab } from "./phase23";
import { getSetting } from "./settings";
import { SLOT_INVALID } from "./api-messages";
import type { LangMessages } from "./api-errors";

export function loadSlabs(cityId: number): FeeSlab[] {
  return getSqlite()
    .prepare(
      `SELECT basis, min_value as minValue, max_value as maxValue, fee_paise as feePaise, enabled
       FROM delivery_fee_slabs WHERE city_id = ? ORDER BY sort_order, id`,
    )
    .all(cityId) as FeeSlab[];
}

function istToday(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function istMinutesNow(): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const hour = Number(parts.find((part) => part.type === "hour")?.value || 0);
  const minute = Number(parts.find((part) => part.type === "minute")?.value || 0);
  return hour * 60 + minute;
}

function clockMinutes(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec((value || "").trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function resolveSlotFee(
  slotId: number | null | undefined,
  cityId: number,
  date?: string | null,
): { ok: true; fee: number } | { ok: false; code: "SLOT_INVALID"; messages: LangMessages } {
  if (!slotId) return { ok: true, fee: 0 };
  const row = getSqlite()
    .prepare("SELECT city_id as cityId, fee_paise as fee, enabled, start_time as startTime, end_time as endTime FROM delivery_slots WHERE id = ?")
    .get(slotId) as { cityId: number; fee: number; enabled: number; startTime: string; endTime: string } | undefined;
  const day = (date || istToday()).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < istToday()) return { ok: false, code: "SLOT_INVALID", messages: SLOT_INVALID };
  if (!row || !row.enabled || row.cityId !== cityId) return { ok: false, code: "SLOT_INVALID", messages: SLOT_INVALID };
  const cutoff = clockMinutes(row.endTime) ?? clockMinutes(row.startTime);
  if (day === istToday() && cutoff != null && istMinutesNow() >= cutoff) return { ok: false, code: "SLOT_INVALID", messages: SLOT_INVALID };
  return { ok: true, fee: row.fee };
}

export function slotFeePaise(slotId: number | null | undefined, cityId?: number, date?: string | null): number {
  if (!slotId) return 0;
  if (cityId == null) {
    const row = getSqlite()
      .prepare("SELECT fee_paise as fee, enabled FROM delivery_slots WHERE id = ?")
      .get(slotId) as { fee: number; enabled: number } | undefined;
    if (!row || !row.enabled) return 0;
    return row.fee;
  }
  const resolved = resolveSlotFee(slotId, cityId, date);
  return resolved.ok ? resolved.fee : 0;
}

export function customerCouponUses(customerId: number, code: string): number {
  const row = getSqlite()
    .prepare("SELECT COUNT(*) as n FROM orders WHERE customer_id = ? AND coupon_code = ? COLLATE NOCASE AND status != 'cancelled'")
    .get(customerId, code) as { n: number };
  return row.n;
}

export function customerBlocked(customerId: number | null | undefined): boolean {
  if (!customerId) return false;
  const row = getSqlite().prepare("SELECT blocked FROM customers WHERE id = ?").get(customerId) as { blocked: number } | undefined;
  return Boolean(row?.blocked);
}

export function paymentFlags(cityId: number): { cod: boolean; online: boolean } {
  const sqlite = getSqlite();
  const read = (id: number) =>
    sqlite.prepare("SELECT cod_enabled as cod, online_enabled as online FROM payment_toggles WHERE city_id = ?").get(id) as
      | { cod: number; online: number }
      | undefined;
  const site = read(0);
  const city = cityId > 0 ? read(cityId) : undefined;
  return resolvePaymentFlags(
    site ? { cod: Boolean(site.cod), online: Boolean(site.online) } : null,
    city ? { cod: Boolean(city.cod), online: Boolean(city.online) } : null,
  );
}

export function maintenanceState(): { on: boolean; message: string } {
  return maintenanceFrom(getSetting("maintenance_mode"), getSetting("maintenance_message"));
}

export function loadCms(slug: string): { title: string; body: string; seoTitle: string; metaDescription: string } | null {
  const row = getSqlite()
    .prepare("SELECT title, body, seo_title as seoTitle, meta_description as metaDescription FROM cms_pages WHERE slug = ?")
    .get(slug) as { title: string; body: string; seoTitle: string; metaDescription: string } | undefined;
  return row || null;
}

export function loadGrants(staffId: number, role: string): string[] | null {
  if (role === "owner") return null;
  try {
    const sqlite = getSqlite();
    const staffRows = sqlite.prepare("SELECT perm FROM staff_permissions WHERE staff_id = ? ORDER BY perm").all(staffId) as { perm: string }[];
    if (staffRows.length) return staffRows.map((row) => row.perm);
    const roleRows = sqlite.prepare("SELECT perm FROM role_permissions WHERE role = ? ORDER BY perm").all(role) as { perm: string }[];
    if (roleRows.length) return roleRows.map((row) => row.perm);
  } catch {
    return null;
  }
  return null;
}

export function staffCan(user: { id: number; role: Role }, perm: string): boolean {
  return can(user.role, perm, loadGrants(user.id, user.role));
}
