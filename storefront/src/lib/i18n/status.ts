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
  if (key) return t(lang, key);
  if (note === "cod") return t(lang, "pay_cod");
  const assigned = note.match(/^Assigned (.+?)( \(offline\))?$/);
  if (assigned) return t(lang, assigned[2] ? "note_assigned_offline" : "note_assigned", { rider: assigned[1] });
  const auto = note.match(/^Auto-assigned (.+)$/);
  if (auto) return t(lang, "note_auto_assigned", { rider: auto[1] });
  const pod = note.match(/^POD (.+)$/);
  if (pod) return t(lang, "note_pod", { name: pod[1] });
  const dispatch = note.match(/^Dispatch (DP-\d+): (.+)$/);
  if (dispatch) return t(lang, "note_dispatch", { number: dispatch[1], detail: dispatch[2] });
  return note;
}

const RELATED_REASONS: Record<string, MessageKey> = {
  "To comb the adhesive into even lines": "related_comb",
  "To keep even gaps between tiles": "related_gaps",
  "To fill the joints after the tiles are set": "related_joints",
  "To protect the work from damp": "related_damp",
  "For placing and finishing the mix": "related_mix",
  "To lay the coat evenly": "related_coat",
  "To seal the surface before the finish": "related_seal",
  "To smooth the wall before painting": "related_smooth",
  "A matching hinge for the same cabinet or door": "related_hinge",
  "A handle or knob that finishes the shutter": "related_handle",
  "Screws that fix the fitting to the board": "related_screws",
  "A drawer channel that pairs with this fitting": "related_channel",
  "To finish the point": "related_point",
  "A holder or accessory for the same lighting point": "related_holder",
  "To bond the boards": "related_bond",
  "To fix the board to the frame": "related_frame",
  "To complete the pipe run": "related_pipe",
  "A valve or fitting for the same line": "related_valve",
  "More from this category": "related_more_category",
  "More from this range": "related_more_range",
  "More from this brand": "related_more_brand",
};

/** Translate a related-product reason at render. The stored English reason stays unchanged. */
export function displayRelatedReason(lang: Lang, reason: string): string {
  const key = RELATED_REASONS[reason];
  return key ? t(lang, key) : reason;
}

const SEEDED_BANNERS: Record<string, MessageKey> = {
  "Construction materials, Lucknow.": "banner_seed_lucknow",
  "Cement, steel, sand, bricks, tiles. ETA depends on your pincode.": "banner_seed_materials",
  "GST invoice on every order.": "banner_seed_gst",
  "One cart for the whole site.": "banner_seed_cart",
  "For contractors who need the bill with the material.": "banner_seed_contractors",
  "Plumbing, electrical, paint, tools. Check your pincode first.": "banner_seed_site",
};

/** Translate only the seeded default banner lines. Any other text stays as typed. */
export function displaySeededBanner(lang: Lang, text: string): string {
  const key = SEEDED_BANNERS[text];
  return key ? t(lang, key) : text;
}

const GRN_STATUS: Record<string, MessageKey> = {
  draft: "ops_st_draft",
  submitted: "ops_st_submitted",
  approved: "ops_st_approved",
  rejected: "ops_st_rejected",
};

export function displayGrnStatus(lang: Lang, status: string): string {
  const key = GRN_STATUS[status];
  return key ? t(lang, key) : status;
}

export function displayVehicle(lang: Lang, vehicle: string): string {
  const key = VEHICLE[fold(vehicle)];
  return key ? t(lang, key) : vehicle.replaceAll("_", " ");
}
