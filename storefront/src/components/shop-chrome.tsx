"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { LoginProvider, useLogin } from "@/components/customer-login";
import { CartClearProvider, ClearCartButton, useCartClear } from "@/components/clear-cart";
import { PageContainer } from "@/components/page-container";
import { LiveSearch } from "@/components/live-search";
import { MobileSearchProvider, useMobileSearch } from "@/components/mobile-search-mode";
import { SearchIndexPreload } from "@/components/search-index-preload";
import { VoiceOrderSheet, VoiceOrderTrigger } from "@/components/voice-order-sheet";
import { ListOrderSheet, ListOrderTrigger } from "@/components/list-order-sheet";
import { StorefrontImage } from "@/components/storefront-image";
import { LiveOrderPill } from "@/components/live-order-pill";
import { checkPincode } from "@/lib/actions/store";
import { deliveryAcrossCopy, noticeText, type CityProfile, type CopyLang } from "@/lib/city-ui";
import { localizedTiming } from "@/lib/checkout-copy";
import { formatInr } from "@/lib/money";
import { t } from "@/lib/i18n";
import { POD_OTP_MAX_ATTEMPTS, podOtpLockMinutes } from "@/lib/pod-otp-limits";
import { LocationSheet } from "@/components/location-sheet";

export type PinSummary = { code: string; status: "invalid" | "unknown" | "soon" | "ok"; cityName: string; timing: string } | null;
type WeatherKind = "rain" | "hot" | "cold" | "clear" | "loading";

const WeatherContext = createContext<WeatherKind>("loading");
export function useWeather() {
  return useContext(WeatherContext);
}

const VOICE_ORDER_ENABLED = process.env.NEXT_PUBLIC_ENABLE_VOICE_ORDER === "1";

function LocationPinIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="shrink-0 fill-none stroke-current stroke-[1.8]">
      <path d="M12 21s6.5-5.2 6.5-10.2A6.5 6.5 0 0 0 5.5 10.8C5.5 15.8 12 21 12 21Z" strokeLinejoin="round" />
      <circle cx="12" cy="10.8" r="2.2" />
    </svg>
  );
}

function MenuIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden className="fill-none stroke-current stroke-[1.8]">
      <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
    </svg>
  );
}

