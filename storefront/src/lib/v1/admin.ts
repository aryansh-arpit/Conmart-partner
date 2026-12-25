import { NextResponse } from "next/server";
import { ordersAccepted, acceptOrdersLockedOff } from "../accept-orders";
import { adminFromBearer, bearerToken, loginAdmin, revokeAdminToken, type AdminPrincipal } from "../admin-api-auth";
import {
  assignDeliveryPartner,
  cancelOrderRecord,
  likeContains,
  loadDashboard,
  orderTimeline,
  saveCategoryRecord,
  setVariantPrice,
} from "../admin-phase1";
import { setStoreInventory } from "../admin-stock";
import { getSqlite, nowIso } from "../db";
import { VEHICLE_MAX_KG, isVehicle, type VehicleType } from "../fleet";
import { parseRupees } from "../money";
import { audit } from "../notify";
import { scheduleOrderStatusPush } from "../push";
import { dispatchAfterConfirm } from "../confirm-dispatch";
import { assignErrorMessage, assignErrorMessages, isAssignErrorCode, type AssignErrorCode } from "../assign-errors";
import { riderRequiredBlock } from "../rider-required";
import { syncFromCommerce } from "../order-status-sync";
import { asCheckoutLang } from "../checkout-validate";
import { scheduleRiderHooterStop, scheduleStaffHooterStartIfUnassigned, scheduleStaffHooterStopIfPlaced } from "../fcm-hooter";
import { adminScopeFromLogin, parseDeviceId, parseRegisterBody, removeFcmToken, saveFcmToken, normalizeFcmToken } from "../fcm-tokens";
import { clientIpFromHeaders, rateLimit } from "../security";
import { ORDER_STATUSES, type OrderStatus, allowedTargets } from "../permissions";
import { cashInHand } from "../phase23";
import { markCodSettled, riderCashRows } from "../cod-collection";
import { requestLang } from "../api-lang";
import { listRefunds } from "../refunds";
import { assertOrderScope } from "../order-scope";
import {
  fleetRows,
  gstReport,
  kaarigarRows,
  listPaymentToggles,
  openDispatchWork,
  recordKaarigarPayout,
  ruleFor,
  salesReport,
  saveAutoRule,
  saveFeeSlab,
  saveKaarigar,
  savePaymentToggle,
} from "../phase23-data";
import { loadSlabs, maintenanceState, staffCan } from "../phase23-read";
import { alertsJson, listStaffAlerts, readAlertCursor, staffAlertScopeForAdmin } from "../order-alerts";
import { hashPin, saveRiderRecord } from "../rider-auth";
import { allSettings, setSetting } from "../settings";
import { createTrip, finalizeTrip, listTrips, previewTrip, setDeliveryFeeEngineEnabled } from "../delivery-fee";
import { autoGroupProducts, autoGroupSummary } from "../catalog/auto-group";
import { uniqueSlug } from "../slug";
import { listAdminSupport, updateSupportCase } from "../support-cases";
import { recordRiderPayout } from "../rider-ledger";
import { apiLangError } from "../api-errors";

const CMS_PAGES: [string, string][] = [
  ["privacy", "Privacy Policy"],
  ["terms", "Terms & Conditions"],
  ["refunds", "Return / Refund Policy"],
  ["shipping", "Shipping Policy"],
  ["about", "About Us"],
  ["contact", "Contact"],
];

const SETTING_KEYS = new Set([
  "store_name",
  "legal_name",
  "tagline",
  "phone",
  "email",
  "whatsapp",
  "address",
  "gstin",
  "state_name",
  "state_code",
  "prices_include_gst",
  "default_gst_bps",
  "delivery_gst_bps",
  "delivery_timing",
  "theme_navy",
  "theme_amber",
  "logo_url",
  "accept_outside_hours",
  "accept_orders",
  "maintenance_mode",
  "maintenance_message",
  "distance_fee_engine",
  "delivery_fee_engine_enabled",
  "delivery_margin_bps",
  "delivery_road_factor",
  "delivery_rates_provisional",
  "delivery_min_fee_paise",
  "delivery_round_to_rupee",
  "served_pin_enforcement",
  "hours_enforced",
  "store_hours_open",
  "store_hours_close",
  "order_cutoff_text",
  "capacity_orders_per_hour",
  "unloading_note_enabled",
  "sms_notifications",
  "in_app_notifications",
  "vehicle_max_length_cm",
  "wallet_enabled",
  "late_fee_waiver_enabled",
  "late_fee_waiver_grace_min",
  "exchange_rider_fee_paise",
  "address_change_rider_fee_paise",
  "return_damage_window_hours",
  "return_change_of_mind_window_hours",
  "refund_method_en",
  "refund_method_hi",
  "refund_method_hinglish",
  "sla_alert_emails_enabled",
  "sla_ack_pause_minutes",
  "sla_digest_cap",
  "sla_travel_buffer_minutes",
  "alert_cc_support",
  "alert_cc_sales",
  "alert_cc_ho",
  "alert_email_store_manager",
  "alert_email_warehouse",
  "alert_email_dispatcher",
  "alert_email_rider",
  "alert_email_support",
  "alert_email_ho",
]);

function ok(data: unknown, status = 200) {
  return NextResponse.json({ ok: true, data }, { status });
}

function fail(code: string, message: string, status: number) {
  return NextResponse.json({ ok: false, error: { code, message } }, { status });
}

function guard(user: AdminPrincipal | null, perm: string): Response | AdminPrincipal {
  if (!user) return fail("unauthorized", "Sign in required.", 401);
  if (!staffCan(user, perm)) return fail("forbidden", "That section is not on your role.", 403);
  return user;
}

function isResponse(value: Response | AdminPrincipal): value is Response {
  return value instanceof Response;
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > 1_000_000) throw new Error("too_large");
  if (!text.trim()) return {};
  const value = JSON.parse(text) as unknown;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("JSON body must be an object.");
  return value as Record<string, unknown>;
}

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function flag(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (value === 1 || value === "1" || value === "true") return true;
  if (value === 0 || value === "0" || value === "false") return false;
  return undefined;
}

function positiveId(value: string | undefined): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 0;
}

type CityRow = { id: number; slug: string; name: string; enabled: number };
type StoreRow = { id: number; slug: string; name: string; cityId: number };
type Scope = { cityId: number; storeId: number; city: CityRow | null; store: StoreRow | null };

function resolveScope(url: URL, body: Record<string, unknown> = {}): Scope | { error: string; status: number } {
  const sqlite = getSqlite();
  const rawCity = String(url.searchParams.get("city") || body.city || body.citySlug || "").trim();
  const storeRaw = url.searchParams.get("storeId") || url.searchParams.get("store") || body.storeId || body.store;
  const storeId = num(storeRaw);
  let city: CityRow | null = null;
  if (rawCity) {
    if (/^\d+$/.test(rawCity)) {
      city = sqlite.prepare("SELECT id, slug, name, enabled FROM cities WHERE id = ?").get(Number(rawCity)) as CityRow | undefined || null;
    } else {
      const slug = rawCity.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40);
      city = sqlite.prepare("SELECT id, slug, name, enabled FROM cities WHERE slug = ?").get(slug) as CityRow | undefined || null;
    }
    if (!city) return { error: "That city is not in the directory.", status: 404 };
  }
  let store: StoreRow | null = null;
  if (storeId) {
    store = sqlite.prepare("SELECT id, slug, name, city_id as cityId FROM stores WHERE id = ?").get(storeId) as StoreRow | undefined || null;
    if (!store) return { error: "That store was not found.", status: 404 };
    if (city && store.cityId !== city.id) return { error: "That store is not in this city.", status: 400 };
    if (!city) city = sqlite.prepare("SELECT id, slug, name, enabled FROM cities WHERE id = ?").get(store.cityId) as CityRow | null;
  }
  return { cityId: city?.id || 0, storeId: store?.id || 0, city, store };
}

function scopeError(scope: Scope | { error: string; status: number }): scope is { error: string; status: number } {
  return "error" in scope;
}

function logChange(user: AdminPrincipal, action: string, entity: string, entityId: string, detail: string) {
  audit(user.id, action, entity, entityId, detail);
}

export async function handleAdminApi(request: Request, parts: string[]): Promise<Response> {
  try {
    return await routeAdmin(request, parts);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "too_large") return fail("payload_too_large", "Request is too large.", 413);
    if (message.includes("JSON")) return fail("invalid_json", "Request body must be JSON.", 400);
    console.error("admin api failed", message || "error");
    return fail("error", "Could not complete that request.", 500);
  }
}

async function routeAdmin(request: Request, parts: string[]): Promise<Response> {
  const method = request.method.toUpperCase();
  const url = new URL(request.url);
  const head = parts[0] || "";

  if (method === "POST" && head === "auth" && parts[1] === "login") {
    const body = await readJson(request);
    const result = await loginAdmin(body);
    if (!result.ok) return fail(result.code, result.error, result.status);
    return ok({ token: result.token, admin: result.admin });
  }

  const user = adminFromBearer(request);

  if (head === "auth" && parts[1] === "me" && method === "GET") {
    if (!user) return fail("unauthorized", "Sign in required.", 401);
    return ok({ admin: { id: user.id, name: user.name, email: user.email, role: user.role, permissions: user.permissions } });
  }

  if (head === "auth" && parts[1] === "logout" && method === "POST") {
    const token = bearerToken(request);
    if (!token) return fail("unauthorized", "Sign in required.", 401);
    revokeAdminToken(token);
    if (user) logChange(user, "logout", "staff", String(user.id), "admin-api");
    return ok({ loggedOut: true });
  }

  if (!user) return fail("unauthorized", "Sign in required.", 401);

  if ((method === "POST" || method === "DELETE") && head === "push-tokens" && parts.length === 1) {
    const header = request.headers.get("authorization") || "";
    if (!/^Bearer\s+\S+/i.test(header)) return fail("unauthorized", "Sign in required.", 401);
    return await adminPushTokens(user, request, method === "DELETE");
  }
  if (method === "GET" && head === "alerts" && parts.length === 1) return staffAlerts(user, url);
  if (method === "GET" && head === "dashboard" && parts.length === 1) return dashboard(user, url);
  if (method === "GET" && head === "reports" && parts.length === 1) return reports(user, url);
  if (head === "orders" && parts.length === 1 && method === "GET") return orderList(user, url);
  if (head === "orders" && parts.length === 2 && method === "GET") return orderDetail(user, positiveId(parts[1]));
  if (head === "orders" && parts[2] === "status" && method === "PATCH") return orderStatus(user, positiveId(parts[1]), await readJson(request), request);
  if (head === "orders" && parts[2] === "assign" && method === "POST") return orderAssign(user, positiveId(parts[1]), await readJson(request), request);
  if (head === "orders" && parts[2] === "refund" && method === "POST") return orderRefund(user, positiveId(parts[1]), await readJson(request), request);
  if (head === "orders" && parts[2] === "delivery-fee" && parts[3] === "waive" && method === "POST") return orderFeeWaive(user, positiveId(parts[1]), await readJson(request), request);
  if (head === "orders" && parts[2] === "delivery-fee" && parts[3] === "reverse" && method === "POST") return orderFeeReverse(user, positiveId(parts[1]), await readJson(request), request);
  if (head === "orders" && parts[2] === "refunds" && method === "GET") return orderRefunds(user, positiveId(parts[1]));
  if (head === "customers" && parts[2] === "wallet" && parts.length === 3 && method === "GET") return customerWallet(user, positiveId(parts[1]), url);
  if (head === "customers" && parts[2] === "wallet" && parts[3] === "adjust" && method === "POST") return customerWalletAdjust(user, positiveId(parts[1]), await readJson(request), request);
  if (head === "orders" && parts[2] === "handover" && method === "POST") return orderHandover(user, positiveId(parts[1]), await readJson(request), request);
  if (head === "orders" && parts[2] === "returns" && parts[3] === "receive" && method === "POST") return orderReturnReceive(user, positiveId(parts[1]), await readJson(request));
  if (head === "exceptions" && parts.length === 1 && method === "GET") return exceptionList(user);
  if (head === "exceptions" && parts[2] === "assign" && method === "POST") return exceptionAssign(user, positiveId(parts[1]), await readJson(request));
  if (head === "sla-alerts" && parts.length === 1 && method === "GET") return slaAlertList(user);
  if (head === "sla-alerts" && parts[2] === "ack" && method === "POST") return slaAlertAck(user, positiveId(parts[1]), await readJson(request));
  if (head === "sla-alerts" && parts[2] === "resolve" && method === "POST") return slaAlertResolve(user, positiveId(parts[1]));
  if (head === "orders" && parts[2] === "pod-otp" && parts[3] === "unlock" && method === "POST") return orderPodOtpUnlock(user, positiveId(parts[1]));
  if (head === "products" && parts[1] === "auto-group" && (method === "POST" || method === "GET")) return autoGroupAdmin(user, method === "GET" || url.searchParams.get("dryRun") === "1", method === "POST" ? await readJson(request) : {});
  if (head === "products" && parts.length === 2 && method === "PATCH") return patchProduct(user, positiveId(parts[1]), url, await readJson(request));
  if (head === "categories" && parts.length === 2 && method === "PATCH") return patchCategory(user, positiveId(parts[1]), await readJson(request));
  if (head === "riders" && parts.length === 1 && method === "GET") return riderList(user, url);
  if (head === "riders" && parts.length === 1 && method === "POST") return riderCreate(user, await readJson(request));
  if (head === "riders" && parts[1] === "settlements" && parts.length === 2 && method === "GET") return riderSettlements(user, url);
  if (head === "riders" && parts.length === 2 && method === "PATCH") return riderPatch(user, positiveId(parts[1]), await readJson(request));
  if (head === "riders" && parts[2] === "pin" && method === "POST") return riderPin(user, positiveId(parts[1]), await readJson(request));
  if (head === "riders" && parts[2] === "settle" && method === "POST") return riderSettle(user, positiveId(parts[1]), await readJson(request), request);
  if (head === "riders" && parts[2] === "cod-ledger" && method === "GET") return riderCodLedger(user, positiveId(parts[1]));
  if (head === "auto-dispatch" && parts.length === 1 && method === "GET") return autoDispatchGet(user, url);
  if (head === "auto-dispatch" && parts.length === 1 && method === "PATCH") return autoDispatchPatch(user, url, await readJson(request));
  if (head === "kaarigar" && parts.length === 1 && method === "GET") return kaarigarList(user, url);
  if (head === "kaarigar" && parts.length === 1 && method === "POST") return kaarigarCreate(user, await readJson(request));
  if (head === "kaarigar" && parts.length === 2 && method === "PATCH") return kaarigarPatch(user, positiveId(parts[1]), await readJson(request));
  if (head === "cms" && parts.length === 1 && method === "GET") return cmsList(user);
  if (head === "cms" && parts.length === 2 && method === "PATCH") return cmsPatch(user, parts[1], await readJson(request));
  if (head === "banners" && parts.length === 1 && method === "GET") return bannerList(user);
  if (head === "banners" && parts.length === 1 && method === "POST") return bannerCreate(user, await readJson(request));
  if (head === "banners" && parts.length === 2 && method === "PATCH") return bannerPatch(user, positiveId(parts[1]), await readJson(request));
  if (head === "settings" && parts.length === 1 && method === "GET") return settingsGet(user);
  if (head === "settings" && parts.length === 1 && method === "PATCH") return settingsPatch(user, await readJson(request));
  if (head === "trips" && parts.length === 1 && method === "GET") return tripList(user, url);
  if (head === "trips" && parts.length === 1 && method === "POST") return tripCreate(user, await readJson(request));
  if (head === "trips" && parts[2] === "finalize" && method === "POST") return tripFinalize(user, positiveId(parts[1]));
  if (head === "support" && parts.length === 1 && method === "GET") return supportList(user);
  if (head === "support" && parts.length === 2 && method === "POST") return supportUpdate(user, positiveId(parts[1]), await readJson(request));
  if (head === "riders" && parts[2] === "payout" && method === "POST") return await riderPayout(user, positiveId(parts[1]), await readJson(request), request);
  if (head === "warehouses" && parts.length === 1 && method === "GET") return warehouseList(user);
  if (head === "warehouses" && parts.length === 1 && method === "POST") return warehouseCreate(user, await readJson(request));

  return fail("not_found", "That API path does not exist.", 404);
}

