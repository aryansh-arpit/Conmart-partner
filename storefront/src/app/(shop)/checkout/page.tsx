import { CheckoutForm } from "@/components/checkout-form";
import { CheckoutSignals } from "@/components/commerce-events";
import { ORDERS_CLOSED_MESSAGE, ordersAccepted } from "@/lib/accept-orders";
import { CustomerLogin } from "@/components/customer-login";
import { MoneyRow } from "@/components/shop";
import { razorpayEnabled, readCheckoutLang } from "@/lib/auth";
import { prepareCheckout } from "@/lib/checkout";
import { getSqlite } from "@/lib/db";
import { paymentFlags } from "@/lib/phase23-read";
import { localizeCheckoutPreview, t } from "@/lib/i18n";
import { formatInr } from "@/lib/money";
import { shopContext } from "@/lib/shop-context";

export default async function CheckoutPage({ searchParams }: { searchParams: Promise<{ coupon?: string; slot?: string }> }) {
  const { coupon = "", slot = "" } = await searchParams;
  const shop = await shopContext();
  const checkoutLang = await readCheckoutLang();
  const slotId = Number(slot) || null;
  const preview = prepareCheckout({ cartId: shop.cartId, pinRaw: shop.pin?.status === "ok" ? shop.pin.code : "", couponCode: coupon, customerId: shop.customer?.id, slotId });
  const cityId = shop.pin?.status === "ok" ? shop.pin.cityId : 0;
  const flags = cityId ? paymentFlags(cityId) : { cod: true, online: true };
  const slots = cityId
    ? (getSqlite().prepare("SELECT id, name, start_time as start, end_time as end, fee_paise as fee FROM delivery_slots WHERE city_id = ? AND enabled = 1 ORDER BY sort_order, id").all(cityId) as { id: number; name: string; start: string; end: string; fee: number }[])
    : [];
  const khata = Boolean(shop.customer && shop.customer.khataLimitPaise > 0 && preview.ok && shop.customer.khataBalancePaise + preview.quote.totalPaise <= shop.customer.khataLimitPaise);
  const next = `/checkout${coupon ? `?coupon=${encodeURIComponent(coupon)}` : ""}`;
  const valuePaise = preview.ok ? preview.quote.totalPaise : shop.lines.reduce((sum, line) => sum + line.unitPaise * line.qty, 0);
  const checkoutItems = shop.lines.map((line) => ({ id: String(line.productId), name: line.name, quantity: line.qty, pricePaise: line.unitPaise }));
  if (!shop.customer) {
    return (
      <div className="mx-auto max-w-md space-y-3">
        <CheckoutSignals valuePaise={valuePaise} items={checkoutItems} />
        <h1 className="display text-4xl">{t(shop.lang, "checkout_title")}</h1>
        <p className="text-sm text-steel">Order place karne ke liye mobile number se login karein.</p>
        <CustomerLogin next={next} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6 md:grid md:grid-cols-[1.2fr_0.8fr]">
      <CheckoutSignals valuePaise={valuePaise} items={checkoutItems} />
      <div className="order-2 md:order-1">
        <h1 className="display mb-3 text-4xl">{t(shop.lang, "checkout_title")}</h1>
        {slots.length ? (
          <form className="mb-3 flex flex-wrap items-end gap-2" method="get">
            {coupon ? <input type="hidden" name="coupon" value={coupon} /> : null}
            <label className="text-sm font-semibold">Delivery slot
              <select name="slot" defaultValue={slot} className="mt-1 h-11 rounded-lg border border-line px-2 font-normal">
                <option value="">Standard</option>
                {slots.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.start}–{item.end}{item.fee ? ` · +${formatInr(item.fee)}` : ""}</option>)}
              </select>
            </label>
            <button className="h-11 rounded-lg border border-line px-3 text-sm font-semibold">Update fee</button>
          </form>
        ) : null}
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
            pincode: checkoutLang === "hi" ? "पिनकोड" : "Pincode",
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
          razorpay={razorpayEnabled() && flags.online}
          khata={khata}
          cod={flags.cod}
          coupon={coupon}
          slotId={slot}
          pincode={shop.pin?.code || ""}
          ordersOpen={ordersAccepted()}
          closedMessage={ORDERS_CLOSED_MESSAGE}
          lang={checkoutLang}
        />
      </div>
      <aside className="order-1 h-fit space-y-2 rounded-2xl border border-line bg-white p-4 md:order-2">
        {shop.lines.map((line) => (
          <div key={line.itemId} className="text-sm">
            <p className="flex justify-between gap-3"><span>{line.qty} × {line.name}</span><span>{formatInr(line.unitPaise * line.qty)}</span></p>
            {line.shadeCode ? <p className="flex items-center gap-1.5 text-[12.5px] text-steel"><span className="inline-block h-3 w-3 rounded-full border border-black/15" style={{ background: line.shadeHex || "#E8E6E1" }} />Shade: {line.shadeCode} {line.shadeName}</p> : line.shadePicker ? <p className="text-[12.5px] text-steel">Default: White{line.shadeRequired ? "" : " (optional)"}</p> : null}
          </div>
        ))}
        {preview.ok ? (
          <>
            <MoneyRow label={t(shop.lang, "delivery")} value={formatInr(preview.quote.deliveryPaise)} />
            <MoneyRow label={t(shop.lang, "discount")} value={formatInr(preview.quote.discountPaise)} />
            <MoneyRow label={t(shop.lang, "total")} value={formatInr(preview.quote.totalPaise)} />
            <p className="text-xs text-steel">{t(shop.lang, "tax_note")} GST {formatInr(preview.quote.taxPaise)} included.</p>
          </>
        ) : <p className="text-sm text-bad">{localizeCheckoutPreview(checkoutLang, preview.error || "Add a serviceable pincode and at least one item.")}</p>}
      </aside>
    </div>
  );
}
