export type CalcMode = "search" | "whatsapp";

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
  stocked: { cement: boolean; tmt: boolean; tiles: boolean; paint: boolean };
  search: { cement: string; tmt: string; tiles: string; paint: string };
};

const PROFILES: Record<string, CityProfile> = {
  lucknow: {
    slug: "lucknow",
    name: "Lucknow",
    storeTitle: "CONMART LKO",
    locality: "Hazratganj",
    addressLine: "Hazratganj, Lucknow, Uttar Pradesh, India",
    radiusKm: 20,
    lat: 26.85,
    lon: 80.95,
    deliveryMinutes: "60 minutes",
    badge: "60-min delivery",
    stocked: { cement: true, tmt: false, tiles: false, paint: true },
    search: { cement: "cement", tmt: "tmt", tiles: "tile adhesive", paint: "paint" },
  },
  kanpur: {
    slug: "kanpur",
    name: "Kanpur",
    storeTitle: "CONMART KANPUR",
    locality: "Civil Lines",
    addressLine: "Civil Lines, Kanpur, Uttar Pradesh, India",
    radiusKm: 20,
    lat: 26.45,
    lon: 80.33,
    deliveryMinutes: "60 minutes",
    badge: "60-min delivery",
    stocked: { cement: false, tmt: false, tiles: false, paint: false },
    search: { cement: "cement", tmt: "tmt", tiles: "tile adhesive", paint: "paint" },
  },
  gurgaon: {
    slug: "gurgaon",
    name: "Gurgaon",
    storeTitle: "CONMART GURGAON",
    locality: "Sector 14",
    addressLine: "Sector 14, Gurgaon, Haryana, India",
    radiusKm: 20,
    lat: 28.46,
    lon: 77.03,
    deliveryMinutes: "60 minutes",
    badge: "60-min delivery",
    stocked: { cement: false, tmt: false, tiles: false, paint: false },
    search: { cement: "cement", tmt: "tmt", tiles: "tile adhesive", paint: "paint" },
  },
  ayodhya: {
    slug: "ayodhya",
    name: "Ayodhya",
    storeTitle: "CONMART AYODHYA",
    locality: "Faizabad Road",
    addressLine: "Ayodhya, Uttar Pradesh, India",
    radiusKm: 20,
    lat: 26.79,
    lon: 82.2,
    deliveryMinutes: "60 minutes",
    badge: "60-min delivery",
    stocked: { cement: false, tmt: false, tiles: false, paint: false },
    search: { cement: "cement", tmt: "tmt", tiles: "tile adhesive", paint: "paint" },
  },
  gorakhpur: {
    slug: "gorakhpur",
    name: "Gorakhpur",
    storeTitle: "CONMART GORAKHPUR",
    locality: "Golghar",
    addressLine: "Gorakhpur, Uttar Pradesh, India",
    radiusKm: 20,
    lat: 26.76,
    lon: 83.37,
    deliveryMinutes: "60 minutes",
    badge: "60-min delivery",
    stocked: { cement: false, tmt: false, tiles: false, paint: false },
    search: { cement: "cement", tmt: "tmt", tiles: "tile adhesive", paint: "paint" },
  },
};

export function cityProfile(slug: string | null | undefined): CityProfile {
  if (slug && PROFILES[slug]) return PROFILES[slug];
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
    search: { cement: "cement", tmt: "tmt", tiles: "tile adhesive", paint: "paint" },
  };
}

export function noticeText(city: CityProfile): string {
  return `Check availability via pincode • Delivery across ${city.name} within ${city.radiusKm} km`;
}
