/**
 * Delivery preferences shared by the customer checkout, the order API body, and the
 * tracking view. Codes are stable API values; labels are what customers see.
 */

export type DeliveryInstructionCode =
  | "leave_at_door_gate"
  | "dont_ring_bell"
  | "call_on_arrival"
  | "call_before_leaving"
  | "unload_at_site"
  | "upper_floor_lifting"
  | "hand_to_security"
  | "whatsapp_only";

export type DeliveryInstructionOption = {
  code: DeliveryInstructionCode;
  label: string;
  hint: string;
  /** A single-choice group: picking one clears the others in the same group. */
  group?: "contact";
};

export const DELIVERY_INSTRUCTIONS: readonly DeliveryInstructionOption[] = [
  { code: "leave_at_door_gate", label: "Leave at door / gate", hint: "Drop the material at the main door or site gate." },
  { code: "dont_ring_bell", label: "Don't ring the bell", hint: "Knock or call softly instead." },
  { code: "call_on_arrival", label: "Call on arrival", hint: "Rider calls when they reach.", group: "contact" },
  { code: "call_before_leaving", label: "Call before leaving store", hint: "Rider calls before starting the trip." },
  { code: "unload_at_site", label: "Unload at site", hint: "Rider helps unload near the work area." },
  { code: "upper_floor_lifting", label: "Deliver to upper floor", hint: "Needs lifting help; mention the floor below." },
  { code: "hand_to_security", label: "Hand to security / guard", hint: "Leave with the society or site guard." },
  { code: "whatsapp_only", label: "Avoid calling, WhatsApp only", hint: "Rider messages instead of calling.", group: "contact" },
] as const;

export const DELIVERY_NOTE_MAX = 250;

const INSTRUCTION_CODES = new Set<string>(DELIVERY_INSTRUCTIONS.map((option) => option.code));

export function isDeliveryInstructionCode(value: unknown): value is DeliveryInstructionCode {
  return typeof value === "string" && INSTRUCTION_CODES.has(value);
}

/** Keeps known codes only, removes duplicates, and resolves conflicting contact choices (last one wins). */
export function sanitizeDeliveryInstructions(value: unknown): DeliveryInstructionCode[] {
  if (!Array.isArray(value)) return [];
  const seen: DeliveryInstructionCode[] = [];
  for (const item of value) {
    if (!isDeliveryInstructionCode(item) || seen.includes(item)) continue;
    seen.push(item);
  }
  const contact = DELIVERY_INSTRUCTIONS.filter((option) => option.group === "contact").map((option) => option.code);
  const chosenContact = seen.filter((code) => contact.includes(code));
  if (chosenContact.length > 1) {
    const keep = chosenContact[chosenContact.length - 1];
    return seen.filter((code) => !contact.includes(code) || code === keep);
  }
  return seen;
}

/** Toggle helper for the checkout chips, honouring single-choice groups. */
export function toggleDeliveryInstruction(current: DeliveryInstructionCode[], code: DeliveryInstructionCode): DeliveryInstructionCode[] {
  if (current.includes(code)) return current.filter((item) => item !== code);
  const option = DELIVERY_INSTRUCTIONS.find((item) => item.code === code);
  const base =
    option?.group != null
      ? current.filter((item) => DELIVERY_INSTRUCTIONS.find((other) => other.code === item)?.group !== option.group)
      : current;
  return [...base, code];
}

export function deliveryInstructionLabel(code: string): string {
  return DELIVERY_INSTRUCTIONS.find((option) => option.code === code)?.label ?? code.replaceAll("_", " ");
}

export function clampDeliveryNote(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, DELIVERY_NOTE_MAX) : "";
}

export type AddressType = "home" | "site" | "office";

export const ADDRESS_TYPES: readonly { code: AddressType; label: string }[] = [
  { code: "home", label: "Home" },
  { code: "site", label: "Construction site" },
  { code: "office", label: "Office / shop" },
] as const;

export function isAddressType(value: unknown): value is AddressType {
  return value === "home" || value === "site" || value === "office";
}

