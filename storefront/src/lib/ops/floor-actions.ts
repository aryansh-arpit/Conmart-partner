"use server";

import { redirect } from "next/navigation";
import { assertSameOrigin } from "../security";
import { OpsError } from "./errors";
import { confirmPick, createPickList, dispatchOrders, packOrder, shortPick } from "./fulfil";
import type { Actor } from "./grn";
import { cleanPhotoUrl, saveOpsPhoto } from "./photos";
import { requireOps } from "./session";
import { addTransferLine, cancelTransfer, createTransfer, dispatchTransfer, receiveTransfer, removeTransferLine } from "./transfers";

function actorFrom(session: Awaited<ReturnType<typeof requireOps>>): Actor {
  return { staffId: session.staffId, role: session.role, warehouseId: session.warehouseId, assignedWarehouseIds: session.warehouseIds };
}

function go(path: string, error?: string): never {
  if (!error) redirect(path);
  const join = path.includes("?") ? "&" : "?";
  redirect(`${path}${join}error=${encodeURIComponent(error)}`);
}

function ids(formData: FormData, key: string): number[] {
  return formData
    .getAll(key)
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value > 0);
}

function text(formData: FormData, key: string, max = 200): string {
  return String(formData.get(key) || "").slice(0, max);
}

export async function createPickListAction(formData: FormData) {
  const session = await requireOps("picklist");
  await assertSameOrigin();
  const result = createPickList(actorFrom(session), { orderIds: ids(formData, "orderId") });
  if (!result.ok) go("/ops/orders", result.error);
  if (!result.ok) return;
  redirect(`/ops/pick/${result.id}`);
}

export async function confirmPickAction(formData: FormData) {
  const session = await requireOps("pick");
  await assertSameOrigin();
  const pickListId = Number(formData.get("pickListId"));
  const result = confirmPick(actorFrom(session), {
    lineId: Number(formData.get("lineId")),
    binCode: text(formData, "binCode", 32),
    scanCode: text(formData, "scanCode", 64),
    manual: formData.get("manual") === "1",
    qty: Number(formData.get("qty")),
    shortReason: text(formData, "shortReason", 32),
  });
  if (!result.ok) go(`/ops/pick/${pickListId}?line=${Number(formData.get("lineId"))}`, result.error);
  redirect(`/ops/pick/${pickListId}?ok=line`);
}

export async function shortPickAction(formData: FormData) {
  const session = await requireOps("pick");
  await assertSameOrigin();
  const pickListId = Number(formData.get("pickListId"));
  const lineId = Number(formData.get("lineId"));
  const result = shortPick(actorFrom(session), { lineId, reason: text(formData, "reason", 32) });
  if (!result.ok) go(`/ops/pick/${pickListId}?line=${lineId}`, result.error);
  redirect(`/ops/pick/${pickListId}?ok=short`);
}

export async function packOrderAction(formData: FormData) {
  const session = await requireOps("pack");
  await assertSameOrigin();
  const fulfilmentId = Number(formData.get("fulfilmentId"));
  let photoUrl = "";
  try {
    const file = formData.get("photo");
    if (file instanceof File && file.size > 0) photoUrl = await saveOpsPhoto(file);
    else photoUrl = cleanPhotoUrl(String(formData.get("photoUrl") || ""));
  } catch (error) {
    go(`/ops/pack/${fulfilmentId}`, error instanceof OpsError ? error.code : "photo");
  }
  const result = packOrder(actorFrom(session), {
    fulfilmentId,
    weightKg: text(formData, "weightKg", 12),
    photoUrl,
    packages: Number(formData.get("packages") || 1),
    shortAck: formData.get("shortAck") === "1",
  });
  if (!result.ok) go(`/ops/pack/${fulfilmentId}`, result.error);
  redirect(`/ops/pack/${fulfilmentId}?ok=packed`);
}