async function adminPushTokens(user: AdminPrincipal, request: Request, remove: boolean): Promise<Response> {
  const gate = staffCan(user, "orders.read") || staffCan(user, "ops") || staffCan(user, "orders.accept") ? user : guard(user, "orders.read");
  if (isResponse(gate)) return gate;
  const ip = clientIpFromHeaders(request.headers);
  if (!rateLimit(`fcm-admin-token:${ip}`, 60, 15 * 60 * 1000)) return fail("rate", "Too many attempts.", 429);
  if (!rateLimit(`fcm-admin-token:account:${gate.id}`, 40, 60 * 60 * 1000)) return fail("rate", "Too many attempts.", 429);
  let body: Record<string, unknown>;
  try {
    body = await readJson(request);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "too_large") return fail("payload_too_large", "Request is too large.", 413);
    return fail("invalid_json", "Request body must be JSON.", 400);
  }
  if (remove) {
    const token = normalizeFcmToken(body.token);
    if (!token) return fail("invalid", "token must be an FCM registration token.", 400);
    if (body.deviceId != null && body.deviceId !== "" && !parseDeviceId(body.deviceId)) return fail("invalid", "deviceId must be a UUID.", 400);
    const removed = removeFcmToken({ token, staffId: gate.id, riderId: null, app: "admin" });
    return ok({ removed });
  }
  const parsed = parseRegisterBody(body, "admin");
  if (!parsed.ok) return fail("invalid", parsed.error, 400);
  const scope = adminScopeFromLogin(gate.storeId);
  const saved = saveFcmToken({
    ...parsed.value,
    staffId: gate.id,
    riderId: null,
    storeId: scope.storeId,
    cityId: scope.cityId,
  });
  if (!saved.ok) return fail(saved.code, saved.error, saved.code === "unauthorized" ? 401 : 400);
  return ok({
    app: "admin",
    platform: "android",
    transport: "fcm",
    deviceId: parsed.value.deviceId,
    storeId: scope.storeId,
    cityId: scope.cityId,
  });
}

function staffAlerts(user: AdminPrincipal, url: URL) {
  const gate = staffCan(user, "orders.read") || staffCan(user, "ops") || staffCan(user, "orders.accept") ? user : guard(user, "orders.read");
  if (isResponse(gate)) return gate;
  const scope = resolveScope(url);
  if (scopeError(scope)) return fail("city", scope.error, scope.status);
  if (gate.storeId && scope.storeId && scope.storeId !== gate.storeId) return fail("forbidden", "That store is outside your account.", 403);
  const data = listStaffAlerts(
    staffAlertScopeForAdmin({ staffStoreId: gate.storeId, cityId: scope.cityId, storeId: scope.storeId }),
    readAlertCursor(url),
  );
  return alertsJson(data);
}

function dashboard(user: AdminPrincipal, url: URL) {
  const gate = guard(user, "dashboard");
  if (isResponse(gate)) return gate;
  const scope = resolveScope(url);
  if (scopeError(scope)) return fail("city", scope.error, scope.status);
  const scopedStore = gate.storeId || scope.storeId;
  const scopedCity = gate.storeId ? 0 : scope.cityId;
  const data = loadDashboard({ preset: "today", from: "", to: "", cityId: scopedCity, storeId: scopedStore });
  const sqlite = getSqlite();
  const live = sqlite
    .prepare(
      `SELECT
         SUM(CASE WHEN status IN ('placed','confirmed','packing','packed','dispatched','picked_up','out_for_delivery') THEN 1 ELSE 0 END) as pending,
         SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) as delivered
       FROM orders WHERE COALESCE(is_test, 0) = 0 AND (? = 0 OR city_id = ?) AND (? = 0 OR store_id = ?)`,
    )
    .get(scopedCity, scopedCity, scopedStore, scopedStore) as { pending: number | null; delivered: number | null };
  const catalog = sqlite
    .prepare(
      `SELECT
         COUNT(*) as products,
         SUM(CASE WHEN deleted_at IS NULL AND enabled = 1 THEN 1 ELSE 0 END) as active,
         SUM(CASE WHEN deleted_at IS NOT NULL THEN 1 ELSE 0 END) as archived,
         SUM(CASE WHEN deleted_at IS NULL AND enabled = 0 THEN 1 ELSE 0 END) as inactive,
         SUM(CASE WHEN deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM product_images i WHERE i.product_id = products.id) THEN 1 ELSE 0 END) as missingImages
       FROM products`,
    )
    .get() as { products: number; active: number | null; archived: number | null; inactive: number | null; missingImages: number | null };
  const recent = sqlite
    .prepare(
      `SELECT o.id, o.number, o.status, o.total_paise as totalPaise, o.created_at as createdAt,
              COALESCE(NULLIF(o.guest_name, ''), cu.name, '') as customerName,
              c.slug as citySlug, c.name as cityName
       FROM orders o JOIN cities c ON c.id = o.city_id LEFT JOIN customers cu ON cu.id = o.customer_id
       WHERE COALESCE(o.is_test, 0) = 0 AND (? = 0 OR o.city_id = ?) AND (? = 0 OR o.store_id = ?)
       ORDER BY o.id DESC LIMIT 8`,
    )
    .all(scopedCity, scopedCity, scopedStore, scopedStore);
  return ok({
    city: scope.city,
    store: scope.store,
    acceptOrders: ordersAccepted(),
    kpis: {
      revenuePaise: data.current.sales,
      orders: data.current.orders,
      pending: live.pending || 0,
      delivered: live.delivered || 0,
      aovPaise: data.current.aov,
    },
    catalog: {
      products: catalog.products || 0,
      active: catalog.active || 0,
      archived: catalog.archived || 0,
      inactive: catalog.inactive || 0,
      missingImages: catalog.missingImages || 0,
      lowStock: data.lowStock,
      outOfStock: data.outOfStock,
    },
    recentOrders: recent,
    period: { from: data.from, to: data.to },
    slaOpenCount: (require("../sla/engine") as typeof import("../sla/engine")).slaOpenCount(),
  });
}

function reports(user: AdminPrincipal, url: URL) {
  const gate = guard(user, "finance.read");
  if (isResponse(gate)) return gate;
  const range = url.searchParams.get("range") || "7d";
  if (range !== "7d" && range !== "30d") return fail("invalid", "range must be 7d or 30d.", 400);
  const scope = resolveScope(url);
  if (scopeError(scope)) return fail("city", scope.error, scope.status);
  const cityId = gate.storeId ? 0 : scope.cityId;
  const storeId = gate.storeId || scope.storeId;
  const dash = loadDashboard({ preset: range === "30d" ? "30" : "7", from: "", to: "", cityId, storeId });
  const sales = salesReport({ from: dash.from, to: dash.to, cityId, storeId, payment: "" });
  const gst = gstReport({ from: dash.from, to: dash.to, cityId, storeId });
  const orders = sales.rows.length;
  return ok({
    range,
    from: dash.from,
    to: dash.to,
    city: scope.city,
    store: scope.store,
    totals: { salesPaise: sales.total, orders, aovPaise: orders ? Math.round(sales.total / orders) : 0 },
    daily: dash.trend.map((point) => ({ day: point.day, salesPaise: point.sales, orders: point.orders })),
    topProducts: dash.topProducts.map((row) => ({ name: row.name, qty: row.qty, salesPaise: row.sales })),
    gst,
  });
}

const ORDER_TAB: Record<string, string> = {
  all: "1",
  placed: "o.status = 'placed'",
  confirmed: "o.status = 'confirmed'",
  packing: "o.status IN ('packing', 'packed')",
  packed: "o.status = 'packed'",
  dispatched: "o.status IN ('dispatched', 'picked_up')",
  picked_up: "o.status = 'picked_up'",
  out_for_delivery: "o.status = 'out_for_delivery'",
  delivered: "o.status = 'delivered'",
  cancelled: "o.status = 'cancelled'",
};

function orderList(user: AdminPrincipal, url: URL) {
  const gate = guard(user, "orders.read");
  if (isResponse(gate)) return gate;
  const scope = resolveScope(url);
  if (scopeError(scope)) return fail("city", scope.error, scope.status);
  const status = url.searchParams.get("status") || "all";
  if (!ORDER_TAB[status]) return fail("invalid", "Unknown order status.", 400);
  const page = Math.max(1, Math.floor(num(url.searchParams.get("page")) || 1));
  const limit = Math.min(100, Math.max(1, Math.floor(num(url.searchParams.get("limit")) || 25)));
  const q = (url.searchParams.get("q") || "").trim();
  const cityId = gate.storeId ? 0 : scope.cityId;
  const storeId = gate.storeId || scope.storeId;
  const params: Record<string, string | number> = {
    city: cityId,
    store: storeId,
    like: likeContains(q),
    limit,
    offset: (page - 1) * limit,
  };
  const filters = ["(@city = 0 OR o.city_id = @city)", "(@store = 0 OR o.store_id = @store)", ORDER_TAB[status]];
  if (q) {
    filters.push(
      `(o.number LIKE @like ESCAPE '\\' OR o.guest_phone LIKE @like ESCAPE '\\' OR o.guest_name LIKE @like ESCAPE '\\' OR EXISTS (SELECT 1 FROM customers cu2 WHERE cu2.id = o.customer_id AND (cu2.phone LIKE @like ESCAPE '\\' OR cu2.name LIKE @like ESCAPE '\\')))`,
    );
  }
  const where = filters.join(" AND ");
  const from = `FROM orders o JOIN cities c ON c.id = o.city_id LEFT JOIN stores s ON s.id = o.store_id LEFT JOIN riders dr ON dr.id = o.delivery_rider_id LEFT JOIN customers cu ON cu.id = o.customer_id`;
  const sqlite = getSqlite();
  const total = (sqlite.prepare(`SELECT COUNT(*) as n ${from} WHERE ${where}`).get(params) as { n: number }).n;
  const orders = sqlite
    .prepare(
      `SELECT o.id, o.number, o.status, COALESCE(o.delivery_status, '') as deliveryStatus, o.total_paise as totalPaise, o.payment_method as paymentMethod, o.payment_status as paymentStatus,
              o.created_at as createdAt, o.delivery_rider_id as riderId, COALESCE(dr.name, '') as riderName,
              COALESCE(NULLIF(o.guest_name, ''), cu.name, '') as customerName,
              COALESCE(NULLIF(o.guest_phone, ''), cu.phone, '') as customerPhone,
              c.slug as citySlug, c.name as cityName, s.name as storeName, o.store_id as storeId
       ${from} WHERE ${where} ORDER BY o.id DESC LIMIT @limit OFFSET @offset`,
    )
    .all(params);
  const { slaAlertsForOrder } = require("../sla/engine") as typeof import("../sla/engine");
  return ok({
    orders: (orders as { id: number }[]).map((order) => ({ ...order, slaAlerts: slaAlertsForOrder(order.id) })),
    total,
    page,
    limit,
  });
}

