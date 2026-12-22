"use client";

import { useWeather } from "@/components/shop-chrome";
import { useLang } from "@/components/language";

export function PdpTrustStrip({ cityName, radiusKm, deliveryMinutes }: { cityName: string; radiusKm: number; deliveryMinutes: string }) {
  const weather = useWeather();
  const { t } = useLang();
  const eta = weather === "rain" ? t("pdp_eta_rain") : deliveryMinutes;
  return (
    <ul className="mt-4 grid gap-2 rounded-[14px] border border-line bg-white p-3 text-[12.5px] sm:grid-cols-2" data-pdp-trust>
      <li className="font-semibold text-navy">{t("pdp_delivery_radius", { eta, city: cityName, km: radiusKm })}</li>
      <li>{t("pdp_genuine")}</li>
      <li>{t("pdp_gst_invoice")}</li>
      <li>{t("pdp_site_delivery")}</li>
    </ul>
  );
}
