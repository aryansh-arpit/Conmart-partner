import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { settings } from "./db/schema";

export const SETTING_DEFAULTS: Record<string, string> = {
  store_name: "CONMART",
  legal_name: "Conmart",
  tagline: "Construction materials, delivered across Lucknow.",
  phone: "+918417900834",
  email: "trade.arpit@gmail.com",
  whatsapp: "918417900834",
  address: "Gomti Nagar, Lucknow, Uttar Pradesh 226010",
  gstin: "",
  state_name: "Uttar Pradesh",
  state_code: "09",
  prices_include_gst: "true",
  default_gst_bps: "1800",
  delivery_gst_bps: "1800",
  delivery_timing: "Fast delivery",
  theme_navy: "#10233f",
  theme_amber: "#e2a008",
  logo_url: "/brand/logo.webp",
  accept_outside_hours: "true",
  accept_orders: "false",
  maintenance_mode: "false",
  maintenance_message: "",
  order_seq: "10000",
  bike_max_load_kg: "50",
  bike_max_cement_bags: "1",
  unassigned_alert_ring_minutes: "10",
  api_guest_checkout: "true",
  tracking_token_days_after_close: "7",
  gps_retention_days: "30",
  gps_stale_minutes: "15",
  distance_fee_engine: "false",
  delivery_fee_engine_enabled: "false",
  delivery_margin_bps: "2000",
  delivery_road_factor: "1.3",
  delivery_rates_provisional: "true",
  delivery_min_fee_paise: "0",
  delivery_round_to_rupee: "false",
  grn_without_po: "true",
  grn_approver_must_differ: "false",
  customer_cancel_before_handover: "true",
  exception_unassigned_minutes: "15",
  exception_due_minutes: "60",
  served_pin_enforcement: "all_lucknow",
  hours_enforced: "false",
  store_hours_open: "",
  store_hours_close: "",
  order_cutoff_text: "",
  capacity_orders_per_hour: "0",
  unloading_note_enabled: "false",
  sms_notifications: "false",
  in_app_notifications: "true",
  vehicle_max_length_cm: "",
  kaarigar_quote_expiry_days: "7",
  wallet_enabled: "true",
  late_fee_waiver_enabled: "true",
  late_fee_waiver_grace_min: "0",
  exchange_rider_fee_paise: "4900",
  address_change_rider_fee_paise: "4900",
  refund_method_en: "",
  refund_method_hi: "",
  refund_method_hinglish: "",
  return_damage_window_hours: "12",
  return_change_of_mind_window_hours: "72",
  sla_alert_emails_enabled: "false",
  sla_ack_pause_minutes: "15",
  sla_digest_cap: "5",
  sla_travel_buffer_minutes: "15",
  alert_cc_support: "",
  alert_cc_sales: "",
  alert_cc_ho: "",
  alert_email_store_manager: "",
  alert_email_warehouse: "",
  alert_email_dispatcher: "",
  alert_email_rider: "",
  alert_email_support: "",
  alert_email_ho: "",
};

export function allSettings(): Record<string, string> {
  const rows = getDb().select().from(settings).all();
  const map = { ...SETTING_DEFAULTS };
  for (const row of rows) map[row.key] = row.value;
  return map;
}

export function getSetting(key: string): string {
  return allSettings()[key] ?? "";
}

export function setSetting(key: string, value: string): void {
  const db = getDb();
  const existing = db.select().from(settings).where(eq(settings.key, key)).get();
  if (existing) db.update(settings).set({ value }).where(eq(settings.key, key)).run();
  else db.insert(settings).values({ key, value }).run();
}

export function flag(key: string): boolean {
  return getSetting(key) === "true";
}

export function intSetting(key: string, fallback = 0): number {
  const value = Number(getSetting(key));
  return Number.isFinite(value) ? value : fallback;
}
