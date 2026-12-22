import { LanguageSwitch, Tx } from "@/components/language";
import { staffLogin } from "@/lib/actions/admin";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const lang = await readStaffLang("admin");
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4">
      <div className="mb-3 flex justify-end"><LanguageSwitch compact /></div>
      <p className="text-3xl font-semibold text-navy">CONMART</p>
      <h1 className="mt-1 text-lg font-semibold"><Tx k="admin_login" /></h1>
      <form action={staffLogin} className="cm-card mt-4 space-y-3 p-4">
        <label className="block text-sm font-medium"><Tx k="admin_email" /><input name="email" type="email" autoComplete="username" required className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-base font-normal" /></label>
        <label className="block text-sm font-medium"><Tx k="admin_password" /><input name="password" type="password" autoComplete="current-password" required className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-base font-normal" /></label>
        {error === "rate" ? <p className="text-sm text-bad">{t(lang, "admin_rate")}</p> : null}
        {error && error !== "rate" ? <p className="text-sm text-bad">{t(lang, "admin_bad")}</p> : null}
        <button className="h-11 w-full rounded-lg bg-navy font-medium text-white"><Tx k="admin_login_btn" /></button>
      </form>
    </main>
  );
}
