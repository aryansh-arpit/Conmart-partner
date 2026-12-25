"use server";

import { redirect } from "next/navigation";
import { assertSameOrigin, clientIp, rateLimit } from "../security";
import { warehousesForStaff } from "./catalog";
import { OpsError } from "./errors";
import { addGrnLine, approveGrn, createGrn, rejectGrn, removeGrnLine, submitGrn, type Actor } from "./grn";
import { attemptPinLogin } from "./pin";
import { cleanPhotoUrl, saveOpsPhoto } from "./photos";
import { auditSession, clearOpsCookie, clearOpsPreauth, currentOps, issueOpsSession, readOpsPreauth, requireOps, revokeOpsSession, setOpsCookie, setOpsPreauth } from "./session";

function actorFrom(session: Awaited<ReturnType<typeof requireOps>>): Actor {
  return {
    staffId: session.staffId,
    role: session.role,
    warehouseId: session.warehouseId,
    assignedWarehouseIds: session.warehouseIds,
  };
}

function go(path: string, error?: string): never {
  if (!error) redirect(path);
  const join = path.includes("?") ? "&" : "?";
  redirect(`${path}${join}error=${encodeURIComponent(error)}`);
}

export async function loginOpsAction(formData: FormData) {
  await assertSameOrigin();
  const ip = await clientIp();
  if (!rateLimit(`ops-pin:${ip}`, 30, 10 * 60 * 1000)) go("/ops/login", "rate");
  const result = attemptPinLogin({
    code: String(formData.get("code") || ""),
    pin: String(formData.get("pin") || ""),
  });
  if (!result.ok) go("/ops/login", result.error);
  if (!result.ok) return;
  if (result.warehouseIds.length === 1) {
    let token = "";
    try {
      token = issueOpsSession(result.staffId, result.warehouseIds[0]);
    } catch {
      go("/ops/login", "warehouse");
    }
    await setOpsCookie(token);
    auditSession(result.staffId, result.warehouseIds[0], "session.start");
    redirect("/ops");
  }
  await setOpsPreauth(result.staffId, result.warehouseIds);
  redirect("/ops/login?pick=1");
}

export async function chooseOpsWarehouseAction(formData: FormData) {
  await assertSameOrigin();
  const pre = await readOpsPreauth();
  const warehouseId = Number(formData.get("warehouseId"));
  if (!pre || !pre.warehouseIds.includes(warehouseId)) go("/ops/login", "warehouse");
  if (!pre) return;
  try {
    const token = issueOpsSession(pre.staffId, warehouseId);
    await clearOpsPreauth();
    await setOpsCookie(token);
    auditSession(pre.staffId, warehouseId, "session.start");
  } catch {
    go("/ops/login", "warehouse");
  }
  redirect("/ops");
}

export async function logoutOpsAction() {
  await assertSameOrigin();
  const session = await currentOps();
  if (session) {
    revokeOpsSession(session.sessionId);
    auditSession(session.staffId, session.warehouseId, "session.end");
  }
  await clearOpsCookie();
  redirect("/ops/login");
}

export async function switchOpsWarehouseAction(formData: FormData) {
  await assertSameOrigin();
  const session = await requireOps();
  const warehouseId = Number(formData.get("warehouseId"));
  const allowed = warehousesForStaff(session.warehouseIds).some((row) => row.id === warehouseId);
  if (!allowed) go("/ops/switch", "warehouse");
  try {
    revokeOpsSession(session.sessionId);
    const token = issueOpsSession(session.staffId, warehouseId);
    await setOpsCookie(token);
    auditSession(session.staffId, warehouseId, "session.switch");
  } catch {
    go("/ops/switch", "warehouse");
  }
  redirect("/ops");
}

export async function createGrnAction(formData: FormData) {
  const session = await requireOps("receive");
  await assertSameOrigin();
  const supplierId = Number(formData.get("supplierId"));
  const poRaw = String(formData.get("poId") || "");
  const poId = poRaw ? Number(poRaw) : null;
  const result = createGrn(actorFrom(session), { supplierId, poId: poId && Number.isInteger(poId) ? poId : null });
  if (!result.ok) go("/ops/receive/new", result.error);
  if (!result.ok) return;
  redirect(`/ops/receive/${result.id}`);
}

export async function addGrnLineAction(formData: FormData) {
  const session = await requireOps("receive");
  await assertSameOrigin();
  const grnId = Number(formData.get("grnId"));
  const variantId = Number(formData.get("variantId"));
  let photoUrl = "";
  try {
    const file = formData.get("photo");
    if (file instanceof File && file.size > 0) photoUrl = await saveOpsPhoto(file);
    else photoUrl = cleanPhotoUrl(String(formData.get("photoUrl") || ""));
  } catch (error) {
    go(`/ops/receive/${grnId}`, error instanceof OpsError ? error.code : "photo");
  }
  const result = addGrnLine(actorFrom(session), {
    grnId,
    variantId,
    qtyReceived: Number(formData.get("qtyReceived")),
    qtyDamaged: Number(formData.get("qtyDamaged")),
    qtyShort: Number(formData.get("qtyShort")),
    photoUrl,
  });
  if (!result.ok) go(`/ops/receive/${grnId}`, result.error);
  redirect(`/ops/receive/${grnId}`);
}

export async function removeGrnLineAction(formData: FormData) {
  const session = await requireOps("receive");
  await assertSameOrigin();
  const grnId = Number(formData.get("grnId"));
  const result = removeGrnLine(actorFrom(session), { grnId, lineId: Number(formData.get("lineId")) });
  if (!result.ok) go(`/ops/receive/${grnId}`, result.error);
  redirect(`/ops/receive/${grnId}`);
}

export async function submitGrnAction(formData: FormData) {
  const session = await requireOps("receive");
  await assertSameOrigin();
  const grnId = Number(formData.get("grnId"));
  const result = submitGrn(actorFrom(session), grnId);
  if (!result.ok) go(`/ops/receive/${grnId}`, result.error);
  redirect(`/ops/receive/${grnId}?ok=submitted`);
}

export async function approveGrnAction(formData: FormData) {
  const session = await requireOps("approve");
  await assertSameOrigin();
  const grnId = Number(formData.get("grnId"));
  const result = approveGrn(actorFrom(session), { grnId, locationId: Number(formData.get("locationId")) });
  if (!result.ok) go(`/ops/receive/${grnId}`, result.error);
  redirect(`/ops/receive/${grnId}?ok=approved`);
}

export async function rejectGrnAction(formData: FormData) {
  const session = await requireOps("approve");
  await assertSameOrigin();
  const grnId = Number(formData.get("grnId"));
  const result = rejectGrn(actorFrom(session), { grnId, reason: String(formData.get("reason") || "") });
  if (!result.ok) go(`/ops/receive/${grnId}`, result.error);
  redirect(`/ops/receive/${grnId}?ok=rejected`);
}
