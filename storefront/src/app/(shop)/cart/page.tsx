import Link from "next/link";
import { ORDERS_CLOSED_MESSAGE, ordersAccepted } from "@/lib/accept-orders";
import { updateCartItem } from "@/lib/actions/store";
import { MoneyRow } from "@/components/shop";
import { prepareCheckout } from "@/lib/checkout";
import { t } from "@/lib/i18n";
import { formatInr } from "@/lib/money";
import { shopContext } from "@/lib/shop-context";

export default async function CartPage({ searchParams }: { searchParams: Promise<{ coupon?: string }> }) {
  const { coupon = "" } = await searchParams;
  const shop = await shopContext();
  const preview = shop.cartId ? prepareCheckout({ cartId: shop.cartId, pinRaw: shop.pin?.code || "", couponCode: coupon }) : { ok: false as const, error: "" };
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl">{t(shop.lang, "cart_title")}</h1>
      {!shop.lines.length ? <p>{t(shop.lang, "cart_empty")}</p> : null}
      <div className="space-y-3">
        {shop.lines.map((line) => (
          <div key={line.itemId} className="flex gap-3 rounded-2xl border border-line bg-white p-3">
            {line.image ? <img src={line.image.includes("cdn-upload.hyperzod.app") ? `/api/media?src=${encodeURIComponent(line.image)}&w=160` : line.image} alt="" className="h-20 w-20 rounded-xl object-cover" /> : null}
            <div className="min-w-0 flex-1">
              <Link href={`/p/${line.slug}`} className="font-semibold">{line.name}</Link>
              <p className="text-sm">{formatInr(line.unitPaise)}</p>
              <form action={updateCartItem} className="mt-2 flex items-center gap-2">
                <input type="hidden" name="itemId" value={line.itemId} />
                <label className="text-xs text-steel">{t(shop.lang, "qty")}</label>
                <input name="qty" type="number" min={0} max={999} defaultValue={line.qty} className="h-11 w-20 rounded-lg border border-line px-2 text-base" />
                <button className="h-11 rounded-lg border border-line px-3 text-sm">{t(shop.lang, "apply")}</button>
              </form>
            </div>
          </div>
        ))}
      </div>
      {preview.ok ? (
        <aside className="space-y-2 rounded-2xl border border-line bg-white p-4">
          <MoneyRow label={t(shop.lang, "subtotal")} value={formatInr(preview.quote.subtotalPaise)} />
          <MoneyRow label={t(shop.lang, "discount")} value={formatInr(preview.quote.discountPaise)} />
          <MoneyRow label={t(shop.lang, "delivery")} value={formatInr(preview.quote.deliveryPaise)} />
          <MoneyRow label={t(shop.lang, "total")} value={formatInr(preview.quote.totalPaise)} />
          <p className="text-xs text-steel">{t(shop.lang, "tax_note")}</p>
        </aside>
      ) : shop.lines.length ? <p className="text-sm text-bad">{preview.error}</p> : null}
      {shop.lines.length && !ordersAccepted() ? <p className="rounded-xl border border-[#f1d3ca] bg-[#fdf0ec] p-3 text-sm">{ORDERS_CLOSED_MESSAGE}</p> : null}
      {shop.lines.length ? <Link href={`/checkout${coupon ? `?coupon=${encodeURIComponent(coupon)}` : ""}`} className="flex h-12 items-center justify-center rounded-xl bg-amber font-semibold text-navy">{t(shop.lang, "checkout")}</Link> : null}
    </div>
  );
}
