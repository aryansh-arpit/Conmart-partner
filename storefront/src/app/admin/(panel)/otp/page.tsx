import { Tx } from "@/components/language";
import { otpDevMode, requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";
import { formatWhen } from "@/lib/money";

export default async function OtpPage() {
  await requireStaff("otp.read");
  const lang = await readStaffLang("admin");
  const dev = otpDevMode();
  const rows = getSqlite().prepare("SELECT destination, channel, dev_code as code, created_at as createdAt, consumed_at as consumedAt FROM otp_challenges ORDER BY id DESC LIMIT 40").all() as { destination: string; channel: string; code: string | null; createdAt: string; consumedAt: string | null }[];
  return (
    <div>
      <h1 className="display text-4xl font-semibold"><Tx k="admin_otp_log" /></h1>
      <p className="my-2 text-sm">{dev ? t(lang, "admin_otp_dev_on") : t(lang, "admin_otp_dev_off")}</p>
      <ul className="space-y-1 text-sm">
        {rows.map((row) => <li key={row.createdAt + row.destination}>{formatWhen(row.createdAt, lang)} · {row.channel} · {row.destination} · {dev ? row.code || t(lang, "admin_hidden") : t(lang, "admin_hidden")} · {row.consumedAt ? t(lang, "admin_used") : t(lang, "admin_open")}</li>)}
      </ul>
    </div>
  );
}
