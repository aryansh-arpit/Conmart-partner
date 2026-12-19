import { NextResponse } from "next/server";
import { currentStaff, type StaffSession } from "../auth";
import { staffCan } from "../phase23-read";

export async function requireAnalyzerStaff(perm: "products.read" | "cities.manage"): Promise<StaffSession | NextResponse> {
  const user = await currentStaff();
  if (!user || !staffCan(user, perm)) return NextResponse.json({ error: "Login required" }, { status: 401 });
  return user;
}

export function rejectCrossSite(request: Request): NextResponse | null {
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site") return NextResponse.json({ error: "Blocked" }, { status: 403 });
  return null;
}

export function isStaff(value: StaffSession | NextResponse): value is StaffSession {
  return !(value instanceof NextResponse);
}
