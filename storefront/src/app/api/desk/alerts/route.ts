import { currentStaff } from "@/lib/auth";
import { bootstrap } from "@/lib/bootstrap";
import { alertsError, alertsJson, listStaffAlerts, readAlertCursor, staffAlertScopeForStore } from "@/lib/order-alerts";
import { staffCan } from "@/lib/phase23-read";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  bootstrap();
  const user = await currentStaff();
  if (!user) return alertsError("unauthorized", "Staff sign-in required.", 401);
  if (!staffCan(user, "ops") && !staffCan(user, "orders.accept") && !staffCan(user, "orders.read")) {
    return alertsError("forbidden", "That section is not on your role.", 403);
  }
  const cursor = readAlertCursor(new URL(request.url));
  const data = listStaffAlerts(staffAlertScopeForStore(user.storeId, true), cursor);
  return alertsJson({
    ...data,
    scope: { storeId: user.storeId || 0 },
  });
}