function PincodeCard({ city, pin, lang }: { city: CityProfile; pin: PinSummary; lang: CopyLang }) {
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
        <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-white ${pin?.status === "ok" ? "bg-navy" : "bg-coral"}`}><LocationPinIcon /></span>
        <span className="min-w-0 flex-1 truncate text-[13px] font-bold">
          {pin?.status === "ok" ? `${lang === "hi" ? "डिलीवरी" : "Delivering to"} ${pin.code} · ${pin.timing ? localizedTiming(lang, pin.timing) : lang === "hi" ? "तेज़ डिलीवरी" : "Fast delivery"}` : lang === "hi" ? "डिलीवरी पिनकोड जाँचें" : lang === "hinglish" ? "Delivery pincode check karein" : "Check delivery pincode"}
        </span>
        <span className="shrink-0 text-[12px] font-semibold text-navy">{open ? (lang === "hi" ? "छिपाएँ" : lang === "hinglish" ? "Hide" : "Hide") : pin?.status === "ok" ? (lang === "hi" ? "बदलें" : lang === "hinglish" ? "Change" : "Change") : lang === "hi" ? "जाँचें" : "Check"}</span>
      </button>
      {open ? (
        <form action={checkPincode} className="mt-2 flex flex-wrap items-center gap-2 rounded-[12px] border border-line bg-white px-3 py-2">
          <input name="pincode" inputMode="numeric" maxLength={6} defaultValue={pin?.code || ""} placeholder="Enter 6-digit pincode" className="h-10 min-w-[160px] flex-1 rounded-[10px] border border-line bg-white px-3 text-base" />
          <button className="h-10 rounded-[10px] bg-coral px-4 text-sm font-extrabold text-white">Check</button>
          {pin && pin.status !== "ok" ? <p className="w-full text-sm text-coral-dk">{message}</p> : pin?.status === "ok" ? <p className="w-full text-[12.5px] text-navy">{message}</p> : <p className="w-full text-[12.5px] text-steel">{deliveryAcrossCopy(city, lang)}</p>}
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

function TrackOrderIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden className="fill-none stroke-current stroke-[1.8]">
      <circle cx="12" cy="12" r="8.2" />
      <path d="M12 7.6v4.6l3 1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M16.8 5.4 19 3.8" strokeLinecap="round" />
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
  lang = "en",
  children,
  footer,
}: {
  city: CityProfile;
  pin: PinSummary;
  count: number;
  categories: { slug: string; name: string }[];
  loggedIn: boolean;
  lang?: CopyLang;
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
          <MobileSearchProvider>
            <ShopChromeInner city={city} pin={pin} categories={categories} footer={footer} weather={weather} lang={lang} loggedIn={loggedIn}>
              {children}
            </ShopChromeInner>
          </MobileSearchProvider>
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
  lang,
  loggedIn,
}: {
  city: CityProfile;
  pin: PinSummary;
  categories: { slug: string; name: string }[];
  children: ReactNode;
  footer: ReactNode;
  weather: WeatherKind;
  lang: CopyLang;
  loggedIn: boolean;
}) {
  const { count } = useCartClear();
  const pathname = usePathname();
  const checkoutOpen = pathname === "/checkout" || pathname.startsWith("/checkout/") || pathname.startsWith("/order/");
  const searchUi = useMobileSearch();
  const [notice, setNotice] = useState(true);
  const [menu, setMenu] = useState(false);
  const [help, setHelp] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [locationOpen, setLocationOpen] = useState(!pin);
  const rain = weather === "rain";
  const shortTiming = pin?.timing ? localizedTiming(lang, pin.timing) : "";
  const setPinLabel = lang === "hi" ? "पिनकोड सेट करें" : lang === "hinglish" ? "Pincode set karein" : "Set pincode";
  const delivery = rain ? (lang === "hi" ? "75–90 मिनट" : "75–90 min") : pin?.status === "ok" && shortTiming ? shortTiming : setPinLabel;
  const searchPage = pathname === "/search";
  const mobileMode = searchUi?.mode === "category" ? "category" : searchUi?.mode === "global" || (searchUi?.mobile && searchPage) ? "global" : "idle";
  return (
      <div className="cm-shop safe-bottom md:pb-8" data-mobile-search={mobileMode}>
        {notice ? (
          <div className={`cm-notice no-print relative flex min-h-9 items-center justify-center px-8 py-1 text-[13px] font-semibold text-white ${weather === "hot" ? "bg-coral" : weather === "cold" ? "bg-paper text-navy" : "bg-navy"}`}>
            <p className="text-center leading-snug">
              {weather === "rain" ? "Baarish ki wajah se delivery mein 15–30 min extra lag sakte hain" : weather === "hot" ? "Tez dhoop – cement, paint and chemicals ship in safe packing" : weather === "cold" ? "Kohra or cold – delivery can run a little late" : (
                <>
                  <span className="md:hidden">{deliveryAcrossCopy(city, lang)}</span>
                  <span className="hidden md:inline">{noticeText(city, lang)}</span>
                </>
              )}
            </p>
            <button type="button" aria-label="Dismiss notice" onClick={() => setNotice(false)} className="absolute right-3 top-1/2 -translate-y-1/2">×</button>
          </div>
        ) : null}
        <SearchIndexPreload citySlug={city.slug} />
        <header className={`cm-header no-print sticky top-0 overflow-visible border-b border-line bg-paper ${searchOpen || mobileMode !== "idle" ? "z-50" : "z-30"}`}>
          <div className="cm-header-row cm-page flex items-center gap-2 py-2 md:gap-3 md:py-2.5">
            <button type="button" aria-label="Menu" onClick={() => setMenu((value) => !value)} className="hidden h-10 w-10 place-items-center rounded-lg md:grid"><MenuIcon /></button>
            <Link href="/" className="shrink-0">
              <img src="/images/logo-desktop.webp" alt="Conmart" width={138} height={44} fetchPriority="high" decoding="async" className="hidden h-11 w-auto md:block" />
              <span className="block h-10 w-[88px] overflow-hidden md:hidden">
                <img src="/images/logo-mobile.webp" alt="Conmart" width={176} height={56} fetchPriority="high" decoding="async" className="h-10 w-auto max-w-none object-left" />
              </span>
            </Link>
            <div className="hidden min-w-0 border-l border-line pl-3 md:block">
              <p className="text-[15px] font-extrabold leading-tight">{delivery}</p>
              {pin?.status === "ok" ? <p className="flex items-center gap-1 text-[12.5px] text-steel"><LocationPinIcon size={14} />{pin.code}</p> : null}
            </div>
            <div className="min-w-0 flex-1 md:hidden">
              <p className="text-sm font-extrabold leading-tight">{delivery}</p>
              {pin?.status === "ok" ? <p className="text-xs leading-tight text-steel">{pin.code}</p> : <p className="text-xs leading-tight text-steel">{lang === "hi" ? "पिनकोड" : "Pincode"}</p>}
            </div>
            <Link href="/track" aria-label={t(lang, "track_nav")} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-navy md:hidden" data-track-entry="header-mobile"><TrackOrderIcon /></Link>
            <HeaderAccount compact />
            <div className="flex shrink-0 items-center gap-0.5 md:hidden">
              <ClearCartButton />
              <Link href="/cart" className="relative grid h-11 w-11 shrink-0 place-items-center rounded-[10px] bg-coral text-xs font-bold text-white">
                {lang === "hi" ? "कार्ट" : "Cart"}
                {count > 0 ? <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-navy px-1 text-[11px]">{count}</span> : null}
              </Link>
            </div>
            <div className="hidden min-w-0 flex-1 md:block"><LiveSearch citySlug={city.slug} onOpenChange={setSearchOpen} /></div>
            <div className="hidden md:block"><ListOrderTrigger onClick={() => setListOpen(true)} /></div>
            {VOICE_ORDER_ENABLED ? <div className="hidden md:block"><VoiceOrderTrigger onClick={() => setVoiceOpen(true)} /></div> : null}
            <Link href="/search" className="hidden text-sm font-semibold md:inline">Filter</Link>
            <Link href="/track" className="hidden h-10 shrink-0 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-navy md:inline-flex" data-track-entry="header-desktop"><TrackOrderIcon /><span>{t(lang, "track_nav")}</span></Link>
            <HeaderAccount />
            <div className="hidden shrink-0 items-center gap-0.5 md:flex">
              <ClearCartButton />
              <Link href="/cart" className="relative hidden h-10 items-center gap-1 rounded-[10px] bg-coral px-4 text-sm font-bold text-white shadow-[0_4px_12px_rgba(228,91,60,.28)] md:inline-flex">
                {lang === "hi" ? "कार्ट" : "Cart"}
                {count > 0 ? <span className="grid h-5 min-w-5 place-items-center rounded-full bg-navy px-1 text-[11px]">{count}</span> : null}
              </Link>
            </div>
          </div>
          <div className="cm-header-search cm-page pb-2 md:hidden"><LiveSearch compact citySlug={city.slug} onOpenChange={setSearchOpen} /></div>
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
          <PincodeCard city={city} pin={pin} lang={lang} />
          <main className="min-w-0">{children}</main>
          {footer}
        </PageContainer>
        {checkoutOpen ? null : <LiveOrderPill lang={lang} loggedIn={loggedIn} />}
        {checkoutOpen ? null : <nav aria-label="Primary" className="cm-tabbar no-print fixed inset-x-0 z-40 px-3 md:hidden" style={{ bottom: "calc(8px + env(safe-area-inset-bottom, 0px))" }} data-shop-tabbar>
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
                <ListOrderTrigger fab onClick={() => setListOpen(true)} />
              </span>
              <span className="text-[9px] font-extrabold leading-none text-navy">Parcha</span>
            </li>
            <li className="relative z-10 flex min-w-0 flex-1">
              <Link href="/cart" className="flex min-h-11 w-full flex-col items-center justify-center px-0.5 text-[11px] font-semibold">
                Cart
                {count > 0 ? <span className="mt-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-navy px-1 text-[10px] text-white">{count}</span> : null}
              </Link>
            </li>
            <li className="relative z-10 flex min-w-0 flex-1">
              <Link href="/track" className="flex min-h-11 w-full flex-col items-center justify-center px-0.5 text-[11px] font-semibold" data-track-entry="bottom-nav">{t(lang, "track_tab")}</Link>
            </li>
            <li className="relative z-10 flex min-w-0 flex-1"><AccountTab /></li>
          </ul>
        </nav>}
        {checkoutOpen ? null : <button type="button" aria-label={help ? "Close help" : "Help"} onClick={() => setHelp((value) => !value)} className="cm-help-fab no-print fixed right-3 z-40 grid h-12 w-12 place-items-center rounded-full bg-gradient-to-br from-coral to-coral-dk text-lg font-bold text-white shadow-[0_4px_12px_rgba(228,91,60,.28)] md:hidden">
          {help ? "×" : "?"}
        </button>}
        <button type="button" aria-label={help ? "Close help" : "Help"} onClick={() => setHelp((value) => !value)} className="no-print fixed bottom-5 right-4 z-30 hidden h-[52px] items-center gap-2 rounded-full bg-gradient-to-br from-coral to-coral-dk px-4 text-[15px] font-bold text-white md:flex">
          {help ? "×" : "Help"}
        </button>
        {help ? <HelpPanel city={city} rain={rain} lang={lang} voiceEnabled onClose={() => setHelp(false)} onPincode={() => { setHelp(false); window.scrollTo({ top: 0, behavior: "smooth" }); }} /> : null}
        {VOICE_ORDER_ENABLED ? <VoiceOrderSheet citySlug={city.slug} open={voiceOpen} onClose={() => setVoiceOpen(false)} /> : null}
        <ListOrderSheet citySlug={city.slug} open={listOpen} onClose={() => setListOpen(false)} />
        <LocationSheet city={city} lang={lang} open={locationOpen && !checkoutOpen} onClose={() => setLocationOpen(false)} />
        {rain ? <div className="cm-rain" aria-hidden>{Array.from({ length: 22 }, (_, index) => <i key={index} style={{ left: `${(index * 17) % 100}%`, animationDelay: `${index * 0.07}s` }} />)}</div> : null}
      </div>
  );
}

const REPLIES: { test: RegExp; answer: string }[] = [
  { test: /all over|anywhere|poore|kahin bhi|deliver all over/i, answer: "Yes. We deliver across Lucknow, anywhere, at the pincodes we serve. The delivery aim is the time for your pincode." },
  { test: /pincode|pin code|deliver|kab|kitni|time|eta/i, answer: "Enter your pincode in the checker at the top. The time shown there is the aim for that pin." },
  { test: /order placed|order confirmation|order confirm|order ho gaya/i, answer: "After you place an order, the confirmation says Order placed and shows the delivery aim, the items, the address, the bill total, and cash on delivery. Track order is on that page. The order ID is a small line for support." },
  { test: /track|order|status/i, answer: "Tap the Track icon at the top, the Track tab, or open /track. Logged-in customers see every live order right away. No order number is needed." },
  { test: /delivery otp|otp.*(deliver|rider)|deliver.*otp/i, answer: `At delivery, share the delivery OTP with the rider. After ${POD_OTP_MAX_ATTEMPTS} wrong tries, the delivery OTP locks for ${podOtpLockMinutes()} minutes.` },
  { test: /delivery photo|pod photo|proof of delivery/i, answer: "Delivery photos are private. Only you can see them in your order." },
  { test: /double tap|place.?order twice|two orders|duplicate order/i, answer: "Double tapping Place order will not create two orders." },
  { test: /return|refund|wapas|wallet/i, answer: "A refund is never more than what was paid. Refunds are added to your Conmart Wallet, not sent to a bank, card, or UPI. 3 din ke andar exchange; damage 12 ghante ke andar report karein. Exchange within 3 days; report damage within 12 hours. For help, open the order and tap Need help." },
  { test: /pay|paisa|cod|upi|card/i, answer: "For cash on delivery, pay the rider in cash at delivery. The rider records the amount. Online payment shows only when it is switched on." },
  { test: /cancel/i, answer: "You can cancel your order from Track until it is handed to the rider. If the order is late, you can still cancel. For help, open the order and tap Need help." },
  { test: /bulk|contractor|bada/i, answer: "Tell us the site, the material and the quantity. We will price a contractor order." },
];

type HelpProduct = {
  slug: string;
  title: string;
  brand?: string;
  pricePaise?: number;
  image?: string | null;
  imageUrl?: string | null;
  inStock?: boolean;
  qty?: number;
};
type HelpAction = { type?: string; label?: string; href?: string; query?: string; categorySlug?: string | null; total?: number; orderId?: number; itemId?: number; qty?: number; reason?: string };
type HelpOrderChoice = {
  id: number;
  number: string;
  itemsSummary: string;
  imageUrl?: string | null;
  imageUrl320?: string | null;
  placedAtLabel: string;
  amountLabel: string;
  statusLabel: string;
  eligible?: boolean;
  ineligibleReason?: string;
};
type HelpOrderCard = HelpOrderChoice & {
  firstItemName?: string;
  etaText?: string;
  riderStatus?: string;
  riderName?: string;
  trackPath?: string;
  isLate?: boolean;
  imageUrl320?: string | null;
};
type HelpReturnItem = { id: number; name: string; qty: number; imageUrl?: string | null; imageUrl320?: string | null };
type HelpBlock =
  | { type: "text"; text: string }
  | { type: "order_choices"; orders: HelpOrderChoice[] }
  | { type: "order_card"; order: HelpOrderCard }
  | { type: "confirm_cancel"; orderId: number; number: string; confirmLabel: string; declineLabel: string }
  | { type: "need_help"; orderId: number; href: string; label: string }
  | { type: "return_items"; orderId: number; items: HelpReturnItem[] }
  | { type: "return_reason"; reasons: { id: string; label: string }[] }
  | { type: "confirm_return"; orderId: number; number: string; confirmLabel: string; declineLabel: string }
  | { type: "return_status"; orderId: number; caseId: number; status: string; subject: string }
  | { type: "cancel_reason"; reasons: { id: string; label: string }[]; orderId?: number }
  | { type: "late_options"; orderId: number; apology: string; cancelLabel: string; keepLabel: string }
  | { type: "cancel_comment"; orderId: number; skipLabel: string };
type HelpState = {
  intent?: string | null;
  selectedOrderId?: number | null;
  pendingCancelOrderId?: number | null;
  lang?: string | null;
  returnStep?: string | null;
  returnPhotoUrl?: string | null;
  returnItems?: { itemId: number; qty: number }[];
  returnReason?: string | null;
  pendingReturnItemId?: number | null;
  pendingReturnOrderId?: number | null;
  cancelStep?: "reason" | "late_choice" | "comment" | "confirm" | "address" | string | null;
  cancelReasonCode?: string | null;
  cancelReasonText?: string | null;
  cancelComment?: string | null;
};

function chatActionHref(action: HelpAction): string {
  if (action.href) return action.href;
  if (action.categorySlug) return `/c/${action.categorySlug}`;
  if (action.query) return `/search?q=${encodeURIComponent(action.query)}`;
  return "/search";
}

function chatActionIsPrompt(action: HelpAction): boolean {
  return (
    action.type === "prompt" ||
    action.type === "select_order" ||
    action.type === "confirm_cancel" ||
    action.type === "decline_cancel" ||
    action.type === "select_return_item" ||
    action.type === "set_return_qty" ||
    action.type === "select_return_reason" ||
    action.type === "confirm_return" ||
    action.type === "decline_return" ||
    (action.type !== "category" && action.type !== "view_all" && action.type !== "need_help" && !action.href && !action.categorySlug)
  );
}

function ChatActionChip({ action, pending, onPrompt }: { action: HelpAction; pending: boolean; onPrompt: (text: string) => void }) {
  const className = "inline-flex max-w-full min-h-10 items-center rounded-full border border-navy bg-white px-3 py-1.5 text-left text-[12px] font-semibold leading-4 text-navy active:bg-navy active:text-white";
  const label = action.label || action.query || "View all";
  if (chatActionIsPrompt(action)) {
    const text = (action.query || action.label || "").trim();
    return (
      <button
        type="button"
        disabled={pending || !text}
        onClick={() => onPrompt(text)}
        className={className}
        data-chat-action="prompt"
        data-chat-action-label={label}
      >
        {label}
      </button>
    );
  }
  return (
    <Link href={chatActionHref(action)} className={className} data-chat-action={action.type || "view_all"} data-chat-action-label={label}>
      {label}
    </Link>
  );
}
type HelpMessage = { from: "bot" | "me"; text: string; products?: HelpProduct[]; actions?: HelpAction[]; blocks?: HelpBlock[] };

function ChatOrderBlocks({ blocks, pending, onPick }: { blocks: HelpBlock[]; pending: boolean; onPick: (action: HelpAction) => void }) {
  return (
    <div className="mt-2 space-y-2" data-chat-blocks="1">
      {blocks.map((block, index) => {
        if (block.type === "order_choices") {
          return (
            <div key={`choices-${index}`} className="space-y-1.5" data-chat-order-choices="1">
              {block.orders.map((order) => (
                <button
                  key={order.id}
                  type="button"
                  disabled={pending || order.eligible === false}
                  onClick={() => onPick({ type: "select_order", label: order.number, query: order.number, orderId: order.id })}
                  className="flex w-full items-center gap-2 rounded-xl border border-line bg-white p-2 text-left disabled:opacity-60"
                  data-chat-order-choice={order.number}
                >
                  {order.imageUrl ? <img src={order.imageUrl} srcSet={order.imageUrl320 ? `${order.imageUrl} 160w, ${order.imageUrl320} 320w` : undefined} alt="" className="h-10 w-10 rounded-lg object-contain" /> : <span className="grid h-10 w-10 place-items-center rounded-lg bg-paper text-xs text-navy/40">C</span>}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold text-navy">{order.itemsSummary}</span>
                    <span className="block text-[11px] text-steel">{order.number} · {order.placedAtLabel} · {order.amountLabel}</span>
                    <span className="block text-[11px] text-steel">{order.statusLabel}{order.eligible === false && order.ineligibleReason ? ` · ${order.ineligibleReason}` : ""}</span>
                  </span>
                </button>
              ))}
            </div>
          );
        }
        if (block.type === "order_card") {
          const order = block.order;
          return (
            <div key={`card-${order.id}`} className="flex gap-2 rounded-xl border border-line bg-white p-2" data-chat-order-card={order.number}>
              {order.imageUrl ? <img src={order.imageUrl} srcSet={order.imageUrl320 ? `${order.imageUrl} 160w, ${order.imageUrl320} 320w` : undefined} alt="" className="h-12 w-12 rounded-lg object-contain" data-chat-order-photo="1" /> : <span className="grid h-12 w-12 place-items-center rounded-lg bg-paper text-xs text-navy/40">C</span>}
              <span className="min-w-0 flex-1 text-xs">
                <span className="block font-semibold text-navy">{order.itemsSummary}</span>
                <span className="block text-steel">{order.number} · {order.placedAtLabel} · {order.amountLabel}</span>
                <span className="block text-steel">{order.statusLabel}{order.etaText ? ` · ${order.etaText}` : ""}</span>
                {order.riderName ? <span className="block text-steel">{order.riderStatus || order.riderName}</span> : null}
              </span>
            </div>
          );
        }
        if (block.type === "confirm_cancel") {
          return (
            <div key={`confirm-${block.orderId}`} className="flex gap-2" data-chat-confirm-cancel={block.number}>
              <button type="button" disabled={pending} onClick={() => onPick({ type: "confirm_cancel", label: block.confirmLabel, query: block.confirmLabel, orderId: block.orderId })} className="rounded-full bg-navy px-3 py-1.5 text-xs font-semibold text-white">{block.confirmLabel}</button>
              <button type="button" disabled={pending} onClick={() => onPick({ type: "decline_cancel", label: block.declineLabel, query: block.declineLabel, orderId: block.orderId })} className="rounded-full border border-navy px-3 py-1.5 text-xs font-semibold text-navy">{block.declineLabel}</button>
            </div>
          );
        }
        if (block.type === "need_help") {
          return (
            <a key={`help-${block.orderId}`} href={block.href} className="inline-flex rounded-full border border-navy px-3 py-1.5 text-xs font-semibold text-navy" data-chat-need-help="1">
              {block.label}
            </a>
          );
        }
        if (block.type === "return_items") {
          return (
            <div key={`return-items-${index}`} className="space-y-1.5" data-chat-return-items="1">
              {block.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={pending}
                  onClick={() => onPick({ type: "select_return_item", label: item.name, query: item.name, orderId: block.orderId, itemId: item.id })}
                  className="flex w-full items-center gap-2 rounded-xl border border-line bg-white p-2 text-left"
                  data-chat-return-item={item.id}
                >
                  {item.imageUrl ? <img src={item.imageUrl} srcSet={item.imageUrl320 ? `${item.imageUrl} 160w, ${item.imageUrl320} 320w` : undefined} alt="" className="h-10 w-10 rounded-lg object-contain" /> : <span className="grid h-10 w-10 place-items-center rounded-lg bg-paper text-xs text-navy/40">C</span>}
                  <span className="min-w-0 flex-1 text-xs font-semibold text-navy">{item.name} × {item.qty}</span>
                </button>
              ))}
              {block.items.length > 1 ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => onPick({ type: "select_return_item", label: "All items", query: "all items", orderId: block.orderId })}
                  className="rounded-full border border-navy px-3 py-1.5 text-xs font-semibold text-navy"
                  data-chat-return-all="1"
                >
                  All items
                </button>
              ) : null}
            </div>
          );
        }
        if (block.type === "late_options") {
          return (
            <div key={`late-options-${index}`} className="space-y-2 rounded-xl border border-line bg-white p-2" data-chat-late-options="1">
              {block.apology ? <p className="text-sm font-medium text-navy">{block.apology}</p> : null}
              <button type="button" disabled={pending} className="h-10 w-full rounded-xl bg-coral text-xs font-semibold text-white" onClick={() => onPick({ type: "cancel_late_order", label: block.cancelLabel, query: block.cancelLabel, orderId: block.orderId })}>{block.cancelLabel}</button>
              <button type="button" disabled={pending} className="h-10 w-full rounded-xl border border-line text-xs font-semibold text-navy" onClick={() => onPick({ type: "keep_late_order", label: block.keepLabel, query: block.keepLabel, orderId: block.orderId })}>{block.keepLabel}</button>
            </div>
          );
        }
        if (block.type === "cancel_comment") {
          return (
            <div key={`cancel-comment-${index}`} className="flex flex-wrap gap-1.5" data-chat-cancel-comment="1">
              <button
                type="button"
                disabled={pending}
                onClick={() => onPick({ type: "skip_cancel_comment", label: block.skipLabel, query: "skip", orderId: block.orderId })}
                className="rounded-full border border-navy px-3 py-1.5 text-xs font-semibold text-navy"
                data-chat-skip-comment="1"
              >
                {block.skipLabel}
              </button>
            </div>
          );
        }
        if (block.type === "cancel_reason") {
          return (
            <div key={`cancel-reason-${index}`} className="flex flex-wrap gap-1.5" data-chat-cancel-reason="1">
              {block.reasons.map((reason) => (
                <button
                  key={reason.id}
                  type="button"
                  disabled={pending}
                  onClick={() => onPick({ type: "select_cancel_reason", label: reason.label, query: reason.label, reason: reason.id, orderId: block.orderId })}
                  className="rounded-full border border-navy px-3 py-1.5 text-xs font-semibold text-navy"
                >
                  {reason.label}
                </button>
              ))}
            </div>
          );
        }
        if (block.type === "return_reason") {
          return (
            <div key={`return-reason-${index}`} className="flex flex-wrap gap-1.5" data-chat-return-reason="1">
              {block.reasons.map((reason) => (
                <button
                  key={reason.id}
                  type="button"
                  disabled={pending}
                  onClick={() => onPick({ type: "select_return_reason", label: reason.label, query: reason.label, reason: reason.id })}
                  className="rounded-full border border-navy px-3 py-1.5 text-xs font-semibold text-navy"
                  data-chat-return-reason-chip={reason.id}
                >
                  {reason.label}
                </button>
              ))}
            </div>
          );
        }
        if (block.type === "confirm_return") {
          return (
            <div key={`confirm-return-${block.orderId}`} className="flex gap-2" data-chat-confirm-return={block.number}>
              <button type="button" disabled={pending} onClick={() => onPick({ type: "confirm_return", label: block.confirmLabel, query: block.confirmLabel, orderId: block.orderId })} className="rounded-full bg-navy px-3 py-1.5 text-xs font-semibold text-white">{block.confirmLabel}</button>
              <button type="button" disabled={pending} onClick={() => onPick({ type: "decline_return", label: block.declineLabel, query: block.declineLabel, orderId: block.orderId })} className="rounded-full border border-navy px-3 py-1.5 text-xs font-semibold text-navy">{block.declineLabel}</button>
            </div>
          );
        }
        if (block.type === "return_status") {
          return (
            <p key={`return-status-${block.caseId}`} className="text-xs text-steel" data-chat-return-status={block.status}>
              {block.subject} · {block.status}
            </p>
          );
        }
        return null;
      })}
    </div>
  );
}

function cleanHelpReply(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && line !== ".")
    .join("\n")
    .trim();
}

function HelpProductCard({ product }: { product: HelpProduct }) {
  const photo = product.imageUrl || product.image || "";
  const outOfStock = product.inStock === false || product.qty === 0;
  return (
    <Link
      href={`/p/${product.slug}`}
      className={`relative flex w-[132px] shrink-0 flex-col overflow-hidden rounded-[12px] border border-line bg-white ${outOfStock ? "opacity-75" : ""}`}
      data-chat-product="1"
      data-out-of-stock={outOfStock ? "1" : "0"}
    >
      <span className="relative block h-[88px] bg-[#f6f7f5]">
        {photo ? (
          <StorefrontImage src={photo} alt={product.title} width={264} height={176} sizes="132px" className="h-[88px] w-full object-contain p-1" />
        ) : (
          <span className="grid h-full place-items-center text-lg font-extrabold text-navy/30">C</span>
        )}
        {outOfStock ? (
          <span className="absolute right-1 top-1 rounded-full bg-[#6e726f] px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-white">
            Out of Stock
          </span>
        ) : null}
      </span>
      <span className="line-clamp-2 min-h-8 px-1.5 pt-1 text-[11px] font-semibold leading-4 text-navy">{product.title}</span>
      {typeof product.pricePaise === "number" ? <span className="px-1.5 pb-1.5 text-[12px] font-extrabold">{formatInr(product.pricePaise)}</span> : null}
    </Link>
  );
}

function HelpPanel({ city, rain, lang, voiceEnabled, onClose, onPincode }: { city: CityProfile; rain: boolean; lang: CopyLang; voiceEnabled: boolean; onClose: () => void; onPincode: () => void }) {
  const [messages, setMessages] = useState<HelpMessage[]>([
    { from: "bot", text: lang === "hi" ? "नमस्ते! ऑर्डर, प्रोडक्ट या डिलीवरी के बारे में पूछिए — English, हिंदी या Hinglish में।" : lang === "hinglish" ? "Namaste! Order, product ya delivery ke baare mein poochiye — English, Hindi ya Hinglish mein." : "Namaste! Ask about an order, product, or delivery — in English, Hindi, or Hinglish." },
  ]);
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [chatState, setChatState] = useState<HelpState | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, pending]);
  async function reply(question: string, action?: HelpAction) {
    setMessages((rows) => [...rows, { from: "me", text: question }]);
    setPending(true);
    try {
      const history = messages
        .filter((message) => message.text.trim())
        .map((message) => ({ role: message.from === "me" ? "user" : "assistant", text: message.text }));
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json", "x-conmart-lang": lang },
        body: JSON.stringify({
          q: question,
          city: city.slug,
          cityName: city.name,
          rain,
          lang,
          messages: [...history, { role: "user", text: question }],
          state: chatState,
          action: action ? { type: action.type, orderId: action.orderId, query: action.query, itemId: action.itemId, qty: action.qty, reason: action.reason } : undefined,
        }),
      });
      const payload = (await response.json()) as { reply?: string; displayText?: string; products?: HelpProduct[]; actions?: HelpAction[]; blocks?: HelpBlock[]; state?: HelpState | null };
      const answer = cleanHelpReply(payload.displayText || payload.reply || "I'll connect you to our team. Open the order and tap Need help.");
      setChatState(payload.state || null);
      setMessages((rows) => [
        ...rows,
        { from: "bot", text: answer, products: (payload.products || []).slice(0, 10), actions: payload.actions || [], blocks: payload.blocks || [] },
      ]);
    } catch {
      const hit = REPLIES.find((row) => row.test.test(question));
      const answer = hit ? (rain && /deliver|time|eta|kab/i.test(question) ? `Rain can add 15–30 minutes in ${city.name}. Aim for 75–90 minutes.` : hit.answer) : "I'll connect you to our team. Open the order and tap Need help.";
      setMessages((rows) => [...rows, { from: "bot", text: answer }]);
    } finally {
      setPending(false);
    }
  }
  const chips = ["Modular kitchen", "Delivery time", "Check my pincode", "Track my order", "Returns & refunds", "Payment options", "Cancel an order", "Bulk / contractor order"];
  const lastBot = [...messages].reverse().find((message) => message.from === "bot");
  const flowActive = Boolean(
    chatState?.intent ||
      chatState?.pendingCancelOrderId ||
      lastBot?.blocks?.some((block) => block.type === "order_choices" || block.type === "confirm_cancel" || block.type === "order_card" || block.type === "return_items" || block.type === "return_reason" || block.type === "confirm_return" || block.type === "cancel_reason" || block.type === "late_options" || block.type === "cancel_comment") ||
      lastBot?.actions?.some((action) => action.type === "prompt" || action.type === "select_order" || action.type === "confirm_cancel" || action.type === "select_return_item" || action.type === "select_return_reason" || action.type === "confirm_return"),
  );
  return (
    <section className={`no-print fixed right-3 z-50 flex h-[min(640px,78vh)] w-[min(380px,calc(100vw-16px))] flex-col overflow-hidden rounded-[18px] border border-line bg-paper shadow-xl md:bottom-20 ${voiceEnabled ? "bottom-36" : "bottom-24"}`} data-ask-conmart-ai="1">
      <header className="flex items-center gap-2 bg-gradient-to-r from-navy to-navy-2 px-3 py-3 text-white">
        <span className="grid h-9 w-9 place-items-center rounded-full bg-white font-extrabold text-navy">C</span>
        <span><span className="block text-sm font-extrabold">Ask Conmart AI</span><span className="block text-xs text-white/80">Usually replies instantly</span></span>
        <button type="button" onClick={onClose} className="ml-auto text-xl" aria-label="Close">×</button>
      </header>
      <div ref={threadRef} className="flex-1 space-y-2 overflow-auto p-3">
        {messages.map((message, index) => (
          <div key={index} className={message.from === "me" ? "ml-auto max-w-[96%]" : "w-full min-w-0 max-w-full"}>
            <p className={`whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm ${message.from === "me" ? "bg-coral text-white" : "bg-white"}`}>{message.text}</p>
            {message.products?.length ? (
              <div className="mt-2 flex gap-2 overflow-x-auto pb-1" data-chat-products="1">
                {message.products.slice(0, 10).map((product) => (
                  <HelpProductCard key={product.slug} product={product} />
                ))}
              </div>
            ) : null}
            {message.blocks?.length ? <ChatOrderBlocks blocks={message.blocks} pending={pending} onPick={(next) => { if (!pending) void reply(next.query || next.label || "", next); }} /> : null}
            {message.actions?.length && (!message.blocks?.some((block) => block.type !== "text") || message.actions.some((action) => action.type === "prompt" || action.type === "set_return_qty")) ? (
              <div className="mt-2 flex flex-wrap gap-1.5" data-chat-actions="1">
                {message.actions.map((action) => (
                  <ChatActionChip
                    key={`${action.type || "chip"}-${action.label}-${action.query || action.href || action.categorySlug || ""}`}
                    action={action}
                    pending={pending}
                    onPrompt={(text) => { if (!pending) void reply(text, action); }}
                  />
                ))}
              </div>
            ) : null}
          </div>
        ))}
        {chatState?.returnStep === "photo" ? (
          <label className="mx-2 mb-2 block text-xs font-semibold text-navy">
            Photo
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="mt-1 block w-full text-xs"
              onChange={(event) => {
                const file = event.target.files?.[0];
                const orderId = chatState.selectedOrderId;
                if (!file || !orderId) return;
                void (async () => {
                  const buffer = await file.arrayBuffer();
                  const bytes = new Uint8Array(buffer);
                  let binary = "";
                  for (const byte of bytes) binary += String.fromCharCode(byte);
                  const uploaded = await fetch(`/api/v1/orders/${orderId}/returns/photo`, {
                    method: "POST",
                    credentials: "same-origin",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ photoBase64: btoa(binary), contentType: file.type || "image/jpeg" }),
                  });
                  const json = (await uploaded.json()) as { ok?: boolean; data?: { photoUrl?: string } };
                  if (json.ok && json.data?.photoUrl) void reply(json.data.photoUrl);
                })();
              }}
            />
          </label>
        ) : null}
        {flowActive ? null : (
        <div className="flex flex-wrap gap-1">
          {chips.map((chip) => (
            <button key={chip} type="button" onClick={() => { if (chip.includes("pincode")) onPincode(); else reply(chip); }} className="rounded-full border border-navy px-2 py-1 text-xs font-semibold text-navy">{chip}</button>
          ))}
        </div>
        )}
      </div>
      <form className="flex gap-2 border-t border-line p-2" onSubmit={(event) => { event.preventDefault(); if (!text.trim() || pending) return; void reply(text.trim()); setText(""); }}>
        <input value={text} onChange={(event) => setText(event.target.value)} placeholder="Ask about modular kitchen, paint..." className="h-11 flex-1 rounded-full border border-line bg-white px-3" />
        <button disabled={pending} className="grid h-11 w-11 place-items-center rounded-full bg-coral font-bold text-white">↑</button>
      </form>
    </section>
  );
}
