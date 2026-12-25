import { buyQuoteNow } from "@/lib/actions/kaarigar";
import { publicQuote } from "@/lib/kaarigar";
import { formatInr } from "@/lib/money";
import { shopContext } from "@/lib/shop-context";

export default async function CustomerQuotePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }> }) {
  const { token } = await params;
  const query = await searchParams;
  const shop = await shopContext();
  const quote = publicQuote(token);
  if (!quote) {
    return (
      <main className="mx-auto max-w-lg space-y-3">
        <h1 className="text-2xl font-semibold">Quote not found</h1>
        <p className="text-sm text-steel">Ask your Kaarigar for a new Conmart link.</p>
      </main>
    );
  }
  return (
    <main className="mx-auto max-w-lg space-y-4" data-testid="customer-quote">
      <p className="text-sm font-semibold text-navy">{shop.settings.store_name || "CONMART"}</p>
      <h1 className="text-3xl font-semibold">Kaarigar quote</h1>
      <p className="text-sm">From {quote.kaarigar.name} · {quote.kaarigar.code}</p>
      {quote.customerName ? <p className="text-sm text-steel">For {quote.customerName}</p> : null}
      {quote.siteNote ? <p className="text-sm text-steel">{quote.siteNote}</p> : null}
      {query.error ? <p className="text-sm text-bad">{query.error}</p> : null}
      {quote.expired ? <p className="rounded-xl bg-white p-3 text-sm">This quote has expired. Ask your Kaarigar for a new link.</p> : null}
      <ul className="space-y-2">
        {(quote.items || []).map((item) => (
          <li key={`${item.variantId}-${item.shadeCode}`} className={`rounded-2xl border border-line bg-white p-3 ${item.inStock ? "" : "opacity-50"}`}>
            <p className="font-medium">{item.qty} × {item.name}</p>
            <p className="text-sm text-steel">
              {item.mrpPaise ? <span className="mr-2 line-through">{formatInr(item.mrpPaise)}</span> : null}
              {formatInr(item.unitPaise)}
              {item.inStock ? "" : " · Out of stock"}
            </p>
          </li>
        ))}
      </ul>
      <div className="space-y-1 rounded-2xl border border-line bg-white p-3 text-sm">
        <p className="flex justify-between"><span>Subtotal</span><span>{formatInr(quote.subtotalPaise)}</span></p>
        <p className="flex justify-between"><span>Kaarigar discount ({quote.kaarigar.discountPercent}%)</span><span>-{formatInr(quote.discountPaise)}</span></p>
        <p className="flex justify-between"><span>Delivery</span><span>Charged at checkout</span></p>
        <p className="flex justify-between font-semibold"><span>Items after discount</span><span>{formatInr(quote.totalPaise)}</span></p>
        <p className="text-xs text-steel">Prices and stock are checked again at checkout. Delivery fee is always charged.</p>
      </div>
      {!quote.expired ? (
        <form action={buyQuoteNow.bind(null, token)}>
          <button className="h-12 w-full rounded-xl bg-amber font-semibold text-navy" data-testid="quote-buy-now">Buy now</button>
        </form>
      ) : null}
    </main>
  );
}
