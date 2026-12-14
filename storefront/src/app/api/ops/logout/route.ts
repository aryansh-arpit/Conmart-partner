import { NextResponse } from "next/server";
import { assertSameOrigin } from "@/lib/security";
import { auditSession, clearOpsCookie, currentOps, revokeOpsSession } from "@/lib/ops/session";

export const dynamic = "force-dynamic";

export async function POST() {
  await assertSameOrigin();
  const user = await currentOps();
  if (user) {
    revokeOpsSession(user.sessionId);
    auditSession(user.staffId, user.warehouseId, "session.end");
  }
  await clearOpsCookie();
  return NextResponse.json({ ok: true });
}
