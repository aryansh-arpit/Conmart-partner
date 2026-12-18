"use server";

import { redirect } from "next/navigation";
import { requireStaff } from "../auth";
import { audit } from "../notify";
import { parseRupees } from "../money";
import { setSetting } from "../settings";
import {
  addCustomerAddress,
  assignTask,
  autoAssignTask,
  createDeliveryTask,
  deleteCustomerAddress,
  deleteDeliverySlot,
  deleteFeeSlab,
  deleteIncentive,
  importCityPincodes,
  logPushCampaign,
  recordHandover,
  recordKaarigarPayout,
  recordPartnerPayout,
  runAutoDispatch,
  saveAutoRule,
  saveCityLegal,
  saveCmsPage,
  saveCustomerNotes,
  saveDeliverySlot,
  saveFeeSlab,
  saveIncentive,
  saveKaarigar,
  savePaymentToggle,
  saveStaffAreas,
  saveRoleAreas,
  setCustomerBlocked,
  setRiderBaseRate,
  setTaskStatus,
  togglePincode,
  upsertPincode,
} from "../phase23-data";

function go(path: string, message: string) {
  redirect(`${path}${path.includes("?") ? "&" : "?"}ok=${encodeURIComponent(message)}`);
}

function fail(path: string, message: string): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(message)}`);
}

export async function blockCustomer(formData: FormData) {
  const user = await requireStaff("customers.write");
  const id = Number(formData.get("id"));
  setCustomerBlocked(id, formData.get("blocked") === "on", user.email);
  go(`/admin/customers/${id}`, formData.get("blocked") === "on" ? "Customer blocked" : "Customer unblocked");
}

export async function saveNotes(formData: FormData) {
  await requireStaff("customers.write");
  const id = Number(formData.get("id"));
  saveCustomerNotes(id, String(formData.get("notes") || ""));
  go(`/admin/customers/${id}`, "Notes saved");
}

export async function saveAddress(formData: FormData) {
  await requireStaff("customers.write");
  const customerId = Number(formData.get("customerId"));
  const saved = addCustomerAddress({
    customerId,
    label: String(formData.get("label") || ""),
    line: String(formData.get("line") || ""),
    area: String(formData.get("area") || ""),
    pincode: String(formData.get("pincode") || ""),
    landmark: String(formData.get("landmark") || ""),
    cityId: Number(formData.get("cityId") || 0) || null,
  });
  if (!saved.ok) fail(`/admin/customers/${customerId}`, saved.error);
  go(`/admin/customers/${customerId}`, "Address saved");
}

export async function removeAddress(formData: FormData) {
  await requireStaff("customers.write");
  const customerId = Number(formData.get("customerId"));
  deleteCustomerAddress(Number(formData.get("id")), customerId);
  go(`/admin/customers/${customerId}`, "Address removed");
}

export async function savePincodeRow(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const cityId = Number(formData.get("cityId"));
  const saved = upsertPincode(cityId, {
    code: String(formData.get("code") || ""),
    distanceKm: Number(formData.get("distance") || 6) || 6,
    etaMinutes: String(formData.get("eta") || "").trim() ? Number(formData.get("eta")) : null,
    enabled: formData.get("enabled") === "on",
  });
  audit(user.id, "pincode.save", "city", String(cityId), String(formData.get("code") || ""));
  if (!saved.ok) fail(`/admin/cities/${cityId}`, saved.error);
  go(`/admin/cities/${cityId}`, "Pincode saved");
}

export async function togglePincodeRow(formData: FormData) {
  await requireStaff("cities.manage");
  const cityId = Number(formData.get("cityId"));
  togglePincode(cityId, String(formData.get("code") || ""), formData.get("enabled") === "1");
  go(`/admin/cities/${cityId}`, "Pincode updated");
}

export async function importPincodes(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const cityId = Number(formData.get("cityId"));
  const file = formData.get("file");
  const text = file instanceof File ? await file.text() : String(formData.get("csv") || "");
  const result = importCityPincodes(cityId, text);
  audit(user.id, "pincode.import", "city", String(cityId), `${result.imported} imported`);
  if (result.errors.length) fail(`/admin/cities/${cityId}`, result.errors.slice(0, 3).join(" "));
  go(`/admin/cities/${cityId}`, `${result.imported} pincodes imported`);
}

export async function saveSlab(formData: FormData) {
  await requireStaff("cities.manage");
  const cityId = Number(formData.get("cityId"));
  const maxRaw = String(formData.get("max") || "").trim();
  saveFeeSlab({
    id: Number(formData.get("id") || 0) || undefined,
    cityId,
    basis: String(formData.get("basis") || "order_value"),
    minValue: Number(formData.get("min") || 0) || 0,
    maxValue: maxRaw ? Number(maxRaw) : null,
    feePaise: parseRupees(String(formData.get("fee") || "0")) ?? 0,
    enabled: formData.get("enabled") === "on",
  });
  go(`/admin/cities/${cityId}`, "Delivery slab saved");
}

export async function removeSlab(formData: FormData) {
  await requireStaff("cities.manage");
  const cityId = Number(formData.get("cityId"));
  deleteFeeSlab(Number(formData.get("id")), cityId);
  go(`/admin/cities/${cityId}`, "Slab removed");
}

export async function saveSlot(formData: FormData) {
  await requireStaff("cities.manage");
  const cityId = Number(formData.get("cityId"));
  saveDeliverySlot({
    id: Number(formData.get("id") || 0) || undefined,
    cityId,
    name: String(formData.get("name") || ""),
    start: String(formData.get("start") || "09:00"),
    end: String(formData.get("end") || "12:00"),
    feePaise: parseRupees(String(formData.get("fee") || "0")) ?? 0,
    enabled: formData.get("enabled") === "on",
  });
  go(`/admin/cities/${cityId}`, "Delivery slot saved");
}

export async function removeSlot(formData: FormData) {
  await requireStaff("cities.manage");
  const cityId = Number(formData.get("cityId"));
  deleteDeliverySlot(Number(formData.get("id")), cityId);
  go(`/admin/cities/${cityId}`, "Slot removed");
}

export async function saveLegal(formData: FormData) {
  await requireStaff("cities.manage");
  const cityId = Number(formData.get("cityId"));
  saveCityLegal(cityId, {
    legalName: String(formData.get("legalName") || ""),
    gstin: String(formData.get("gstin") || ""),
    legalAddress: String(formData.get("legalAddress") || ""),
    stateCode: String(formData.get("stateCode") || ""),
  });
  go(`/admin/cities/${cityId}`, "Legal details saved");
}

export async function saveDispatchRule(formData: FormData) {
  const user = await requireStaff("orders.assign");
  const cityId = Number(formData.get("cityId"));
  saveAutoRule({
    cityId,
    storeId: Number(formData.get("storeId") || 0) || 0,
    enabled: formData.get("enabled") === "on",
    triggerStatus: String(formData.get("trigger") || "confirmed"),
    maxRadiusKm: Number(formData.get("radius") || 15) || 15,
    maxActiveOrders: Number(formData.get("maxActive") || 3) || 3,
    matchVehicle: formData.get("matchVehicle") === "on",
    assignmentMode: String(formData.get("mode") || "direct_assign"),
    proofPickup: formData.get("proofPickup") === "on",
    proofDelivery: formData.get("proofDelivery") === "on",
    restrictPickup: formData.get("restrictPickup") === "on",
    requestTimeoutSec: Number(formData.get("timeout") || 45) || 45,
  });
  audit(user.id, "dispatch.rule", "city", String(cityId), formData.get("enabled") === "on" ? "on" : "off");
  go("/admin/auto-dispatch", "Auto-dispatch rule saved");
}

export async function createTask(formData: FormData) {
  await requireStaff("orders.assign");
  const cityId = Number(formData.get("cityId"));
  const created = createDeliveryTask({
    cityId,
    storeId: Number(formData.get("storeId") || 0) || null,
    warehouseId: Number(formData.get("warehouseId") || 0) || null,
    pickupAddress: String(formData.get("pickupAddress") || ""),
    pickupContact: String(formData.get("pickupContact") || ""),
    pickupPhone: String(formData.get("pickupPhone") || ""),
    dropAddress: String(formData.get("dropAddress") || ""),
    dropContact: String(formData.get("dropContact") || ""),
    dropPhone: String(formData.get("dropPhone") || ""),
    items: String(formData.get("items") || ""),
    qty: Number(formData.get("qty") || 1) || 1,
    valuePaise: parseRupees(String(formData.get("value") || "0")) ?? 0,
    instructions: String(formData.get("instructions") || ""),
    loadKg: Number(formData.get("loadKg") || 0) || 0,
  });
  if (!created.ok) fail("/admin/auto-dispatch", created.error);
  const mode = String(formData.get("assign") || "");
  if (mode === "auto") {
    const assigned = autoAssignTask(created.id);
    if (!assigned.ok) fail("/admin/auto-dispatch", assigned.error);
  } else if (mode === "manual") {
    const riderId = Number(formData.get("riderId") || 0);
    if (riderId) {
      const assigned = assignTask(created.id, riderId, "direct_assign");
      if (!assigned.ok) fail("/admin/auto-dispatch", assigned.error);
    }
  }
  go("/admin/auto-dispatch", "Delivery task created");
}

export async function taskAction(formData: FormData) {
  await requireStaff("orders.assign");
  const id = Number(formData.get("id"));
  const kind = String(formData.get("kind") || "");
  if (kind === "auto") {
    const result = autoAssignTask(id);
    if (!result.ok) fail("/admin/auto-dispatch", result.error);
  } else if (kind === "request" || kind === "manual") {
    const result = assignTask(id, Number(formData.get("riderId")), kind === "request" ? "send_request" : "direct_assign");
    if (!result.ok) fail("/admin/auto-dispatch", result.error);
  } else {
    const result = setTaskStatus(id, kind, { pickup: String(formData.get("pickupProof") || ""), delivery: String(formData.get("deliveryProof") || "") });
    if (!result.ok) fail("/admin/auto-dispatch", result.error);
  }
  go("/admin/auto-dispatch", "Task updated");
}

export async function orderAutoAssign(formData: FormData) {
  const user = await requireStaff("orders.assign");
  const orderId = Number(formData.get("orderId"));
  const next = String(formData.get("next") || "/admin/auto-dispatch");
  const mode = String(formData.get("mode") || "rules");
  if (mode === "manual" || mode === "request") {
    const { assignRider } = await import("../delivery");
    const result = assignRider(orderId, Number(formData.get("riderId") || 0), user.email, mode === "request" ? "auto" : "manual");
    if (!result.ok) fail(next, result.error);
    go(next, `Assigned ${result.riderName}`);
  }
  const result = runAutoDispatch(orderId, user.email);
  if (!result.ok) fail(next, result.detail);
  go(next, `Assigned ${result.detail}`);
}

export async function saveRate(formData: FormData) {
  await requireStaff("riders.manage");
  setRiderBaseRate(Number(formData.get("riderId")), parseRupees(String(formData.get("rate") || "0")) ?? 0);
  go("/admin/riders/settlements", "Base rate saved");
}

export async function handoverCash(formData: FormData) {
  const user = await requireStaff("riders.manage");
  const result = recordHandover(Number(formData.get("riderId")), parseRupees(String(formData.get("amount") || "")) ?? 0, String(formData.get("note") || ""), user.email);
  if (!result.ok) fail("/admin/riders/settlements", result.error);
  go("/admin/riders/settlements", "Cash handover recorded");
}

export async function payPartner(formData: FormData) {
  const user = await requireStaff("riders.manage");
  const result = recordPartnerPayout(Number(formData.get("riderId")), parseRupees(String(formData.get("amount") || "")) ?? 0, String(formData.get("note") || ""), user.email);
  if (!result.ok) fail("/admin/riders/settlements", result.error);
  go("/admin/riders/settlements", "Payout recorded");
}

export async function saveIncentiveRule(formData: FormData) {
  await requireStaff("riders.manage");
  const cityId = Number(formData.get("cityId"));
  saveIncentive({
    id: Number(formData.get("id") || 0) || undefined,
    cityId,
    kind: String(formData.get("kind") || "distance"),
    label: String(formData.get("label") || ""),
    enabled: formData.get("enabled") === "on",
    threshold: Number(formData.get("threshold") || 0) || 0,
    amountPaise: parseRupees(String(formData.get("amount") || "0")) ?? 0,
    perUnit: formData.get("perUnit") === "on",
    peakStart: String(formData.get("peakStart") || ""),
    peakEnd: String(formData.get("peakEnd") || ""),
  });
  go("/admin/auto-dispatch", "Incentive saved");
}

export async function removeIncentive(formData: FormData) {
  await requireStaff("riders.manage");
  deleteIncentive(Number(formData.get("id")), Number(formData.get("cityId")));
  go("/admin/auto-dispatch", "Incentive removed");
}

export async function sendPush(formData: FormData) {
  const user = await requireStaff("content.manage");
  const result = await logPushCampaign({
    title: String(formData.get("title") || ""),
    body: String(formData.get("body") || ""),
    citySlug: String(formData.get("city") || ""),
    targetKind: String(formData.get("targetKind") || "url"),
    targetValue: String(formData.get("targetValue") || ""),
    dryRun: formData.get("dryRun") === "on",
    testToken: String(formData.get("testToken") || ""),
  });
  audit(user.id, "push.campaign", "push", result.status, result.note);
  go("/admin/marketing/push", result.note || result.status);
}

export async function savePartner(formData: FormData) {
  const user = await requireStaff("kaarigar.manage");
  const result = saveKaarigar({
    id: Number(formData.get("id") || 0) || undefined,
    name: String(formData.get("name") || ""),
    phone: String(formData.get("phone") || ""),
    cityId: Number(formData.get("cityId") || 0) || null,
    code: String(formData.get("code") || ""),
    discountBps: Math.round(Number(formData.get("discount") || 1.5) * 100),
    commissionBps: Math.round(Number(formData.get("commission") || 1) * 100),
    active: formData.get("active") === "on",
  });
  if (!result.ok) fail("/admin/kaarigar", result.error);
  audit(user.id, "kaarigar.save", "kaarigar", String(formData.get("code") || ""), "saved");
  go("/admin/kaarigar", "Kaarigar partner saved");
}

export async function payKaarigar(formData: FormData) {
  const user = await requireStaff("kaarigar.manage");
  const result = recordKaarigarPayout(Number(formData.get("id")), parseRupees(String(formData.get("amount") || "")) ?? 0, String(formData.get("note") || ""), user.email);
  if (!result.ok) fail("/admin/kaarigar", result.error);
  go("/admin/kaarigar", "Payout recorded");
}

export async function saveAccess(formData: FormData) {
  const user = await requireStaff("staff.manage");
  const areas = formData.getAll("area").map(String);
  const staffId = Number(formData.get("staffId") || 0);
  const result = staffId ? saveStaffAreas(staffId, areas) : saveRoleAreas(String(formData.get("role") || ""), areas);
  if (!result.ok) fail("/admin/staff", result.error);
  audit(user.id, "staff.access", "staff", String(staffId || formData.get("role")), areas.join(","));
  go("/admin/staff", "Permissions saved");
}

export async function savePage(formData: FormData) {
  const user = await requireStaff("settings.manage");
  const slug = String(formData.get("slug") || "");
  saveCmsPage({
    slug,
    title: String(formData.get("title") || ""),
    body: String(formData.get("body") || ""),
    seoTitle: String(formData.get("seoTitle") || ""),
    metaDescription: String(formData.get("meta") || ""),
  });
  audit(user.id, "cms.save", "cms", slug, "saved");
  go("/admin/cms", "Page saved");
}

export async function savePayments(formData: FormData) {
  const user = await requireStaff("settings.manage");
  const cityId = Number(formData.get("cityId") || 0);
  savePaymentToggle(cityId, formData.get("cod") === "on", formData.get("online") === "on");
  audit(user.id, "payment.toggle", "city", String(cityId), `cod ${formData.get("cod") === "on"} online ${formData.get("online") === "on"}`);
  go("/admin/settings", "Payment toggles saved");
}

export async function clearMaintenance(formData: FormData) {
  await requireStaff("settings.manage");
  setSetting("maintenance_mode", formData.get("maintenance_mode") === "on" ? "true" : "false");
  setSetting("maintenance_message", String(formData.get("maintenance_message") || "").slice(0, 400));
  go("/admin/settings", "Maintenance updated");
}
