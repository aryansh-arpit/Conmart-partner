"use server";

import { redirect } from "next/navigation";
import { assertSameOrigin } from "../security";
import {
  createLocation,
  createStaff,
  createWarehouse,
  resetStaffPin,
  runWarehouseSync,
  updateWarehouseFulfilment,
  setStaffActive,
  unlockStaff,
  updateLocation,
  updateStaffRole,
  updateStaffWarehouses,
  updateWarehouse,
  type AdminActor,
} from "./admin";
import { requireOps } from "./session";

function go(path: string, error?: string): never {
  if (!error) redirect(path);
  const join = path.includes("?") ? "&" : "?";
  redirect(`${path}${join}error=${encodeURIComponent(error)}`);
}

function actorFrom(session: Awaited<ReturnType<typeof requireOps>>): AdminActor {
  return { staffId: session.staffId, role: session.role, warehouseId: session.warehouseId };
}

function ids(formData: FormData, key: string): number[] {
  return formData
    .getAll(key)
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value > 0);
}

export async function createStaffAction(formData: FormData) {
  const session = await requireOps("admin");
  await assertSameOrigin();
  const result = createStaff(actorFrom(session), {
    name: String(formData.get("name") || ""),
    code: String(formData.get("code") || ""),
    role: String(formData.get("role") || ""),
    warehouseIds: ids(formData, "warehouseId"),
    pin: String(formData.get("pin") || ""),
    confirm: String(formData.get("confirm") || ""),
  });
  if (!result.ok) go("/ops/admin/staff/new", result.error);
  if (!result.ok) return;
  redirect(`/ops/admin/staff/${result.id}`);
}

export async function updateStaffRoleAction(formData: FormData) {
  const session = await requireOps("admin");
  await assertSameOrigin();
  const staffId = Number(formData.get("staffId"));
  const result = updateStaffRole(actorFrom(session), { staffId, role: String(formData.get("role") || "") });
  if (!result.ok) go(`/ops/admin/staff/${staffId}`, result.error);
  redirect(`/ops/admin/staff/${staffId}?ok=role`);
}

export async function updateStaffWarehousesAction(formData: FormData) {
  const session = await requireOps("admin");
  await assertSameOrigin();
  const staffId = Number(formData.get("staffId"));
  const result = updateStaffWarehouses(actorFrom(session), { staffId, warehouseIds: ids(formData, "warehouseId") });
  if (!result.ok) go(`/ops/admin/staff/${staffId}`, result.error);
  redirect(`/ops/admin/staff/${staffId}?ok=warehouse`);
}

export async function setStaffActiveAction(formData: FormData) {
  const session = await requireOps("admin");
  await assertSameOrigin();
  const staffId = Number(formData.get("staffId"));
  const result = setStaffActive(actorFrom(session), { staffId, active: formData.get("active") === "1" });
  if (!result.ok) go(`/ops/admin/staff/${staffId}`, result.error);
  redirect(`/ops/admin/staff/${staffId}?ok=active`);
}

export async function unlockStaffAction(formData: FormData) {
  const session = await requireOps("admin");
  await assertSameOrigin();
  const staffId = Number(formData.get("staffId"));
  const result = unlockStaff(actorFrom(session), staffId);
  if (!result.ok) go(`/ops/admin/staff/${staffId}`, result.error);
  redirect(`/ops/admin/staff/${staffId}?ok=unlock`);
}

export async function resetStaffPinAction(formData: FormData) {
  const session = await requireOps("admin");
  await assertSameOrigin();
  const staffId = Number(formData.get("staffId"));
  const result = resetStaffPin(actorFrom(session), {
    staffId,
    pin: String(formData.get("pin") || ""),
    confirm: String(formData.get("confirm") || ""),
  });
  if (!result.ok) go(`/ops/admin/staff/${staffId}`, result.error);
  redirect(`/ops/admin/staff/${staffId}?ok=pin`);
}

export async function createWarehouseAction(formData: FormData) {
  const session = await requireOps("admin");
  await assertSameOrigin();
  const result = createWarehouse(actorFrom(session), {
    cityId: Number(formData.get("cityId")),
    code: String(formData.get("code") || ""),
    name: String(formData.get("name") || ""),
  });
  if (!result.ok) go("/ops/admin/warehouses/new", result.error);
  if (!result.ok) return;
  redirect(`/ops/admin/warehouses/${result.id}`);
}

export async function updateWarehouseAction(formData: FormData) {
  const session = await requireOps("admin");
  await assertSameOrigin();
  const warehouseId = Number(formData.get("warehouseId"));
  const result = updateWarehouse(actorFrom(session), {
    warehouseId,
    cityId: Number(formData.get("cityId")),
    code: String(formData.get("code") || ""),
    name: String(formData.get("name") || ""),
    active: formData.get("active") === "1",
  });
  if (!result.ok) go(`/ops/admin/warehouses/${warehouseId}`, result.error);
  redirect(`/ops/admin/warehouses/${warehouseId}?ok=saved`);
}

export async function createLocationAction(formData: FormData) {
  const session = await requireOps("admin");
  await assertSameOrigin();
  const warehouseId = Number(formData.get("warehouseId"));
  const parentRaw = String(formData.get("parentId") || "");
  const result = createLocation(actorFrom(session), {
    warehouseId,
    kind: String(formData.get("kind") || ""),
    parentId: parentRaw ? Number(parentRaw) : null,
    code: String(formData.get("code") || ""),
    name: String(formData.get("name") || ""),
    sortKey: Number(formData.get("sortKey")),
  });
  if (!result.ok) go(`/ops/admin/warehouses/${warehouseId}`, result.error);
  redirect(`/ops/admin/warehouses/${warehouseId}?ok=location`);
}

export async function updateLocationAction(formData: FormData) {
  const session = await requireOps("admin");
  await assertSameOrigin();
  const warehouseId = Number(formData.get("warehouseId"));
  const result = updateLocation(actorFrom(session), {
    locationId: Number(formData.get("locationId")),
    code: String(formData.get("code") || ""),
    name: String(formData.get("name") || ""),
    sortKey: Number(formData.get("sortKey")),
    active: formData.get("active") === "1",
  });
  if (!result.ok) go(`/ops/admin/warehouses/${warehouseId}`, result.error);
  redirect(`/ops/admin/warehouses/${warehouseId}?ok=location`);
}

export async function updateWarehouseFulfilmentAction(formData: FormData) {
  const session = await requireOps("admin");
  await assertSameOrigin();
  const warehouseId = Number(formData.get("warehouseId"));
  const storeRaw = Number(formData.get("storeId") || 0);
  const result = updateWarehouseFulfilment(actorFrom(session), {
    warehouseId,
    storeId: Number.isInteger(storeRaw) && storeRaw > 0 ? storeRaw : null,
    stockSync: formData.get("stockSync") === "1",
  });
  if (!result.ok) go(`/ops/admin/warehouses/${warehouseId}`, result.error);
  if (!result.ok) return;
  redirect(`/ops/admin/warehouses/${warehouseId}?ok=fulfilment&synced=${result.synced}`);
}

export async function runWarehouseSyncAction(formData: FormData) {
  const session = await requireOps("admin");
  await assertSameOrigin();
  const warehouseId = Number(formData.get("warehouseId"));
  const result = runWarehouseSync(actorFrom(session), warehouseId);
  if (!result.ok) go(`/ops/admin/warehouses/${warehouseId}`, result.error);
  if (!result.ok) return;
  redirect(`/ops/admin/warehouses/${warehouseId}?ok=sync&synced=${result.updated}`);
}
