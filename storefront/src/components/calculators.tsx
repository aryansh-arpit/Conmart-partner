"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { setLanguage } from "@/lib/actions/store";
import { deliveryAcrossCopy, type CityProfile } from "@/lib/city-ui";
import { cementEstimate, paintEstimate, tileEstimate, tmtEstimate } from "@/lib/material-calc";

type Lang = "en" | "hi" | "hinglish";
type Tab = "cement" | "tmt" | "tiles" | "paint" | null;

const COPY = {
  en: {
    title: "How much material do I need?",
    sub: "Free quantity calculators",
    gst: "GST invoice",
    delivery: (city: CityProfile) => deliveryAcrossCopy(city, "en"),
    see: "See",
    quote: "WhatsApp a quote",
    note: "Approximate estimate. Your engineer's structural drawing governs.",
    how: "How we calculated",
  },
  hi: {
    title: "कितना सामान चाहिए?",
    sub: "मुफ़्त मात्रा कैलकुलेटर",
    gst: "GST बिल",
    delivery: (city: CityProfile) => deliveryAcrossCopy(city, "hi"),
    see: "देखें",
    quote: "WhatsApp पर भाव पूछें",
    note: "अंदाज़ा है। इंजीनियर की ड्राइंग मान्य है।",
    how: "हिसाब कैसे लगा",
  },
  hinglish: {
    title: "Kitna material chahiye?",
    sub: "Free quantity calculators",
    gst: "GST invoice",
    delivery: (city: CityProfile) => deliveryAcrossCopy(city, "hinglish"),
    see: "Dekhein",
    quote: "WhatsApp par quote",
    note: "Approximate estimate. Engineer ki drawing maanya hai.",
    how: "Hisab kaise laga",
  },
};

export function TrustAndCalculators({ city, lang, whatsapp }: { city: CityProfile; lang: Lang; whatsapp: string }) {
  const [unit, setUnit] = useState<"ft" | "m">("ft");
  const [tab, setTab] = useState<Tab>(null);
  const text = COPY[lang];
  const realWhatsapp = /^\d{10,15}$/.test(whatsapp.replace(/\D/g, "")) ? whatsapp.replace(/\D/g, "") : "";
  return (
    <div className="mt-4 space-y-3">
      <div className="cm-card flex flex-wrap items-center gap-3 px-3 py-2 text-[13px] font-bold">
        <span className="text-navy">✓ {text.gst}</span>
        <span className="text-navy">✓ {text.delivery(city)}</span>
        <LangToggle lang={lang} />
      </div>
      <section className="cm-soft p-3 md:p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold">{text.title}</h2>
            <p className="text-[12.5px] text-navy">{text.sub}</p>
          </div>
          <div className="flex rounded-full border border-line bg-white p-0.5 text-xs font-bold">
            <button type="button" onClick={() => setUnit("ft")} className={`rounded-full px-2 py-1 ${unit === "ft" ? "bg-coral text-white" : ""}`}>ft</button>
            <button type="button" onClick={() => setUnit("m")} className={`rounded-full px-2 py-1 ${unit === "m" ? "bg-coral text-white" : ""}`}>m</button>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2" data-calculator-tabs>
          {(["cement", "paint"] as const).map((key) => (
            <button key={key} type="button" onClick={() => setTab(tab === key ? null : key)} className={`min-h-10 rounded-[10px] border text-sm font-bold ${tab === key ? "border-coral bg-coral text-white" : "border-line bg-white"}`}>
              {key[0].toUpperCase() + key.slice(1)}
            </button>
          ))}
        </div>
        {tab === "cement" ? <CementForm unit={unit} city={city} lang={lang} whatsapp={realWhatsapp} /> : null}
        {tab === "tmt" ? <TmtForm city={city} lang={lang} whatsapp={realWhatsapp} /> : null}
        {tab === "tiles" ? <TileForm unit={unit} city={city} lang={lang} whatsapp={realWhatsapp} /> : null}
        {tab === "paint" ? <PaintForm unit={unit} city={city} lang={lang} whatsapp={realWhatsapp} /> : null}
      </section>
    </div>
  );
}