function orderDetail(user: AdminPrincipal, id: number) {
  const gate = guard(user, "orders.read");
  if (isResponse(gate)) return gate;
  if (!id) return fail("invalid", "Order id is required.", 400);
  const sqlite = getSqlite();
  const order = sqlite
    .prepare(
      `SELECT o.id, o.number, o.status, o.total_paise as totalPaise, o.subtotal_paise as subtotalPaise, o.discount_paise as discountPaise,
              o.delivery_paise as deliveryPaise, o.tax_paise as taxPaise, o.payment_method as paymentMethod, o.payment_status as paymentStatus,
              o.address_line as addressLine, o.area, o.landmark, o.pincode, o.note, o.cancel_reason as cancelReason,
              o.invoice_number as invoiceNumber, o.created_at as createdAt, o.updated_at as updatedAt,
              o.delivery_rider_id as riderId, COALESCE(o.delivery_status, '') as deliveryStatus, o.store_id as storeId, o.city_id as cityId,
              COALESCE(NULLIF(o.guest_name, ''), cu.name, '') as customerName,
              COALESCE(NULLIF(o.guest_phone, ''), cu.phone, '') as customerPhone,
              c.slug as citySlug, c.name as cityName, s.name as storeName,
              dr.name as riderName, dr.phone as riderPhone, dr.vehicle_type as riderVehicle
       FROM orders o
       JOIN cities c ON c.id = o.city_id
       LEFT JOIN stores s ON s.id = o.store_id
       LEFT JOIN customers cu ON cu.id = o.customer_id
       LEFT JOIN riders dr ON dr.id = o.delivery_rider_id
       WHERE o.id = ?`,
    )
    .get(id) as { storeId: number | null; riderId: number | null; riderName: string | null; riderPhone: string | null; riderVehicle: string | null } | undefined;
  if (!order) return fail("not_found", "That order was not found.", 404);
  if (!assertOrderScope(gate, { storeId: order.storeId }).ok) return fail("forbidden", "That order is outside your store.", 403);
  const { maybeEvaluateLateFee, waiverView } = require("../late-fee-waiver") as typeof import("../late-fee-waiver");
  maybeEvaluateLateFee(id);
  const fresh = sqlite.prepare("SELECT total_paise as totalPaise FROM orders WHERE id = ?").get(id) as { totalPaise: number } | undefined;
  const waiver = waiverView(id);
  const items = sqlite
    .prepare(
      `SELECT id, variant_id as variantId, name, sku, qty, unit_paise as unitPaise, gst_rate_bps as gstRateBps, weight_grams as weightGrams,
              shade_code as shadeCode, shade_name as shadeName, shade_hex as shadeHex
       FROM order_items WHERE order_id = ? ORDER BY id`,
    )
    .all(id);
  const { slaAlertsForOrder } = require("../sla/engine") as typeof import("../sla/engine");
  return ok({
    order: {
      ...order,
      totalPaise: fresh?.totalPaise ?? (order as { totalPaise?: number }).totalPaise,
      deliveryFeeWaivedPaise: waiver.deliveryFeeWaivedPaise,
      deliveryFeeWaiverReason: waiver.deliveryFeeWaiverReason,
      deliveryFeeWaivedAt: waiver.deliveryFeeWaivedAt,
      deliveryFeeOriginalPaise: waiver.deliveryFeeOriginalPaise,
      billedDeliveryPaise: waiver.billedDeliveryPaise,
      rider: order.riderId ? { id: order.riderId, name: order.riderName, phone: order.riderPhone, vehicleType: order.riderVehicle } : null,
      items,
      history: orderTimeline(id),
      slaAlerts: slaAlertsForOrder(id),
    },
  });
}

async function orderFeeWaive(user: AdminPrincipal, id: number, body: Record<string, unknown>, request: Request) {
  const gate = guard(user, "orders.update");
  if (isResponse(gate)) return gate;
  if (!id) return fail("invalid", "Order id is required.", 400);
  const order = getSqlite().prepare("SELECT id, store_id as storeId FROM orders WHERE id = ?").get(id) as { id: number; storeId: number | null } | undefined;
  if (!order) return fail("not_found", "That order was not found.", 404);
  if (!assertOrderScope(gate, { storeId: order.storeId }).ok) return fail("forbidden", "That order is outside your store.", 403);
  const { waiveDeliveryFeeManual } = await import("../late-fee-waiver");
  const saved = waiveDeliveryFeeManual({ orderId: id, reason: String(body.reason || ""), staffId: gate.id });
  if (!saved.ok) {
    const lang = await requestLang(request);
    return NextResponse.json({ ok: false, error: { code: saved.code, message: saved.messages[lang], messages: saved.messages } }, { status: saved.status });
  }
  logChange(gate, "order.delivery_fee_waive", "order", String(id), String(body.reason || ""));
  return ok({ id, waivedPaise: saved.waivedPaise, replayed: saved.replayed, walletCreditedPaise: saved.walletCreditedPaise, ...saved.view });
}

async function orderFeeReverse(user: AdminPrincipal, id: number, body: Record<string, unknown>, request: Request) {
  const gate = guard(user, "orders.update");
  if (isResponse(gate)) return gate;
  if (!id) return fail("invalid", "Order id is required.", 400);
  const order = getSqlite().prepare("SELECT id, store_id as storeId FROM orders WHERE id = ?").get(id) as { id: number; storeId: number | null } | undefined;
  if (!order) return fail("not_found", "That order was not found.", 404);
  if (!assertOrderScope(gate, { storeId: order.storeId }).ok) return fail("forbidden", "That order is outside your store.", 403);
  const { reverseDeliveryFeeWaiver } = await import("../late-fee-waiver");
  const saved = reverseDeliveryFeeWaiver({ orderId: id, reason: String(body.reason || ""), staffId: gate.id });
  if (!saved.ok) {
    const lang = await requestLang(request);
    return NextResponse.json({ ok: false, error: { code: saved.code, message: saved.messages[lang], messages: saved.messages } }, { status: saved.status });
  }
  logChange(gate, "order.delivery_fee_waiver_reverse", "order", String(id), String(body.reason || ""));
  return ok({ id, reversedPaise: saved.reversedPaise, ...saved.view });
}

async function orderStatus(user: AdminPrincipal, id: number, body: Record<string, unknown>, request: Request) {
  const gate = guard(user, "orders.update");
  if (isResponse(gate)) return gate;
  if (!id) return fail("invalid", "Order id is required.", 400);
  const status = String(body.status || "") as OrderStatus;
  if (!(ORDER_STATUSES as readonly string[]).includes(status)) return fail("invalid", "Unknown order status.", 400);
  const sqlite = getSqlite();
  const order = sqlite.prepare(`SELECT id, status, store_id as storeId, payment_method as paymentMethod, payment_status as paymentStatus, cancel_reason as cancelReason FROM orders WHERE id = ?`).get(id) as
    | { id: number; status: string; storeId: number | null; paymentMethod: string; paymentStatus: string; cancelReason: string }
    | undefined;
  if (!order) return fail("not_found", "That order was not found.", 404);
  if (!assertOrderScope(gate, { storeId: order.storeId }).ok) return fail("forbidden", "That order is outside your store.", 403);
  if (!allowedTargets(order.status as OrderStatus, gate.role).includes(status)) {
    return fail("conflict", "That status change is not allowed.", 409);
  }
  const riderGate = riderRequiredBlock(id, status);
  if (!riderGate.ok) {
    const lang = adminLang(request);
    const messages = riderGate.messages;
    console.error("order status blocked", { orderId: id, status, code: "RIDER_REQUIRED" });
    return NextResponse.json({ ok: false, error: { code: "RIDER_REQUIRED", message: messages[lang], messages, details: {} } }, { status: 409 });
  }
  const note = String(body.note || body.reason || body.cancelReason || "").slice(0, 300);
  if (status === "cancelled") {
    if (!staffCan(gate, "orders.cancel")) return fail("forbidden", "You cannot cancel orders.", 403);
    const cancelled = cancelOrderRecord(id, gate.email, note);
    if (!cancelled.ok) {
      const gone = /not found/i.test(cancelled.error);
      const denied = /no longer|changed/i.test(cancelled.error);
      return fail(gone ? "not_found" : denied ? "conflict" : "invalid", cancelled.error, gone ? 404 : denied ? 409 : 400);
    }
    logChange(gate, "order.status", "order", String(id), `${order.status} -> cancelled`);
    scheduleOrderStatusPush(id, "cancelled");
    try {
      const { notifyOrder } = await import("../notify");
      await notifyOrder(id);
    } catch {
      /* notification failure does not undo the status write */
    }
    return ok({ id, status: "cancelled", restored: cancelled.restored });
  }
  const now = nowIso();
  sqlite
    .prepare(
      `UPDATE orders SET status = ?, cancel_reason = ?, payment_status = ?, updated_at = ? WHERE id = ? AND status = ?`,
    )
    .run(status, order.cancelReason, status === "delivered" && order.paymentMethod === "cod" && order.paymentStatus !== "paid" ? "collected" : order.paymentStatus, now, id, order.status);
  sqlite.prepare(`INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, ?, ?, ?, ?)`).run(id, status, note, gate.email, now);
  logChange(gate, "order.status", "order", String(id), `${order.status} -> ${status}`);
  syncFromCommerce(id, { actor: gate.email, staffId: gate.id, note, source: "commerce" });
  scheduleOrderStatusPush(id, status);
  scheduleStaffHooterStopIfPlaced(id, order.status, status);
  if (status === "confirmed") {
    dispatchAfterConfirm(id, gate.email);
  }
  try {
    const { notifyOrder } = await import("../notify");
    await notifyOrder(id);
  } catch {
    /* notification failure does not undo the status write */
  }
  return ok({ id, status });
}

function adminLang(request: Request): "en" | "hi" | "hinglish" {
  return asCheckoutLang((request.headers.get("x-conmart-lang") || "").trim().toLowerCase());
}

async function orderRefund(user: AdminPrincipal, id: number, body: Record<string, unknown>, request: Request) {
  const gate = guard(user, "orders.refund");
  if (isResponse(gate)) return gate;
  if (!id) return fail("invalid", "Order id is required.", 400);
  const order = getSqlite().prepare("SELECT id, store_id as storeId FROM orders WHERE id = ?").get(id) as { id: number; storeId: number | null } | undefined;
  if (!order) return fail("not_found", "That order was not found.", 404);
  if (!assertOrderScope(gate, { storeId: order.storeId }).ok) return fail("forbidden", "That order is outside your store.", 403);
  const amountPaise = body.amountPaise != null ? Math.round(num(body.amountPaise)) : parseRupees(String(body.amount || "")) ?? 0;
  const key = String(body.idempotencyKey || request.headers.get("idempotency-key") || "").trim();
  const { recordRefund } = await import("../refunds");
  const saved = await recordRefund({
    orderId: id,
    amountPaise,
    reason: String(body.reason || ""),
    actor: gate.email,
    staffId: gate.id,
    idempotencyKey: key,
  });
  if (!saved.ok) {
    const lang = await requestLang(request);
    return NextResponse.json({ ok: false, error: { code: saved.code, message: saved.messages[lang], messages: saved.messages } }, { status: saved.status });
  }
  logChange(gate, "order.refund", "order", String(id), `${amountPaise} ${saved.replayed ? "replay" : "recorded"}`);
  return ok({ id, refundPaise: saved.refundPaise, paymentStatus: saved.paymentStatus, refundId: saved.refundId, replayed: saved.replayed, walletCreditedPaise: saved.walletCreditedPaise, messages: saved.messages });
}

