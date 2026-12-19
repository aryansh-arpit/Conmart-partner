"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "../auth";
import { audit } from "../notify";
import { deleteCustomSynonymGroup, upsertCustomSynonymGroup } from "../search-synonym-store";

function go(message: string, error = false): never {
  redirect(`/admin/synonyms?${error ? "error" : "ok"}=${encodeURIComponent(message)}`);
}

export async function saveCustomSynonymAction(formData: FormData) {
  const user = await requireStaff("settings.manage");
  const id = String(formData.get("id") || "").trim();
  const terms = String(formData.get("terms") || "")
    .split(/[,|\n]/)
    .map((term) => term.trim())
    .filter(Boolean);
  try {
    upsertCustomSynonymGroup({ id: id || undefined, terms });
  } catch (error) {
    go(error instanceof Error ? error.message : "Could not save that synonym group.", true);
  }
  audit(user.id, "synonyms.save", "settings", id || "new", terms.join(", "));
  revalidatePath("/admin/synonyms");
  revalidatePath("/search");
  go(id ? "Custom synonym group updated." : "Custom synonym group added.");
}

export async function deleteCustomSynonymAction(formData: FormData) {
  const user = await requireStaff("settings.manage");
  const id = String(formData.get("id") || "").trim();
  if (!id) go("Missing synonym group.", true);
  deleteCustomSynonymGroup(id);
  audit(user.id, "synonyms.delete", "settings", id, "");
  revalidatePath("/admin/synonyms");
  revalidatePath("/search");
  go("Custom synonym group deleted.");
}
