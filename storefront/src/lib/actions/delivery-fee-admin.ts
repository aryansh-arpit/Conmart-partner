"use server";

import { redirect } from "next/navigation";
import { requireStaff } from "../auth";
import { audit } from "../notify";
import {
  createTrip,
  engineEnableBlockReason,
  finalizeTrip,
  saveCityFeeSettings,
  setDeliveryFeeEngineEnabled,
} from "../delivery-fee";
import { VEHICLES } from "../fleet";
import { getSqlite } from "../db";

function go(path: string, message: string, error = false): never {
  redirect(`${path}?${error ? "error" : "ok"}=${encodeURIComponent(message)}`);
}

export async function saveCityDeliveryFee(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const cityId = Number(formData.get("cityId"));
  if (!cityId) go("/admin/cities", "City is required", true);
  const rates = VEHICLES.map((vehicle) => ({
    vehicleClass: vehicle,
    basePaise: Math.round(Number(formData.get(`base_${vehicle}`) || 0) * 100),
    includedKm: Number(formData.get(`included_${vehicle}`) || 0),
    perKmPaise: Math.round(Number(formData.get(`perkm_${vehicle}`) || 0) * 100),
    enabled: formData.get(`enabled_${vehicle}`) === "on",
  }));
  saveCityFeeSettings({
    cityId,
    godownLat: String(formData.get("godown_lat") || ""),
    godownLon: String(formData.get("godown_lon") || ""),
    marginBps: Math.round(Number(formData.get("delivery_margin_bps") || 2000)),
    roadFactor: Number(formData.get("delivery_road_factor") || 1.3),
    minFeePaise: Math.round(Number(formData.get("delivery_min_fee") || 0) * 100),
    roundToRupee: formData.get("delivery_round_to_rupee") === "on",
    provisional: formData.get("delivery_rates_provisional") === "on",
    rates,
  });
  const wantOn = formData.get("delivery_fee_engine_enabled") === "on";
  if (wantOn) {
    const enabled = setDeliveryFeeEngineEnabled(true, cityId);
    if (!enabled.ok) go(`/admin/cities/${cityId}`, enabled.error, true);
  } else if (formData.get("engine_present") === "1") {
    setDeliveryFeeEngineEnabled(false, cityId);
  }
  audit(user.id, "settings.delivery_fee", "city", String(cityId), wantOn ? "engine on" : "saved");
  go(`/admin/cities/${cityId}`, "Delivery fee settings saved");
}

export async function saveGlobalDeliveryEngine(formData: FormData) {
  const user = await requireStaff("settings.manage");
  const wantOn = formData.get("distance_fee_engine") === "on";
  if (wantOn) {
    const cities = getSqlite().prepare("SELECT id FROM cities WHERE enabled = 1").all() as { id: number }[];
    for (const city of cities) {
      const reason = engineEnableBlockReason(city.id);
      if (reason) go("/admin/settings", reason, true);
    }
  }
  const result = setDeliveryFeeEngineEnabled(wantOn);
  if (!result.ok) go("/admin/settings", result.error, true);
  audit(user.id, "settings.delivery_engine", "settings", "distance_fee_engine", wantOn ? "on" : "off");
  go("/admin/settings", wantOn ? "Delivery fee engine on" : "Delivery fee engine off");
}

export async function createDeliveryTrip(formData: FormData) {
  const user = await requireStaff("orders.assign");
  const cityId = Number(formData.get("cityId"));
  const orderIds = String(formData.get("orderIds") || "")
    .split(/[,\s]+/)
    .map((value) => Number(value))
    .filter((id) => Number.isInteger(id) && id > 0);
  const created = createTrip({ cityId, orderIds, actor: user.name || user.email || "admin" });
  if (!created.ok) go("/admin/dispatch/trips", created.error, true);
  audit(user.id, "trip.create", "delivery_trip", String(created.tripId), orderIds.join(","));
  go("/admin/dispatch/trips", `Trip ${created.tripId} saved`);
}

export async function finalizeDeliveryTrip(formData: FormData) {
  const user = await requireStaff("orders.assign");
  const tripId = Number(formData.get("tripId"));
  const result = await finalizeTrip(tripId, user.name || user.email || "admin");
  if (!result.ok) go("/admin/dispatch/trips", result.error, true);
  audit(user.id, "trip.finalize", "delivery_trip", String(tripId), "");
  go("/admin/dispatch/trips", `Trip ${tripId} finalised`);
}

export async function previewTripOrder(formData: FormData) {
  await requireStaff("orders.assign");
  const cityId = Number(formData.get("cityId"));
  const orderIds = String(formData.get("orderIds") || "")
    .split(/[,\s]+/)
    .map((value) => Number(value))
    .filter((id) => Number.isInteger(id) && id > 0);
  go(`/admin/dispatch/trips?cityId=${cityId}&orders=${orderIds.join(",")}`, "Preview updated");
}