function customerWallet(user: AdminPrincipal, id: number, url: URL) {
  const gate = guard(user, "customers.read");
  if (isResponse(gate)) return gate;
  if (!id) return fail("invalid", "Customer id is required.", 400);
  const customer = getSqlite().prepare("SELECT id FROM customers WHERE id = ?").get(id) as { id: number } | undefined;
  if (!customer) return fail("not_found", "That customer was not found.", 404);
  const { walletView } = require("../wallet") as typeof import("../wallet");
  const page = Math.max(1, Math.floor(num(url.searchParams.get("page")) || 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(num(url.searchParams.get("pageSize")) || 20)));
  const view = walletView(id, page, pageSize);
  return ok({
    customerId: id,
    balancePaise: view.balancePaise,
    enabled: view.enabled,
    page: view.page,
    pageSize: view.pageSize,
    total: view.total,
    ledger: view.ledger,
  });
}

function customerWalletAdjust(user: AdminPrincipal, id: number, body: Record<string, unknown>, request: Request) {
  const gate = guard(user, "customers.write");
  if (isResponse(gate)) return gate;
  if (!id) return fail("invalid", "Customer id is required.", 400);
  const customer = getSqlite().prepare("SELECT id FROM customers WHERE id = ?").get(id) as { id: number } | undefined;
  if (!customer) return fail("not_found", "That customer was not found.", 404);
  const type = String(body.type || "") === "debit" ? "debit" : String(body.type || "") === "credit" ? "credit" : "";
  const amountPaise = body.amountPaise != null ? Math.round(num(body.amountPaise)) : parseRupees(String(body.amount || "")) ?? 0;
  const key = String(body.idempotencyKey || request.headers.get("idempotency-key") || "").trim();
  const { adminAdjustWallet } = require("../wallet") as typeof import("../wallet");
  const saved = adminAdjustWallet({
    customerId: id,
    type: type as "credit" | "debit",
    amountPaise,
    reason: String(body.reason || ""),
    staffId: gate.id,
    idempotencyKey: key,
  });
  if (!saved.ok) return fail(saved.code, saved.messages.en, saved.status);
  logChange(gate, "wallet.adjust", "customer", String(id), `${type} ${amountPaise} ${String(body.reason || "")}`.slice(0, 240));
  return ok({ customerId: id, balancePaise: saved.balancePaise, ledgerId: saved.ledgerId, replayed: saved.replayed });
}

async function orderHandover(user: AdminPrincipal, id: number, body: Record<string, unknown>, request: Request) {
  const gate = guard(user, "orders.update");
  if (isResponse(gate)) return gate;
  if (!id) return fail("invalid", "Order id is required.", 400);
  const order = getSqlite().prepare("SELECT id, store_id as storeId, delivery_rider_id as riderId FROM orders WHERE id = ?").get(id) as { id: number; storeId: number | null; riderId: number | null } | undefined;
  if (!order) return fail("not_found", "That order was not found.", 404);
  if (!assertOrderScope(gate, { storeId: order.storeId }).ok) return fail("forbidden", "That order is outside your store.", 403);
  const riderId = num(body.riderId) || order.riderId || 0;
  const { handoverOrder } = await import("../handover");
  const saved = handoverOrder({ orderId: id, riderId, actor: gate.email, staffId: gate.id, staffName: gate.name || gate.email, staffKind: "admin" });
  if (!saved.ok) {
    const lang = await requestLang(request);
    const messages = {
      en: saved.error,
      hi: saved.code === "HANDOVER_WRONG_RIDER" ? "यह ऑर्डर किसी और राइडर को सौंपा गया है।" : saved.error,
      hinglish: saved.code === "HANDOVER_WRONG_RIDER" ? "Yeh order kisi aur rider ko handover hua hai." : saved.error,
    };
    return NextResponse.json({ ok: false, error: { code: saved.code, message: messages[lang], messages } }, { status: saved.code === "not_found" ? 404 : 409 });
  }
  logChange(gate, "order.handover", "order", String(id), `rider ${riderId}`);
  return ok({ id, riderId, handedOver: true, replayed: saved.replayed, stockDeducted: saved.stockDeducted, staffId: gate.id, staffName: gate.name || gate.email });
}

function orderPodOtpUnlock(user: AdminPrincipal, id: number) {
  const gate = guard(user, "orders.update");
  if (isResponse(gate)) return gate;
  if (gate.role !== "owner" && gate.role !== "store_manager" && gate.role !== "support") return fail("forbidden", "Only an admin or owner can unlock a delivery OTP.", 403);
  if (!id) return fail("invalid", "Order id is required.", 400);
  const order = getSqlite().prepare("SELECT id, store_id as storeId FROM orders WHERE id = ?").get(id) as { id: number; storeId: number | null } | undefined;
  if (!order) return fail("not_found", "That order was not found.", 404);
  if (gate.storeId && order.storeId !== gate.storeId) return fail("forbidden", "That order is outside your store.", 403);
  const { unlockPodOtp } = require("../pod-security") as typeof import("../pod-security");
  const saved = unlockPodOtp(id, { id: gate.id, name: gate.name, email: gate.email });
  if (!saved.ok) return fail("invalid", saved.error, 400);
  logChange(gate, "order.pod_otp_unlock", "order", String(id), `unlocked by ${gate.name || gate.email}`);
  return ok({ id, unlocked: true, attempts: 0, lockedUntil: null });
}

function orderRefunds(user: AdminPrincipal, id: number) {
  const gate = guard(user, "orders.read");
  if (isResponse(gate)) return gate;
  if (!id) return fail("invalid", "Order id is required.", 400);
  if (!assertOrderScope(gate, id).ok) return fail("forbidden", "That order is outside your store.", 403);
  return ok({ refunds: listRefunds(id) });
}

function orderAssign(user: AdminPrincipal, id: number, body: Record<string, unknown>, request: Request) {
  const gate = guard(user, "orders.assign");
  if (isResponse(gate)) return gate;
  if (!id) return fail("invalid", "Order id is required.", 400);
  if (!("riderId" in body)) return fail("invalid", "riderId is required.", 400);
  const order = getSqlite().prepare(`SELECT id, store_id as storeId FROM orders WHERE id = ?`).get(id) as { id: number; storeId: number | null } | undefined;
  if (!order) return fail("not_found", "That order was not found.", 404);
  if (!assertOrderScope(gate, { storeId: order.storeId }).ok) return fail("forbidden", "That order is outside your store.", 403);
  const raw = body.riderId;
  if (raw == null || raw === "" || num(raw) === 0) return unassignRider(gate, id);
  const assigned = assignDeliveryPartner(id, num(raw), gate.email);
  if (!assigned.ok) {
    const lang = adminLang(request);
    const code: AssignErrorCode = "code" in assigned && typeof assigned.code === "string" && isAssignErrorCode(assigned.code) ? assigned.code : "ASSIGN_FAILED";
    const details = "details" in assigned ? assigned.details : undefined;
    const messages = assignErrorMessages(code, details);
    const message = assignErrorMessage(code, lang, details);
    console.error("assign rider failed", { orderId: id, riderId: num(raw), code, reason: assigned.error, details: details || null });
    return NextResponse.json(
      { ok: false, error: { code, message, messages, details: details || {} } },
      { status: 409 },
    );
  }
  logChange(gate, "order.assign", "order", String(id), assigned.riderName);
  const row = getSqlite().prepare(`SELECT delivery_rider_id as riderId, delivery_status as deliveryStatus FROM orders WHERE id = ?`).get(id) as {
    riderId: number | null;
    deliveryStatus: string;
  };
  return ok({ id, riderId: row.riderId, riderName: assigned.riderName, deliveryStatus: row.deliveryStatus });
}

function unassignRider(user: AdminPrincipal, id: number) {
  const sqlite = getSqlite();
  const order = sqlite
    .prepare(`SELECT id, status, delivery_status as deliveryStatus, delivery_rider_id as riderId FROM orders WHERE id = ?`)
    .get(id) as { id: number; status: string; deliveryStatus: string; riderId: number | null } | undefined;
  if (!order) return fail("not_found", "That order was not found.", 404);
  if (order.status === "cancelled" || order.status === "delivered" || order.deliveryStatus === "DELIVERED") {
    return fail("conflict", "This order is already finished.", 409);
  }
  if (order.deliveryStatus && !["", "ASSIGNED", "ACCEPTED", "FAILED"].includes(order.deliveryStatus)) {
    return fail("conflict", "Unassign is only available before pickup.", 409);
  }
  const now = nowIso();
  const previousAttempt = order.riderId
    ? ((sqlite.prepare("SELECT attempt FROM rider_offers WHERE order_id = ? AND rider_id = ? ORDER BY id DESC LIMIT 1").get(id, order.riderId) as { attempt: number } | undefined)?.attempt || 0)
    : 0;
  sqlite.prepare(`UPDATE rider_offers SET outcome = 'reassigned', resolved_at = ? WHERE order_id = ? AND outcome = 'pending'`).run(now, id);
  sqlite
    .prepare(`UPDATE orders SET delivery_rider_id = NULL, delivery_status = '', offer_expires_at = NULL, updated_at = ? WHERE id = ?`)
    .run(now, id);
  if (order.riderId && order.deliveryStatus === "ASSIGNED") scheduleRiderHooterStop(id, order.riderId, "reassigned", previousAttempt || undefined);
  scheduleStaffHooterStartIfUnassigned(id);
  sqlite.prepare(`INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'unassigned', 'Rider unassigned', ?, ?)`).run(id, user.email, now);
  logChange(user, "order.unassign", "order", String(id), "delivery_rider_id cleared");
  return ok({ id, riderId: null, deliveryStatus: "" });
}

function autoGroupAdmin(user: AdminPrincipal, dryRun: boolean, body: Record<string, unknown>) {
  const gate = guard(user, "cities.manage");
  if (isResponse(gate)) return gate;
  const preview = dryRun || body.dryRun === true || body.dryRun === 1 || body.dryRun === "1";
  const result = autoGroupProducts({ dryRun: preview });
  logChange(gate, preview ? "catalog.autogroup.preview" : "catalog.autogroup", "product", "", autoGroupSummary(result));
  return ok({ ...result, summary: autoGroupSummary(result) });
}

