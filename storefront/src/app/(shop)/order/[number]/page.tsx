import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { PurchaseSignals } from "@/components/commerce-events";
import { CopyOrderId } from "@/components/copy-order-id";
import { OrderThumb } from "@/components/order-thumb";
import { currentCustomer, currentStaff, readCheckoutLang } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { orders } from "@/lib/db/schema";
import { t } from "@/lib/i18n";
import { formatInr } from "@/lib/money";
import { arrivingText, labelText, loadOrderCard, paymentText } from "@/lib/order-display";
import { claimPurchaseEvent } from "@/lib/purchase-event";
import { NeedHelp } from "@/components/need-help";
import { returnWindowCopy } from "@/lib/return-policy";
import { DeliveryFeeBill } from "@/components/delivery-fee-bill";
import { maybeEvaluateLateFee } from "@/lib/late-fee-waiver";

export default async function OrderPage({ params, searchParams }: { params: Promise<{ number: string }>; searchParams: Promise<{ t?: string }> }) {
  const { number } = await params;
  const query = await searchParams;
  const lang = await readCheckoutLang();
  const found = getDb().select().from(orders).where(eq(orders.number, number)).get();
  if (found) maybeEvaluateLateFee(found.id);
  const order = getDb().select().from(orders).where(eq(orders.number, number)).get();
  const customer = await currentCustomer();
  const staff = await currentStaff();
  if (!order) notFound();
  const allowed = order.publicToken === query.t || (customer && order.customerId === customer.id) || Boolean(staff);
  if (!allowed) notFound();
  const card = loadOrderCard(order.id);
  const firePurchase = claimPurchaseEvent(order.id);
  const label = labelText(lang, card.addressLabel);
  const address = [order.addressLine, order.area, order.landmark, order.pincode].filter(Boolean).join(", ");
  return (
    <div className="mx-auto max-w-lg space-y-4 overflow-x-hidden pb-2">
      <PurchaseSignals
        orderId={order.number}
        fire={firePurchase}
        valuePaise={order.totalPaise}
        items={card.items.map((item) => ({
          id: String(item.variantId || item.id),
          name: item.name,
          quantity: item.qty,
          pricePaise: item.unitPaise,
        }))}
      />
      <div>
        <h1 className="text-[32px] font-extrabold leading-tight text-navy">{t(lang, "order_thanks")}</h1>
        {card.timing ? <p className="mt-1 text-lg font-semibold text-ok">{arrivingText(lang, card.timing)}</p> : null}
      </div>
      <ul className="space-y-3 rounded-2xl border border-line bg-white p-3">
        {card.items.map((item) => (
          <li key={item.id} className="flex items-start gap-3">
            <OrderThumb src={item.imageUrl} alt={item.name} />
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-semibold">{item.name}</p>
              {item.shadeCode ? (
                <p className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-steel">
                  <span className="inline-block h-3 w-3 rounded-full border border-black/15" style={{ background: item.shadeHex || "#E8E6E1" }} />
                  Shade: {item.shadeCode} {item.shadeName}
                </p>
              ) : null}
              <p className="mt-1 text-sm text-steel">{item.qty} × {formatInr(item.unitPaise)}</p>
            </div>
            <p className="shrink-0 text-sm font-semibold">{formatInr(item.unitPaise * item.qty)}</p>
          </li>
        ))}
      </ul>
      <section className="space-y-1 rounded-2xl border border-line bg-white p-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-steel">{t(lang, "delivering_to")}</p>
        <p className="font-semibold">{order.guestName}{label ? ` · ${label}` : ""}</p>
        <p className="break-words text-sm text-steel">{address}</p>
        <DeliveryFeeBill
          lang={lang}
          originalPaise={order.deliveryFeeOriginalPaise || order.deliveryPaise}
          waivedPaise={order.deliveryFeeWaivedPaise || 0}
          reason={order.deliveryFeeWaiverReason || ""}
        />
        <div className="flex justify-between gap-3 border-t border-line pt-2 text-sm">
          <span>{t(lang, "bill_total")}</span>
          <span className="font-semibold">{formatInr(order.totalPaise)}</span>
        </div>
        <div className="flex justify-between gap-3 text-sm">
          <span>{t(lang, "payment")}</span>
          <span className="font-semibold">{paymentText(lang, order.paymentMethod)}</span>
        </div>
        {order.walletPaidPaise ? (
          <div className="flex justify-between gap-3 text-sm" data-testid="order-wallet-paid">
            <span>{t(lang, "wallet")}</span>
            <span className="font-semibold">{t(lang, "wallet_paid", { amount: formatInr(order.walletPaidPaise) })}</span>
          </div>
        ) : null}
        {order.refundPaise ? (
          <p className="text-sm font-medium text-ok">{t(lang, "refund_wallet", { amount: formatInr(order.refundPaise) })}</p>
        ) : null}
      </section>
      <p className="flex flex-wrap items-center text-xs text-steel">
        <span>{t(lang, "order_id")}: {order.number}</span>
        <CopyOrderId value={order.number} copyLabel={t(lang, "copy")} copiedLabel={t(lang, "copied")} />
      </p>
      <div className="flex flex-col gap-2 pb-4">
        <Link href={`/orders/${order.id}/track?t=${order.publicToken}`} className="inline-flex h-12 items-center justify-center rounded-xl bg-navy text-sm font-extrabold text-white">
          {t(lang, "track_order")}
        </Link>
        <Link href="/" className="inline-flex h-12 items-center justify-center rounded-xl border border-line bg-white text-sm font-extrabold text-navy">
          {t(lang, "continue_shopping")}
        </Link>
      </div>
      <NeedHelp orderId={order.id} token={order.publicToken} policy={returnWindowCopy(lang)} lang={lang} delivered={order.status === "delivered"} loggedIn={Boolean(customer)} />
    </div>
  );
}
