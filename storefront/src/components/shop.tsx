import Link from "next/link";
import Image from "next/image";
import { addToCartForm, checkPincode, setLanguage } from "@/lib/actions/store";
import type { Lang } from "@/lib/i18n";
import { t } from "@/lib/i18n";
import { formatInr } from "@/lib/money";
import type { PinJudge, ProductCard } from "@/lib/read";

export function ShopHeader({
  lang,
  pin,
  count,
  timing,
  logo,
}: {
  lang: Lang;
  pin: PinJudge | null;
  count: number;
  timing: string;
  logo: string;
}) {
  const city = pin?.status === "ok" ? pin.cityName : pin?.status === "soon" ? pin.cityName : "Pincode";
  return (
    <header className="no-print sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5">
        <Link href="/" className="shrink-0">
          <img src={logo} alt="Conmart" className="h-11 w-auto" />
        </Link>
        <form action="/search" className="hidden min-w-0 flex-1 md:block">
          <input
            name="q"
            placeholder={t(lang, "search_placeholder")}
            className="h-11 w-full rounded-xl border border-line bg-paper px-3 text-base outline-none focus:border-navy"
          />
        </form>
        <form action={setLanguage} className="ml-auto flex rounded-full border border-line p-0.5 text-sm font-semibold">
          <LangButton lang="en" current={lang} label={t(lang, "lang_en")} />
          <LangButton lang="hi" current={lang} label={t(lang, "lang_hi")} />
        </form>
        <Link href="/cart" className="relative grid h-11 w-11 place-items-center rounded-full bg-navy text-sm font-semibold text-white">
          {count}
          <span className="sr-only">{t(lang, "nav_cart")}</span>
        </Link>
      </div>
      <form action="/search" className="px-4 pb-2 md:hidden">
        <input name="q" placeholder={t(lang, "search_placeholder")} className="h-11 w-full rounded-xl border border-line bg-paper px-3 text-base" />
      </form>
      <div className="border-t border-line bg-navy text-white">
        <form action={checkPincode} className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-2">
          <label className="sr-only" htmlFor="pin">{t(lang, "pincode_label")}</label>
          <input
            id="pin"
            name="pincode"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={6}
            defaultValue={pin && pin.status !== "invalid" ? pin.code : ""}
            placeholder={t(lang, "pincode_placeholder")}
            className="h-11 w-32 rounded-lg bg-white px-3 text-base text-ink"
          />
          <button className="h-11 rounded-lg bg-amber px-3 text-sm font-semibold text-navy">{t(lang, "pincode_check")}</button>
          <p className="min-w-0 flex-1 text-xs leading-snug text-white/90">
            {pinMessage(lang, pin, timing, city)}
          </p>
        </form>
      </div>
    </header>
  );
}

function LangButton({ lang, current, label }: { lang: Lang; current: Lang; label: string }) {
  return (
    <button name="lang" value={lang} className={`h-9 rounded-full px-3 ${current === lang ? "bg-navy text-white" : "text-navy"}`}>
      {label}
    </button>
  );
}

function pinMessage(lang: Lang, pin: PinJudge | null, timing: string, city: string) {
  if (!pin) return t(lang, "pincode_need");
  if (pin.status === "invalid") return t(lang, "pincode_bad");
  if (pin.status === "unknown") return t(lang, "pincode_no", { pin: pin.code });
  if (pin.status === "soon") return t(lang, "pincode_soon", { city: pin.cityName });
  return t(lang, "pincode_ok", { pin: pin.code, city: pin.cityName, timing });
}

export function ProductGrid({ products, lang }: { products: ProductCard[]; lang: Lang }) {
  if (!products.length) return <p className="text-steel">{t(lang, "no_results")}</p>;
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {products.map((product) => (
        <article key={product.id} className="flex flex-col overflow-hidden rounded-2xl border border-line bg-white">
          <Link href={`/p/${product.slug}`} className="block bg-paper">
            {product.image ? (
              <Image src={product.image} alt={product.name} width={480} height={480} sizes="(max-width: 768px) 50vw, 25vw" className="aspect-square w-full object-cover" />
            ) : (
              <div className="grid aspect-square place-items-center text-3xl text-navy/30 display">C</div>
            )}
          </Link>
          <div className="flex flex-1 flex-col gap-2 p-3">
            <Link href={`/p/${product.slug}`} className="line-clamp-2 min-h-10 text-sm font-semibold leading-5">
              {product.name}
            </Link>
            <p className="text-base font-semibold">{formatInr(product.pricePaise)}</p>
            {product.comparePaise && product.comparePaise > product.pricePaise ? (
              <p className="-mt-1 text-xs text-steel line-through">{formatInr(product.comparePaise)}</p>
            ) : null}
            <p className={`text-xs ${product.qty > 0 ? "text-ok" : "text-bad"}`}>{product.qty > 0 ? t(lang, "in_stock") : t(lang, "out_of_stock")}</p>
            {product.qty > 0 ? (
              product.shadeRequired ? (
                <Link href={`/p/${product.slug}`} className="mt-auto grid h-11 w-full place-items-center rounded-xl bg-navy text-sm font-semibold text-white">View</Link>
              ) : (
              <form action={addToCartForm} className="mt-auto">
                <input type="hidden" name="variantId" value={product.variantId} />
                <button className="h-11 w-full rounded-xl bg-navy text-sm font-semibold text-white">{t(lang, "add_to_cart")}</button>
              </form>
              )
            ) : null}
          </div>
        </article>
      ))}
    </div>
  );
}

export function BottomNav({ lang, count }: { lang: Lang; count: number }) {
  const items = [
    ["/", t(lang, "nav_home")],
    ["/search", t(lang, "nav_search")],
    ["/cart", `${t(lang, "nav_cart")}${count ? ` (${count})` : ""}`],
    ["/account/orders", t(lang, "nav_orders")],
  ] as const;
  return (
    <nav className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
      <ul className="grid grid-cols-4">
        {items.map(([href, label]) => (
          <li key={href}>
            <Link href={href} className="flex h-14 items-center justify-center px-1 text-center text-xs font-semibold text-navy">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function MoneyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 text-sm">
      <span className="text-steel">{label}</span>
      <span className="font-semibold">{value}</span>
    </div>
  );
}
