import { alertsError, alertsJson, listStaffAlerts, readAlertCursor, staffAlertScopeForWarehouse } from "@/lib/order-alerts";
import { peekOps } from "@/lib/ops/session";
import { bootstrap } from "@/lib/bootstrap";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  bootstrap();
  const user = await peekOps();
  if (!user) return alertsError("unauthorized", "Ops sign-in required.", 401);
  const cursor = readAlertCursor(new URL(request.url));
  const data = listStaffAlerts(staffAlertScopeForWarehouse(user.warehouseId), cursor);
  const { listSlaAlerts } = await import("@/lib/sla/engine");
  return alertsJson({
    ...data,
    slaAlerts: listSlaAlerts({ warehouseId: user.warehouseId }),
    scope: { warehouseId: user.warehouseId, warehouseCode: user.warehouseCode },
  });
}
