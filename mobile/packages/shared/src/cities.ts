import { etaLabel, etaMinutesFor } from "./eta";
import { STANDARD_CITY_CHARGE, type CityCharge } from "./pricing";

export type StockedLines = {
  cement: boolean;
  tmt: boolean;
  tiles: boolean;
  paint: boolean;
};

export type CitySearchTerms = {
  cement: string;
  tmt: string;
  tiles: string;
  paint: string;
};

/** Matches `storefront/src/lib/city-ui.ts`, plus whether the city desk has opened the city. */
export type CityProfile = {
  slug: string;
  name: string;
  storeTitle: string;
  locality: string;
  addressLine: string;
  radiusKm: number;
  lat: number | null;
  lon: number | null;
  deliveryMinutes: string;
  badge: string;
  stocked: StockedLines;
  search: CitySearchTerms;
  enabled: boolean;
  charges: CityCharge;
};

export type CityPin = {
  code: string;
  distanceKm: number;
  etaMinutes?: number | null;
};

const SEARCH: CitySearchTerms = {
  cement: "cement",
  tmt: "tmt",
  tiles: "tile adhesive",
  paint: "paint",
};

const CLOSED_STOCK: StockedLines = { cement: false, tmt: false, tiles: false, paint: false };

function city(partial: Omit<CityProfile, "search" | "charges" | "deliveryMinutes" | "badge" | "radiusKm"> & Partial<Pick<CityProfile, "search" | "radiusKm">>): CityProfile {
  return {
    search: partial.search ?? SEARCH,
    charges: STANDARD_CITY_CHARGE,
    deliveryMinutes: "60 minutes",
    badge: "60-min delivery",
    radiusKm: partial.radiusKm ?? 20,
    slug: partial.slug,
    name: partial.name,
    storeTitle: partial.storeTitle,
    locality: partial.locality,
    addressLine: partial.addressLine,
    lat: partial.lat,
    lon: partial.lon,
    stocked: partial.stocked,
    enabled: partial.enabled,
  };
}

const BUILTIN: CityProfile[] = [
  city({
    slug: "lucknow",
    name: "Lucknow",
    storeTitle: "CONMART LKO",
    locality: "Hazratganj",
    addressLine: "Hazratganj, Lucknow, Uttar Pradesh, India",
    lat: 26.85,
    lon: 80.95,
    stocked: { cement: true, tmt: false, tiles: false, paint: true },
    enabled: true,
  }),
  city({
    slug: "kanpur",
    name: "Kanpur",
    storeTitle: "CONMART KANPUR",
    locality: "Civil Lines",
    addressLine: "Civil Lines, Kanpur, Uttar Pradesh, India",
    lat: 26.45,
    lon: 80.33,
    stocked: CLOSED_STOCK,
    enabled: false,
  }),
  city({
    slug: "gurgaon",
    name: "Gurgaon",
    storeTitle: "CONMART GURGAON",
    locality: "Sector 14",
    addressLine: "Sector 14, Gurgaon, Haryana, India",
    lat: 28.46,
    lon: 77.03,
    stocked: CLOSED_STOCK,
    enabled: false,
  }),
  city({
    slug: "ayodhya",
    name: "Ayodhya",
    storeTitle: "CONMART AYODHYA",
    locality: "Faizabad Road",
    addressLine: "Ayodhya, Uttar Pradesh, India",
    lat: 26.79,
    lon: 82.2,
    stocked: CLOSED_STOCK,
    enabled: false,
  }),
  city({
    slug: "gorakhpur",
    name: "Gorakhpur",
    storeTitle: "CONMART GORAKHPUR",
    locality: "Golghar",
    addressLine: "Gorakhpur, Uttar Pradesh, India",
    lat: 26.76,
    lon: 83.37,
    stocked: CLOSED_STOCK,
    enabled: false,
  }),
];

const CENTRAL_LUCKNOW = new Set(["226001", "226004", "226006", "226010", "226016", "226018", "226020"]);

function range(prefix: string, from: number, to: number, distanceKm: number, central = false): CityPin[] {
  const pins: CityPin[] = [];
  for (let n = from; n <= to; n += 1) {
    const code = `${prefix}${String(n).padStart(3, "0")}`;
    pins.push({ code, distanceKm: central && CENTRAL_LUCKNOW.has(code) ? 3 : distanceKm });
  }
  return pins;
}

const BUILTIN_PINS: Record<string, CityPin[]> = {
  lucknow: range("226", 1, 30, 8, true),
  kanpur: range("208", 1, 12, 6),
  gurgaon: ["122001", "122002", "122003", "122004", "122015", "122018"].map((code) => ({ code, distanceKm: 6 })),
  ayodhya: ["224001", "224123", "224133"].map((code) => ({ code, distanceKm: 5 })),
  gorakhpur: range("273", 1, 10, 6),
};

type IndexedPin = { citySlug: string; distanceKm: number; etaMinutes: number | null };

const extras = new Map<string, CityProfile>();
const pinIndex = new Map<string, IndexedPin>();

function indexPins(citySlug: string, pins: readonly CityPin[]): void {
  for (const code of [...pinIndex.keys()]) {
    if (pinIndex.get(code)?.citySlug === citySlug) pinIndex.delete(code);
  }
  for (const pin of pins) {
    pinIndex.set(pin.code, {
      citySlug,
      distanceKm: pin.distanceKm,
      etaMinutes: pin.etaMinutes ?? null,
    });
  }
}