function patchProduct(user: AdminPrincipal, id: number, url: URL, body: Record<string, unknown>) {
  if (!id) return fail("invalid", "Product id is required.", 400);
  const scope = resolveScope(url, body);
  if (scopeError(scope)) return fail("city", scope.error, scope.status);
  const catalogKeys = ["title", "name", "price", "pricePaise", "mrp", "mrpPaise", "compare", "weight", "weightGrams", "gstRate", "gstRateBps", "active", "enabled", "archived", "categoryId", "imageUrl", "images"];
  const touchesCatalog = catalogKeys.some((key) => key in body);
  const touchesStock = "stockQty" in body;
  if (!touchesCatalog && !touchesStock) return fail("invalid", "Nothing to update.", 400);
  if (touchesCatalog && !staffCan(user, "cities.manage")) return fail("forbidden", "That section is not on your role.", 403);
  if (touchesStock && !staffCan(user, "products.stock")) return fail("forbidden", "That section is not on your role.", 403);
  const sqlite = getSqlite();
  const product = sqlite.prepare(`SELECT id, name, enabled, deleted_at as deletedAt FROM products WHERE id = ?`).get(id) as
    | { id: number; name: string; enabled: number; deletedAt: string | null }
    | undefined;
  if (!product) return fail("not_found", "That product was not found.", 404);
  const variantId = positiveId(String(body.variantId || "")) || (sqlite.prepare(`SELECT id FROM variants WHERE product_id = ? ORDER BY id LIMIT 1`).get(id) as { id: number } | undefined)?.id || 0;
  if (!variantId) return fail("invalid", "That product has no variant.", 400);
  const stockBox: { current: { beforeQty: number; afterQty: number; movementId: number | null; storeId: number } | null } = { current: null };
  const write = () => {
    if (touchesCatalog) {
      const name = String(body.title ?? body.name ?? product.name).trim().slice(0, 180);
      if (!name) throw new Error("Title is required.");
      const active = flag(body.active ?? body.enabled);
      const archived = flag(body.archived);
      const gst = "gstRateBps" in body ? Math.round(num(body.gstRateBps)) : "gstRate" in body ? Math.round(num(body.gstRate) * 100) : null;
      const weight = "weightGrams" in body ? Math.round(num(body.weightGrams)) : "weight" in body ? Math.round(num(body.weight)) : null;
      sqlite
        .prepare(
          `UPDATE products SET name = ?, enabled = ?, deleted_at = ?, gst_rate_bps = COALESCE(?, gst_rate_bps), weight_grams = COALESCE(?, weight_grams), search_text = ? WHERE id = ?`,
        )
        .run(
          name,
          active == null ? product.enabled : active ? 1 : 0,
          archived == null ? product.deletedAt : archived ? nowIso() : null,
          gst,
          weight,
          `${name}`.toLowerCase(),
          id,
        );
      const pricePaise = "pricePaise" in body ? Math.round(num(body.pricePaise)) : "price" in body ? parseRupees(String(body.price ?? "")) : null;
      const mrpPaise = "mrpPaise" in body ? Math.round(num(body.mrpPaise)) : "mrp" in body || "compare" in body ? parseRupees(String(body.mrp ?? body.compare ?? "")) : null;
      if ("price" in body && pricePaise == null) throw new Error("Enter a valid price.");
      if (("mrp" in body || "compare" in body) && mrpPaise == null && !("mrpPaise" in body)) throw new Error("Enter a valid MRP.");
      if (pricePaise != null) {
        if (pricePaise < 0) throw new Error("Enter a valid price.");
        sqlite.prepare(`UPDATE variants SET price_paise = ? WHERE id = ?`).run(pricePaise, variantId);
        if (scope.cityId) setVariantPrice(variantId, scope.cityId, pricePaise);
      }
      if (mrpPaise != null) {
        if (mrpPaise < 0) throw new Error("Enter a valid MRP.");
        sqlite.prepare(`UPDATE variants SET compare_paise = ? WHERE id = ?`).run(mrpPaise, variantId);
      }
      if ("categoryId" in body) {
        const categoryId = num(body.categoryId);
        const category = sqlite.prepare(`SELECT id FROM categories WHERE id = ?`).get(categoryId);
        if (!category) throw new Error("That category was not found.");
        sqlite.prepare(`DELETE FROM product_categories WHERE product_id = ?`).run(id);
        sqlite.prepare(`INSERT INTO product_categories (product_id, category_id) VALUES (?, ?)`).run(id, categoryId);
      }
      if (Array.isArray(body.images)) {
        sqlite.prepare(`DELETE FROM product_images WHERE product_id = ?`).run(id);
        const insert = sqlite.prepare(`INSERT INTO product_images (product_id, url, sort_order, is_cover) VALUES (?, ?, ?, ?)`);
        body.images.forEach((image, index) => {
          const imageUrl = typeof image === "string" ? image : String((image as { url?: unknown })?.url || "");
          if (imageUrl.trim()) insert.run(id, imageUrl.trim().slice(0, 400), index, index === 0 ? 1 : 0);
        });
      } else if ("imageUrl" in body && String(body.imageUrl || "").trim()) {
        const imageUrl = String(body.imageUrl).trim().slice(0, 400);
        const cover = sqlite.prepare(`SELECT id FROM product_images WHERE product_id = ? AND is_cover = 1 LIMIT 1`).get(id) as { id: number } | undefined;
        if (cover) sqlite.prepare(`UPDATE product_images SET url = ? WHERE id = ?`).run(imageUrl, cover.id);
        else sqlite.prepare(`INSERT INTO product_images (product_id, url, sort_order, is_cover) VALUES (?, ?, 0, 1)`).run(id, imageUrl);
      }
    }
    if (touchesStock) {
      const qty = Math.round(num(body.stockQty));
      if (!Number.isInteger(qty) || qty < 0) throw new Error("Quantity must be zero or more.");
      const store = stockTarget(user, scope);
      if ("error" in store) throw new Error(store.error);
      const moved = setStoreInventory({
        storeId: store.id,
        variantId,
        qty,
        reason: "admin_adjust",
        referenceType: "product",
        referenceId: String(id),
        note: `admin ${user.email}`,
      });
      stockBox.current = { ...moved, storeId: store.id };
    }
  };
  try {
    if (sqlite.inTransaction) write();
    else sqlite.transaction(write).immediate();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not update the product.";
    const status = /outside your account/i.test(message) ? 403 : /busy/i.test(message) ? 409 : /not found/i.test(message) ? 404 : 400;
    const code = status === 403 ? "forbidden" : status === 409 ? "conflict" : status === 404 ? "not_found" : "invalid";
    return fail(code, message, status);
  }
  logChange(user, "product.update", "product", String(id), touchesStock ? `stock ${stockBox.current?.afterQty ?? ""}` : "fields");
  const fresh = sqlite
    .prepare(
      `SELECT p.id, p.name as title, p.enabled as active, p.deleted_at as deletedAt, p.gst_rate_bps as gstRateBps, p.weight_grams as weightGrams,
              v.price_paise as pricePaise, v.compare_paise as mrpPaise,
              (SELECT category_id FROM product_categories WHERE product_id = p.id ORDER BY category_id LIMIT 1) as categoryId,
              (SELECT url FROM product_images WHERE product_id = p.id ORDER BY is_cover DESC, sort_order, id LIMIT 1) as imageUrl
       FROM products p JOIN variants v ON v.id = ? WHERE p.id = ?`,
    )
    .get(variantId, id);
  return ok({ product: fresh, variantId, stock: stockBox.current });
}

function stockTarget(user: AdminPrincipal, scope: Scope): { id: number } | { error: string } {
  if (scope.store) {
    if (user.storeId && user.storeId !== scope.store.id) return { error: "That store is outside your account." };
    return { id: scope.store.id };
  }
  if (user.storeId) return { id: user.storeId };
  if (!scope.cityId) return { error: "storeId or city is required to update stock." };
  const store = getSqlite().prepare(`SELECT id FROM stores WHERE city_id = ? AND enabled = 1 ORDER BY id LIMIT 1`).get(scope.cityId) as { id: number } | undefined;
  if (!store) return { error: "That city has no store." };
  return store;
}

function patchCategory(user: AdminPrincipal, id: number, body: Record<string, unknown>) {
  const gate = guard(user, "cities.manage");
  if (isResponse(gate)) return gate;
  if (!id) return fail("invalid", "Category id is required.", 400);
  const current = getSqlite()
    .prepare(
      `SELECT id, name, slug, description, parent_id as parentId, sort_order as sortOrder, gst_rate_bps as gstRateBps, enabled, image_url as imageUrl
       FROM categories WHERE id = ?`,
    )
    .get(id) as
    | { id: number; name: string; slug: string; description: string; parentId: number | null; sortOrder: number; gstRateBps: number; enabled: number; imageUrl: string | null }
    | undefined;
  if (!current) return fail("not_found", "That category was not found.", 404);
  const gst = "gstRateBps" in body ? Math.round(num(body.gstRateBps)) : "gstRate" in body ? Math.round(num(body.gstRate) * 100) : current.gstRateBps;
  const parent = "parentId" in body ? (num(body.parentId) > 0 ? num(body.parentId) : null) : current.parentId;
  const active = flag(body.active);
  const saved = saveCategoryRecord({
    id,
    name: String(body.name ?? current.name),
    slug: String(body.slug ?? current.slug),
    description: String(body.description ?? current.description),
    parentId: parent,
    sortOrder: "sortOrder" in body ? Math.round(num(body.sortOrder)) : current.sortOrder,
    gstRateBps: gst,
    enabled: active == null ? current.enabled === 1 : active,
    imageUrl: "imageUrl" in body ? (body.imageUrl ? String(body.imageUrl).slice(0, 400) : null) : current.imageUrl,
    applyGst: flag(body.applyGst) === true,
  });
  if (!saved.ok) return fail("invalid", saved.error, 400);
  logChange(gate, "category.update", "category", String(id), String(body.name || current.name));
  const category = getSqlite()
    .prepare(
      `SELECT id, name, slug, description, parent_id as parentId, sort_order as sortOrder, gst_rate_bps as gstRateBps, enabled as active, image_url as imageUrl
       FROM categories WHERE id = ?`,
    )
    .get(id);
  return ok({ category });
}

function riderSettlements(user: AdminPrincipal, url: URL) {
  const gate = guard(user, "riders.manage");
  if (isResponse(gate)) return gate;
  const scope = resolveScope(url);
  if (scopeError(scope)) return fail("city", scope.error, scope.status);
  return ok({ riders: riderCashRows(scope.cityId) });
}

async function riderSettle(user: AdminPrincipal, riderId: number, body: Record<string, unknown>, request: Request) {
  const gate = guard(user, "riders.manage");
  if (isResponse(gate)) return gate;
  if (!riderId) return fail("invalid", "Rider id is required.", 400);
  const rider = getSqlite().prepare("SELECT id FROM riders WHERE id = ?").get(riderId);
  if (!rider) return fail("not_found", "That rider was not found.", 404);
  const amountPaise = body.amountPaise != null ? Math.round(num(body.amountPaise)) : parseRupees(String(body.amount || "")) ?? 0;
  const settled = markCodSettled({
    riderId,
    amountPaise,
    note: String(body.note || "Cash deposited"),
    actor: gate.email,
    staffId: gate.id,
  });
  if (!settled.ok) {
    const lang = await requestLang(request);
    const messages = {
      en: settled.error,
      hi: settled.code === "COD_SETTLE_OVER" ? "यह राशि राइडर के पास बाकी नकद से अधिक है।" : "जमा की गई नकद राशि दर्ज करें।",
      hinglish: settled.code === "COD_SETTLE_OVER" ? "Yeh amount rider ke paas pending cash se zyada hai." : "Deposit ki gayi cash amount daalein.",
    };
    return NextResponse.json({ ok: false, error: { code: settled.code, message: messages[lang], messages } }, { status: 400 });
  }
  logChange(gate, "rider.cod_settle", "rider", String(riderId), String(amountPaise));
  return ok({ riderId, pendingCashPaise: settled.pendingCashPaise, settledPaise: amountPaise });
}

function riderCodLedger(user: AdminPrincipal, riderId: number) {
  const gate = guard(user, "riders.manage");
  if (isResponse(gate)) return gate;
  if (!riderId) return fail("invalid", "Rider id is required.", 400);
  const row = riderCashRows(0).find((item) => item.id === riderId);
  if (!row) return fail("not_found", "That rider was not found.", 404);
  return ok({ rider: row });
}

function riderList(user: AdminPrincipal, url: URL) {
  const gate = guard(user, "riders.manage");
  if (isResponse(gate)) return gate;
  const scope = resolveScope(url);
  if (scopeError(scope)) return fail("city", scope.error, scope.status);
  const sqlite = getSqlite();
  const rows = sqlite
    .prepare(
      `SELECT r.id, r.name, r.phone, r.city_id as cityId, r.active, r.online, r.vehicle_type as vehicleType, r.max_load_kg as maxLoadKg,
              c.slug as citySlug, c.name as cityName
       FROM riders r LEFT JOIN cities c ON c.id = r.city_id
       WHERE (? = 0 OR r.city_id = ?)
       ORDER BY c.name, r.name`,
    )
    .all(scope.cityId, scope.cityId) as { id: number; active: number; online: number }[];
  const riders = rows.map((rider) => {
    const assigned = sqlite
      .prepare(
        `SELECT COUNT(*) as n FROM orders WHERE delivery_rider_id = ? AND status NOT IN ('cancelled', 'delivered') AND delivery_status IN ('ASSIGNED','ACCEPTED','AT_WAREHOUSE','PICKED_UP','OUT_FOR_DELIVERY')`,
      )
      .get(rider.id) as { n: number };
    const entries = sqlite.prepare(`SELECT kind, amount_paise as amountPaise FROM rider_cod_entries WHERE rider_id = ?`).all(rider.id) as {
      kind: string;
      amountPaise: number;
    }[];
    return { ...rider, active: rider.active === 1, online: rider.online === 1, assignedCount: assigned.n, codBalancePaise: cashInHand(entries) };
  });
  return ok({ city: scope.city, riders });
}

function riderCreate(user: AdminPrincipal, body: Record<string, unknown>) {
  const gate = guard(user, "riders.manage");
  if (isResponse(gate)) return gate;
  const scope = resolveScope(new URL("http://local"), body);
  if (scopeError(scope)) return fail("city", scope.error, scope.status);
  if (!scope.cityId) return fail("invalid", "City is required.", 400);
  const vehicle = String(body.vehicleType || "bike");
  if (!isVehicle(vehicle)) return fail("invalid", "Choose a vehicle type.", 400);
  const saved = saveRiderRecord({
    name: String(body.name || ""),
    phone: String(body.phone || ""),
    pin: String(body.pin || ""),
    cityId: scope.cityId,
    warehouseId: num(body.warehouseId) || null,
    vehicleType: vehicle,
    maxLoadKg: num(body.maxLoadKg) || VEHICLE_MAX_KG[vehicle],
    online: flag(body.online) === true,
    active: flag(body.active) !== false,
    test: flag(body.test) === true,
  });
  if (!saved.ok) return fail("invalid", saved.error, 400);
  logChange(gate, "rider.create", "rider", String(saved.id), vehicle);
  return ok({ rider: publicRider(saved.id) }, 201);
}

