"use client";

import Link from "next/link";
import Image from "next/image";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { LoginProvider, useLogin } from "@/components/customer-login";
import { CartClearProvider, ClearCartButton, useCartClear } from "@/components/clear-cart";
import { PageContainer } from "@/components/page-container";
import { LiveSearch } from "@/components/live-search";
import { VoiceOrderSheet, VoiceOrderTrigger } from "@/components/voice-order-sheet";
import { checkPincode } from "@/lib/actions/store";
import type { CityProfile } from "@/lib/city-ui";
import { noticeText } from "@/lib/city-ui";

export type PinSummary = { code: string; status: "invalid" | "unknown" | "soon" | "ok"; cityName: string; timing: string } | null;
type WeatherKind = "rain" | "hot" | "cold" | "clear" | "loading";

const WeatherContext = createContext<WeatherKind>("loading");
export function useWeather() {
  return useContext(WeatherContext);
}

const VOICE_ORDER_ENABLED = process.env.NEXT_PUBLIC_ENABLE_VOICE_ORDER === "1";

function PincodeCard({ city, pin }: { city: CityProfile; pin: PinSummary }) {
  const [open, setOpen] = useState(Boolean(pin && pin.status !== "ok"));
  const message =
    !pin ? "" :
    pin.status === "invalid" ? "Please enter a valid 6-digit pincode." :
    pin.status === "unknown" ? `Sorry, ${pin.code} is outside our ${city.name} service area right now.` :
    pin.status === "soon" ? `${pin.cityName} is listed, but delivery is not open there yet.` :
    `We deliver to ${pin.code} · ${pin.cityName}. Aim: ${pin.timing}.`;
  return (
    <section className="cm-pin">
      <button type="button" onClick={() => setOpen((value) => !value)} className="flex w-full items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5 text-left">
        <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-sm text-white ${pin?.status === "ok" ? "bg-navy" : "bg-coral"}`}>⌖</span>
        <span className="min-w-0 flex-1 truncate text-[13px] font-bold">
          {pin?.status === "ok" ? `Delivering to ${pin.code} · ${city.badge}` : "Check delivery pincode"}
        </span>
        <span className="shrink-0 text-[12px] font-semibold text-navy">{open ? "Hide" : pin?.status === "ok" ? "Change" : "Check"}</span>
      </button>
      {open ? (
        <form action={checkPincode} className="mt-2 flex flex-wrap items-center gap-2 rounded-[12px] border border-line bg-white px-3 py-2">
          <input name="pincode" inputMode="numeric" maxLength={6} defaultValue={pin?.code || ""} placeholder="Enter 6-digit pincode" className="h-10 min-w-[160px] flex-1 rounded-[10px] border border-line bg-white px-3 text-base" />
          <button className="h-10 rounded-[10px] bg-coral px-4 text-sm font-extrabold text-white">Check</button>
          {pin && pin.status !== "ok" ? <p className="w-full text-sm text-coral-dk">{message}</p> : pin?.status === "ok" ? <p className="w-full text-[12.5px] text-navy">{message}</p> : <p className="w-full text-[12.5px] text-steel">Delivery across {city.name} within {city.radiusKm} km</p>}
        </form>
      ) : null}
    </section>
  );
}

export function DeliveryPill({ city }: { city: CityProfile }) {
  const weather = useWeather();
  const rain = weather === "rain";
  return <span className="rounded-full bg-[#E7F2F1] px-2 py-1 text-xs font-bold text-navy">{rain ? "75–90 min delivery" : city.badge}</span>;
}

function AccountGlyph() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden className="fill-none stroke-current stroke-[1.8]">
      <circle cx="12" cy="8" r="3.2" />
      <path d="M5 19.2c1.4-3 3.8-4.4 7-4.4s5.6 1.4 7 4.4" strokeLinecap="round" />
    </svg>
  );
}

function HeaderAccount({ compact }: { compact?: boolean }) {
  const { loggedIn, openLogin } = useLogin();
  const className = compact
    ? "grid h-11 w-11 shrink-0 place-items-center rounded-full text-navy md:hidden"
    : "hidden h-11 w-11 shrink-0 place-items-center rounded-full text-navy md:grid";
  if (loggedIn) {
    return <Link href="/account/orders" aria-label="Account" className={className}><AccountGlyph /></Link>;
  }
  return <button type="button" aria-label="Account" className={className} onClick={() => openLogin("/account/orders")}><AccountGlyph /></button>;
}

function AccountTab() {
  const { loggedIn, openLogin } = useLogin();
  const className = "flex min-h-11 w-full flex-col items-center justify-center px-1 text-[11px] font-semibold";
  if (loggedIn) return <Link href="/account/orders" className={className}>Account</Link>;
  return <button type="button" className={className} onClick={() => openLogin("/account/orders")}>Account</button>;
}

export function ShopChrome({
  city,
  pin,
  count: serverCount,
  categories,
  loggedIn,
  children,
  footer,
}: {
  city: CityProfile;
  pin: PinSummary;
  count: number;
  categories: { slug: string; name: string }[];
  loggedIn: boolean;
  children: ReactNode;
  footer: ReactNode;
}) {
  const [weather, setWeather] = useState<WeatherKind>("loading");
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const forced = params.get("cmwx");
    if (forced === "off") return;
    if (forced === "rain" || forced === "hot" || forced === "cold" || forced === "none" || forced === "clear") {
      setWeather(forced === "none" ? "clear" : forced === "clear" ? "clear" : forced);
      return;
    }
    const key = `cmwx_${city.slug}`;
    const saved = sessionStorage.getItem(key);
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as { at: number; kind: WeatherKind };
        if (Date.now() - parsed.at < 60 * 60 * 1000) {
          setWeather(parsed.kind);
          return;
        }
      } catch { /* fetch */ }
    }
    fetch(`/api/weather?city=${encodeURIComponent(city.slug)}`)
      .then((response) => response.json())
      .then((body: { kind?: WeatherKind }) => {
        const kind = body.kind || "clear";
        setWeather(kind);
        sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), kind }));
      })
      .catch(() => setWeather("clear"));
  }, [city.slug]);
  return (
    <LoginProvider loggedIn={loggedIn}>
      <WeatherContext.Provider value={weather}>
        <CartClearProvider initialCount={serverCount}>
          <ShopChromeInner city={city} pin={pin} categories={categories} footer={footer} weather={weather}>
            {children}
          </ShopChromeInner>
        </CartClearProvider>
      </WeatherContext.Provider>
    </LoginProvider>
  );
}

function ShopChromeInner({
  city,
  pin,
  categories,
  children,
  footer,
  weather,
}: {
  city: CityProfile;
  pin: PinSummary;
  categories: { slug: string; name: string }[];
  children: ReactNode;
  footer: ReactNode;
  weather: WeatherKind;
}) {
  const { count } = useCartClear();
  const [notice, setNotice] = useState(true);
  const [menu, setMenu] = useState(false);
  const [help, setHelp] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const rain = weather === "rain";
  const delivery = rain ? "Delivery in 75–90 minutes" : `Delivery in ${city.deliveryMinutes}`;
  return (
      <div className="cm-shop safe-bottom md:pb-8">
        {notice ? (
          <div className={`no-print relative flex h-9 items-center justify-center px-8 text-[13px] font-semibold text-white ${weather === "hot" ? "bg-coral" : weather === "cold" ? "bg-paper text-navy" : "bg-navy"}`}>
            <p className="truncate">
              {weather === "rain" ? "Baarish ki wajah se delivery mein 15–30 min extra lag sakte hain" : weather === "hot" ? "Tez dhoop – cement, paint and chemicals ship in safe packing" : weather === "cold" ? "Kohra or cold – delivery can run a little late" : noticeText(city)}
            </p>
            <button type="button" aria-label="Dismiss notice" onClick={() => setNotice(false)} className="absolute right-3 top-1/2 -translate-y-1/2">×</button>
          </div>
        ) : null}
        <header className={`no-print sticky top-0 overflow-visible border-b border-line bg-paper ${searchOpen ? "z-50" : "z-30"}`}>
          <div className="cm-page flex items-center gap-2 py-2 md:gap-3 md:py-2.5">
            <button type="button" aria-label="Menu" onClick={() => setMenu((value) => !value)} className="hidden h-10 w-10 place-items-center rounded-lg md:grid">☰</button>
            <Link href="/" className="shrink-0">
              <Image src="/images/logo-desktop.webp" alt="Conmart" width={138} height={44} priority className="hidden h-11 w-auto md:block" />
              <span className="block h-10 w-[88px] overflow-hidden md:hidden">
                <Image src="/images/logo-mobile.webp" alt="Conmart" width={176} height={56} priority className="h-10 w-auto max-w-none object-left" />
              </span>
            </Link>
            <div className="hidden min-w-0 border-l border-line pl-3 md:block">
              <p className="text-[15px] font-extrabold leading-tight">{delivery}</p>
              {pin?.status === "ok" ? <p className="text-[12.5px] text-steel">📍 {pin.code}</p> : null}
            </div>
            <div className="min-w-0 flex-1 md:hidden">
              <p className="truncate text-base font-extrabold leading-tight">{delivery}</p>
              {pin?.status === "ok" ? <p className="truncate text-xs text-steel">📍 {pin.code}</p> : null}
            </div>
            <HeaderAccount compact />
            <div className="flex shrink-0 items-center gap-0.5 md:hidden">
              <ClearCartButton />
              <Link href="/cart" className="relative grid h-11 w-11 shrink-0 place-items-center rounded-[10px] bg-coral text-xs font-bold text-white">
                Cart
                {count > 0 ? <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-navy px-1 text-[11px]">{count}</span> : null}
              </Link>
            </div>
            <div className="hidden min-w-0 flex-1 md:block"><LiveSearch citySlug={city.slug} onOpenChange={setSearchOpen} /></div>
            {VOICE_ORDER_ENABLED ? <div className="hidden md:block"><VoiceOrderTrigger onClick={() => setVoiceOpen(true)} /></div> : null}
            <Link href="/search" className="hidden text-sm font-semibold md:inline">Filter</Link>
            <HeaderAccount />
            <div className="hidden shrink-0 items-center gap-0.5 md:flex">
              <ClearCartButton />
              <Link href="/cart" className="relative hidden h-10 items-center gap-1 rounded-[10px] bg-coral px-4 text-sm font-bold text-white shadow-[0_4px_12px_rgba(228,91,60,.28)] md:inline-flex">
                Cart
                {count > 0 ? <span className="grid h-5 min-w-5 place-items-center rounded-full bg-navy px-1 text-[11px]">{count}</span> : null}
              </Link>
            </div>
          </div>
          <div className="cm-page pb-2 md:hidden"><LiveSearch compact citySlug={city.slug} onOpenChange={setSearchOpen} /></div>
          {menu ? (
            <nav className="cm-page hidden max-h-64 overflow-auto border-t border-line bg-white py-3 md:block">
              <div className="flex flex-wrap gap-2">
                {categories.map((category) => (
                  <Link key={category.slug} href={`/c/${category.slug}`} onClick={() => setMenu(false)} className="rounded-full border border-line px-3 py-1 text-sm">{category.name}</Link>
                ))}
              </div>
            </nav>
          ) : null}
        </header>
        <PageContainer>
          <PincodeCard city={city} pin={pin} />
          <main className="min-w-0">{children}</main>
          {footer}
        </PageContainer>
        {VOICE_ORDER_ENABLED ? (
          <nav aria-label="Primary" className="cm-tabbar no-print fixed inset-x-0 z-40 px-3 md:hidden" style={{ bottom: "calc(8px + env(safe-area-inset-bottom, 0px))" }}>
            <ul className="relative mx-auto flex h-14 max-w-[390px] items-stretch overflow-visible rounded-full shadow-[0_2px_21px_rgba(0,0,0,.1)]">
              <span aria-hidden className="pointer-events-none absolute inset-0 rounded-full border border-white/60 bg-white/80 backdrop-blur" />
              <li className="relative z-10 flex min-w-0 flex-1">
                <Link href="/" className="flex min-h-11 w-full flex-col items-center justify-center px-0.5 text-[11px] font-semibold">Home</Link>
              </li>
              <li className="relative z-10 flex min-w-0 flex-1">
                <Link href="/categories" className="flex min-h-11 w-full flex-col items-center justify-center px-0.5 text-[11px] font-semibold">Categories</Link>
              </li>
              <li className="relative z-20 flex w-[76px] shrink-0 flex-col items-center justify-end pb-1">
                <span className="absolute -top-6">
                  <VoiceOrderTrigger fab onClick={() => setVoiceOpen(true)} />
                </span>
                <span className="text-[9px] font-extrabold leading-none text-navy">Voice</span>
              </li>
              <li className="relative z-10 flex min-w-0 flex-1">
                <Link href="/cart" className="flex min-h-11 w-full flex-col items-center justify-center px-0.5 text-[11px] font-semibold">
                  Cart
                  {count > 0 ? <span className="mt-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-navy px-1 text-[10px] text-white">{count}</span> : null}
                </Link>
              </li>
              <li className="relative z-10 flex min-w-0 flex-1"><AccountTab /></li>
            </ul>
          </nav>
        ) : (
          <nav aria-label="Primary" className="cm-tabbar no-print fixed inset-x-0 z-40 flex items-end justify-center gap-2 px-3 md:hidden" style={{ bottom: "calc(8px + env(safe-area-inset-bottom, 0px))" }}>
            <ul className="relative flex h-14 flex-1 items-stretch overflow-hidden rounded-full shadow-[0_2px_21px_rgba(0,0,0,.1)]">
              <span aria-hidden className="pointer-events-none absolute inset-0 border border-white/60 bg-white/80 backdrop-blur" />
              {[
                ["/", "Home"],
                ["/categories", "Categories"],
                ["/cart", "Cart"],
              ].map(([href, label]) => (
                <li key={label} className="relative z-10 flex min-w-0 flex-1">
                  <Link href={href} className="flex min-h-11 w-full flex-col items-center justify-center px-1 text-[11px] font-semibold">
                    {label}
                    {label === "Cart" && count > 0 ? <span className="mt-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-navy px-1 text-[10px] text-white">{count}</span> : null}
                  </Link>
                </li>
              ))}
              <li className="relative z-10 flex min-w-0 flex-1"><AccountTab /></li>
            </ul>
            <button type="button" aria-label={help ? "Close help" : "Help"} onClick={() => setHelp((value) => !value)} className="relative z-10 grid h-14 w-14 shrink-0 place-items-center rounded-full bg-gradient-to-br from-coral to-coral-dk text-lg font-bold text-white shadow-[0_4px_12px_rgba(228,91,60,.28)]">
              {help ? "×" : "?"}
            </button>
          </nav>
        )}
        {VOICE_ORDER_ENABLED ? (
          <button type="button" aria-label={help ? "Close help" : "Help"} onClick={() => setHelp((value) => !value)} className="no-print fixed right-3 z-40 grid h-12 w-12 place-items-center rounded-full bg-gradient-to-br from-coral to-coral-dk text-lg font-bold text-white shadow-[0_4px_12px_rgba(228,91,60,.28)] md:hidden" style={{ bottom: "calc(76px + env(safe-area-inset-bottom, 0px))" }}>
            {help ? "×" : "?"}
          </button>
        ) : null}
        <button type="button" aria-label={help ? "Close help" : "Help"} onClick={() => setHelp((value) => !value)} className="no-print fixed bottom-5 right-4 z-30 hidden h-[52px] items-center gap-2 rounded-full bg-gradient-to-br from-coral to-coral-dk px-4 text-[15px] font-bold text-white md:flex">
          {help ? "×" : "Help"}
        </button>
        {help ? <HelpPanel city={city} rain={rain} voiceEnabled={VOICE_ORDER_ENABLED} onClose={() => setHelp(false)} onPincode={() => { setHelp(false); window.scrollTo({ top: 0, behavior: "smooth" }); }} /> : null}
        {VOICE_ORDER_ENABLED ? <VoiceOrderSheet citySlug={city.slug} open={voiceOpen} onClose={() => setVoiceOpen(false)} /> : null}
        {rain ? <div className="cm-rain" aria-hidden>{Array.from({ length: 22 }, (_, index) => <i key={index} style={{ left: `${(index * 17) % 100}%`, animationDelay: `${index * 0.07}s` }} />)}</div> : null}
      </div>
  );
}

const REPLIES: { test: RegExp; answer: string }[] = [
  { test: /pincode|pin code|deliver|kab|kitni|time|eta/i, answer: "Enter your pincode in the checker at the top. The time shown there is the aim for that pin." },
  { test: /track|order|status/i, answer: "Open Account to see your orders." },
  { test: /return|refund|wapas/i, answer: "Damaged or wrong material can be reported the same day. The refund note is on the Refunds page." },
  { test: /pay|paisa|cod|upi|card/i, answer: "Cash on delivery is available. Online payment shows only when it is switched on." },
  { test: /cancel/i, answer: "Open the order from Account, or call the store number in the footer." },
  { test: /bulk|contractor|bada/i, answer: "Tell us the site, the material and the quantity. We will price a contractor order." },
];

function HelpPanel({ city, rain, voiceEnabled, onClose, onPincode }: { city: CityProfile; rain: boolean; voiceEnabled: boolean; onClose: () => void; onPincode: () => void }) {
  const [messages, setMessages] = useState<{ from: "bot" | "me"; text: string }[]>([
    { from: "bot", text: `Conmart ${city.name}. Ask about delivery, pincodes, orders or payment.` },
  ]);
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  async function reply(question: string) {
    setMessages((rows) => [...rows, { from: "me", text: question }]);
    setPending(true);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ q: question, city: city.slug, cityName: city.name, rain }),
      });
      const payload = (await response.json()) as { reply?: string; products?: { slug: string; title: string }[] };
      const links = (payload.products || []).slice(0, 4).map((product) => product.title).join(" · ");
      const answer = payload.reply || "I'll connect you to our team. Call the store number in the footer.";
      setMessages((rows) => [...rows, { from: "bot", text: links ? `${answer}` : answer }]);
    } catch {
      const hit = REPLIES.find((row) => row.test.test(question));
      const answer = hit ? (rain && /deliver|time|eta|kab/i.test(question) ? `Rain can add 15–30 minutes in ${city.name}. Aim for 75–90 minutes.` : hit.answer) : "I'll connect you to our team. Call the store number in the footer.";
      setMessages((rows) => [...rows, { from: "bot", text: answer }]);
    } finally {
      setPending(false);
    }
  }
  const chips = ["Delivery time", "Check my pincode", "Track my order", "Returns & refunds", "Payment options", "Cancel an order", "Bulk / contractor order"];
  return (
    <section className={`no-print fixed right-3 z-50 flex h-[min(540px,70vh)] w-[min(340px,calc(100vw-24px))] flex-col overflow-hidden rounded-[18px] border border-line bg-paper shadow-xl md:bottom-20 ${voiceEnabled ? "bottom-36" : "bottom-24"}`}>
      <header className="flex items-center gap-2 bg-gradient-to-r from-navy to-navy-2 px-3 py-3 text-white">
        <span className="grid h-9 w-9 place-items-center rounded-full bg-white font-extrabold text-navy">C</span>
        <span><span className="block text-sm font-extrabold">Conmart Help</span><span className="block text-xs text-white/80">Usually replies instantly</span></span>
        <button type="button" onClick={onClose} className="ml-auto text-xl" aria-label="Close">×</button>
      </header>
      <div className="flex-1 space-y-2 overflow-auto p-3">
        {messages.map((message, index) => (
          <p key={index} className={`max-w-[90%] rounded-2xl px-3 py-2 text-sm ${message.from === "me" ? "ml-auto bg-coral text-white" : "bg-white"}`}>{message.text}</p>
        ))}
        <div className="flex flex-wrap gap-1">
          {chips.map((chip) => (
            <button key={chip} type="button" onClick={() => { if (chip.includes("pincode")) onPincode(); else reply(chip); }} className="rounded-full border border-navy px-2 py-1 text-xs font-semibold text-navy">{chip}</button>
          ))}
        </div>
      </div>
      <form className="flex gap-2 border-t border-line p-2" onSubmit={(event) => { event.preventDefault(); if (!text.trim() || pending) return; void reply(text.trim()); setText(""); }}>
        <input value={text} onChange={(event) => setText(event.target.value)} placeholder="Type your question..." className="h-11 flex-1 rounded-full border border-line bg-white px-3" />
        <button disabled={pending} className="grid h-11 w-11 place-items-center rounded-full bg-coral font-bold text-white">↑</button>
      </form>
    </section>
  );
}
