import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { PurchaseSignals } from "@/components/commerce-events";
import { currentCustomer, currentStaff } from "@/lib/auth";
import { getDb, getSqlite } from "@/lib/db";
import { orderItems, orders } from "@/lib/db/schema";
import { t, type Lang } from "@/lib/i18n";
import { formatInr, formatWhen } from "@/lib/money";
import { displayPhone } from "@/lib/phone";
import { shopContext } from "@/lib/shop-context";

function orderStatusLabel(lang: Lang, status: string) {
  if (status === "placed") return t(lang, "status_placed");
  if (status === "confirmed") return t(lang, "status_confirmed");
  if (status === "packing") return t(lang, "status_packing");
  if (status === "out_for_delivery") return t(lang, "status_ofd");
  if (status === "delivered") return t(lang, "status_delivered");
  if (status === "cancelled") return t(lang, "status_cancelled");
  if (status === "quote") return t(lang, "status_quote");
  if (status === "draft") return t(lang, "status_draft");
  return status.replaceAll("_", " ");
}

function paymentMethodLabel(lang: Lang, method: string) {
  if (method === "cod") return t(lang, "pay_cod");
  if (method === "razorpay") return t(lang, "pay_razorpay");
  if (method === "khata") return t(lang, "pay_khata");
  return method.toUpperCase();
}

function paymentStatusLabel(lang: Lang, status: string) {
  if (status === "pending") return t(lang, "pay_pending");
  if (status === "paid") return t(lang, "pay_paid");
  if (status === "failed") return t(lang, "pay_failed");
  if (status === "refunded") return t(lang, "pay_refunded");
  if (status === "partially_refunded") return t(lang, "pay_partial");
  if (status === "credit") return t(lang, "pay_credit");
  return status.replaceAll("_", " ");
}

export default async function OrderPage({ params, searchParams }: { params: Promise<{ number: string }>; searchParams: Promise<{ t?: string }> }) {
  const { number } = await params;
  const query = await searchParams;
  const shop = await shopContext();
  const order = getDb().select().from(orders).where(eq(orders.number, number)).get();
  const customer = await currentCustomer();
  const staff = await currentStaff();
  if (!order) notFound();
  const allowed = order.publicToken === query.t || (customer && order.customerId === customer.id) || Boolean(staff);
  if (!allowed) notFound();
  const items = getDb().select().from(orderItems).where(eq(orderItems.orderId, order.id)).all();
  const variantIds = items.map((item) => item.variantId).filter((id): id is number => Boolean(id));
  const productByVariant = new Map<number, number>();
  if (variantIds.length) {
    const rows = getSqlite()
      .prepare(`SELECT id, product_id as productId FROM variants WHERE id IN (${variantIds.map(() => "?").join(",")})`)
      .all(...variantIds) as { id: number; productId: number }[];
    for (const row of rows) productByVariant.set(row.id, row.productId);
  }
  return (
    <div className="space-y-3">
      <PurchaseSignals
        orderId={order.number}
        valuePaise={order.totalPaise}
        items={items.map((item) => ({
          id: String((item.variantId && productByVariant.get(item.variantId)) || item.sku || item.variantId || item.id),
          name: item.name,
          quantity: item.qty,
          pricePaise: item.unitPaise,
        }))}
      />
      <p className="text-sm font-semibold text-ok">{t(shop.lang, "order_thanks")}</p>
      <h1 className="display text-4xl">{order.number}</h1>
      <p className="text-sm text-steel">{formatWhen(order.createdAt)} · {orderStatusLabel(shop.lang, order.status)} · {paymentMethodLabel(shop.lang, order.paymentMethod)} · {paymentStatusLabel(shop.lang, order.paymentStatus)}</p>
      <p>{order.guestName} · {displayPhone(order.guestPhone)}</p>
      <p>{order.addressLine}, {order.area} {order.pincode}</p>
      <a className="inline-flex h-12 items-center font-semibold text-navy" href={`/orders/${order.id}/track?t=${order.publicToken}`}>{t(shop.lang, "track_delivery")}</a>
      <ul className="space-y-1 rounded-2xl border border-line bg-white p-4 text-sm">
        {items.map((item) => (
          <li key={item.id} className="flex justify-between gap-3">
            <span>
              {item.qty} × {item.name}
              {item.shadeCode ? <span className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-steel"><span className="inline-block h-3 w-3 rounded-full border border-black/15" style={{ background: item.shadeHex || "#E8E6E1" }} />{t(shop.lang, "cart_shade")} {item.shadeCode} {item.shadeName}</span> : null}
            </span>
            <span>{formatInr(item.unitPaise * item.qty)}</span>
          </li>
        ))}
        <li className="flex justify-between border-t border-line pt-2 font-semibold"><span>{t(shop.lang, "total")}</span><span>{formatInr(order.totalPaise)}</span></li>
      </ul>
    </div>
  );
}