for (const profile of BUILTIN) indexPins(profile.slug, BUILTIN_PINS[profile.slug] ?? []);

export const DEFAULT_CITY_SLUG = "lucknow";

export function registerCity(profile: CityProfile, pins: readonly CityPin[] = []): void {
  extras.set(profile.slug, profile);
  indexPins(profile.slug, pins);
}

export function listCities(): CityProfile[] {
  const map = new Map<string, CityProfile>();
  for (const profile of BUILTIN) map.set(profile.slug, profile);
  for (const [slug, profile] of extras) map.set(slug, profile);
  return [...map.values()];
}

export function cityProfile(slug: string | null | undefined): CityProfile {
  if (slug && extras.has(slug)) return extras.get(slug) as CityProfile;
  const found = BUILTIN.find((profile) => profile.slug === slug);
  if (found) return found;
  const name = slug ? slug.charAt(0).toUpperCase() + slug.slice(1) : "Your city";
  return {
    slug: slug || "city",
    name,
    storeTitle: `CONMART ${name.toUpperCase()}`,
    locality: name,
    addressLine: name,
    radiusKm: 20,
    lat: null,
    lon: null,
    deliveryMinutes: "60 minutes",
    badge: "60-min delivery",
    stocked: { cement: true, tmt: true, tiles: true, paint: true },
    search: SEARCH,
    enabled: false,
    charges: STANDARD_CITY_CHARGE,
  };
}

export function noticeText(profile: CityProfile): string {
  return `Check availability via pincode • Delivery across ${profile.name} within ${profile.radiusKm} km`;
}

export function stockLine(profile: CityProfile): string {
  const labels = [
    ["cement", "Cement"],
    ["tmt", "TMT"],
    ["tiles", "Tiles"],
    ["paint", "Paint"],
  ] as const;
  const onFloor = labels.filter(([key]) => profile.stocked[key]).map(([, label]) => label);
  const quote = labels.filter(([key]) => !profile.stocked[key]).map(([, label]) => label);
  if (!profile.enabled) return `${profile.name} is on the map, not open yet. We'll switch it on from the city desk.`;
  if (!onFloor.length) return `${profile.name} is listed. The dark store is not stocking these lines yet.`;
  if (!quote.length) return `On the floor in ${profile.name}: ${onFloor.join(", ")}.`;
  return `On the floor in ${profile.name}: ${onFloor.join(", ")}. Ask for a quote: ${quote.join(", ")}.`;
}

export type ServiceabilityStatus = "invalid" | "unknown" | "soon" | "ok";

export type Serviceability = {
  status: ServiceabilityStatus;
  code: string;
  citySlug: string;
  cityName: string;
  serviceable: boolean;
  distanceKm: number | null;
  etaMinutes: number | null;
  timing: string;
  radiusKm: number;
  notice: string;
  message: string;
};

export function normalizePincode(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, 6);
}

export function checkPincode(raw: string): Serviceability {
  const code = normalizePincode(raw);
  if (!/^[1-9]\d{5}$/.test(code)) {
    const profile = cityProfile(DEFAULT_CITY_SLUG);
    return {
      status: "invalid",
      code,
      citySlug: profile.slug,
      cityName: profile.name,
      serviceable: false,
      distanceKm: null,
      etaMinutes: null,
      timing: "",
      radiusKm: profile.radiusKm,
      notice: noticeText(profile),
      message: "Enter a 6-digit Indian pincode.",
    };
  }
  const indexed = pinIndex.get(code);
  if (!indexed) {
    const profile = cityProfile(DEFAULT_CITY_SLUG);
    return {
      status: "unknown",
      code,
      citySlug: profile.slug,
      cityName: profile.name,
      serviceable: false,
      distanceKm: null,
      etaMinutes: null,
      timing: "",
      radiusKm: profile.radiusKm,
      notice: noticeText(profile),
      message: `We don't deliver to ${code} yet.`,
    };
  }
  const profile = cityProfile(indexed.citySlug);
  if (!profile.enabled) {
    return {
      status: "soon",
      code,
      citySlug: profile.slug,
      cityName: profile.name,
      serviceable: false,
      distanceKm: indexed.distanceKm,
      etaMinutes: null,
      timing: "",
      radiusKm: profile.radiusKm,
      notice: noticeText(profile),
      message: `${profile.name} is on the map, not open yet. We'll switch it on from the city desk.`,
    };
  }
  const minutes = etaMinutesFor(indexed.distanceKm, indexed.etaMinutes);
  const timing = etaLabel(minutes);
  return {
    status: "ok",
    code,
    citySlug: profile.slug,
    cityName: profile.name,
    serviceable: true,
    distanceKm: indexed.distanceKm,
    etaMinutes: minutes,
    timing,
    radiusKm: profile.radiusKm,
    notice: noticeText(profile),
    message: `We deliver to ${code}, ${profile.name}. Aim: ${timing}.`,
  };
}

/** Small city adjustment until `/api/v1` publishes per-city price lists. Lucknow is the base. */
const CITY_PRICE_FACTOR: Record<string, number> = {
  lucknow: 1,
  kanpur: 1.02,
  gurgaon: 1.06,
  ayodhya: 1.03,
  gorakhpur: 1.03,
};

export function priceForCity(paise: number, citySlug: string): number {
  const factor = CITY_PRICE_FACTOR[citySlug] ?? 1;
  return Math.round((paise * factor) / 100) * 100;
}
