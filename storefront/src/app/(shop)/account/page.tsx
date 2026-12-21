import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CustomerLogin } from "@/components/customer-login";
import { shopContext } from "@/lib/shop-context";

export const metadata: Metadata = { robots: "noindex,follow" };

export default async function AccountPage() {
  const shop = await shopContext();
  if (shop.customer) redirect("/account/orders");
  return (
    <div className="mx-auto max-w-md">
      <CustomerLogin next="/account/orders" />
    </div>
  );
}