function riderPatch(user: AdminPrincipal, id: number, body: Record<string, unknown>) {
  const gate = guard(user, "riders.manage");
  if (isResponse(gate)) return gate;
  if (!id) return fail("invalid", "Rider id is required.", 400);
  const current = getSqlite()
    .prepare(
      `SELECT id, name, phone, city_id as cityId, warehouse_id as warehouseId, vehicle_type as vehicleType, max_load_kg as maxLoadKg, online, active, is_test as isTest
       FROM riders WHERE id = ?`,
    )
    .get(id) as
    | { id: number; name: string; phone: string; cityId: number | null; warehouseId: number | null; vehicleType: string; maxLoadKg: number; online: number; active: number; isTest: number }
    | undefined;
  if (!current) return fail("not_found", "That rider was not found.", 404);
  const scope = "city" in body || "citySlug" in body || "storeId" in body ? resolveScope(new URL("http://local"), body) : null;
  if (scope && scopeError(scope)) return fail("city", scope.error, scope.status);
  const vehicle = String(body.vehicleType || current.vehicleType);
  if (!isVehicle(vehicle)) return fail("invalid", "Choose a vehicle type.", 400);
  const saved = saveRiderRecord({
    id,
    name: String(body.name || current.name),
    phone: String(body.phone || current.phone),
    pin: body.pin ? String(body.pin) : "",
    cityId: scope && !scopeError(scope) && scope.cityId ? scope.cityId : current.cityId,
    warehouseId: "warehouseId" in body ? num(body.warehouseId) || null : current.warehouseId,
    vehicleType: vehicle as VehicleType,
    maxLoadKg: "maxLoadKg" in body ? num(body.maxLoadKg) : current.maxLoadKg,
    online: flag(body.online) == null ? current.online === 1 : flag(body.online) === true,
    active: flag(body.active) == null ? current.active === 1 : flag(body.active) === true,
    test: current.isTest === 1,
  });
  if (!saved.ok) return fail("invalid", saved.error, 400);
  logChange(gate, "rider.update", "rider", String(id), vehicle);
  return ok({ rider: publicRider(id) });
}

function riderPin(user: AdminPrincipal, id: number, body: Record<string, unknown>) {
  const gate = guard(user, "riders.manage");
  if (isResponse(gate)) return gate;
  if (!id) return fail("invalid", "Rider id is required.", 400);
  const pin = String(body.pin || "").replace(/\D/g, "");
  if (pin.length < 4 || pin.length > 8) return fail("invalid", "PIN must be 4 to 8 digits.", 400);
  const row = getSqlite().prepare(`SELECT id FROM riders WHERE id = ?`).get(id);
  if (!row) return fail("not_found", "That rider was not found.", 404);
  getSqlite().prepare(`UPDATE riders SET pin_hash = ? WHERE id = ?`).run(hashPin(pin), id);
  logChange(gate, "rider.pin", "rider", String(id), "pin reset");
  return ok({ id, pinSet: true });
}

function publicRider(id: number) {
  const rider = getSqlite()
    .prepare(
      `SELECT r.id, r.name, r.phone, r.city_id as cityId, r.active, r.online, r.vehicle_type as vehicleType, r.max_load_kg as maxLoadKg, c.slug as citySlug
       FROM riders r LEFT JOIN cities c ON c.id = r.city_id WHERE r.id = ?`,
    )
    .get(id) as { active: number; online: number } | undefined;
  if (!rider) return null;
  return { ...rider, active: rider.active === 1, online: rider.online === 1 };
}

function autoDispatchGet(user: AdminPrincipal, url: URL) {
  const gate = guard(user, "orders.assign");
  if (isResponse(gate)) return gate;
  const scope = resolveScope(url);
  if (scopeError(scope)) return fail("city", scope.error, scope.status);
  const fleet = fleetRows(scope.cityId);
  const work = openDispatchWork(scope.cityId);
  const summary = {
    online: fleet.filter((rider) => rider.state === "online").length,
    busy: fleet.filter((rider) => rider.state === "busy").length,
    offline: fleet.filter((rider) => rider.state === "offline").length,
  };
  if (scope.cityId) {
    return ok({ city: scope.city, rule: ruleFor(scope.cityId, scope.storeId), fleetSummary: summary, fleet, tasks: work.tasks, orders: work.orders });
  }
  const rules = getSqlite()
    .prepare(
      `SELECT r.city_id as cityId, c.slug as citySlug, c.name as cityName, r.store_id as storeId, r.enabled, r.trigger_status as triggerStatus,
              r.max_radius_km as maxRadiusKm, r.max_active_orders as maxActiveOrders, r.match_vehicle as matchVehicle,
              r.assignment_mode as assignmentMode, r.request_timeout_sec as requestTimeoutSec, r.proof_pickup as proofPickup, r.proof_delivery as proofDelivery
       FROM auto_dispatch_rules r JOIN cities c ON c.id = r.city_id ORDER BY c.name, r.store_id`,
    )
    .all();
  return ok({ city: null, rules, fleetSummary: summary, fleet, tasks: work.tasks, orders: work.orders });
}

function autoDispatchPatch(user: AdminPrincipal, url: URL, body: Record<string, unknown>) {
  const gate = guard(user, "orders.assign");
  if (isResponse(gate)) return gate;
  const scope = resolveScope(url, body);
  if (scopeError(scope)) return fail("city", scope.error, scope.status);
  if (!scope.cityId) return fail("invalid", "City is required.", 400);
  const current = ruleFor(scope.cityId, scope.storeId);
  const enabled = flag(body.enabled);
  const matchVehicle = flag(body.vehicleMatch ?? body.matchVehicle);
  const proofPickup = flag(body.proofPickup ?? (body.proof as { pickup?: unknown } | undefined)?.pickup);
  const proofDelivery = flag(body.proofDelivery ?? (body.proof as { delivery?: unknown } | undefined)?.delivery);
  saveAutoRule({
    cityId: scope.cityId,
    storeId: scope.storeId,
    enabled: enabled == null ? Boolean(current?.enabled) : enabled,
    triggerStatus: String(body.triggerStatus || body.trigger || current?.triggerStatus || "confirmed"),
    maxRadiusKm: "radius" in body || "maxRadiusKm" in body ? num(body.maxRadiusKm ?? body.radius) : current?.maxRadiusKm || 15,
    maxActiveOrders: "maxActive" in body || "maxActiveOrders" in body ? num(body.maxActiveOrders ?? body.maxActive) : current?.maxActiveOrders || 3,
    matchVehicle: matchVehicle == null ? Boolean(current?.matchVehicle) : matchVehicle,
    assignmentMode: String(body.mode || body.assignmentMode || current?.assignmentMode || "direct_assign"),
    proofPickup: proofPickup == null ? Boolean(current?.proofPickup) : proofPickup,
    proofDelivery: proofDelivery == null ? Boolean(current?.proofDelivery) : proofDelivery,
    restrictPickup: flag(body.restrictPickup) == null ? Boolean(current?.restrictPickup) : flag(body.restrictPickup) === true,
    requestTimeoutSec: "timeout" in body || "requestTimeoutSec" in body ? num(body.requestTimeoutSec ?? body.timeout) : current?.requestTimeoutSec || 45,
  });
  logChange(gate, "auto_dispatch.update", "city", String(scope.cityId), scope.city?.slug || "");
  return ok({ city: scope.city, rule: ruleFor(scope.cityId, scope.storeId) });
}

function kaarigarList(user: AdminPrincipal, url: URL) {
  const gate = guard(user, "kaarigar.manage");
  if (isResponse(gate)) return gate;
  const q = (url.searchParams.get("q") || "").trim().toLowerCase();
  const status = url.searchParams.get("status") || "";
  const sqlite = getSqlite();
  let partners = kaarigarRows().map((row) => {
    const orders = sqlite.prepare(`SELECT COUNT(*) as n FROM orders WHERE coupon_code = ? COLLATE NOCASE AND status != 'cancelled'`).get(row.code) as { n: number };
    return {
      id: row.id,
      name: row.name,
      phone: row.phone,
      cityId: row.city_id,
      city: row.city,
      code: row.code,
      discountBps: row.discount_bps,
      commissionBps: row.commission_bps,
      active: row.active === 1,
      status: row.active === 1 ? "active" : "inactive",
      totalOrders: orders.n,
      earnedPaise: row.earned,
      paidPaise: row.paid,
      pendingPaise: row.pending,
    };
  });
  if (q) partners = partners.filter((row) => `${row.name} ${row.phone} ${row.code}`.toLowerCase().includes(q));
  if (status === "active" || status === "inactive") partners = partners.filter((row) => row.status === status);
  return ok({ partners });
}

function bps(body: Record<string, unknown>, percentKey: string, bpsKey: string, fallback: number): number {
  if (bpsKey in body) return Math.round(num(body[bpsKey]));
  if (percentKey in body) return Math.round(num(body[percentKey]) * 100);
  return fallback;
}

