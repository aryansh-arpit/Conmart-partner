import type { CheckoutLang } from "./checkout-copy";
import { VEHICLE_LABELS, type VehicleType } from "./fleet";

export const ASSIGN_ERROR_CODES = [
  "RIDER_CANNOT_CARRY",
  "RIDER_BUSY",
  "RIDER_OFFLINE",
  "RIDER_INACTIVE",
  "RIDER_WRONG_CITY",
  "RIDER_TEST_MISMATCH",
  "ORDER_FINISHED",
  "ORDER_NOT_FOUND",
  "ORDER_ALREADY_ASSIGNED",
  "ASSIGN_FAILED",
  "RIDER_REQUIRED",
] as const;

export type AssignErrorCode = (typeof ASSIGN_ERROR_CODES)[number];

export type AssignErrorDetails = {
  requiredVehicle?: string;
  riderVehicle?: string;
  loadKg?: number;
};

export type AssignFailure = {
  ok: false;
  error: string;
  code: AssignErrorCode;
  details?: AssignErrorDetails;
};

type MessageSet = { en: string; hi: string; hinglish: string };

function vehicleWord(vehicle: string, lang: CheckoutLang): string {
  const key = vehicle as VehicleType;
  if (lang === "hi") {
    if (key === "bike") return "बाइक";
    if (key === "e_rickshaw") return "ई-रिक्शा";
    if (key === "loader") return "लोडर";
    if (key === "tempo") return "टेंपो";
    if (key === "tractor") return "ट्रैक्टर";
  }
  if (lang === "hinglish") {
    if (key === "bike") return "bike";
    if (key === "e_rickshaw") return "e-rickshaw";
    if (key === "loader") return "loader";
    if (key === "tempo") return "tempo";
    if (key === "tractor") return "tractor";
  }
  if (key === "e_rickshaw") return "e-rickshaw";
  return VEHICLE_LABELS[key] || vehicle.replace(/_/g, " ");
}

export function assignErrorMessages(code: AssignErrorCode, details: AssignErrorDetails = {}): MessageSet {
  const required = details.requiredVehicle || "e_rickshaw";
  const rider = details.riderVehicle || "bike";
  if (code === "RIDER_CANNOT_CARRY") {
    return {
      en: `Needs ${article(required)} ${vehicleWord(required, "en").toLowerCase()}; this rider has a ${vehicleWord(rider, "en").toLowerCase()}.`,
      hi: `इस ऑर्डर के लिए ${vehicleWord(required, "hi")} चाहिए; इस राइडर के पास ${vehicleWord(rider, "hi")} है।`,
      hinglish: `Is order ke liye ${vehicleWord(required, "hinglish")} chahiye; is rider ke paas ${vehicleWord(rider, "hinglish")} hai.`,
    };
  }
  const table: Record<Exclude<AssignErrorCode, "RIDER_CANNOT_CARRY">, MessageSet> = {
    RIDER_BUSY: {
      en: "This rider is already on another delivery.",
      hi: "यह राइडर अभी दूसरी डिलीवरी पर है।",
      hinglish: "Yeh rider abhi doosri delivery par hai.",
    },
    RIDER_OFFLINE: {
      en: "This rider is offline.",
      hi: "यह राइडर अभी ऑफ़लाइन है।",
      hinglish: "Yeh rider abhi offline hai.",
    },
    RIDER_INACTIVE: {
      en: "That rider is not active.",
      hi: "यह राइडर एक्टिव नहीं है।",
      hinglish: "Yeh rider active nahi hai.",
    },
    RIDER_WRONG_CITY: {
      en: "Rider must be assigned in the same city as the order.",
      hi: "राइडर उसी शहर का होना चाहिए जहाँ का ऑर्डर है।",
      hinglish: "Rider usi city ka hona chahiye jahan ka order hai.",
    },
    RIDER_TEST_MISMATCH: {
      en: "Test and live orders cannot share the same rider.",
      hi: "टेस्ट और लाइव ऑर्डर एक ही राइडर पर नहीं जा सकते।",
      hinglish: "Test aur live order ek hi rider par nahi ja sakte.",
    },
    ORDER_FINISHED: {
      en: "This order is already finished.",
      hi: "यह ऑर्डर पहले ही पूरा या रद्द हो चुका है।",
      hinglish: "Yeh order pehle hi complete ya cancel ho chuka hai.",
    },
    ORDER_NOT_FOUND: {
      en: "Order not found.",
      hi: "ऑर्डर नहीं मिला।",
      hinglish: "Order nahi mila.",
    },
    ORDER_ALREADY_ASSIGNED: {
      en: "This order already has a rider offer.",
      hi: "इस ऑर्डर पर पहले से राइडर लगा है।",
      hinglish: "Is order par pehle se rider laga hai.",
    },
    ASSIGN_FAILED: {
      en: "Could not assign that rider.",
      hi: "यह राइडर असाइन नहीं हो सका।",
      hinglish: "Yeh rider assign nahi ho saka.",
    },
    RIDER_REQUIRED: {
      en: "Assign a rider first.",
      hi: "पहले राइडर असाइन करें।",
      hinglish: "Pehle rider assign karein.",
    },
  };
  return table[code];
}

function article(vehicle: string): string {
  return vehicle === "e_rickshaw" ? "an" : "a";
}

export function assignErrorMessage(code: AssignErrorCode, lang: CheckoutLang, details: AssignErrorDetails = {}): string {
  const messages = assignErrorMessages(code, details);
  if (code === "RIDER_CANNOT_CARRY" && lang === "en") {
    const required = details.requiredVehicle || "e_rickshaw";
    const rider = details.riderVehicle || "bike";
    const requiredLabel = required === "e_rickshaw" ? "e-rickshaw" : required.replace(/_/g, " ");
    const riderLabel = rider === "e_rickshaw" ? "e-rickshaw" : rider.replace(/_/g, " ");
    return `Needs ${article(required)} ${requiredLabel}; this rider has a ${riderLabel}.`;
  }
  return messages[lang] || messages.en;
}

export function assignFailure(code: AssignErrorCode, details?: AssignErrorDetails, fallback?: string): AssignFailure {
  const messages = assignErrorMessages(code, details);
  return { ok: false, error: fallback || messages.en, code, details };
}

export function isAssignErrorCode(value: string): value is AssignErrorCode {
  return (ASSIGN_ERROR_CODES as readonly string[]).includes(value);
}
