import { CheckoutFlow } from "@/components/checkout-flow";
import { CheckoutSignals } from "@/components/commerce-events";
import { ORDERS_CLOSED_MESSAGE, ordersAccepted } from "@/lib/accept-orders";
import { CustomerLogin } from "@/components/customer-login";
import { razorpayEnabled, readCheckoutLang } from "@/lib/auth";
import { prepareCheckout } from "@/lib/checkout";
import { checkoutText, localizedTiming } from "@/lib/checkout-copy";
import { getSqlite } from "@/lib/db";
import { paymentFlags } from "@/lib/phase23-read";
import { t } from "@/lib/i18n";
import { listAddressDtos } from "@/lib/saved-addresses";
import { shopContext } from "@/lib/shop-context";
import { unloadingNoteEnabled } from "@/lib/store-ops-settings";
import { walletBalancePaise, walletEnabled } from "@/lib/wallet";

export default async function CheckoutPage({ searchParams }: { searchParams: Promise<{ coupon?: string; slot?: string }> }) {
  const { coupon = "", slot = "" } = await searchParams;
  const shop = await shopContext();
  const slotId = Number(slot) || null;
  const addresses = shop.customer ? listAddressDtos(shop.customer.id) : [];
  const defaultAddress = addresses.find((row) => row.isDefault) || addresses[0] || null;
  const addressPin = defaultAddress?.serviceable ? defaultAddress.pincode : "";
  const pinRaw = addressPin || (shop.pin?.status === "ok" ? shop.pin.code : defaultAddress?.pincode || "");
  const preview = prepareCheckout({ cartId: shop.cartId, pinRaw, couponCode: coupon, customerId: shop.customer?.id, slotId, dropLat: defaultAddress?.lat, dropLon: defaultAddress?.lon });
  const cityId = preview.ok ? preview.pin.cityId : shop.pin?.status === "ok" ? shop.pin.cityId : 0;
  const flags = cityId ? paymentFlags(cityId) : { cod: true, online: false };
  const slots = cityId
    ? (getSqlite().prepare("SELECT id, name, start_time as start, end_time as end, fee_paise as fee FROM delivery_slots WHERE city_id = ? AND enabled = 1 ORDER BY sort_order, id").all(cityId) as { id: number; name: string; start: string; end: string; fee: number }[])
    : [];
  const khata = Boolean(shop.customer && shop.customer.khataLimitPaise > 0 && preview.ok && shop.customer.khataBalancePaise + preview.quote.totalPaise <= shop.customer.khataLimitPaise);
  const next = `/checkout${coupon ? `?coupon=${encodeURIComponent(coupon)}` : ""}`;
  const valuePaise = preview.ok ? preview.quote.totalPaise : shop.lines.reduce((sum, line) => sum + line.unitPaise * line.qty, 0);
  const checkoutItems = shop.lines.map((line) => ({ id: String(line.productId), name: line.name, quantity: line.qty, pricePaise: line.unitPaise }));
  const lang = await readCheckoutLang();
  if (!shop.customer) {
    return (
      <div className="mx-auto max-w-md space-y-3">
        <CheckoutSignals valuePaise={valuePaise} items={checkoutItems} />
        <h1 className="text-3xl font-medium">{t(shop.lang, "checkout_title")}</h1>
        <p className="text-sm text-steel">{checkoutText(lang, "login_for_saved")}</p>
        <CustomerLogin next={next} />
      </div>
    );
  }
  const pinMessage = preview.ok
    ? checkoutText(lang, "pincode_ok", { pin: preview.pin.code, city: preview.pin.cityName, timing: localizedTiming(lang, preview.pin.timing) })
    : preview.error;
  return (
    <div className="mx-auto max-w-lg space-y-4">
      <CheckoutSignals valuePaise={valuePaise} items={checkoutItems} />
      {slots.length ? (
        <form className="flex flex-wrap items-end gap-2" method="get">
          {coupon ? <input type="hidden" name="coupon" value={coupon} /> : null}
          <label className="text-sm font-medium">Delivery slot
            <select name="slot" defaultValue={slot} className="mt-1 h-11 rounded-lg border border-line px-2 font-normal">
              <option value="">Standard</option>
              {slots.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.start}–{item.end}</option>)}
            </select>
          </label>
          <button className="h-11 rounded-lg border border-line px-3 text-sm">Update fee</button>
        </form>
      ) : null}
      <CheckoutFlow
        lang={lang}
        loggedIn
        profile={{
          name: shop.customer.name || "",
          phone: shop.customer.phone || "",
          email: shop.customer.email || "",
          gstin: shop.customer.gstin || "",
        }}
        addresses={addresses}
        headerPin={shop.pin && shop.pin.status !== "invalid" ? shop.pin.code : ""}
        coupon={coupon}
        slotId={slot}
        razorpay={flags.online}
        khata={khata}
        cod={flags.cod}
        ordersOpen={ordersAccepted()}
        closedMessage={ORDERS_CLOSED_MESSAGE}
        bill={preview.ok ? { subtotalPaise: preview.quote.subtotalPaise, deliveryPaise: preview.quote.deliveryPaise, discountPaise: preview.quote.discountPaise, totalPaise: preview.quote.totalPaise, taxPaise: preview.quote.taxPaise, engineEnabled: preview.deliveryFee.engineEnabled, isMaximum: preview.deliveryFee.isMaximum, kaarigarDiscountPaise: preview.discountPick.kaarigarDiscountPaise, kaarigarName: preview.attribution?.partner.name || "", discountApplied: preview.discountPick.applied } : null}
        pinMessage={pinMessage}
        deliveryTiming={preview.ok ? localizedTiming(lang, preview.pin.timing) : ""}
        unloadingNoteEnabled={unloadingNoteEnabled()}
        wallet={{ enabled: walletEnabled(), balancePaise: walletBalancePaise(shop.customer.id) }}
      />
    </div>
  );
}
