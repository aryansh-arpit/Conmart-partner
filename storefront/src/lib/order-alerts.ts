import { getSqlite, nowIso } from "./db";
import { diagnoseUnassigned } from "./delivery";
import { warehouseLink } from "./ops/reservations";
import { intSetting } from "./settings";

export type AlertCursor = { sinceId: number; since: string };

export type StaffAlertKind = "new_order" | "unassigned";

export type StaffAlert = {
  id: number;
  orderId: number;
  orderNumber: string;
  city: string;
  citySlug: string;
  createdAt: string;
  isTest: boolean;
  active: boolean;
  itemCount: number;
  status: string;
  kind: StaffAlertKind;
  reason: string;
  ringAt: string;
  ringEveryMinutes: number;
};

export type RiderAlert = {
  id: number;
  orderId: number;
  orderNumber: string;
  city: string;
  citySlug: string;
  createdAt: string;
  assignedAt: string;
  isTest: boolean;
  active: boolean;
  itemCount: number;
  deliveryStatus: string;
  offerExpiresAt: string | null;
};

export type StaffAlertScope = {
  storeId: number;
  cityId: number;
  warehouseId: number;
  desk: boolean;
};

type OrderAlertRow = {
  id: number;
  number: string;
  status: string;
  createdAt: string;
  isTest: number;
  cityName: string;
  citySlug: string;
  itemCount: number;
  storeId: number | null;
  cityId: number;
  handled: number;
  riderId: number | null;
  updatedAt: string;
  loadGrams: number;
};

const STAFF_LIMIT = 40;

function parseCursor(sinceIdRaw: string | null, sinceRaw: string | null): AlertCursor | null {
  if (sinceIdRaw == null || sinceIdRaw === "") return null;
  const sinceId = Number(sinceIdRaw);
  if (!Number.isInteger(sinceId) || sinceId < 0) return null;
  const since = (sinceRaw || "").trim();
  return { sinceId, since };
}

export function readAlertCursor(url: URL): AlertCursor | null {
  return parseCursor(url.searchParams.get("sinceId"), url.searchParams.get("since"));
}

function itemCountSql(): string {
  return `(SELECT COALESCE(SUM(i.qty), 0) FROM order_items i WHERE i.order_id = o.id)`;
}

function staffActiveSql(desk: boolean): string {
  if (desk) {
    return `CASE WHEN o.status = 'placed' THEN 1
      WHEN o.status IN ('confirmed', 'packing', 'packed')
        AND (o.delivery_rider_id IS NULL OR o.delivery_rider_id = 0)
        AND o.status NOT IN ('cancelled', 'delivered')
      THEN 1 ELSE 0 END`;
  }
  return `CASE WHEN o.status IN ('placed', 'confirmed')
    AND (o.delivery_rider_id IS NULL OR o.delivery_rider_id = 0)
    AND COALESCE(o.delivery_status, '') IN ('', 'FAILED')
    AND NOT EXISTS (SELECT 1 FROM ops_fulfilments f WHERE f.order_id = o.id)
    AND EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id AND i.variant_id IS NOT NULL)
    THEN 1 ELSE 0 END`;
}

function unassignedRingMinutes(): number {
  const value = intSetting("unassigned_alert_ring_minutes", 10);
  return value > 0 && value <= 180 ? value : 10;
}

function mapStaff(row: OrderAlertRow): StaffAlert {
  const unassigned =
    row.handled === 1 &&
    row.status !== "placed" &&
    (row.riderId == null || row.riderId === 0);
  let reason = "";
  if (unassigned) {
    try {
      reason = diagnoseUnassigned(row.id).code;
    } catch {
      reason = "";
    }
  }
  return {
    id: row.id,
    orderId: row.id,
    orderNumber: row.number,
    city: row.cityName,
    citySlug: row.citySlug,
    createdAt: row.createdAt,
    isTest: row.isTest === 1,
    active: row.handled === 1,
    itemCount: row.itemCount,
    status: row.status,
    kind: unassigned ? "unassigned" : "new_order",
    reason,
    ringAt: unassigned ? row.updatedAt || row.createdAt : row.createdAt,
    ringEveryMinutes: unassigned ? unassignedRingMinutes() : 10,
  };
}

function inScope(row: { storeId: number | null; cityId: number }, scope: StaffAlertScope): boolean {
  if (scope.storeId && row.storeId !== scope.storeId) return false;
  if (scope.cityId && row.cityId !== scope.cityId) return false;
  return true;
}

export function staffAlertScopeForStore(storeId: number | null | undefined, desk: boolean): StaffAlertScope {
  return { storeId: storeId || 0, cityId: 0, warehouseId: 0, desk };
}

export function staffAlertScopeForWarehouse(warehouseId: number): StaffAlertScope {
  const link = warehouseLink(warehouseId);
  return { storeId: link?.storeId || -1, cityId: 0, warehouseId, desk: false };
}

export function staffAlertScopeForAdmin(input: { staffStoreId: number | null; cityId: number; storeId: number }): StaffAlertScope {
  const storeId = input.staffStoreId || input.storeId || 0;
  const cityId = input.staffStoreId ? 0 : input.cityId || 0;
  return { storeId, cityId, warehouseId: 0, desk: true };
}