function kaarigarCreate(user: AdminPrincipal, body: Record<string, unknown>) {
  const gate = guard(user, "kaarigar.manage");
  if (isResponse(gate)) return gate;
  const scope = resolveScope(new URL("http://local"), body);
  if (scopeError(scope)) return fail("city", scope.error, scope.status);
  const active = flag(body.active);
  const status = String(body.status || "");
  try {
    const saved = saveKaarigar({
      name: String(body.name || ""),
      phone: String(body.phone || ""),
      cityId: scope.cityId || null,
      code: String(body.code || ""),
      discountBps: bps(body, "discountPercent", "discountBps", 150),
      commissionBps: bps(body, "commissionPercent", "commissionBps", 100),
      active: status ? status === "active" : active !== false,
    });
    if (!saved.ok) return fail("invalid", saved.error, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (/unique/i.test(message)) return fail("conflict", "That referral code is already in use.", 409);
    throw error;
  }
  logChange(gate, "kaarigar.create", "kaarigar", String(body.code || ""), "created");
  const code = String(body.code || "").trim().toUpperCase();
  const row = kaarigarRows().find((partner) => partner.code === code);
  return ok({ partner: row || null }, 201);
}

function kaarigarPatch(user: AdminPrincipal, id: number, body: Record<string, unknown>) {
  const gate = guard(user, "kaarigar.manage");
  if (isResponse(gate)) return gate;
  if (!id) return fail("invalid", "Partner id is required.", 400);
  const current = getSqlite()
    .prepare(`SELECT id, name, phone, city_id as cityId, code, discount_bps as discountBps, commission_bps as commissionBps, active FROM kaarigar_partners WHERE id = ?`)
    .get(id) as
    | { id: number; name: string; phone: string; cityId: number | null; code: string; discountBps: number; commissionBps: number; active: number }
    | undefined;
  if (!current) return fail("not_found", "That partner was not found.", 404);
  const payout = "payoutPaise" in body ? Math.round(num(body.payoutPaise)) : "payout" in body ? parseRupees(String(body.payout || "")) : null;
  if (payout != null) {
    const paid = recordKaarigarPayout(id, payout, String(body.note || body.payoutNote || "Payout"), gate.email);
    if (!paid.ok) return fail("invalid", paid.error, 400);
    logChange(gate, "kaarigar.payout", "kaarigar", String(id), String(payout));
  }
  const details = ["name", "phone", "code", "city", "citySlug", "discountBps", "discountPercent", "commissionBps", "commissionPercent", "active", "status"].some((key) => key in body);
  if (details) {
    const scope = "city" in body || "citySlug" in body ? resolveScope(new URL("http://local"), body) : null;
    if (scope && scopeError(scope)) return fail("city", scope.error, scope.status);
    const active = flag(body.active);
    const status = String(body.status || "");
    try {
      const saved = saveKaarigar({
        id,
        name: String(body.name || current.name),
        phone: String(body.phone || current.phone),
        cityId: scope && !scopeError(scope) ? scope.cityId || null : current.cityId,
        code: String(body.code || current.code),
        discountBps: bps(body, "discountPercent", "discountBps", current.discountBps),
        commissionBps: bps(body, "commissionPercent", "commissionBps", current.commissionBps),
        active: status ? status === "active" : active == null ? current.active === 1 : active,
      });
      if (!saved.ok) return fail("invalid", saved.error, 400);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (/unique/i.test(message)) return fail("conflict", "That referral code is already in use.", 409);
      throw error;
    }
    logChange(gate, "kaarigar.update", "kaarigar", String(id), String(body.code || current.code));
  }
  if (payout == null && !details) return fail("invalid", "Nothing to update.", 400);
  const row = kaarigarRows().find((partner) => partner.id === id);
  return ok({ partner: row || null });
}

type CmsRow = {
  id: number;
  slug: string;
  title: string;
  content: string;
  seoTitle: string;
  metaDescription: string;
  published: number;
  updatedAt: string;
};

function cmsRows(): CmsRow[] {
  return getSqlite()
    .prepare(
      `SELECT rowid as id, slug, title, body as content, seo_title as seoTitle, meta_description as metaDescription, published, updated_at as updatedAt
       FROM cms_pages ORDER BY slug`,
    )
    .all() as CmsRow[];
}

function cmsList(user: AdminPrincipal) {
  const gate = guard(user, "settings.manage");
  if (isResponse(gate)) return gate;
  const stored = cmsRows();
  const seen = new Set(stored.map((row) => row.slug));
  const pages = stored.map((row) => ({ ...row, published: row.published !== 0 }));
  for (const [slug, title] of CMS_PAGES) {
    if (!seen.has(slug)) pages.push({ id: 0, slug, title, content: "", seoTitle: "", metaDescription: "", published: false, updatedAt: "" });
  }
  pages.sort((a, b) => a.slug.localeCompare(b.slug));
  return ok({ pages });
}

function cmsPatch(user: AdminPrincipal, key: string, body: Record<string, unknown>) {
  const gate = guard(user, "settings.manage");
  if (isResponse(gate)) return gate;
  const sqlite = getSqlite();
  const numeric = positiveId(key);
  const current = numeric
    ? (sqlite.prepare(`SELECT rowid as id, slug, title, body, seo_title as seoTitle, meta_description as metaDescription, published FROM cms_pages WHERE rowid = ?`).get(numeric) as CmsRow & { body: string } | undefined)
    : (sqlite.prepare(`SELECT rowid as id, slug, title, body, seo_title as seoTitle, meta_description as metaDescription, published FROM cms_pages WHERE slug = ?`).get(key) as CmsRow & { body: string } | undefined);
  const known = CMS_PAGES.find((page) => page[0] === key);
  if (!current && !known && !/^[a-z0-9-]{2,40}$/.test(key)) return fail("not_found", "That page was not found.", 404);
  const slug = String(body.slug || current?.slug || key).trim().toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40);
  if (!slug) return fail("invalid", "Slug is required.", 400);
  const title = String(body.title ?? current?.title ?? known?.[1] ?? "").slice(0, 120);
  const content = String(body.content ?? body.body ?? current?.body ?? "").slice(0, 20000);
  const seoTitle = String(body.seoTitle ?? current?.seoTitle ?? "").slice(0, 160);
  const meta = String(body.metaDescription ?? body.meta ?? current?.metaDescription ?? "").slice(0, 300);
  const published = flag(body.published);
  const publishedValue = published == null ? (current ? current.published : 1) : published ? 1 : 0;
  const clash = sqlite.prepare(`SELECT rowid as id FROM cms_pages WHERE slug = ?`).get(slug) as { id: number } | undefined;
  if (clash && current && clash.id !== current.id) return fail("conflict", "That slug is already used.", 409);
  const now = nowIso();
  if (current) {
    sqlite
      .prepare(`UPDATE cms_pages SET slug = ?, title = ?, body = ?, seo_title = ?, meta_description = ?, published = ?, updated_at = ? WHERE rowid = ?`)
      .run(slug, title, content, seoTitle, meta, publishedValue, now, current.id);
  } else {
    sqlite
      .prepare(`INSERT INTO cms_pages (slug, title, body, seo_title, meta_description, published, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(slug, title, content, seoTitle, meta, publishedValue, now);
  }
  logChange(gate, "cms.update", "cms", slug, title);
  const page = sqlite
    .prepare(
      `SELECT rowid as id, slug, title, body as content, seo_title as seoTitle, meta_description as metaDescription, published, updated_at as updatedAt
       FROM cms_pages WHERE slug = ?`,
    )
    .get(slug) as CmsRow;
  return ok({ page: { ...page, published: page.published !== 0 } });
}

type BannerRow = {
  id: number;
  title: string;
  subtitle: string;
  imageUrl: string | null;
  linkUrl: string;
  sortOrder: number;
  active: number;
  cityId: number | null;
  citySlugs: string;
};

function bannerList(user: AdminPrincipal) {
  const gate = guard(user, "content.manage");
  if (isResponse(gate)) return gate;
  const banners = getSqlite()
    .prepare(
      `SELECT b.id, b.title, b.subtitle, b.image_url as imageUrl, b.href as linkUrl, b.sort_order as sortOrder, b.active, b.city_id as cityId, b.city_slugs as citySlugs, c.slug as citySlug
       FROM banners b LEFT JOIN cities c ON c.id = b.city_id ORDER BY b.sort_order, b.id`,
    )
    .all() as (BannerRow & { citySlug: string | null })[];
  return ok({
    banners: banners.map((banner) => ({ ...banner, active: banner.active === 1 })),
  });
}

function bannerCity(body: Record<string, unknown>): { cityId: number | null; citySlugs: string } | { error: string } {
  if (!("city" in body) && !("citySlug" in body) && !("cityId" in body)) return { cityId: null, citySlugs: "" };
  const raw = body.cityId ?? body.city ?? body.citySlug;
  if (raw == null || raw === "" || raw === 0) return { cityId: null, citySlugs: "" };
  const sqlite = getSqlite();
  const city = /^\d+$/.test(String(raw))
    ? (sqlite.prepare("SELECT id, slug FROM cities WHERE id = ?").get(Number(raw)) as { id: number; slug: string } | undefined)
    : (sqlite.prepare("SELECT id, slug FROM cities WHERE slug = ?").get(String(raw).toLowerCase()) as { id: number; slug: string } | undefined);
  if (!city) return { error: "That city is not in the directory." };
  return { cityId: city.id, citySlugs: city.slug };
}

function bannerCreate(user: AdminPrincipal, body: Record<string, unknown>) {
  const gate = guard(user, "content.manage");
  if (isResponse(gate)) return gate;
  const title = String(body.title || "").trim();
  if (!title) return fail("invalid", "Title is required.", 400);
  const city = bannerCity(body);
  if ("error" in city) return fail("city", city.error, 404);
  const active = flag(body.active);
  const inserted = getSqlite()
    .prepare(
      `INSERT INTO banners (title, subtitle, image_url, href, sort_order, active, city_id, city_slugs) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      title.slice(0, 160),
      String(body.subtitle || "").slice(0, 240),
      body.imageUrl ? String(body.imageUrl).slice(0, 400) : null,
      String(body.linkUrl || body.href || "/").slice(0, 300),
      Math.round(num(body.sortOrder)),
      active === false ? 0 : 1,
      city.cityId,
      city.citySlugs,
    );
  const id = Number(inserted.lastInsertRowid);
  logChange(gate, "banner.create", "banner", String(id), title);
  return ok({ banner: bannerById(id) }, 201);
}

function bannerPatch(user: AdminPrincipal, id: number, body: Record<string, unknown>) {
  const gate = guard(user, "content.manage");
  if (isResponse(gate)) return gate;
  if (!id) return fail("invalid", "Banner id is required.", 400);
  const current = getSqlite().prepare(`SELECT id, title, subtitle, image_url as imageUrl, href, sort_order as sortOrder, active, city_id as cityId, city_slugs as citySlugs FROM banners WHERE id = ?`).get(id) as
    | { id: number; title: string; subtitle: string; imageUrl: string | null; href: string; sortOrder: number; active: number; cityId: number | null; citySlugs: string }
    | undefined;
  if (!current) return fail("not_found", "That banner was not found.", 404);
  let cityId = current.cityId;
  let citySlugs = current.citySlugs;
  if ("city" in body || "citySlug" in body || "cityId" in body) {
    const city = bannerCity(body);
    if ("error" in city) return fail("city", city.error, 404);
    cityId = city.cityId;
    citySlugs = city.citySlugs;
  }
  const active = flag(body.active);
  getSqlite()
    .prepare(`UPDATE banners SET title = ?, subtitle = ?, image_url = ?, href = ?, sort_order = ?, active = ?, city_id = ?, city_slugs = ? WHERE id = ?`)
    .run(
      String(body.title ?? current.title).slice(0, 160),
      String(body.subtitle ?? current.subtitle).slice(0, 240),
      "imageUrl" in body ? (body.imageUrl ? String(body.imageUrl).slice(0, 400) : null) : current.imageUrl,
      String(body.linkUrl ?? body.href ?? current.href).slice(0, 300),
      "sortOrder" in body ? Math.round(num(body.sortOrder)) : current.sortOrder,
      active == null ? current.active : active ? 1 : 0,
      cityId,
      citySlugs,
      id,
    );
  logChange(gate, "banner.update", "banner", String(id), String(body.title || current.title));
  return ok({ banner: bannerById(id) });
}

function bannerById(id: number) {
  const banner = getSqlite()
    .prepare(
      `SELECT b.id, b.title, b.subtitle, b.image_url as imageUrl, b.href as linkUrl, b.sort_order as sortOrder, b.active, b.city_id as cityId, c.slug as citySlug
       FROM banners b LEFT JOIN cities c ON c.id = b.city_id WHERE b.id = ?`,
    )
    .get(id) as { active: number } | undefined;
  if (!banner) return null;
  return { ...banner, active: banner.active === 1 };
}

function settingsGet(user: AdminPrincipal) {
  const gate = guard(user, "settings.manage");
  if (isResponse(gate)) return gate;
  const settings = allSettings();
  const sqlite = getSqlite();
  const cities = sqlite
    .prepare(
      `SELECT id, slug, name, enabled, delivery_base_paise as deliveryBasePaise, free_delivery_above_paise as freeDeliveryAbovePaise,
              per_km_paise as perKmPaise, included_km as includedKm, per_kg_paise as perKgPaise, surge_percent as surgePercent, min_order_paise as minOrderPaise
       FROM cities ORDER BY name`,
    )
    .all() as { id: number }[];
  const toggles = listPaymentToggles();
  const toggleFor = (cityId: number) => toggles.find((row) => row.cityId === cityId);
  return ok({
    acceptOrders: ordersAccepted(),
    acceptOrdersLocked: acceptOrdersLockedOff(),
    maintenanceMode: maintenanceState().on,
    maintenanceMessage: maintenanceState().message,
    razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
    payments: [{ cityId: 0, city: "Whole site", slug: "", cod: toggleFor(0) ? Boolean(toggleFor(0)?.cod) : true, razorpay: toggleFor(0) ? Boolean(toggleFor(0)?.online) : true }].concat(
      (sqlite.prepare(`SELECT id, slug, name FROM cities ORDER BY name`).all() as { id: number; slug: string; name: string }[]).map((city) => ({
        cityId: city.id,
        city: city.name,
        slug: city.slug,
        cod: toggleFor(city.id) ? Boolean(toggleFor(city.id)?.cod) : true,
        razorpay: toggleFor(city.id) ? Boolean(toggleFor(city.id)?.online) : true,
      })),
    ),
    delivery: cities.map((city) => ({ ...city, slabs: loadSlabs(city.id) })),
    settings,
  });
}

function settingsPatch(user: AdminPrincipal, body: Record<string, unknown>) {
  const gate = guard(user, "settings.manage");
  if (isResponse(gate)) return gate;
  const sqlite = getSqlite();
  if ("acceptOrders" in body) {
    if (acceptOrdersLockedOff() && flag(body.acceptOrders) === true) return fail("conflict", "ACCEPT_ORDERS=false on the server keeps checkout closed.", 409);
    const next = flag(body.acceptOrders) === true;
    setSetting("accept_orders", next ? "true" : "false");
    logChange(gate, "settings.accept_orders", "settings", "accept_orders", next ? "on" : "off");
  }
  if ("maintenanceMode" in body) setSetting("maintenance_mode", flag(body.maintenanceMode) ? "true" : "false");
  if ("maintenanceMessage" in body) setSetting("maintenance_message", String(body.maintenanceMessage || "").slice(0, 400));
  const payments = body.payments;
  if (payments && typeof payments === "object" && !Array.isArray(payments)) {
    const payment = payments as Record<string, unknown>;
    const scope = resolveScope(new URL("http://local"), payment);
    if (scopeError(scope)) return fail("city", scope.error, scope.status);
    const cityId = payment.cityId != null && String(payment.cityId) !== "" ? num(payment.cityId) : scope.cityId;
    const existing = listPaymentToggles().find((row) => row.cityId === cityId);
    const cod = flag(payment.cod);
    const razorpay = flag(payment.razorpay ?? payment.online);
    savePaymentToggle(cityId, cod == null ? Boolean(existing?.cod ?? 1) : cod, razorpay == null ? Boolean(existing?.online ?? 1) : razorpay);
    logChange(gate, "settings.payments", "city", String(cityId), `cod ${cod} razorpay ${razorpay}`);
  }
  const delivery = body.delivery;
  if (delivery && typeof delivery === "object" && !Array.isArray(delivery)) {
    const row = delivery as Record<string, unknown>;
    const scope = resolveScope(new URL("http://local"), row);
    if (scopeError(scope)) return fail("city", scope.error, scope.status);
    if (!scope.cityId) return fail("invalid", "City is required for delivery settings.", 400);
    const sets: string[] = [];
    const values: (string | number | null)[] = [];
    const map: [string, string][] = [
      ["deliveryBasePaise", "delivery_base_paise"],
      ["freeDeliveryAbovePaise", "free_delivery_above_paise"],
      ["perKmPaise", "per_km_paise"],
      ["includedKm", "included_km"],
      ["perKgPaise", "per_kg_paise"],
      ["surgePercent", "surge_percent"],
      ["minOrderPaise", "min_order_paise"],
    ];
    for (const [key, column] of map) {
      if (key === "freeDeliveryAbovePaise") {
        sets.push(`${column} = ?`);
        values.push(null);
        continue;
      }
      if (key in row) {
        sets.push(`${column} = ?`);
        values.push(row[key] == null || row[key] === "" ? null : Math.round(num(row[key])));
      }
    }
    if (!("freeDeliveryAbovePaise" in row)) {
      sets.push("free_delivery_above_paise = ?");
      values.push(null);
    }
    if (sets.length) {
      values.push(scope.cityId);
      sqlite.prepare(`UPDATE cities SET ${sets.join(", ")} WHERE id = ?`).run(...values);
    }
    if (row.slab && typeof row.slab === "object") {
      const slab = row.slab as Record<string, unknown>;
      saveFeeSlab({
        id: num(slab.id) || undefined,
        cityId: scope.cityId,
        basis: String(slab.basis || "order"),
        minValue: num(slab.minValue),
        maxValue: slab.maxValue == null || slab.maxValue === "" ? null : num(slab.maxValue),
        feePaise: Math.round(num(slab.feePaise)),
        enabled: flag(slab.enabled) !== false,
      });
    }
    logChange(gate, "settings.delivery", "city", String(scope.cityId), scope.city?.slug || "");
  }
  const extra = body.settings;
  if (extra && typeof extra === "object" && !Array.isArray(extra)) {
    for (const [key, value] of Object.entries(extra as Record<string, unknown>)) {
      if (!SETTING_KEYS.has(key)) continue;
      if ((key === "distance_fee_engine" || key === "delivery_fee_engine_enabled") && String(value) === "true") {
        const enabled = setDeliveryFeeEngineEnabled(true);
        if (!enabled.ok) return fail("conflict", enabled.error, 409);
        continue;
      }
      if (key === "distance_fee_engine" || key === "delivery_fee_engine_enabled") {
        setDeliveryFeeEngineEnabled(false);
        continue;
      }
      setSetting(key, String(value ?? "").slice(0, 500));
    }
    logChange(gate, "settings.update", "settings", "site", Object.keys(extra as object).slice(0, 12).join(","));
  }
  return settingsGet(gate);
}

function warehouseList(user: AdminPrincipal) {
  const gate = guard(user, "cities.manage");
  if (isResponse(gate)) return gate;
  const sqlite = getSqlite();
  const cities = sqlite.prepare(`SELECT id, slug, name, enabled FROM cities ORDER BY name`).all();
  const stores = sqlite.prepare(`SELECT s.id, s.city_id as cityId, s.name, s.slug, s.address, s.enabled, c.slug as citySlug, c.name as cityName FROM stores s JOIN cities c ON c.id = s.city_id ORDER BY c.name, s.name`).all();
  const warehouses = sqlite
    .prepare(
      `SELECT w.id, w.city_id as cityId, w.name, w.code, w.address, w.lat, w.lon, w.active, c.slug as citySlug, c.name as cityName
       FROM warehouses w JOIN cities c ON c.id = w.city_id ORDER BY c.name, w.name`,
    )
    .all();
  const opsWarehouses = sqlite
    .prepare(
      `SELECT w.id, w.city_id as cityId, w.code, w.name, w.address, w.active, w.store_id as storeId, w.stock_sync as stockSync,
              s.slug as storeSlug, s.name as storeName, c.slug as citySlug, c.name as cityName
       FROM ops_warehouses w JOIN cities c ON c.id = w.city_id LEFT JOIN stores s ON s.id = w.store_id
       ORDER BY c.name, w.code`,
    )
    .all();
  return ok({ cities, stores, warehouses, opsWarehouses });
}

function warehouseCreate(user: AdminPrincipal, body: Record<string, unknown>) {
  const gate = guard(user, "cities.manage");
  if (isResponse(gate)) return gate;
  const scope = resolveScope(new URL("http://local"), body);
  if (scopeError(scope)) return fail("city", scope.error, scope.status);
  if (!scope.city) return fail("invalid", "City is required.", 400);
  const city = scope.city;
  const name = String(body.name || "").trim();
  const code = String(body.code || "").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 20);
  if (name.length < 2 || code.length < 2) return fail("invalid", "City, name, and code are required.", 400);
  const address = String(body.address || "").trim().slice(0, 240);
  const phone = String(body.phone || "").trim().slice(0, 20);
  const lat = body.lat == null || body.lat === "" ? null : num(body.lat);
  const lon = body.lon == null || body.lon === "" ? null : num(body.lon);
  const sqlite = getSqlite();
  const slugs = new Set((sqlite.prepare(`SELECT slug FROM stores`).all() as { slug: string }[]).map((row) => row.slug));
  const storeSlug = uniqueSlug(`${city.slug}-${code}`, slugs);
  try {
    const created = sqlite.transaction(() => {
      const store = sqlite
        .prepare(
          `INSERT INTO stores (city_id, name, slug, address, phone, opens_at, closes_at, radius_km, enabled, is_dark_store)
           VALUES (?, ?, ?, ?, ?, '07:00', '21:00', 20, 1, 1)`,
        )
        .run(city.id, name, storeSlug, address, phone);
      const storeId = Number(store.lastInsertRowid);
      const ops = sqlite
        .prepare(`INSERT INTO ops_warehouses (city_id, code, name, address, active, store_id, stock_sync) VALUES (?, ?, ?, ?, 1, ?, 1)`)
        .run(city.id, code, name, address, storeId);
      const opsId = Number(ops.lastInsertRowid);
      const rack = sqlite
        .prepare(`INSERT INTO ops_locations (warehouse_id, parent_id, kind, code, name, sort_key, active) VALUES (?, NULL, 'rack', 'RACK-1', 'Rack 1', 0, 1)`)
        .run(opsId);
      sqlite
        .prepare(`INSERT INTO ops_locations (warehouse_id, parent_id, kind, code, name, sort_key, active) VALUES (?, ?, 'bin', 'BIN-1', 'Bin 1', 0, 1)`)
        .run(opsId, Number(rack.lastInsertRowid));
      const godown = sqlite
        .prepare(
          `INSERT INTO warehouses (city_id, name, code, address, lat, lon, pincodes, zones, active, created_at)
           VALUES (?, ?, ?, ?, ?, ?, '', '', 1, ?)`,
        )
        .run(city.id, name, code, address, lat, lon, nowIso());
      return { storeId, opsWarehouseId: opsId, warehouseId: Number(godown.lastInsertRowid), slug: storeSlug };
    }).immediate();
    logChange(gate, "warehouse.create", "warehouse", code, `${city.slug} ${name}`);
    return ok({ ...created, city, code, name }, 201);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (/unique/i.test(message)) return fail("conflict", "That warehouse code is already in use.", 409);
    throw error;
  }
}

