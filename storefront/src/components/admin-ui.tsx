import { Suspense } from "react";
import { AdminFrame } from "@/components/admin-shell";
import { acceptOrdersLockedOff, ordersAccepted } from "@/lib/accept-orders";
import { resolveAdminScope } from "@/lib/admin-scope";
import type { StaffSession } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { t, type Lang, type MessageKey } from "@/lib/i18n";
import { translateFlash } from "@/lib/i18n/flash";
import { displayEventNote, displayStatus } from "@/lib/i18n/status";
import { readStaffLang } from "@/lib/lang-cookie";
import { staffCan } from "@/lib/phase23-read";
import { ADMIN_NAV } from "@/lib/permissions";

export const inputClass = "h-11 w-full rounded-lg border border-line bg-white px-3 text-base";
export const buttonClass = "h-11 rounded-lg bg-navy px-3 text-sm font-semibold text-white";

export async function AdminShell({ user, children }: { user: StaffSession; children: React.ReactNode }) {
  const scope = await resolveAdminScope({});
  const cities = getSqlite().prepare(`SELECT id, name FROM cities ORDER BY name`).all() as { id: number; name: string }[];
  const stores = getSqlite().prepare(`SELECT id, name, city_id as cityId FROM stores ORDER BY name`).all() as { id: number; name: string; cityId: number }[];
  const links = ADMIN_NAV.filter((item) => staffCan(user, item.perm)).map((item) => ({ href: item.href, label: item.label, group: item.group }));
  return (
    <Suspense fallback={<div className="min-h-dvh bg-paper px-4 py-4">{children}</div>}>
      <AdminFrame user={user} links={links} cities={cities} stores={stores} scope={scope} accepting={ordersAccepted()} locked={acceptOrdersLockedOff()} canToggle={staffCan(user, "settings.manage")}>
        {children}
      </AdminFrame>
    </Suspense>
  );
}

const ORDER_STATUS: Record<string, MessageKey> = {
  placed: "status_placed",
  confirmed: "status_confirmed",
  packing: "status_packing",
  out_for_delivery: "status_ofd",
  delivered: "status_delivered",
  cancelled: "status_cancelled",
};

const PAY_STATUS: Record<string, MessageKey> = {
  pending: "admin_pay_pending",
  paid: "admin_pay_paid",
  refunded: "admin_pay_refunded",
  partially_refunded: "admin_pay_partial",
  failed: "admin_pay_fail",
};

const DELIVERY_STATUS: Record<string, MessageKey> = {
  ASSIGNED: "admin_del_assigned",
  ACCEPTED: "admin_del_accepted",
  AT_WAREHOUSE: "admin_del_wh",
  PICKED_UP: "admin_del_picked",
  OUT_FOR_DELIVERY: "admin_del_ofd",
  DELIVERED: "admin_del_delivered",
  FAILED: "admin_del_failed",
};

const VEHICLE: Record<string, MessageKey> = {
  bike: "admin_veh_bike",
  e_rickshaw: "admin_veh_erick",
  loader: "admin_veh_loader",
  tempo: "admin_veh_tempo",
  tractor: "admin_veh_tractor",
};

const ERROR_CODES: Record<string, MessageKey> = {
  "not-allowed": "admin_not_allowed",
  missing: "admin_err_missing",
  status: "admin_err_status",
  rider: "admin_err_rider",
  refund: "admin_err_refund",
  name: "admin_err_name",
  qty: "admin_err_qty",
  price: "admin_err_price",
  file: "admin_err_file",
  store: "admin_err_store",
  title: "admin_err_title",
  code: "admin_err_code",
  gstin: "admin_err_gstin",
  password: "admin_err_password",
  amount: "admin_err_amount",
  role: "admin_err_role",
  source: "admin_err_source",
  "accept-locked": "admin_err_accept",
  "2fa": "flash_2fa_bad",
  "Upload failed": "admin_err_upload",
  "Images updated": "flash_images_updated",
  "Missing facet": "flash_missing_facet",
  "Missing custom product": "flash_missing_custom",
  "Warehouse saved": "flash_wh_saved",
  "Stock updated": "flash_stock_updated",
  "Notes saved": "flash_notes_saved",
  "Address removed": "flash_address_removed",
  "Pincode saved": "flash_pin_saved",
  "Pincode updated": "flash_pin_updated",
  "Delivery slab saved": "flash_slab_saved",
  "Slab removed": "flash_slab_removed",
  "Delivery slot saved": "flash_slot_saved",
  "Slot removed": "flash_slot_removed",
  "Legal details saved": "flash_legal_saved",
  "Auto-dispatch rule saved": "flash_rule_saved",
  "Delivery task created": "flash_task_created",
  "Task updated": "flash_task_updated",
  "Base rate saved": "flash_base_saved",
  "Cash handover recorded": "flash_handover",
  "Incentive saved": "flash_incentive_saved",
  "Incentive removed": "flash_incentive_removed",
  "Kaarigar partner saved": "flash_kaarigar_saved",
  "Permissions saved": "flash_perms_saved",
  "Page saved": "flash_page_saved",
  "Payment toggles saved": "flash_pay_toggles",
  "Maintenance updated": "flash_maint_updated",
  "Customer blocked": "flash_cust_blocked",
  "Customer unblocked": "flash_cust_unblocked",
  "Rider removed": "flash_rider_removed",
  "Rider deactivated because they have deliveries": "flash_rider_off",
  "Partner sync is not configured, so the ping was logged and skipped.": "flash_sync_skip",
  "Custom synonym group updated.": "flash_syn_updated",
  "Custom synonym group added.": "flash_syn_added",
  "Custom synonym group deleted.": "flash_syn_deleted",
  "Could not save that synonym group.": "flash_syn_fail",
  "Missing synonym group.": "flash_syn_missing",
  "Address is too short.": "flash_addr_short",
  "Pickup and drop-off need an address.": "flash_need_pickup_drop",
  "Task not found.": "flash_task_missing",
  "This task cannot be assigned now.": "flash_task_assign",
  "Pick an active rider in the same city.": "flash_need_city_rider",
  "This task cannot be auto-assigned.": "flash_task_auto",
  "Save an auto-dispatch rule for this city first.": "flash_need_rule",
  "No rider matched.": "flash_no_rider_match",
  "Enter the cash amount handed over.": "flash_need_cash",
  "Enter the payout amount.": "flash_need_payout",
  "Name and a 3-20 character code are required.": "flash_need_code",
  "Owner access stays full.": "flash_owner_full",
  "That role cannot be narrowed here.": "flash_role_narrow",
  "That status change is not available.": "flash_status_na",
  "Proof of pickup is required.": "flash_need_pickup_proof",
  "Proof of delivery is required.": "flash_need_del_proof",
  "Pickup is restricted until the order is packed.": "flash_pickup_wait",
  "Choose a store. Import never assumes a city.": "flash_import_store",
  "That import was not found.": "flash_import_missing",
  "This file was already imported.": "flash_import_done",
  "Choose a store before importing.": "flash_import_need_store",
  "Every row has an error. Nothing was imported.": "flash_import_all_err",
  "Select at least one product.": "flash_need_select",
  "GST percent must be between 0 and 40.": "flash_gst_range",
  "Choose a category.": "flash_need_cat",
  "Price adjustment must be between -90% and 500%.": "flash_price_range",
  "Choose a bulk action.": "flash_need_bulk",
  "Name is required.": "flash_name_required",
  "That parent category does not exist.": "flash_parent_missing",
  "A category cannot sit inside itself.": "flash_cat_cycle",
  "Category not found.": "flash_cat_missing",
  "Order not found.": "flash_order_missing",
  "That order can no longer be cancelled.": "flash_cannot_cancel",
  "That order changed. Refresh and try again.": "flash_order_changed",
  "Address is required.": "flash_addr_required",
  "Enter a 6-digit pincode.": "flash_need_pin",
};

