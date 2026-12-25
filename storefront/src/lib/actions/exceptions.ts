"use server";

import { redirect } from "next/navigation";
import { requireStaff } from "../auth";
import { assignException } from "../ops/exceptions";

export async function assignExceptionAction(formData: FormData) {
  await requireStaff("orders.update");
  const id = Number(formData.get("id"));
  const ownerStaffId = Number(formData.get("ownerStaffId"));
  const dueRaw = String(formData.get("dueAt") || "");
  const dueAt = dueRaw ? new Date(dueRaw).toISOString() : undefined;
  assignException(id, ownerStaffId, dueAt);
  redirect("/admin/exceptions");
}