function LangToggle({ lang }: { lang: Lang }) {
  return (
    <form action={setLanguage} className="ml-auto flex rounded-full border border-line bg-white p-0.5 text-xs font-extrabold">
      <button name="lang" value="en" className={`rounded-full px-2 py-1 ${lang === "en" ? "bg-coral text-white" : ""}`}>EN</button>
      <button name="lang" value="hi" className={`rounded-full px-2 py-1 ${lang === "hi" ? "bg-coral text-white" : ""}`}>हिं</button>
    </form>
  );
}

function Result({ title, lines, cta }: { title: string; lines: string[]; cta: ReactNode }) {
  return (
    <div className="mt-3 space-y-2">
      <div className="rounded-[10px] bg-[#E7F2F1] px-3 py-2 text-lg font-extrabold text-navy">{title}</div>
      <ul className="list-disc pl-5 text-sm">{lines.map((line) => <li key={line}>{line}</li>)}</ul>
      <p className="text-xs italic text-steel">{COPY.en.note}</p>
      {cta}
    </div>
  );
}

function Cta({ city, kind, label, whatsapp, lang }: { city: CityProfile; kind: keyof CityProfile["stocked"]; label: string; whatsapp: string; lang: Lang }) {
  if (city.stocked[kind]) {
    return <Link href={`/search?q=${encodeURIComponent(city.search[kind])}`} className="flex h-11 items-center justify-center rounded-[10px] bg-coral font-extrabold text-white">{COPY[lang].see} {label}</Link>;
  }
  if (!whatsapp) return <p className="text-sm text-steel">This material is quoted for {city.name}. Add a WhatsApp number in settings to request it.</p>;
  const text = encodeURIComponent(`Conmart ${city.name}: please quote ${label}.`);
  return <a href={`https://wa.me/${whatsapp}?text=${text}`} className="flex h-11 items-center justify-center rounded-[10px] bg-coral font-extrabold text-white">{COPY[lang].quote}</a>;
}

function CementForm({ unit, city, lang, whatsapp }: { unit: "ft" | "m"; city: CityProfile; lang: Lang; whatsapp: string }) {
  const [length, setLength] = useState(10);
  const [width, setWidth] = useState(10);
  const [thickness, setThickness] = useState(unit === "ft" ? 5 : 125);
  const [mix, setMix] = useState("M20");
  const [count, setCount] = useState(1);
  const result = cementEstimate({ length, width, thickness, lengthUnit: unit, thicknessUnit: unit === "ft" ? "in" : "mm", count, mix, wastagePct: 3 });
  return (
    <div className="mt-3 grid gap-2 md:grid-cols-3">
      <Field label="Length" value={length} onChange={setLength} />
      <Field label="Width" value={width} onChange={setWidth} />
      <Field label={unit === "ft" ? "Thickness (inch)" : "Thickness (mm)"} value={thickness} onChange={setThickness} />
      <label className="text-sm font-semibold">Mix
        <select value={mix} onChange={(event) => setMix(event.target.value)} className="mt-1 h-11 w-full rounded-[10px] border border-line bg-white px-2 font-normal">
          {["M5", "M7.5", "M10", "M15", "M20", "M25"].map((item) => <option key={item}>{item}</option>)}
        </select>
      </label>
      <Field label="Nos" value={count} onChange={setCount} />
      <div className="md:col-span-3">
        <Result title={`${result.bags} bags of cement (50 kg)`} lines={[`Sand ${result.sandCft.toFixed(0)} cft (${result.sandM3.toFixed(2)} m³)`, `Aggregate ${result.aggCft.toFixed(0)} cft (${result.aggM3.toFixed(2)} m³)`, `Water about ${Math.round(result.waterL)} litres`, "Wastage 3%. Dry volume × 1.54."]} cta={<Cta city={city} kind="cement" label="cement" whatsapp={whatsapp} lang={lang} />} />
      </div>
    </div>
  );
}