const FLASH_PATTERNS: { re: RegExp; key: MessageKey; vars: (match: RegExpMatchArray) => Record<string, string | number> }[] = [
  { re: /^Duplicated as (.+)$/, key: "flash_dup_sku", vars: (m) => ({ sku: m[1] }) },
  { re: /^Archived (\d+)$/, key: "flash_archived_n", vars: (m) => ({ n: m[1] }) },
  { re: /^Restored (\d+)$/, key: "flash_restored_n", vars: (m) => ({ n: m[1] }) },
  { re: /^Updated (\d+)$/, key: "flash_updated_n", vars: (m) => ({ n: m[1] }) },
  { re: /^Assigned (.+)$/, key: "flash_assigned", vars: (m) => ({ name: m[1] }) },
  { re: /^(\d+) pincodes imported$/, key: "flash_pins_imported", vars: (m) => ({ n: m[1] }) },
  { re: /^Imported (\d+) new, (\d+) updated, grouped (\d+)$/, key: "flash_imported_grouped", vars: (m) => ({ created: m[1], updated: m[2], grouped: m[3] }) },
  { re: /^Imported (\d+) new and (\d+) updated into (.+)\.$/, key: "flash_imported_store", vars: (m) => ({ created: m[1], updated: m[2], store: m[3] }) },
  { re: /^Would create (\d+) groups, update (\d+), grouped (\d+) products\.$/, key: "flash_group_preview", vars: (m) => ({ created: m[1], updated: m[2], grouped: m[3] }) },
  { re: /^Created (\d+) groups, updated (\d+), grouped (\d+) products\.$/, key: "flash_group_done", vars: (m) => ({ created: m[1], updated: m[2], grouped: m[3] }) },
];

export function adminOrderStatus(lang: Lang, status: string): string {
  const key = ORDER_STATUS[status];
  return key ? t(lang, key) : displayStatus(lang, status);
}

export function adminEventNote(lang: Lang, note: string): string {
  return displayEventNote(lang, note);
}

export function adminPayStatus(lang: Lang, status: string): string {
  const key = PAY_STATUS[status];
  return key ? t(lang, key) : status.replaceAll("_", " ");
}

export function adminDeliveryStatus(lang: Lang, status: string): string {
  if (!status) return "";
  const key = DELIVERY_STATUS[status];
  return key ? t(lang, key) : displayStatus(lang, status);
}

export function adminVehicle(lang: Lang, vehicle: string): string {
  const key = VEHICLE[vehicle];
  return key ? t(lang, key) : vehicle.replaceAll("_", " ");
}

export function adminFlash(lang: Lang, message?: string | null): string {
  if (!message) return "";
  const mapped = ERROR_CODES[message];
  if (mapped) return t(lang, mapped);
  for (const pattern of FLASH_PATTERNS) {
    const match = message.match(pattern.re);
    if (match) return t(lang, pattern.key, pattern.vars(match));
  }
  return translateFlash(lang, message);
}

export async function Notice({ ok, error }: { ok?: string; error?: string }) {
  if (!ok && !error) return null;
  const lang = await readStaffLang("admin");
  return <p className={`mb-3 rounded-xl px-3 py-2 text-sm ${error ? "bg-red-50 text-bad" : "bg-white"}`}>{error ? t(lang, "admin_could_not", { error: adminFlash(lang, error) }) : adminFlash(lang, ok)}</p>;
}
