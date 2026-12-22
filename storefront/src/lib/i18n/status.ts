import { t, type Lang, type MessageKey } from "./index";

const STATUS: Record<string, MessageKey> = {
  placed: "status_placed",
  confirmed: "status_confirmed",
  packing: "status_packing",
  packed: "status_packing",
  out_for_delivery: "status_ofd",
  delivered: "status_delivered",
  cancelled: "status_cancelled",
  quote: "status_quote",
  draft: "status_draft",
  assigned: "status_assigned",
  accepted: "status_accepted",
  at_warehouse: "status_at_warehouse",
  picked_up: "status_picked_up",
  failed: "status_failed",
  unassigned: "status_unassigned",
  offer_timeout: "status_offer_timeout",
  offer_rejected: "status_offer_rejected",
};

const NOTES: Record<string, MessageKey> = {
  "Accepted at store": "note_accepted_store",
  "No online free rider with a fitting vehicle.": "note_no_free_rider",
  "No online rider matched the radius, load, and capacity rules.": "note_no_radius_rider",
  "Rider update": "note_rider_update",
};

const VEHICLE: Record<string, MessageKey> = {
  bike: "vehicle_bike",
  e_rickshaw: "vehicle_erickshaw",
  loader: "vehicle_loader",
  tempo: "vehicle_tempo",
  tractor: "vehicle_tractor",
};

function fold(status: string) {
  return status.trim().toLowerCase().replaceAll(" ", "_");
}

/** Translate a stored status code at display time. Unknown codes stay readable. */
export function displayStatus(lang: Lang, status: string): string {
  if (!status) return "";
  const key = STATUS[fold(status)];
  return key ? t(lang, key) : status.replaceAll("_", " ");
}

export function displayEventNote(lang: Lang, note: string): string {
  if (!note) return "";
  const key = NOTES[note];
  return key ? t(lang, key) : note;
}

export function displayVehicle(lang: Lang, vehicle: string): string {
  const key = VEHICLE[fold(vehicle)];
  return key ? t(lang, key) : vehicle.replaceAll("_", " ");
}
