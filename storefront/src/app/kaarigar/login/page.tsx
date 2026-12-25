import { redirect } from "next/navigation";
import { CustomerLogin } from "@/components/customer-login";
import { kaarigarLang, currentKaarigar } from "@/lib/kaarigar-session";
import { kaarigarText } from "@/lib/kaarigar-copy";

export default async function KaarigarLoginPage() {
  const session = await currentKaarigar();
  if (session.partner) redirect("/kaarigar");
  const lang = await kaarigarLang();
  return (
    <main className="mx-auto max-w-md space-y-4 px-4 py-8">
      <p className="text-sm font-semibold text-navy">Conmart</p>
      <h1 className="text-3xl font-semibold">{kaarigarText(lang, "loginTitle")}</h1>
      <p className="text-sm text-steel">{kaarigarText(lang, "loginHelp")}</p>
      {session.customer && !session.partner ? <p className="text-sm text-bad">{kaarigarText(lang, "notPartner")}</p> : null}
      <CustomerLogin next="/kaarigar" />
    </main>
  );
}
