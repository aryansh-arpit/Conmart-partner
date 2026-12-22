import { LanguageSwitch, Tx } from "@/components/language";
import { verifyStaffTotp } from "@/lib/actions/admin";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function TwoFactorPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const lang = await readStaffLang("admin");
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4">
      <div className="mb-3 flex justify-end"><LanguageSwitch compact /></div>
      <h1 className="text-2xl font-semibold text-navy"><Tx k="admin_2fa_title" /></h1>
      <p className="mt-2 text-sm text-steel"><Tx k="admin_2fa_help" /></p>
      <form action={verifyStaffTotp} className="cm-card mt-4 space-y-3 p-4">
        <input name="code" inputMode="numeric" autoComplete="one-time-code" required className="h-11 w-full rounded-lg border border-line px-3 text-base" />
        {error ? <p className="text-sm text-bad">{t(lang, "admin_2fa_bad")}</p> : null}
        <button className="h-11 w-full rounded-lg bg-navy font-medium text-white"><Tx k="continue" /></button>
      </form>
    </main>
  );
}
