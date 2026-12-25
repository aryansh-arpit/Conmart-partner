import { NextResponse } from "next/server";
import { handoverOrder } from "../handover";
import { warehouseLink } from "../ops/reservations";
import { accessDecision } from "../ops/roles";
import { loadOpsSession, type OpsPrincipal } from "../ops/session";
import { getSqlite } from "../db";
import { opsAudit } from "../ops/audit";

function ok(data: unknown, status = 200) {
  return NextResponse.json({ ok: true, data }, { status });
}

function fail(code: string, message: string, status: number) {
  return NextResponse.json({ ok: false, error: { code, message } }, { status });
}

async function opsFromRequest(request: Request): Promise<OpsPrincipal | null> {
  const header = request.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(\S+)/i);
  if (match) return loadOpsSession(match[1]);
  const cookie = request.headers.get("cookie") || "";
  const token = cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith("cm_ops="))?.slice("cm_ops=".length) || "";
  return token ? loadOpsSession(decodeURIComponent(token)) : null;
}

export async function handleOpsApi(request: Request, parts: string[]): Promise<Response> {
  const method = request.method.toUpperCase();
  const session = await opsFromRequest(request);
  if (!session) return fail("unauthorized", "Warehouse sign-in required.", 401);
  if (method === "GET" && ((parts[0] === "sla-alerts" && parts.length === 1) || (parts[0] === "alerts" && parts.length === 1))) {
    const { listSlaAlerts } = await import("../sla/engine");
    const alerts = listSlaAlerts({ warehouseId: session.warehouseId });
    return ok({ alerts, openCount: alerts.length, warehouseId: session.warehouseId });
  }
  const denied = accessDecision({
    role: session.role,
    perm: "dispatch",
    warehouseId: session.warehouseId,
    assignedWarehouseIds: session.warehouseIds,
  });
  if (denied) return fail("forbidden", "That warehouse action is not on your role.", 403);

  if (method === "POST" && parts[0] === "orders" && parts[2] === "handover") {
    const orderId = Number(parts[1]);
    if (!orderId) return fail("invalid", "Order id is required.", 400);
    let body: Record<string, unknown> = {};
    try {
      const text = await request.text();
      body = text.trim() ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      return fail("invalid_json", "Request body must be JSON.", 400);
    }
    const order = getSqlite()
      .prepare("SELECT id, store_id as storeId, delivery_rider_id as riderId FROM orders WHERE id = ?")
      .get(orderId) as { id: number; storeId: number | null; riderId: number | null } | undefined;
    if (!order) return fail("not_found", "That order was not found.", 404);
    const link = warehouseLink(session.warehouseId);
    if (!link || !order.storeId || order.storeId !== link.storeId) {
      return fail("forbidden", "That order is outside your warehouse.", 403);
    }
    const { assertOrderScope } = await import("../order-scope");
    if (!assertOrderScope({ storeId: link.storeId }, { storeId: order.storeId }).ok) {
      return fail("forbidden", "That order is outside your warehouse.", 403);
    }
    const riderId = Number(body.riderId) || order.riderId || 0;
    const saved = handoverOrder({
      orderId,
      riderId,
      actor: session.name,
      staffId: session.staffId,
      staffName: session.name,
      staffKind: "ops",
    });
    if (!saved.ok) return fail(saved.code, saved.error, saved.code === "not_found" ? 404 : 409);
    opsAudit(session.staffId, session.warehouseId, "order.handover", "order", String(orderId), `rider ${riderId} ${session.name}`);
    return ok({
      id: orderId,
      riderId,
      handedOver: true,
      replayed: saved.replayed,
      stockDeducted: saved.stockDeducted,
      staffId: session.staffId,
      staffName: session.name,
    });
  }

  return fail("not_found", "Unknown warehouse route.", 404);
}
