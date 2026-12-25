import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { KaarigarShare } from "@/components/kaarigar-share";
import { getSqlite } from "@/lib/db";
import { loadQuoteByToken, quotePayload } from "@/lib/kaarigar";
import { kaarigarText } from "@/lib/kaarigar-copy";
import { currentKaarigar, kaarigarLang } from "@/lib/kaarigar-session";
import { formatInr } from "@/lib/money";

export default async function KaarigarQuoteDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await currentKaarigar();
  if (!session.partner) redirect("/kaarigar/login");
  const { id } = await params;
  const row = getSqlite().prepare("SELECT token FROM kaarigar_quotes WHERE id = ? AND partner_id = ?").get(Number(id), session.partner.id) as { token: string } | undefined;
  if (!row) notFound();
  const quote = loadQuoteByToken(row.token);
  if (!quote) notFound();
  const payload = quotePayload(quote, { markOpened: false });
  const lang = await kaarigarLang();
  return (
    <main className="mx-auto max-w-lg space-y-4 px-4 py-5" data-testid="kaarigar-share-screen">
      <Link href="/kaarigar" className="text-sm underline">← {kaarigarText(lang, "portal")}</Link>
      <h1 className="text-2xl font-semibold">{kaarigarText(lang, "share")}</h1>
      <p className="text-sm text-steel">{kaarigarText(lang, payload.status as "sent" | "opened" | "ordered" | "expired")}</p>
      <ul className="space-y-2">
        {(payload.items || []).map((item) => (
          <li key={`${item.variantId}-${item.shadeCode}`} className={`rounded-xl bg-white p-3 ${item.inStock ? "" : "opacity-50"}`}>
            <p className="font-medium">{item.qty} × {item.name}</p>
            <p className="text-sm">{formatInr(item.unitPaise)} {item.inStock ? "" : `· ${kaarigarText(lang, "outOfStock")}`}</p>
          </li>
        ))}
      </ul>
      <div className="rounded-2xl bg-white p-3 text-sm">
        <p className="flex justify-between"><span>{kaarigarText(lang, "subtotal")}</span><span>{formatInr(payload.subtotalPaise)}</span></p>
        <p className="flex justify-between"><span>{kaarigarText(lang, "discountLine")}</span><span>-{formatInr(payload.discountPaise)}</span></p>
        <p className="flex justify-between font-semibold"><span>{kaarigarText(lang, "afterDiscount")}</span><span>{formatInr(payload.totalPaise)}</span></p>
      </div>
      <KaarigarShare lang={lang} shareUrl={payload.shareUrl} whatsappUrl={payload.whatsappUrl} />
    </main>
  );
}