function exceptionList(user: AdminPrincipal) {
  const gate = guard(user, "orders.read");
  if (isResponse(gate)) return gate;
  const { listExceptions } = require("../ops/exceptions") as typeof import("../ops/exceptions");
  return ok({ exceptions: listExceptions() });
}

function exceptionAssign(user: AdminPrincipal, id: number, body: Record<string, unknown>) {
  const gate = guard(user, "orders.update");
  if (isResponse(gate)) return gate;
  const { assignException, exceptionMessages } = require("../ops/exceptions") as typeof import("../ops/exceptions");
  const ownerStaffId = positiveId(String(body.ownerStaffId || body.ownerId || body.staffId || ""));
  const saved = assignException(id, ownerStaffId, body.dueAt ? String(body.dueAt) : undefined);
  if (!saved.ok) {
    const messages = exceptionMessages(saved.code);
    return NextResponse.json({ ok: false, error: { code: saved.code, message: saved.error, messages } }, { status: saved.code === "not_found" ? 404 : 409 });
  }
  logChange(gate, "exception.assign", "exception", String(id), `owner ${ownerStaffId}`);
  return ok({ id, ownerStaffId });
}

function slaAlertList(user: AdminPrincipal) {
  const gate = guard(user, "orders.read");
  if (isResponse(gate)) return gate;
  const { listSlaAlerts, slaOpenCount } = require("../sla/engine") as typeof import("../sla/engine");
  const { emailStatusLabel } = require("../sla/mailer") as typeof import("../sla/mailer");
  const alerts = listSlaAlerts({ storeId: gate.storeId });
  return ok({ alerts, openCount: slaOpenCount(), email: emailStatusLabel() });
}

async function slaAlertAck(user: AdminPrincipal, id: number, body: Record<string, unknown>) {
  const gate = guard(user, "orders.update");
  if (isResponse(gate)) return gate;
  if (!id) return fail("invalid", "Alert id is required.", 400);
  const { acknowledgeSlaAlert } = require("../sla/engine") as typeof import("../sla/engine");
  const minutes = body.minutes == null ? undefined : Number(body.minutes);
  const saved = acknowledgeSlaAlert(id, gate.id, Number.isFinite(minutes) ? minutes : undefined);
  if (!saved.ok) return fail(saved.code, saved.error, saved.code === "not_found" ? 404 : 409);
  logChange(gate, "sla.ack", "sla_alert", String(id), `until ${saved.acknowledgedUntil}`);
  return ok({ id, acknowledgedUntil: saved.acknowledgedUntil });
}

function slaAlertResolve(user: AdminPrincipal, id: number) {
  const gate = guard(user, "orders.update");
  if (isResponse(gate)) return gate;
  if (!id) return fail("invalid", "Alert id is required.", 400);
  const { resolveSlaAlert } = require("../sla/engine") as typeof import("../sla/engine");
  const saved = resolveSlaAlert(id, gate.id);
  if (!saved.ok) return fail(saved.code, saved.error, saved.code === "not_found" ? 404 : 409);
  logChange(gate, "sla.resolve", "sla_alert", String(id), "manual resolve");
  return ok({ id, resolved: true });
}

async function orderReturnReceive(user: AdminPrincipal, id: number, body: Record<string, unknown>) {
  const gate = guard(user, "orders.update");
  if (isResponse(gate)) return gate;
  const { receiveReturn, qcReturn } = require("../ops/returns") as typeof import("../ops/returns");
  const received = receiveReturn(id, gate.id, String(body.note || ""));
  if (!received.ok) {
    return NextResponse.json({ ok: false, error: { code: received.code, message: received.error, messages: received.messages } }, { status: 409 });
  }
  if (Array.isArray(body.lines) || body.qc) {
    const lines = Array.isArray(body.lines)
      ? (body.lines as { variantId: number; sellable: number; quarantine: number }[])
      : [];
    const qc = qcReturn(id, gate.id, lines, body.locationId ? Number(body.locationId) : undefined);
    if (!qc.ok) return NextResponse.json({ ok: false, error: { code: qc.code, message: qc.error, messages: qc.messages } }, { status: 409 });
  }
  logChange(gate, "return.receive", "order", String(id), received.replayed ? "replay" : "received");
  return ok({ id, returnId: received.id, replayed: received.replayed });
}

function tripList(user: AdminPrincipal, url: URL) {
  const gate = guard(user, "orders.assign");
  if (isResponse(gate)) return gate;
  const cityId = num(url.searchParams.get("cityId") || url.searchParams.get("city"));
  return ok({ trips: listTrips(cityId) });
}

function tripCreate(user: AdminPrincipal, body: Record<string, unknown>) {
  const gate = guard(user, "orders.assign");
  if (isResponse(gate)) return gate;
  const cityId = num(body.cityId);
  const orderIds = Array.isArray(body.orderIds) ? body.orderIds.map((id) => num(id)).filter((id) => id > 0) : [];
  if (body.preview) {
    const preview = previewTrip({ cityId, orderIds });
    if (!preview.ok) return fail("invalid", preview.error, 400);
    return ok({ preview });
  }
  const created = createTrip({ cityId, orderIds, actor: gate.name || gate.email || "admin" });
  if (!created.ok) return fail("invalid", created.error, 400);
  logChange(gate, "trip.create", "delivery_trip", String(created.tripId), orderIds.join(","));
  return ok({ tripId: created.tripId, trip: listTrips(cityId).find((row) => Number(row.id) === created.tripId) }, 201);
}

async function tripFinalize(user: AdminPrincipal, tripId: number) {
  const gate = guard(user, "orders.assign");
  if (isResponse(gate)) return gate;
  const result = await finalizeTrip(tripId, gate.name || gate.email || "admin");
  if (!result.ok) return fail("invalid", result.error, 400);
  logChange(gate, "trip.finalize", "delivery_trip", String(tripId), "");
  return ok({ trip: result.trip });
}

function supportList(user: AdminPrincipal) {
  const gate = guard(user, "orders.read");
  if (isResponse(gate)) return gate;
  return ok({ cases: listAdminSupport() });
}

function supportUpdate(user: AdminPrincipal, id: number, body: Record<string, unknown>) {
  const gate = guard(user, "orders.update");
  if (isResponse(gate)) return gate;
  const updated = updateSupportCase({ id, staffId: gate.id, status: String(body.status || ""), reply: String(body.reply || body.message || "") });
  if (!updated.ok) return fail(updated.code, updated.messages.en, updated.status);
  logChange(gate, "support.update", "support_case", String(id), updated.case.status);
  return ok({ case: updated.case });
}

async function riderPayout(user: AdminPrincipal, riderId: number, body: Record<string, unknown>, request: Request) {
  const gate = guard(user, "riders.manage");
  if (isResponse(gate)) return gate;
  const amountPaise = num(body.amountPaise) || Math.round(Number(body.amount || 0) * 100);
  const key = String(body.idempotencyKey || request.headers.get("idempotency-key") || "");
  const saved = recordRiderPayout({ riderId, amountPaise, note: String(body.note || ""), actor: gate.email || "admin", idempotencyKey: key });
  if (!saved.ok) {
    const lang = await requestLang(request);
    return apiLangError(saved.code, saved.messages, saved.code === "PAYOUT_DUPLICATE" ? 409 : 400, lang);
  }
  logChange(gate, "rider.payout", "rider", String(riderId), String(amountPaise));
  return ok({ payoutId: saved.payoutId });
}
