import { CheckoutForm } from "@/components/checkout-form";
import { ORDERS_CLOSED_MESSAGE, ordersAccepted } from "@/lib/accept-orders";
import { CustomerLogin } from "@/components/customer-login";
import { MoneyRow } from "@/components/shop";
import { razorpayEnabled } from "@/lib/auth";
import { prepareCheckout } from "@/lib/checkout";
import { t } from "@/lib/i18n";
import { formatInr } from "@/lib/money";
import { shopContext } from "@/lib/shop-context";

export default async function CheckoutPage({ searchParams }: { searchParams: Promise<{ coupon?: string }> }) {
  const { coupon = "" } = await searchParams;
  const shop = await shopContext();
  const preview = prepareCheckout({ cartId: shop.cartId, pinRaw: shop.pin?.status === "ok" ? shop.pin.code : "", couponCode: coupon });
  const khata = Boolean(shop.customer && shop.customer.khataLimitPaise > 0 && preview.ok && shop.customer.khataBalancePaise + preview.quote.totalPaise <= shop.customer.khataLimitPaise);
  const next = `/checkout${coupon ? `?coupon=${encodeURIComponent(coupon)}` : ""}`;
  if (!shop.customer) {
    return (
      <div className="mx-auto max-w-md space-y-3">
        <h1 className="display text-4xl">{t(shop.lang, "checkout_title")}</h1>
        <p className="text-sm text-steel">Order place karne ke liye mobile number se login karein.</p>
        <CustomerLogin next={next} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6 md:grid md:grid-cols-[1.2fr_0.8fr]">
      <div className="order-2 md:order-1">
        <h1 className="display mb-3 text-4xl">{t(shop.lang, "checkout_title")}</h1>
        <CheckoutForm
          labels={{
            name: t(shop.lang, "name"),
            phone: t(shop.lang, "phone"),
            email: t(shop.lang, "email"),
            address: t(shop.lang, "address"),
            area: t(shop.lang, "area"),
            landmark: t(shop.lang, "landmark"),
            gstin: t(shop.lang, "gstin"),
            notes: t(shop.lang, "notes"),
            coupon: t(shop.lang, "coupon"),
            payment: t(shop.lang, "payment"),
            cod: t(shop.lang, "cod"),
            razorpay: t(shop.lang, "razorpay"),
            khata: t(shop.lang, "khata"),
            place: t(shop.lang, "place_order"),
            guest: t(shop.lang, "guest_ok"),
          }}
          defaults={{
            name: shop.customer?.name || "",
            phone: shop.customer?.phone?.replace(/^91/, "") || "",
            email: shop.customer?.email || "",
            gstin: shop.customer?.gstin || "",
          }}
          razorpay={razorpayEnabled()}
          khata={khata}
          coupon={coupon}
          pincode={shop.pin?.status === "ok" ? shop.pin.code : ""}
          ordersOpen={ordersAccepted()}
          closedMessage={ORDERS_CLOSED_MESSAGE}
        />
      </div>
      <aside className="order-1 h-fit space-y-2 rounded-2xl border border-line bg-white p-4 md:order-2">
        {shop.lines.map((line) => (
          <p key={line.itemId} className="flex justify-between gap-3 text-sm"><span>{line.qty} × {line.name}</span><span>{formatInr(line.unitPaise * line.qty)}</span></p>
        ))}
        {preview.ok ? (
          <>
            <MoneyRow label={t(shop.lang, "delivery")} value={formatInr(preview.quote.deliveryPaise)} />
            <MoneyRow label={t(shop.lang, "discount")} value={formatInr(preview.quote.discountPaise)} />
            <MoneyRow label={t(shop.lang, "total")} value={formatInr(preview.quote.totalPaise)} />
            <p className="text-xs text-steel">{t(shop.lang, "tax_note")} GST {formatInr(preview.quote.taxPaise)} included.</p>
          </>
        ) : <p className="text-sm text-bad">{preview.error || "Add a serviceable pincode and at least one item."}</p>}
      </aside>
    </div>
  );
}