export async function handoverOpsAction(formData: FormData) {
  const session = await requireOps("dispatch");
  await assertSameOrigin();
  const orderId = Number(formData.get("orderId"));
  const riderId = Number(formData.get("riderId"));
  const { handoverOrder } = await import("../handover");
  const { warehouseLink } = await import("./reservations");
  const { getSqlite } = await import("../db");
  const { assertOrderScope } = await import("../order-scope");
  const link = warehouseLink(session.warehouseId);
  const order = getSqlite().prepare("SELECT store_id as storeId FROM orders WHERE id = ?").get(orderId) as { storeId: number | null } | undefined;
  if (!link || !order || order.storeId !== link.storeId) go("/ops/handover", "warehouse");
  if (!assertOrderScope({ storeId: link?.storeId ?? null }, { storeId: order?.storeId ?? null }).ok) go("/ops/handover", "warehouse");
  const saved = handoverOrder({
    orderId,
    riderId,
    actor: session.name,
    staffId: session.staffId,
    staffName: session.name,
    staffKind: "ops",
  });
  if (!saved.ok) go("/ops/handover", saved.error);
  const { opsAudit } = await import("./audit");
  opsAudit(session.staffId, session.warehouseId, "order.handover", "order", String(orderId), `rider ${riderId} ${session.name}`);
  redirect(`/ops/handover?ok=${encodeURIComponent(saved.replayed ? "Already handed over" : "Handed over to rider")}`);
}

export async function dispatchAction(formData: FormData) {
  const session = await requireOps("dispatch");
  await assertSameOrigin();
  const result = dispatchOrders(actorFrom(session), {
    fulfilmentIds: ids(formData, "fulfilmentId"),
    driverName: text(formData, "driverName", 80),
    driverPhone: text(formData, "driverPhone", 20),
    vehicleNo: text(formData, "vehicleNo", 20),
  });
  if (!result.ok) go("/ops/dispatch", result.error);
  if (!result.ok) return;
  redirect(`/ops/dispatch/${result.id}?ok=dispatched`);
}

export async function createTransferAction(formData: FormData) {
  const session = await requireOps("transfer");
  await assertSameOrigin();
  const result = createTransfer(actorFrom(session), { toWarehouseId: Number(formData.get("toWarehouseId")), note: text(formData, "note") });
  if (!result.ok) go("/ops/transfers/new", result.error);
  if (!result.ok) return;
  redirect(`/ops/transfers/${result.id}`);
}

export async function addTransferLineAction(formData: FormData) {
  const session = await requireOps("transfer");
  await assertSameOrigin();
  const transferId = Number(formData.get("transferId"));
  const result = addTransferLine(actorFrom(session), {
    transferId,
    variantId: Number(formData.get("variantId")),
    qty: Number(formData.get("qty")),
    fromLocationId: Number(formData.get("fromLocationId")),
  });
  if (!result.ok) go(`/ops/transfers/${transferId}`, result.error);
  redirect(`/ops/transfers/${transferId}`);
}

export async function removeTransferLineAction(formData: FormData) {
  const session = await requireOps("transfer");
  await assertSameOrigin();
  const transferId = Number(formData.get("transferId"));
  const result = removeTransferLine(actorFrom(session), { transferId, lineId: Number(formData.get("lineId")) });
  if (!result.ok) go(`/ops/transfers/${transferId}`, result.error);
  redirect(`/ops/transfers/${transferId}`);
}

export async function cancelTransferAction(formData: FormData) {
  const session = await requireOps("transfer");
  await assertSameOrigin();
  const transferId = Number(formData.get("transferId"));
  const result = cancelTransfer(actorFrom(session), transferId);
  if (!result.ok) go(`/ops/transfers/${transferId}`, result.error);
  redirect(`/ops/transfers/${transferId}`);
}

export async function dispatchTransferAction(formData: FormData) {
  const session = await requireOps("transfer");
  await assertSameOrigin();
  const transferId = Number(formData.get("transferId"));
  const result = dispatchTransfer(actorFrom(session), {
    transferId,
    vehicleNo: text(formData, "vehicleNo", 20),
    driverName: text(formData, "driverName", 80),
  });
  if (!result.ok) go(`/ops/transfers/${transferId}`, result.error);
  redirect(`/ops/transfers/${transferId}?ok=dispatched`);
}

export async function receiveTransferAction(formData: FormData) {
  const session = await requireOps("transfer.receive");
  await assertSameOrigin();
  const transferId = Number(formData.get("transferId"));
  const received: Record<number, number> = {};
  const reasons: Record<number, string> = {};
  for (const lineId of ids(formData, "lineId")) {
    const raw = String(formData.get(`received_${lineId}`) ?? "");
    received[lineId] = raw === "" ? Number.NaN : Number(raw);
    reasons[lineId] = text(formData, `reason_${lineId}`);
  }
  const result = receiveTransfer(actorFrom(session), {
    transferId,
    locationId: Number(formData.get("locationId")),
    received,
    reasons,
  });
  if (!result.ok) go(`/ops/transfers/${transferId}`, result.error);
  if (!result.ok) return;
  redirect(`/ops/transfers/${transferId}?ok=received&variance=${result.variance}`);
}
