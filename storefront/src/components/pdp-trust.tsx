"use client";

import { useWeather } from "@/components/shop-chrome";
import { deliveryAcrossCopy, type CityProfile, type CopyLang } from "@/lib/city-ui";
import { localizedTiming } from "@/lib/checkout-copy";

function fastDelivery(lang: CopyLang): string {
  if (lang === "hi") return "तेज़ डिलीवरी";
  return "Fast delivery";
}

export function PdpTrustStrip({ city, deliveryMinutes, lang = "en" }: { city: CityProfile; deliveryMinutes: string; lang?: CopyLang }) {
  const weather = useWeather();
  const eta = weather === "rain" ? (lang === "hi" ? "75–90 मिनट" : "75–90 min") : deliveryMinutes ? localizedTiming(lang, deliveryMinutes) : fastDelivery(lang);
  const lead = deliveryMinutes || weather === "rain"
    ? lang === "hi" ? `${eta} में डिलीवरी` : lang === "hinglish" ? `${eta} mein delivery` : `Delivery in ${eta}`
    : fastDelivery(lang);
  return (
    <ul className="mt-4 grid gap-2 rounded-[14px] border border-line bg-white p-3 text-[12.5px] sm:grid-cols-2" data-pdp-trust>
      <li className="font-semibold text-navy">{lead} · {deliveryAcrossCopy(city, lang)}</li>
      <li>{lang === "hi" ? "100% असली ब्रांड" : "100% genuine brands"}</li>
      <li>{lang === "hi" ? "GST बिल" : "GST invoice"}</li>
      <li>{lang === "hi" ? "साइट डिलीवरी" : lang === "hinglish" ? "Site delivery" : "Site delivery"}</li>
    </ul>
  );
}
