"use client";

import Link from "next/link";
import Image from "next/image";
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
import { LanguageSwitch, useLang } from "@/components/language";
import { checkPincode } from "@/lib/actions/store";
import type { CityProfile } from "@/lib/city-ui";
import { formatInr } from "@/lib/money";

export type PinSummary = { code: string; status: "invalid" | "unknown" | "soon" | "ok"; cityName: string; timing: string } | null;
type WeatherKind = "rain" | "hot" | "cold" | "clear" | "loading";

const WeatherContext = createContext<WeatherKind>("loading");
export function useWeather() {
  return useContext(WeatherContext);
}

const VOICE_ORDER_ENABLED = process.env.NEXT_PUBLIC_ENABLE_VOICE_ORDER === "1";

function PincodeCard({ city, pin }: { city: CityProfile; pin: PinSummary }) {
  const { t } = useLang();
  const [open, setOpen] = useState(Boolean(pin && pin.status !== "ok"));
  const message =
    !pin ? "" :
    pin.status === "invalid" ? t("pincode_invalid") :
    pin.status === "unknown" ? t("pincode_outside", { pin: pin.code, city: city.name }) :
    pin.status === "soon" ? t("pincode_listed", { city: pin.cityName }) :
    t("pincode_delivering", { pin: pin.code, city: pin.cityName, timing: pin.timing });
  return (
    <section className="cm-pin">
      <button type="button" onClick={() => setOpen((value) => !value)} className="flex w-full items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5 text-left">
        <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-sm text-white ${pin?.status === "ok" ? "bg-navy" : "bg-coral-dk"}`}>⌖</span>
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
          {pin?.status === "ok" ? t("pincode_delivering_to", { pin: pin.code, badge: rainBadge(t, false, city.badge) }) : t("pincode_card_check")}
        </span>
        <span className="shrink-0 text-[12px] font-medium text-navy">{open ? t("pincode_hide") : pin?.status === "ok" ? t("pincode_change") : t("pincode_check")}</span>
      </button>
      {open ? (
        <form action={checkPincode} className="mt-2 flex flex-wrap items-center gap-2 rounded-[12px] border border-line bg-white px-3 py-2">
          <input name="pincode" inputMode="numeric" maxLength={6} defaultValue={pin?.code || ""} placeholder={t("pincode_enter")} className="h-10 min-w-[160px] flex-1 rounded-[10px] border border-line bg-white px-3 text-base" />
          <button className="h-10 rounded-[10px] bg-coral-dk px-4 text-sm font-medium text-white">{t("pincode_check")}</button>
          {pin && pin.status !== "ok" ? <p className="w-full text-sm text-coral-dk">{message}</p> : pin?.status === "ok" ? <p className="w-full text-[12.5px] text-navy">{message}</p> : <p className="w-full text-[12.5px] text-steel">{t("pincode_radius", { city: city.name, km: city.radiusKm })}</p>}
        </form>
      ) : null}
    </section>
  );
}

export function DeliveryPill({ city }: { city: CityProfile }) {
  const weather = useWeather();
  const { t } = useLang();
  const rain = weather === "rain";
  return <span className="rounded-full bg-[#E7F2F1] px-2 py-1 text-xs font-medium text-navy">{rainBadge(t, rain, city.badge)}</span>;
}

function rainBadge(t: (key: "delivery_badge" | "delivery_badge_rain") => string, rain: boolean, badge: string) {
  if (rain) return t("delivery_badge_rain");
  if (badge === "60-min delivery") return t("delivery_badge");
  return badge;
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
  const { t } = useLang();
  const className = compact
    ? "grid h-11 w-11 shrink-0 place-items-center rounded-full text-navy md:hidden"
    : "hidden h-11 w-11 shrink-0 place-items-center rounded-full text-navy md:grid";
  if (loggedIn) {
    return <Link href="/account/orders" aria-label={t("nav_account")} className={className}><AccountGlyph /></Link>;
  }
  return <button type="button" aria-label={t("nav_account")} className={className} onClick={() => openLogin("/account/orders")}><AccountGlyph /></button>;
}

function AccountTab() {
  const { loggedIn, openLogin } = useLogin();
  const { t } = useLang();
  const className = "flex min-h-11 w-full flex-col items-center justify-center px-1 text-[11px] font-medium";
  if (loggedIn) return <Link href="/account/orders" className={className}>{t("nav_account")}</Link>;
  return <button type="button" className={className} onClick={() => openLogin("/account/orders")}>{t("nav_account")}</button>;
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
          <MobileSearchProvider>
            <ShopChromeInner city={city} pin={pin} categories={categories} footer={footer} weather={weather}>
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
}: {
  city: CityProfile;
  pin: PinSummary;
  categories: { slug: string; name: string }[];
  children: ReactNode;
  footer: ReactNode;
  weather: WeatherKind;
}) {
  const { count } = useCartClear();
  const { t, lang } = useLang();
  const pathname = usePathname();
  const searchUi = useMobileSearch();
  const [notice, setNotice] = useState(true);
  const [menu, setMenu] = useState(false);
  const [help, setHelp] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const rain = weather === "rain";
  const deliveryTime = lang === "hi" ? city.deliveryMinutes.replace("minutes", "मिनट") : lang === "hinglish" ? city.deliveryMinutes.replace("minutes", "min") : city.deliveryMinutes;
  const delivery = rain ? t("delivery_rain") : t("delivery_in", { time: deliveryTime });
  const deliveryShort = rain ? t("delivery_short_rain") : t("delivery_short");
  const productPage = pathname.startsWith("/p/") || pathname.startsWith("/product/");
  const searchPage = pathname === "/search";
  const mobileMode = searchUi?.mode === "category" ? "category" : searchUi?.mode === "global" || (searchUi?.mobile && searchPage) ? "global" : "idle";
  return (
      <div className="cm-shop safe-bottom md:pb-8" data-mobile-search={mobileMode}>
        {notice ? (
          <div className={`cm-notice no-print relative flex h-9 items-center justify-center px-8 text-[13px] font-semibold text-white ${weather === "hot" ? "bg-coral" : weather === "cold" ? "bg-paper text-navy" : "bg-navy"}`}>
            <p className="truncate">
              {weather === "rain" ? t("notice_rain") : weather === "hot" ? t("notice_hot") : weather === "cold" ? t("notice_cold") : t("notice_clear", { city: city.name, km: city.radiusKm })}
            </p>
            <button type="button" aria-label={t("notice_dismiss")} onClick={() => setNotice(false)} className="absolute right-3 top-1/2 -translate-y-1/2">×</button>
          </div>
        ) : null}
        <SearchIndexPreload citySlug={city.slug} />
        <header className={`cm-header no-print sticky top-0 overflow-visible border-b border-line bg-paper ${searchOpen || mobileMode !== "idle" ? "z-50" : "z-30"}`}>
          <div className="cm-header-row cm-page flex items-center gap-1 py-2 md:gap-3 md:py-2.5">
            <button type="button" aria-label={t("nav_menu")} onClick={() => setMenu((value) => !value)} className="grid h-10 w-9 shrink-0 place-items-center rounded-lg md:w-10">☰</button>
            <Link href="/" className="shrink-0">
              <Image src="/images/logo-desktop.webp" alt="Conmart" width={138} height={44} priority className="hidden h-11 w-auto md:block" />
              <span className="block h-10 w-[76px] overflow-hidden md:hidden">
                <Image src="/images/logo-mobile.webp" alt="Conmart" width={176} height={56} priority className="h-10 w-auto max-w-none object-left" />
              </span>
            </Link>
            <div className="hidden min-w-0 border-l border-line pl-3 md:block">
              <p className="text-[15px] font-semibold leading-tight">{delivery}</p>
              {pin?.status === "ok" ? <p className="text-[12.5px] text-steel">📍 {pin.code}</p> : null}
            </div>
            <div className="min-w-0 flex-1 md:hidden">
              <p className="whitespace-nowrap text-[13px] font-semibold leading-tight max-[349px]:hidden" data-delivery-short="1">{deliveryShort}</p>
              {pin?.status === "ok" ? <p className="truncate text-xs text-steel">📍 {pin.code}</p> : null}
            </div>
            <HeaderAccount compact />
            <div className="flex shrink-0 items-center gap-0.5 md:hidden">
              <ClearCartButton />
              <Link href="/cart" className="relative grid h-11 w-11 shrink-0 place-items-center rounded-[10px] bg-coral-dk text-xs font-medium text-white">
                {t("nav_cart")}
                {count > 0 ? <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-navy px-1 text-[11px]">{count}</span> : null}
              </Link>
            </div>
            <div className="hidden min-w-0 flex-1 md:block"><LiveSearch citySlug={city.slug} onOpenChange={setSearchOpen} /></div>
            <div className="hidden md:block"><ListOrderTrigger onClick={() => setListOpen(true)} /></div>
            {VOICE_ORDER_ENABLED ? <div className="hidden md:block"><VoiceOrderTrigger onClick={() => setVoiceOpen(true)} /></div> : null}
            <Link href="/search" className="hidden text-sm font-medium md:inline">{t("nav_filter")}</Link>
            <div className="hidden md:block"><LanguageSwitch compact /></div>
            <HeaderAccount />
            <div className="hidden shrink-0 items-center gap-0.5 md:flex">
              <ClearCartButton />
              <Link href="/cart" className="relative hidden h-10 items-center gap-1 rounded-[10px] bg-coral-dk px-4 text-sm font-medium text-white shadow-[0_4px_12px_rgba(228,91,60,.28)] md:inline-flex">
                {t("nav_cart")}
                {count > 0 ? <span className="grid h-5 min-w-5 place-items-center rounded-full bg-navy px-1 text-[11px]">{count}</span> : null}
              </Link>
            </div>
          </div>
          <div className="cm-header-search cm-page pb-2 md:hidden"><LiveSearch compact citySlug={city.slug} onOpenChange={setSearchOpen} /></div>
          {menu ? (
            <nav className="cm-page max-h-64 overflow-auto border-t border-line bg-white py-3" data-shop-menu="1">
              <div className="mb-3"><LanguageSwitch /></div>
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
        <nav aria-label={t("nav_primary")} className="cm-tabbar no-print fixed inset-x-0 z-40 px-3 md:hidden" style={{ bottom: "calc(8px + env(safe-area-inset-bottom, 0px))" }} data-shop-tabbar>
          <ul className="relative mx-auto flex h-14 max-w-[390px] items-stretch overflow-visible rounded-full shadow-[0_2px_21px_rgba(0,0,0,.1)]">
            <span aria-hidden className="pointer-events-none absolute inset-0 rounded-full border border-white/60 bg-white/80 backdrop-blur" />
            <li className="relative z-10 flex min-w-0 flex-1">
              <Link href="/" className="flex min-h-11 w-full flex-col items-center justify-center px-0.5 text-[11px] font-medium">{t("nav_home")}</Link>
            </li>
            <li className="relative z-10 flex min-w-0 flex-1">
              <Link href="/categories" className="flex min-h-11 w-full flex-col items-center justify-center px-0.5 text-[11px] font-medium">{t("nav_categories")}</Link>
            </li>
            <li className="relative z-20 flex w-[76px] shrink-0 flex-col items-center justify-end pb-1">
              <span className="absolute -top-6">
                <ListOrderTrigger fab onClick={() => setListOpen(true)} />
              </span>
              <span className="text-[9px] font-medium leading-none text-navy">{t("nav_parcha")}</span>
            </li>
            <li className="relative z-10 flex min-w-0 flex-1">
              <Link href="/cart" className="flex min-h-11 w-full flex-col items-center justify-center px-0.5 text-[11px] font-medium">
                {t("nav_cart")}
                {count > 0 ? <span className="mt-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-navy px-1 text-[10px] text-white">{count}</span> : null}
              </Link>
            </li>
            <li className="relative z-10 flex min-w-0 flex-1"><AccountTab /></li>
          </ul>
        </nav>
        <button type="button" aria-label={help ? t("nav_close_help") : t("nav_help")} onClick={() => setHelp((value) => !value)} className="cm-help-fab no-print fixed right-3 z-40 grid h-12 w-12 place-items-center rounded-full bg-gradient-to-br from-coral to-coral-dk text-lg font-medium text-white shadow-[0_4px_12px_rgba(228,91,60,.28)] md:hidden" style={{ bottom: productPage ? "calc(10.25rem + env(safe-area-inset-bottom, 0px))" : "calc(76px + env(safe-area-inset-bottom, 0px))" }}>
          {help ? "×" : "?"}
        </button>
        <button type="button" aria-label={help ? t("nav_close_help") : t("nav_help")} onClick={() => setHelp((value) => !value)} className={`no-print fixed right-4 z-30 hidden h-[52px] items-center gap-2 rounded-full bg-gradient-to-br from-coral to-coral-dk px-4 text-[15px] font-medium text-white md:flex ${productPage ? "bottom-24" : "bottom-5"}`}>
          {help ? "×" : t("nav_help")}
        </button>
        {help ? <HelpPanel city={city} rain={rain} voiceEnabled onClose={() => setHelp(false)} onPincode={() => { setHelp(false); window.scrollTo({ top: 0, behavior: "smooth" }); }} /> : null}
        {VOICE_ORDER_ENABLED ? <VoiceOrderSheet citySlug={city.slug} open={voiceOpen} onClose={() => setVoiceOpen(false)} /> : null}
        <ListOrderSheet citySlug={city.slug} open={listOpen} onClose={() => setListOpen(false)} />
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
type HelpAction = { type?: string; label?: string; href?: string; query?: string; categorySlug?: string | null; total?: number };

function chatActionHref(action: HelpAction): string {
  if (action.href) return action.href;
  if (action.categorySlug) return `/c/${action.categorySlug}`;
  if (action.query) return `/search?q=${encodeURIComponent(action.query)}`;
  return "/search";
}

function chatActionIsPrompt(action: HelpAction): boolean {
  return action.type === "prompt" || (action.type !== "category" && action.type !== "view_all" && !action.href && !action.categorySlug);
}

function ChatActionChip({ action, pending, onPrompt }: { action: HelpAction; pending: boolean; onPrompt: (text: string) => void }) {
  const { t } = useLang();
  const className = "inline-flex max-w-full min-h-10 items-center rounded-full border border-navy bg-white px-3 py-1.5 text-left text-[12px] font-semibold leading-4 text-navy active:bg-navy active:text-white";
  const label = action.label || action.query || t("view_all").replace(" →", "");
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
type HelpMessage = { from: "bot" | "me"; text: string; products?: HelpProduct[]; actions?: HelpAction[] };

function cleanHelpReply(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && line !== ".")
    .join("\n")
    .trim();
}

function HelpProductCard({ product }: { product: HelpProduct }) {
  const { t } = useLang();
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
          <span className="grid h-full place-items-center text-lg font-semibold text-navy/30">C</span>
        )}
        {outOfStock ? (
          <span className="absolute right-1 top-1 rounded-full bg-[#6e726f] px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-white">
            {t("out_of_stock_badge")}
          </span>
        ) : null}
      </span>
      <span className="line-clamp-2 min-h-8 px-1.5 pt-1 text-[11px] font-normal leading-4 text-navy">{product.title}</span>
      {typeof product.pricePaise === "number" ? <span className="px-1.5 pb-1.5 text-[12px] font-semibold">{formatInr(product.pricePaise)}</span> : null}
    </Link>
  );
}

function HelpPanel({ city, rain, voiceEnabled, onClose, onPincode }: { city: CityProfile; rain: boolean; voiceEnabled: boolean; onClose: () => void; onPincode: () => void }) {
  const { t } = useLang();
  const [messages, setMessages] = useState<HelpMessage[]>([
    { from: "bot", text: t("help_intro", { city: city.name }) },
  ]);
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const threadRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, pending]);
  async function reply(question: string) {
    setMessages((rows) => [...rows, { from: "me", text: question }]);
    setPending(true);
    try {
      const history = messages
        .filter((message) => message.text.trim())
        .map((message) => ({ role: message.from === "me" ? "user" : "assistant", text: message.text }));
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          q: question,
          city: city.slug,
          cityName: city.name,
          rain,
          messages: [...history, { role: "user", text: question }],
        }),
      });
      const payload = (await response.json()) as { reply?: string; products?: HelpProduct[]; actions?: HelpAction[] };
      const answer = cleanHelpReply(payload.reply || t("help_fallback"));
      setMessages((rows) => [
        ...rows,
        { from: "bot", text: answer, products: (payload.products || []).slice(0, 10), actions: payload.actions || [] },
      ]);
    } catch {
      const hit = REPLIES.find((row) => row.test.test(question));
      const answer = hit ? (rain && /deliver|time|eta|kab/i.test(question) ? t("help_rain_eta", { city: city.name }) : hit.answer) : t("help_fallback");
      setMessages((rows) => [...rows, { from: "bot", text: answer }]);
    } finally {
      setPending(false);
    }
  }
  const chips = [t("help_chip_kitchen"), t("help_chip_delivery"), t("help_chip_pin"), t("help_chip_track"), t("help_chip_returns"), t("help_chip_pay"), t("help_chip_cancel"), t("help_chip_bulk")];
  return (
    <section className={`no-print fixed right-3 z-50 flex h-[min(640px,78vh)] w-[min(380px,calc(100vw-16px))] flex-col overflow-hidden rounded-[18px] border border-line bg-paper shadow-xl md:bottom-20 ${voiceEnabled ? "bottom-36" : "bottom-24"}`} data-ask-conmart-ai="1">
      <header className="flex items-center gap-2 bg-gradient-to-r from-navy to-navy-2 px-3 py-3 text-white">
        <span className="grid h-9 w-9 place-items-center rounded-full bg-white font-semibold text-navy">C</span>
        <span><span className="block text-sm font-semibold">{t("help_title")}</span><span className="block text-xs text-white/80">{t("help_sub")}</span></span>
        <button type="button" onClick={onClose} className="ml-auto text-xl" aria-label={t("nav_close")}>×</button>
      </header>
      <div ref={threadRef} className="flex-1 space-y-2 overflow-auto p-3">
        {messages.map((message, index) => (
          <div key={index} className={message.from === "me" ? "ml-auto max-w-[96%]" : "w-full min-w-0 max-w-full"}>
            <p className={`whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm ${message.from === "me" ? "bg-coral-dk text-white" : "bg-white"}`}>{message.text}</p>
            {message.products?.length ? (
              <div className="mt-2 flex gap-2 overflow-x-auto pb-1" data-chat-products="1">
                {message.products.slice(0, 10).map((product) => (
                  <HelpProductCard key={product.slug} product={product} />
                ))}
              </div>
            ) : null}
            {message.actions?.length ? (
              <div className="mt-2 flex flex-wrap gap-1.5" data-chat-actions="1">
                {message.actions.map((action) => (
                  <ChatActionChip
                    key={`${action.type || "chip"}-${action.label}-${action.query || action.href || action.categorySlug || ""}`}
                    action={action}
                    pending={pending}
                    onPrompt={(text) => { if (!pending) void reply(text); }}
                  />
                ))}
              </div>
            ) : null}
          </div>
        ))}
        <div className="flex flex-wrap gap-1">
          {chips.map((chip) => (
            <button key={chip} type="button" onClick={() => { if (/pincode|पिनकोड/i.test(chip)) onPincode(); else reply(chip); }} className="rounded-full border border-navy px-2 py-1 text-xs font-medium text-navy">{chip}</button>
          ))}
        </div>
      </div>
      <form className="flex gap-2 border-t border-line p-2" onSubmit={(event) => { event.preventDefault(); if (!text.trim() || pending) return; void reply(text.trim()); setText(""); }}>
        <input value={text} onChange={(event) => setText(event.target.value)} placeholder={t("help_placeholder")} className="h-11 flex-1 rounded-full border border-line bg-white px-3" />
        <button disabled={pending} className="grid h-11 w-11 place-items-center rounded-full bg-coral-dk font-medium text-white">↑</button>
      </form>
    </section>
  );
}
