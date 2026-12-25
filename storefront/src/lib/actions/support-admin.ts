"use server";

import { redirect } from "next/navigation";
import { requireStaff } from "../auth";
import { updateSupportCase } from "../support-cases";

export async function replySupportCase(formData: FormData) {
  const user = await requireStaff("orders.update");
  updateSupportCase({
    id: Number(formData.get("id")),
    staffId: user.id,
    status: String(formData.get("status") || ""),
    reply: String(formData.get("reply") || ""),
  });
  redirect("/admin/support?ok=Saved");
}