function staffScopeSql(scope: StaffAlertScope): { sql: string; params: Record<string, string | number> } {
  const params: Record<string, string | number> = {};
  if (scope.storeId > 0) {
    params.store = scope.storeId;
    return { sql: "o.store_id = @store", params };
  }
  if (scope.cityId > 0) {
    params.city = scope.cityId;
    return { sql: "o.city_id = @city", params };
  }
  return { sql: "o.id > 0", params };
}

function staffStatusSql(desk: boolean): string {
  return desk ? "o.status IN ('placed', 'confirmed', 'packing', 'packed')" : "o.status IN ('placed', 'confirmed')";
}

export function staffAlertQuerySql(scope: StaffAlertScope, kind: "active" | "fresh" | "changed"): string {
  const scopeSql = staffScopeSql(scope).sql;
  const activeExpr = staffActiveSql(scope.desk);
  const select = `SELECT o.id, o.number, o.status, o.created_at as createdAt, COALESCE(o.is_test, 0) as isTest,
      c.name as cityName, c.slug as citySlug, ${itemCountSql()} as itemCount,
      o.store_id as storeId, o.city_id as cityId, ${activeExpr} as handled,
      o.delivery_rider_id as riderId, o.updated_at as updatedAt, COALESCE(o.load_grams, 0) as loadGrams
    FROM orders o JOIN cities c ON c.id = o.city_id`;
  if (kind === "active") {
    return `${select} WHERE ${scopeSql} AND ${staffStatusSql(scope.desk)} AND (${activeExpr}) = 1 ORDER BY o.id DESC LIMIT ${STAFF_LIMIT}`;
  }
  if (kind === "fresh") {
    return `${select} WHERE ${scopeSql} AND o.id > @sinceId ORDER BY o.id ASC LIMIT ${STAFF_LIMIT}`;
  }
  return `${select} WHERE ${scopeSql} AND o.updated_at >= @since ORDER BY o.id ASC LIMIT ${STAFF_LIMIT}`;
}

export function riderAlertQuerySql(kind: "assigned" | "changed"): string {
  const select = `SELECT o.id, o.number, o.created_at as createdAt, COALESCE(o.offered_at, o.updated_at, o.created_at) as assignedAt,
      COALESCE(o.is_test, 0) as isTest, c.name as cityName, c.slug as citySlug,
      ${itemCountSql()} as itemCount, o.delivery_status as deliveryStatus, o.offer_expires_at as offerExpiresAt,
      o.delivery_rider_id as riderId, o.status as orderStatus
    FROM orders o JOIN cities c ON c.id = o.city_id`;
  if (kind === "assigned") {
    return `${select} WHERE o.delivery_rider_id = ? AND o.delivery_status = 'ASSIGNED' ORDER BY o.id DESC LIMIT ${STAFF_LIMIT}`;
  }
  return `${select}
    WHERE o.delivery_rider_id = ? AND (o.id > ? OR o.updated_at >= ?)
    ORDER BY o.id ASC LIMIT ${STAFF_LIMIT}`;
}

function loadStaffRows(scope: StaffAlertScope, cursor: AlertCursor | null): OrderAlertRow[] {
  if (scope.storeId < 0) return [];
  const sqlite = getSqlite();
  const scoped = staffScopeSql(scope);
  if (!cursor) {
    return sqlite.prepare(staffAlertQuerySql(scope, "active")).all(scoped.params) as OrderAlertRow[];
  }
  const fresh = sqlite
    .prepare(staffAlertQuerySql(scope, "fresh"))
    .all({ ...scoped.params, sinceId: cursor.sinceId }) as OrderAlertRow[];
  const changed = cursor.since
    ? (sqlite.prepare(staffAlertQuerySql(scope, "changed")).all({ ...scoped.params, since: cursor.since }) as OrderAlertRow[])
    : [];
  const active = sqlite.prepare(staffAlertQuerySql(scope, "active")).all(scoped.params) as OrderAlertRow[];
  const seen = new Set<number>();
  const rows: OrderAlertRow[] = [];
  for (const row of [...fresh, ...changed, ...active]) {
    if (seen.has(row.id) || !inScope(row, scope)) continue;
    seen.add(row.id);
    rows.push(row);
  }
  rows.sort((a, b) => a.id - b.id);
  return rows;
}

function maxOrderCursor(scope: StaffAlertScope, cursor: AlertCursor | null): AlertCursor {
  const sqlite = getSqlite();
  let row: { id: number } | undefined;
  if (scope.storeId > 0) {
    row = sqlite.prepare(`SELECT id FROM orders WHERE store_id = ? ORDER BY id DESC LIMIT 1`).get(scope.storeId) as { id: number } | undefined;
  } else if (scope.cityId > 0) {
    row = sqlite.prepare(`SELECT id FROM orders WHERE city_id = ? ORDER BY id DESC LIMIT 1`).get(scope.cityId) as { id: number } | undefined;
  } else {
    row = sqlite.prepare(`SELECT id FROM orders ORDER BY id DESC LIMIT 1`).get() as { id: number } | undefined;
  }
  const sinceId = Math.max(cursor?.sinceId || 0, row?.id || 0);
  return { sinceId, since: nowIso() };
}

