import Link from "next/link";
import { logout } from "@/lib/actions/store";
import { CustomerLogin } from "@/components/customer-login";
import { OrderThumb } from "@/components/order-thumb";
import { readCheckoutLang } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { formatInr, formatWhen } from "@/lib/money";
import { getSqlite } from "@/lib/db";
import { loadOrderCard } from "@/lib/order-display";
import { facingStatusForOrderId } from "@/lib/order-tracking";
import { shopContext } from "@/lib/shop-context";

export default async function OrdersPage() {
  const shop = await shopContext();
  const lang = await readCheckoutLang();
  if (!shop.customer) {
    return (
      <div className="mx-auto max-w-md">
        <CustomerLogin next="/account/orders" />
      </div>
    );
  }
  const rows = getSqlite()
    .prepare("SELECT id, number, status, delivery_status as deliveryStatus, total_paise as totalPaise, created_at as createdAt, public_token as token FROM orders WHERE customer_id = ? ORDER BY id DESC")
    .all(shop.customer.id) as { id: number; number: string; status: string; deliveryStatus: string; totalPaise: number; createdAt: string; token: string }[];
  return (
    <div className="mx-auto max-w-lg space-y-3 overflow-x-hidden pb-[calc(4.5rem+env(safe-area-inset-bottom,0px)+16px)] md:pb-8">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-3xl font-extrabold text-navy">{t(lang, "my_orders")}</h1>
        <form action={logout}><button className="text-sm font-semibold">{t(lang, "logout")}</button></form>
      </div>
      <p className="text-sm text-steel">{shop.customer.name || "Customer"} · {shop.customer.phone}</p>
      {!rows.length ? <p>{t(lang, "empty_orders")}</p> : null}
      {rows.map((order) => {
        const card = loadOrderCard(order.id);
        const photo = card.items[0]?.imageUrl || null;
        const facing = facingStatusForOrderId(order.id, lang);
        const statusLabel = facing?.statusLabel || order.status.replaceAll("_", " ");
        const eta = facing?.etaText || "";
        const when = eta || formatWhen(order.createdAt);
        return (
          <Link key={order.number} href={`/orders/${order.id}/track?t=${order.token}`} className="flex gap-3 rounded-2xl border border-line bg-white p-3">
            <OrderThumb src={photo} alt={card.itemsSummary || order.number} />
            <span className="min-w-0 flex-1">
              <span className="block break-words font-semibold">{card.itemsSummary || t(lang, "my_orders")}</span>
              <span className="mt-0.5 block text-sm text-steel">{statusLabel}{eta ? ` · ${eta}` : ` · ${when}`}</span>
              <span className="mt-0.5 block text-sm">{formatInr(order.totalPaise)}</span>
              <span className="mt-1 block text-xs text-steel">{t(lang, "order_id")}: {order.number}</span>
            </span>
          </Link>
        );
      })}
    </div>
  );
}
