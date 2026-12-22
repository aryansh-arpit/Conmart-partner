import { getSqlite, nowIso } from "./db";
import { warehouseLink } from "./ops/reservations";

export type AlertCursor = { sinceId: number; since: string };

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
  if (desk) return `CASE WHEN o.status = 'placed' THEN 1 ELSE 0 END`;
  return `CASE WHEN o.status IN ('placed', 'confirmed')
    AND NOT EXISTS (SELECT 1 FROM ops_fulfilments f WHERE f.order_id = o.id)
    AND EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id AND i.variant_id IS NOT NULL)
    THEN 1 ELSE 0 END`;
}

function mapStaff(row: OrderAlertRow): StaffAlert {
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

function loadStaffRows(scope: StaffAlertScope, cursor: AlertCursor | null): OrderAlertRow[] {
  if (scope.storeId < 0) return [];
  const sqlite = getSqlite();
  const activeExpr = staffActiveSql(scope.desk);
  const filters = ["1 = 1"];
  const params: Record<string, string | number> = {};
  if (scope.storeId) {
    filters.push("o.store_id = @store");
    params.store = scope.storeId;
  }
  if (scope.cityId) {
    filters.push("o.city_id = @city");
    params.city = scope.cityId;
  }
  const where = filters.join(" AND ");
  const select = `SELECT o.id, o.number, o.status, o.created_at as createdAt, COALESCE(o.is_test, 0) as isTest,
      c.name as cityName, c.slug as citySlug, ${itemCountSql()} as itemCount,
      o.store_id as storeId, o.city_id as cityId, ${activeExpr} as handled
    FROM orders o JOIN cities c ON c.id = o.city_id`;

  if (!cursor) {
    return sqlite
      .prepare(`${select} WHERE ${where} AND (${activeExpr}) = 1 ORDER BY o.id DESC LIMIT ${STAFF_LIMIT}`)
      .all(params) as OrderAlertRow[];
  }

  params.sinceId = cursor.sinceId;
  params.since = cursor.since || "";
  const fresh = sqlite
    .prepare(`${select} WHERE ${where} AND (o.id > @sinceId OR (@since != '' AND o.updated_at >= @since)) ORDER BY o.id ASC LIMIT ${STAFF_LIMIT}`)
    .all(params) as OrderAlertRow[];
  const active = sqlite
    .prepare(`${select} WHERE ${where} AND (${activeExpr}) = 1 ORDER BY o.id DESC LIMIT ${STAFF_LIMIT}`)
    .all(params) as OrderAlertRow[];
  const seen = new Set<number>();
  const rows: OrderAlertRow[] = [];
  for (const row of [...fresh, ...active]) {
    if (seen.has(row.id) || !inScope(row, scope)) continue;
    seen.add(row.id);
    rows.push(row);
  }
  rows.sort((a, b) => a.id - b.id);
  return rows;
}

function maxOrderCursor(scope: StaffAlertScope, cursor: AlertCursor | null): AlertCursor {
  const sqlite = getSqlite();
  const filters = ["1 = 1"];
  const params: Record<string, number> = {};
  if (scope.storeId > 0) {
    filters.push("store_id = @store");
    params.store = scope.storeId;
  }
  if (scope.cityId) {
    filters.push("city_id = @city");
    params.city = scope.cityId;
  }
  const row = sqlite
    .prepare(`SELECT COALESCE(MAX(id), 0) as id, COALESCE(MAX(created_at), '') as createdAt FROM orders WHERE ${filters.join(" AND ")}`)
    .get(params) as { id: number; createdAt: string };
  const sinceId = Math.max(cursor?.sinceId || 0, row.id || 0);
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
  const select = `SELECT o.id, o.number, o.created_at as createdAt, COALESCE(o.offered_at, o.updated_at, o.created_at) as assignedAt,
      COALESCE(o.is_test, 0) as isTest, c.name as cityName, c.slug as citySlug,
      ${itemCountSql()} as itemCount, o.delivery_status as deliveryStatus, o.offer_expires_at as offerExpiresAt,
      o.delivery_rider_id as riderId
    FROM orders o JOIN cities c ON c.id = o.city_id`;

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
  };

  const assigned = sqlite
    .prepare(
      `${select}
       WHERE o.delivery_rider_id = ? AND o.delivery_status = 'ASSIGNED'
       ORDER BY o.id DESC LIMIT ${STAFF_LIMIT}`,
    )
    .all(riderId) as RiderRow[];

  let fresh: RiderRow[] = [];
  if (cursor) {
    fresh = sqlite
      .prepare(
        `${select}
         WHERE (o.id > ? OR o.updated_at >= ?) AND (o.delivery_rider_id = ? OR EXISTS (
           SELECT 1 FROM rider_offers ro WHERE ro.order_id = o.id AND ro.rider_id = ?
         ))
         ORDER BY o.id ASC LIMIT ${STAFF_LIMIT}`,
      )
      .all(cursor.sinceId, cursor.since || "", riderId, riderId) as RiderRow[];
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
    const active = row.riderId === riderId && row.deliveryStatus === "ASSIGNED" && !expired;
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
    .prepare(`SELECT COALESCE(MAX(id), 0) as id FROM orders WHERE delivery_rider_id = ?`)
    .get(riderId) as { id: number };
  const maxOffer = sqlite
    .prepare(`SELECT COALESCE(MAX(order_id), 0) as id FROM rider_offers WHERE rider_id = ?`)
    .get(riderId) as { id: number };
  const sinceId = Math.max(cursor?.sinceId || 0, maxAssigned.id || 0, maxOffer.id || 0, ...alerts.map((alert) => alert.id), 0);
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
