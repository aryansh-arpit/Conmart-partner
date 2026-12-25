"use server";

import { redirect } from "next/navigation";
import { requireStaff } from "../auth";
import { getSqlite } from "../db";
import { assertOrderScope } from "../order-scope";
import { reverseDeliveryFeeWaiver, waiveDeliveryFeeManual } from "../late-fee-waiver";

function orderScope(id: number) {
  return getSqlite().prepare("SELECT id, store_id as storeId FROM orders WHERE id = ?").get(id) as { id: number; storeId: number | null } | undefined;
}

export async function waiveDeliveryFeeAction(formData: FormData) {
  const user = await requireStaff("orders.update");
  const id = Number(formData.get("id"));
  const order = orderScope(id);
  if (!order || !assertOrderScope(user, order).ok) redirect("/admin/orders?error=not-allowed");
  const saved = waiveDeliveryFeeManual({ orderId: id, reason: String(formData.get("reason") || ""), staffId: user.id });
  if (!saved.ok) redirect(`/admin/orders/${id}?error=${encodeURIComponent(saved.messages.en)}`);
  redirect(`/admin/orders/${id}?ok=${encodeURIComponent("Delivery fee waived")}`);
}

export async function reverseDeliveryFeeWaiverAction(formData: FormData) {
  const user = await requireStaff("orders.update");
  const id = Number(formData.get("id"));
  const order = orderScope(id);
  if (!order || !assertOrderScope(user, order).ok) redirect("/admin/orders?error=not-allowed");
  const saved = reverseDeliveryFeeWaiver({ orderId: id, reason: String(formData.get("reason") || ""), staffId: user.id });
  if (!saved.ok) redirect(`/admin/orders/${id}?error=${encodeURIComponent(saved.messages.en)}`);
  redirect(`/admin/orders/${id}?ok=${encodeURIComponent("Delivery fee waiver reversed")}`);
}
