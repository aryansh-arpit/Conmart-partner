import { redirect } from "next/navigation";
import { CustomerLogin } from "@/components/customer-login";
import { shopContext } from "@/lib/shop-context";

export default async function AccountPage() {
  const shop = await shopContext();
  if (shop.customer) redirect("/account/orders");
  return (
    <div className="mx-auto max-w-md px-3">
      <CustomerLogin next="/account/orders" />
    </div>
  );
}
