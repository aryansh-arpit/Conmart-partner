import Link from "next/link";
import { logout } from "@/lib/actions/store";
import { CustomerLogin } from "@/components/customer-login";
import { t } from "@/lib/i18n";
import { formatInr, formatWhen } from "@/lib/money";
import { getSqlite } from "@/lib/db";
import { shopContext } from "@/lib/shop-context";
import type { Lang } from "@/lib/i18n";
import { displayStatus } from "@/lib/i18n/status";

function orderStatusLabel(lang: Lang, status: string) {
  return displayStatus(lang, status);
}

export default async function OrdersPage() {
  const shop = await shopContext();
  if (!shop.customer) {
    return (
      <div className="mx-auto max-w-md">
        <CustomerLogin next="/account/orders" />
      </div>
    );
  }
  const rows = getSqlite()
    .prepare("SELECT number, status, total_paise as totalPaise, created_at as createdAt, public_token as token FROM orders WHERE customer_id = ? ORDER BY id DESC")
    .all(shop.customer.id) as { number: string; status: string; totalPaise: number; createdAt: string; token: string }[];
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h1 className="display text-4xl">{t(shop.lang, "my_orders")}</h1>
        <form action={logout}><button className="text-sm font-semibold">{t(shop.lang, "logout")}</button></form>
      </div>
      <p className="text-sm text-steel">{shop.customer.name || t(shop.lang, "customer")} · {shop.customer.phone}</p>
      {!rows.length ? <p>{t(shop.lang, "empty_orders")}</p> : null}
      {rows.map((order) => (
        <Link key={order.number} href={`/order/${order.number}?t=${order.token}`} className="block rounded-2xl border border-line bg-white p-3">
          <p className="font-semibold">{order.number}</p>
          <p className="text-sm text-steel">{formatWhen(order.createdAt, shop.lang)} · {orderStatusLabel(shop.lang, order.status)} · {formatInr(order.totalPaise)}</p>
        </Link>
      ))}
    </div>
  );
}
