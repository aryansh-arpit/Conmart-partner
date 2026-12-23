import type { Metadata } from "next";
import Link from "next/link";
import { AccountAddresses } from "@/components/account-addresses";
import { CustomerLogin } from "@/components/customer-login";
import { logout } from "@/lib/actions/store";
import { checkoutText } from "@/lib/checkout-copy";
import { t } from "@/lib/i18n";
import { listAddressDtos } from "@/lib/saved-addresses";
import { shopContext } from "@/lib/shop-context";

export const metadata: Metadata = { robots: "noindex,follow" };

export default async function AccountPage() {
  const shop = await shopContext();
  if (!shop.customer) {
    return (
      <div className="mx-auto max-w-md">
        <CustomerLogin next="/account" />
      </div>
    );
  }
  const lang = shop.lang === "hi" ? "hi" : "en";
  return (
    <div className="mx-auto max-w-lg space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-medium">{t(shop.lang, "nav_account")}</h1>
        <form action={logout}><button className="text-sm font-medium">{t(shop.lang, "logout")}</button></form>
      </div>
      <p className="text-sm text-steel">{shop.customer.name || "Customer"} · {shop.customer.phone}</p>
      <p className="text-sm">{checkoutText(lang, "account_profile")}: {shop.customer.email || "—"} {shop.customer.gstin ? `· ${shop.customer.gstin}` : ""}</p>
      <Link href="/account/orders" className="inline-flex h-11 items-center text-sm font-medium text-navy">{t(shop.lang, "my_orders")}</Link>
      <AccountAddresses lang={lang} addresses={listAddressDtos(shop.customer.id)} />
    </div>
  );
}
