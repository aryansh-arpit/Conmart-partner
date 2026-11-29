import Link from "next/link";
import { BottomNav, ShopHeader } from "@/components/shop";
import { shopContext } from "@/lib/shop-context";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function ShopLayout({ children }: { children: React.ReactNode }) {
  const shop = await shopContext();
  return (
    <div className="safe-bottom md:pb-0">
      <ShopHeader lang={shop.lang} pin={shop.pin} count={shop.count} timing={shop.pin?.status === "ok" ? shop.pin.timing : shop.settings.delivery_timing} logo={shop.settings.logo_url} />
      <main className="mx-auto w-full max-w-6xl px-4 py-5">{children}</main>
      <footer className="mx-auto max-w-6xl space-y-2 px-4 py-8 text-sm text-steel">
        <p className="display text-lg text-navy">CONMART</p>
        <p>{t(shop.lang, "footer_line")}</p>
        <p>{shop.settings.address}</p>
        <p><a href={`tel:${shop.settings.phone}`}>{shop.settings.phone}</a></p>
        <p className="flex flex-wrap gap-3">
          <Link href="/policies/privacy">Privacy</Link>
          <Link href="/policies/terms">Terms</Link>
          <Link href="/policies/refunds">Refunds</Link>
          <Link href="/policies/shipping">Delivery</Link>
          <Link href="/admin/login">Staff desk</Link>
        </p>
      </footer>
      <BottomNav lang={shop.lang} count={shop.count} />
    </div>
  );
}