function TmtForm({ city, lang, whatsapp }: { city: CityProfile; lang: Lang; whatsapp: string }) {
  const [diameter, setDiameter] = useState(12);
  const [length, setLength] = useState(12);
  const result = tmtEstimate({ mode: "lengths", rows: [{ diameterMm: diameter, lengthM: length }], totalKg: 0, wastagePct: 5 });
  const line = result.lines[0];
  return (
    <div className="mt-3 grid gap-2 md:grid-cols-3">
      <label className="text-sm font-semibold">Diameter (mm)
        <select value={diameter} onChange={(event) => setDiameter(Number(event.target.value))} className="mt-1 h-11 w-full rounded-[10px] border border-line bg-white px-2 font-normal">
          {[6, 8, 10, 12, 16, 20, 25, 32].map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      </label>
      <Field label="Total length (m)" value={length} onChange={setLength} />
      <div className="md:col-span-3">
        <Result title={`Total: ${result.totalKg.toFixed(1)} kg (${result.tonne.toFixed(3)} tonne)`} lines={line ? [`${line.diameterMm} mm: ${line.kg.toFixed(1)} kg = ${line.bars} bars of 12 m`, "Wastage 5%. kg/m = D² / 162."] : []} cta={<Cta city={city} kind="tmt" label="TMT" whatsapp={whatsapp} lang={lang} />} />
      </div>
    </div>
  );
}

function TileForm({ unit, city, lang, whatsapp }: { unit: "ft" | "m"; city: CityProfile; lang: Lang; whatsapp: string }) {
  const [length, setLength] = useState(10);
  const [width, setWidth] = useState(10);
  const result = tileEstimate({ rooms: [{ length, width }], unit, deductionSqft: 0, wastagePct: 10, coverageSqft: 16 });
  return (
    <div className="mt-3 grid gap-2 md:grid-cols-3">
      <Field label="Room length" value={length} onChange={setLength} />
      <Field label="Room width" value={width} onChange={setWidth} />
      <div className="md:col-span-3">
        <Result title={`${result.boxes} boxes`} lines={[`Area ${result.areaSqft.toFixed(0)} sq ft`, `With 10% wastage ${result.orderedSqft.toFixed(0)} sq ft`, "Coverage 16 sq ft per box."]} cta={<Cta city={city} kind="tiles" label="tiles" whatsapp={whatsapp} lang={lang} />} />
      </div>
    </div>
  );
}

function PaintForm({ unit, city, lang, whatsapp }: { unit: "ft" | "m"; city: CityProfile; lang: Lang; whatsapp: string }) {
  const [length, setLength] = useState(12);
  const [width, setWidth] = useState(10);
  const [height, setHeight] = useState(10);
  const result = paintEstimate({ rooms: [{ length, width, height }], unit, ceiling: false, doors: 1, windows: 1, coats: 2, coverage: 140, tinL: 4 });
  return (
    <div className="mt-3 grid gap-2 md:grid-cols-3">
      <Field label="Length" value={length} onChange={setLength} />
      <Field label="Width" value={width} onChange={setWidth} />
      <Field label="Height" value={height} onChange={setHeight} />
      <div className="md:col-span-3">
        <Result title={`${result.tins} tins of 4 L`} lines={[`Wall area ${result.areaSqft.toFixed(0)} sq ft`, `${result.litres.toFixed(1)} litres for 2 coats`, `Putty about ${result.puttyKg.toFixed(1)} kg`]} cta={<Cta city={city} kind="paint" label="paint" whatsapp={whatsapp} lang={lang} />} />
      </div>
    </div>
  );
}

function Field({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <label className="text-sm font-semibold">{label}
      <input inputMode="decimal" value={value} onChange={(event) => onChange(Number(event.target.value))} className="mt-1 h-11 w-full rounded-[10px] border border-line bg-white px-3 text-base font-normal" />
    </label>
  );
}