export function listStaffAlerts(scope: StaffAlertScope, cursor: AlertCursor | null): {
  serverTime: string;
  cursor: AlertCursor;
  bootstrap: boolean;
  alerts: StaffAlert[];
} {
  const serverTime = nowIso();
  const alerts = loadStaffRows(scope, cursor).map(mapStaff);
  return {
    serverTime,
    cursor: maxOrderCursor(scope, cursor),
    bootstrap: !cursor,
    alerts,
  };
}

export function listRiderAlerts(riderId: number, cursor: AlertCursor | null): {
  serverTime: string;
  cursor: AlertCursor;
  bootstrap: boolean;
  alerts: RiderAlert[];
} {
  const sqlite = getSqlite();
  const serverTime = nowIso();

  type RiderRow = {
    id: number;
    number: string;
    createdAt: string;
    assignedAt: string;
    isTest: number;
    cityName: string;
    citySlug: string;
    itemCount: number;
    deliveryStatus: string;
    offerExpiresAt: string | null;
    riderId: number | null;
    orderStatus: string;
  };

  const assigned = sqlite.prepare(riderAlertQuerySql("assigned")).all(riderId) as RiderRow[];

  let fresh: RiderRow[] = [];
  if (cursor) {
    fresh = sqlite.prepare(riderAlertQuerySql("changed")).all(riderId, cursor.sinceId, cursor.since || "") as RiderRow[];
    const offered = sqlite
      .prepare(
        `SELECT o.id FROM rider_offers ro JOIN orders o ON o.id = ro.order_id
         WHERE ro.rider_id = ? AND (o.id > ? OR o.updated_at >= ?)
         ORDER BY o.id ASC LIMIT ${STAFF_LIMIT}`,
      )
      .all(riderId, cursor.sinceId, cursor.since || "") as { id: number }[];
    if (offered.length) {
      const ids = offered.map((row) => row.id);
      const extra = sqlite
        .prepare(
          `SELECT o.id, o.number, o.created_at as createdAt, COALESCE(o.offered_at, o.updated_at, o.created_at) as assignedAt,
              COALESCE(o.is_test, 0) as isTest, c.name as cityName, c.slug as citySlug,
              ${itemCountSql()} as itemCount, o.delivery_status as deliveryStatus, o.offer_expires_at as offerExpiresAt,
              o.delivery_rider_id as riderId, o.status as orderStatus
           FROM orders o JOIN cities c ON c.id = o.city_id
           WHERE o.id IN (${ids.map(() => "?").join(",")})`,
        )
        .all(...ids) as RiderRow[];
      fresh = [...fresh, ...extra];
    }
  }

  const seen = new Set<number>();
  const rows: RiderRow[] = [];
  for (const row of [...(cursor ? fresh : assigned), ...assigned]) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    rows.push(row);
  }

  const alerts = rows.map((row) => {
    const expired = Boolean(row.offerExpiresAt && row.offerExpiresAt <= serverTime);
    const active = row.riderId === riderId && row.deliveryStatus === "ASSIGNED" && row.orderStatus !== "cancelled" && !expired;
    return {
      id: row.id,
      orderId: row.id,
      orderNumber: row.number,
      city: row.cityName,
      citySlug: row.citySlug,
      createdAt: row.createdAt,
      assignedAt: row.assignedAt,
      isTest: row.isTest === 1,
      active,
      itemCount: row.itemCount,
      deliveryStatus: row.riderId === riderId ? row.deliveryStatus : "",
      offerExpiresAt: row.offerExpiresAt,
    };
  });

  const maxAssigned = sqlite
    .prepare(`SELECT id FROM orders WHERE delivery_rider_id = ? ORDER BY id DESC LIMIT 1`)
    .get(riderId) as { id: number } | undefined;
  const maxAssignedId = maxAssigned?.id || 0;
  const maxOffer = sqlite
    .prepare(`SELECT order_id as id FROM rider_offers WHERE rider_id = ? ORDER BY order_id DESC LIMIT 1`)
    .get(riderId) as { id: number } | undefined;
  const maxOfferId = maxOffer?.id || 0;
  const sinceId = Math.max(cursor?.sinceId || 0, maxAssignedId, maxOfferId, ...alerts.map((alert) => alert.id), 0);
  return {
    serverTime,
    cursor: { sinceId, since: serverTime },
    bootstrap: !cursor,
    alerts,
  };
}

export function alertsJson(data: unknown, status = 200): Response {
  return Response.json(
    { ok: true, data },
    { status, headers: { "Cache-Control": "no-store, no-cache, must-revalidate", Pragma: "no-cache" } },
  );
}

export function alertsError(code: string, message: string, status: number): Response {
  return Response.json(
    { ok: false, error: { code, message } },
    { status, headers: { "Cache-Control": "no-store, no-cache, must-revalidate", Pragma: "no-cache" } },
  );
}
