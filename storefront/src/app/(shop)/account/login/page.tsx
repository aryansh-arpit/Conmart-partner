import { redirect } from "next/navigation";
import { CustomerLogin } from "@/components/customer-login";
import { shopContext } from "@/lib/shop-context";

function safeNext(next?: string): string {
  if (next && next.startsWith("/") && !next.startsWith("//")) return next;
  return "/account/orders";
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const shop = await shopContext();
  const next = safeNext((await searchParams).next);
  if (shop.customer) redirect(next);
  return (
    <div className="mx-auto max-w-md">
      <CustomerLogin next={next} />
    </div>
  );
}
