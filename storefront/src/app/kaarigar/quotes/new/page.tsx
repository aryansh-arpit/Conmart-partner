import Link from "next/link";
import { redirect } from "next/navigation";
import { KaarigarQuoteBuilder } from "@/components/kaarigar-quote-builder";
import { kaarigarText } from "@/lib/kaarigar-copy";
import { currentKaarigar, kaarigarLang } from "@/lib/kaarigar-session";

export default async function NewKaarigarQuotePage() {
  const session = await currentKaarigar();
  if (!session.partner) redirect("/kaarigar/login");
  const lang = await kaarigarLang();
  return (
    <main className="mx-auto max-w-lg space-y-4 px-4 py-5">
      <Link href="/kaarigar" className="text-sm underline">← {kaarigarText(lang, "portal")}</Link>
      <h1 className="text-2xl font-semibold">{kaarigarText(lang, "newQuote")}</h1>
      <KaarigarQuoteBuilder lang={lang} discountBps={session.partner.discountBps} />
    </main>
  );
}
