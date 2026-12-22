import { cookies } from "next/headers";
import { bootstrap } from "@/lib/bootstrap";
import { sweepExpiredOffers } from "@/lib/delivery";
import { alertsError, alertsJson, listRiderAlerts, readAlertCursor } from "@/lib/order-alerts";
import { riderFromToken } from "@/lib/rider-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  bootstrap();
  const jar = await cookies();
  const rider = riderFromToken(jar.get("cm_rider")?.value || "");
  if (!rider) return alertsError("unauthorized", "Rider sign-in required.", 401);
  sweepExpiredOffers();
  const cursor = readAlertCursor(new URL(request.url));
  return alertsJson(listRiderAlerts(rider.id, cursor));
}
