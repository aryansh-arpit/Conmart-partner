"use server";

import { redirect } from "next/navigation";
import { assertSameOrigin } from "../security";
import { requireOps } from "./session";
import {
  approvePurchaseOrder,
  closePurchaseOrder,
  createPurchaseOrder,
  importPurchaseOrdersCsv,
  importSuppliersCsv,
  saveSupplier,
} from "./procurement";
import { approveCycleCount, recordCycleCount, startCycleCount, submitCycleCount } from "./cycle-count";
import type { Actor } from "./grn";

function go(path: string, error?: string): never {
  if (!error) redirect(path);
  const join = path.includes("?") ? "&" : "?";
  redirect(`${path}${join}error=${encodeURIComponent(error)}`);
}

function actorFrom(session: Awaited<ReturnType<typeof requireOps>>): Actor {
  return { staffId: session.staffId, role: session.role, warehouseId: session.warehouseId, assignedWarehouseIds: session.warehouseIds };
}

export async function saveSupplierAction(formData: FormData) {
  const session = await requireOps("admin");
  await assertSameOrigin();
  const result = saveSupplier(
    { staffId: session.staffId, role: session.role, warehouseId: session.warehouseId },
    {
      id: Number(formData.get("id") || 0) || undefined,
      name: String(formData.get("name") || ""),
      phone: String(formData.get("phone") || ""),
      gstin: String(formData.get("gstin") || ""),
      cityId: null,
      active: formData.get("active") === "1",
    },
  );
  if (!result.ok) go("/ops/admin/suppliers", result.error);
  redirect("/ops/admin/suppliers?ok=saved");
}

export async function importSuppliersAction(formData: FormData) {
  const session = await requireOps("admin");
  await assertSameOrigin();
  const result = importSuppliersCsv({ staffId: session.staffId, role: session.role, warehouseId: session.warehouseId }, String(formData.get("csv") || ""));
  if (!result.ok) go("/ops/admin/suppliers", result.error);
  redirect("/ops/admin/suppliers?ok=imported");
}

export async function createPoAction(formData: FormData) {
  const session = await requireOps("admin.view");
  await assertSameOrigin();
  const variantId = Number(formData.get("variantId"));
  const qtyOrdered = Number(formData.get("qtyOrdered"));
  const result = createPurchaseOrder(
    { staffId: session.staffId, role: session.role, warehouseId: session.warehouseId },
    { warehouseId: session.warehouseId, supplierId: Number(formData.get("supplierId")), note: String(formData.get("note") || ""), lines: [{ variantId, qtyOrdered }] },
  );
  if (!result.ok) go("/ops/admin/purchase-orders", result.error);
  redirect(`/ops/admin/purchase-orders?ok=created`);
}

export async function approvePoAction(formData: FormData) {
  const session = await requireOps("admin.view");
  await assertSameOrigin();
  const result = approvePurchaseOrder({ staffId: session.staffId, role: session.role, warehouseId: session.warehouseId }, Number(formData.get("poId")));
  if (!result.ok) go("/ops/admin/purchase-orders", result.error);
  redirect("/ops/admin/purchase-orders?ok=approved");
}

export async function closePoAction(formData: FormData) {
  const session = await requireOps("admin.view");
  await assertSameOrigin();
  const result = closePurchaseOrder({ staffId: session.staffId, role: session.role, warehouseId: session.warehouseId }, Number(formData.get("poId")));
  if (!result.ok) go("/ops/admin/purchase-orders", result.error);
  redirect("/ops/admin/purchase-orders?ok=closed");
}

export async function importPosAction(formData: FormData) {
  const session = await requireOps("admin.view");
  await assertSameOrigin();
  const result = importPurchaseOrdersCsv({ staffId: session.staffId, role: session.role, warehouseId: session.warehouseId }, String(formData.get("csv") || ""));
  if (!result.ok) go("/ops/admin/purchase-orders", result.error);
  redirect("/ops/admin/purchase-orders?ok=imported");
}

export async function startCycleCountAction() {
  const session = await requireOps("lookup");
  await assertSameOrigin();
  const result = startCycleCount(actorFrom(session));
  if (!result.ok) go("/ops/cycle-count", result.error);
  redirect(`/ops/cycle-count/${result.id}`);
}

export async function recordCycleCountAction(formData: FormData) {
  const session = await requireOps("lookup");
  await assertSameOrigin();
  const countId = Number(formData.get("countId"));
  const result = recordCycleCount(actorFrom(session), { countId, lineId: Number(formData.get("lineId")), countedQty: Number(formData.get("countedQty")) });
  if (!result.ok) go(`/ops/cycle-count/${countId}`, result.error);
  redirect(`/ops/cycle-count/${countId}?ok=saved`);
}

export async function submitCycleCountAction(formData: FormData) {
  const session = await requireOps("lookup");
  await assertSameOrigin();
  const countId = Number(formData.get("countId"));
  const result = submitCycleCount(actorFrom(session), countId);
  if (!result.ok) go(`/ops/cycle-count/${countId}`, result.error);
  redirect(`/ops/cycle-count/${countId}?ok=submitted`);
}

export async function approveCycleCountAction(formData: FormData) {
  const session = await requireOps("approve");
  await assertSameOrigin();
  const countId = Number(formData.get("countId"));
  const result = approveCycleCount(actorFrom(session), countId);
  if (!result.ok) go(`/ops/cycle-count/${countId}`, result.error);
  redirect(`/ops/cycle-count/${countId}?ok=approved`);
}
