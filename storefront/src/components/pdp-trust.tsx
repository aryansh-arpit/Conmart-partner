"use client";

import { useWeather } from "@/components/shop-chrome";
import { deliveryAcrossCopy, type CityProfile } from "@/lib/city-ui";

export function PdpTrustStrip({ city, deliveryMinutes }: { city: CityProfile; deliveryMinutes: string }) {
  const weather = useWeather();
  const eta = weather === "rain" ? "75–90 minutes" : deliveryMinutes;
  return (
    <ul className="mt-4 grid gap-2 rounded-[14px] border border-line bg-white p-3 text-[12.5px] sm:grid-cols-2" data-pdp-trust>
      <li className="font-semibold text-navy">Delivery in {eta} · {deliveryAcrossCopy(city, "en")}</li>
      <li>100% genuine brands</li>
      <li>GST invoice</li>
      <li>Site delivery</li>
    </ul>
  );
}
