import type { Metadata } from "next";
import { CartView } from "@/components/cart-view";
import { CartPageHeading } from "@/components/clear-cart";
import { ORDERS_CLOSED_MESSAGE, ordersAccepted } from "@/lib/accept-orders";
import { prepareCheckout } from "@/lib/checkout";
import { checkoutText, localizedTiming } from "@/lib/checkout-copy";
import { t } from "@/lib/i18n";
import { shopContext } from "@/lib/shop-context";

export const metadata: Metadata = { robots: "noindex,follow" };

export default async function CartPage({ searchParams }: { searchParams: Promise<{ coupon?: string }> }) {
  const { coupon = "" } = await searchParams;
  const shop = await shopContext();
  const preview = shop.cartId ? prepareCheckout({ cartId: shop.cartId, pinRaw: shop.pin?.code || "", couponCode: coupon }) : { ok: false as const, error: "" };
  // The minimum order comes from the per-city config of the customer's pincode.
  const minOrderPaise = shop.pin?.status === "ok" ? shop.pin.charge.minOrderPaise : null;
  const pinReady = shop.pin?.status === "ok";
  const lang = shop.lang === "hi" || shop.lang === "hinglish" ? shop.lang : "en";
  const timing = shop.pin?.status === "ok" ? localizedTiming(lang, shop.pin.timing) : "";
  const deliveryLine = timing
    ? lang === "hi" ? `${timing} में डिलीवरी` : lang === "hinglish" ? `${timing} mein delivery` : `Delivery in ${timing}`
    : lang === "hi" ? "पिनकोड चुनने के बाद डिलीवरी समय दिखेगा" : lang === "hinglish" ? "Pincode chunne ke baad delivery time dikhega" : "Delivery time shows after you choose a pincode";
  return (
    <div className="space-y-4">
      <CartPageHeading title={lang === "hi" ? "मेरी कार्ट" : lang === "hinglish" ? "Meri cart" : "My Cart"} />
      <CartView
        pinReady={pinReady}
        deliveryPending={checkoutText(lang, "delivery_pending")}
        deliveryTiming={timing}
        deliveryLine={deliveryLine}
        lines={shop.lines.map((line) => ({
          itemId: line.itemId,
          name: line.name,
          slug: line.slug,
          size: line.variantName && line.variantName !== "Standard" ? line.variantName : "",
          qty: line.qty,
          unitPaise: line.unitPaise,
          stock: line.stock,
          imageSrc: line.image ? (line.image.includes("cdn-upload.hyperzod.app") ? `/api/media?src=${encodeURIComponent(line.image)}&w=160` : line.image) : null,
          shadeCode: line.shadeCode,
          shadeName: line.shadeName,
          shadeHex: line.shadeHex,
          shadePicker: line.shadePicker,
          shadeRequired: line.shadeRequired,
        }))}
        preview={
          preview.ok
            ? { ok: true, subtotalPaise: preview.quote.subtotalPaise, discountPaise: preview.quote.discountPaise, deliveryPaise: preview.quote.deliveryPaise, totalPaise: preview.quote.totalPaise }
            : { ok: false, error: preview.error }
        }
        minOrderPaise={minOrderPaise}
        checkoutHref={`/checkout${coupon ? `?coupon=${encodeURIComponent(coupon)}` : ""}`}
        notice={shop.lines.length && !ordersAccepted() ? ORDERS_CLOSED_MESSAGE : ""}
        labels={{
          title: t(shop.lang, "cart_title"),
          empty: t(shop.lang, "cart_empty"),
          qty: t(shop.lang, "qty"),
          subtotal: t(shop.lang, "subtotal"),
          discount: t(shop.lang, "discount"),
          delivery: t(shop.lang, "delivery"),
          total: t(shop.lang, "total"),
          taxNote: t(shop.lang, "tax_note"),
          proceed: t(shop.lang, "proceed"),
        }}
      />
    </div>
  );
}
