import { cityProfile } from "@/lib/city-ui";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

type CacheRow = { at: number; body: WeatherBody };
const cache = new Map<string, CacheRow>();

export type WeatherBody = {
  kind: "rain" | "hot" | "cold" | "clear";
  temperature: number | null;
};

function kindFrom(payload: {
  current?: { temperature_2m?: number; precipitation?: number; weather_code?: number };
  hourly?: { weather_code?: number[]; precipitation?: number[]; precipitation_probability?: number[] };
}): WeatherBody["kind"] {
  const code = payload.current?.weather_code ?? 0;
  const precip = payload.current?.precipitation ?? 0;
  const temp = payload.current?.temperature_2m ?? 20;
  const rainCode = (value: number) => (value >= 51 && value <= 67) || (value >= 80 && value <= 82) || value >= 95;
  let rain = rainCode(code) || precip >= 0.2;
  const codes = payload.hourly?.weather_code || [];
  const probs = payload.hourly?.precipitation_probability || [];
  const amounts = payload.hourly?.precipitation || [];
  for (let i = 0; i < Math.min(3, codes.length); i += 1) {
    if (rainCode(codes[i] || 0) && (probs[i] || 0) >= 50) rain = true;
    if ((amounts[i] || 0) >= 0.5) rain = true;
    if ((probs[i] || 0) >= 70) rain = true;
  }
  if (rain) return "rain";
  if (temp >= 40) return "hot";
  if (temp <= 8 || code === 45 || code === 48) return "cold";
  return "clear";
}

export async function GET(request: Request) {
  const slug = new URL(request.url).searchParams.get("city") || "lucknow";
  const city = cityProfile(slug);
  if (city.lat == null || city.lon == null) return NextResponse.json({ kind: "clear", temperature: null } satisfies WeatherBody);
  const hit = cache.get(city.slug);
  if (hit && Date.now() - hit.at < 60 * 60 * 1000) return NextResponse.json(hit.body);
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", String(city.lat));
  url.searchParams.set("longitude", String(city.lon));
  url.searchParams.set("current", "temperature_2m,precipitation,weather_code");
  url.searchParams.set("hourly", "temperature_2m,precipitation,precipitation_probability,weather_code");
  url.searchParams.set("forecast_hours", "3");
  url.searchParams.set("timezone", "auto");
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return NextResponse.json({ kind: "clear", temperature: null } satisfies WeatherBody);
    const payload = (await response.json()) as Parameters<typeof kindFrom>[0];
    const body: WeatherBody = { kind: kindFrom(payload), temperature: payload.current?.temperature_2m ?? null };
    cache.set(city.slug, { at: Date.now(), body });
    return NextResponse.json(body);
  } catch {
    return NextResponse.json({ kind: "clear", temperature: null } satisfies WeatherBody);
  }
}
