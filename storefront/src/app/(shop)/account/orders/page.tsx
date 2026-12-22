import Link from "next/link";
import { logout } from "@/lib/actions/store";
import { CustomerLogin } from "@/components/customer-login";
import { t } from "@/lib/i18n";
import { formatInr, formatWhen } from "@/lib/money";
import { getSqlite } from "@/lib/db";
import { shopContext } from "@/lib/shop-context";
import type { Lang } from "@/lib/i18n";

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
          <p className="text-sm text-steel">{formatWhen(order.createdAt)} · {orderStatusLabel(shop.lang, order.status)} · {formatInr(order.totalPaise)}</p>
        </Link>
      ))}
    </div>
  );
}