export function addressTypeLabel(code: string): string {
  return ADDRESS_TYPES.find((item) => item.code === code)?.label ?? code;
}

export type DeliverySlotId = "express" | "today_morning" | "today_afternoon" | "today_evening" | "tomorrow_morning" | "tomorrow_afternoon" | "tomorrow_evening";

export type DeliverySlotOption = {
  id: DeliverySlotId;
  label: string;
  detail: string;
  /** Calendar day offset from today in India (0 = today, 1 = tomorrow). */
  dayOffset: 0 | 1;
  /** Slot window in IST hours; null for express. */
  startHour: number | null;
  endHour: number | null;
};

const SLOT_WINDOWS: readonly { id: DeliverySlotId; label: string; dayOffset: 0 | 1; startHour: number; endHour: number }[] = [
  { id: "today_morning", label: "Today", dayOffset: 0, startHour: 9, endHour: 12 },
  { id: "today_afternoon", label: "Today", dayOffset: 0, startHour: 12, endHour: 15 },
  { id: "today_evening", label: "Today", dayOffset: 0, startHour: 15, endHour: 19 },
  { id: "tomorrow_morning", label: "Tomorrow", dayOffset: 1, startHour: 9, endHour: 12 },
  { id: "tomorrow_afternoon", label: "Tomorrow", dayOffset: 1, startHour: 12, endHour: 15 },
  { id: "tomorrow_evening", label: "Tomorrow", dayOffset: 1, startHour: 15, endHour: 19 },
] as const;

export const DELIVERY_SLOT_IDS: readonly DeliverySlotId[] = ["express", ...SLOT_WINDOWS.map((slot) => slot.id)];

export function isDeliverySlotId(value: unknown): value is DeliverySlotId {
  return typeof value === "string" && (DELIVERY_SLOT_IDS as readonly string[]).includes(value);
}

function hour12(hour: number): string {
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return h + (hour < 12 || hour === 24 ? " AM" : " PM");
}

/** Current hour (with minutes as a fraction) in India Standard Time. */
export function istHourNow(now: Date = new Date()): number {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
    const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
    const minute = Number(parts.find((part) => part.type === "minute")?.value ?? "0");
    if (Number.isFinite(hour) && Number.isFinite(minute)) return hour + minute / 60;
  } catch {
    // Fall through to a fixed +5:30 offset when the runtime lacks time zone data.
  }
  const shifted = new Date(now.getTime() + 330 * 60 * 1000);
  return shifted.getUTCHours() + shifted.getUTCMinutes() / 60;
}

/**
 * Express plus the time slots still open. A today slot closes 1 hour before it starts,
 * so the store has time to pick and load heavy material.
 */
export function deliverySlotOptions(expressTiming: string | null | undefined, now: Date = new Date()): DeliverySlotOption[] {
  const hour = istHourNow(now);
  const express: DeliverySlotOption = {
    id: "express",
    label: "Express",
    detail: expressTiming ? "As soon as possible · aim " + expressTiming : "As soon as possible",
    dayOffset: 0,
    startHour: null,
    endHour: null,
  };
  const windows = SLOT_WINDOWS.filter((slot) => slot.dayOffset === 1 || hour <= slot.startHour - 1).map<DeliverySlotOption>((slot) => ({
    id: slot.id,
    label: slot.label,
    detail: hour12(slot.startHour) + " – " + hour12(slot.endHour),
    dayOffset: slot.dayOffset,
    startHour: slot.startHour,
    endHour: slot.endHour,
  }));
  return [express, ...windows];
}

export function deliverySlotLabel(id: string): string {
  if (id === "express") return "Express (as soon as possible)";
  const slot = SLOT_WINDOWS.find((item) => item.id === id);
  if (!slot) return id.replaceAll("_", " ");
  return slot.label + ", " + hour12(slot.startHour) + " – " + hour12(slot.endHour);
}

export type SiteContact = {
  name: string;
  phone: string;
};

export type PaymentMethod = "cod";
