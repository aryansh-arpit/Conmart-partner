import { NextResponse } from "next/server";
import { assertSameOrigin } from "@/lib/security";
import { currentOps } from "@/lib/ops/session";

export const dynamic = "force-dynamic";

export async function POST() {
  await assertSameOrigin();
  const user = await currentOps();
  if (!user) return NextResponse.json({ ok: false, error: "auth" }, { status: 401 });
  return NextResponse.json({ ok: true, warehouseId: user.warehouseId });
}
