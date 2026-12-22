import { Tx } from "@/components/language";
import { adminFlash } from "@/components/admin-ui";
import { beginTotp, confirmTotp, disableTotp, saveSettings } from "@/lib/actions/admin";
import { savePayments } from "@/lib/actions/phase23";
import { acceptOrdersLockedOff } from "@/lib/accept-orders";
import { razorpayEnabled, requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { listPaymentToggles } from "@/lib/phase23-data";
import { t, type MessageKey } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";
import { allSettings } from "@/lib/settings";
import { decryptSecret } from "@/lib/totp";

function pendingTotpSetupKey(staffId: number): string {
  const row = getSqlite()
    .prepare("SELECT totp_secret as totpSecret, totp_enabled as totpEnabled FROM staff WHERE id = ?")
    .get(staffId) as { totpSecret: string | null; totpEnabled: number } | undefined;
  if (!row?.totpSecret || row.totpEnabled) return "";
  try {
    return decryptSecret(row.totpSecret);
  } catch {
    return "";
  }
}

const FIELD_KEYS: Record<string, MessageKey> = {
  store_name: "admin_set_store_name",
  legal_name: "admin_set_legal_name",
  tagline: "admin_set_tagline",
  phone: "admin_set_phone",
  email: "admin_set_email",
  whatsapp: "admin_set_whatsapp",
  address: "admin_set_address",
  gstin: "admin_set_gstin",
  state_name: "admin_set_state_name",
  state_code: "admin_set_state_code",
  delivery_timing: "admin_set_delivery_timing",
  theme_navy: "admin_set_theme_navy",
  theme_amber: "admin_set_theme_amber",
  logo_url: "admin_set_logo_url",
  default_gst_bps: "admin_set_default_gst",
  delivery_gst_bps: "admin_set_delivery_gst",
};

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireStaff("settings.manage");
  const { ok, error } = await searchParams;
  const lang = await readStaffLang("admin");
  const totp = pendingTotpSetupKey(user.id);
  const settings = allSettings();
  const cities = getSqlite().prepare("SELECT id, name FROM cities ORDER BY name").all() as { id: number; name: string }[];
  const toggles = listPaymentToggles();
  const toggleFor = (cityId: number) => toggles.find((row) => row.cityId === cityId);
  const fields = ["store_name", "legal_name", "tagline", "phone", "email", "whatsapp", "address", "gstin", "state_name", "state_code", "delivery_timing", "theme_navy", "theme_amber", "logo_url", "default_gst_bps", "delivery_gst_bps"];
  return (
    <div>
    <form action={saveSettings} className="max-w-xl space-y-2">
      <h1 className="display text-4xl font-semibold"><Tx k="admin_settings" /></h1>
      {ok ? <p className="text-sm">{adminFlash(lang, ok)}</p> : null}
      {fields.map((key) => (
        <label key={key} className="block text-sm font-medium"><Tx k={FIELD_KEYS[key]} />
          <input name={key} defaultValue={settings[key]} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
        </label>
      ))}
      <label className="flex gap-2 text-sm font-medium"><input type="checkbox" name="prices_include_gst" defaultChecked={settings.prices_include_gst === "true"} /> <Tx k="admin_prices_gst" /></label>
      <label className="flex gap-2 text-sm font-medium"><input type="checkbox" name="accept_outside_hours" defaultChecked={settings.accept_outside_hours === "true"} /> <Tx k="admin_accept_outside" /></label>
      <label className="flex gap-2 text-sm font-medium"><input type="checkbox" name="accept_orders" defaultChecked={settings.accept_orders === "true"} disabled={acceptOrdersLockedOff()} /> <Tx k="admin_accept_customer" /></label>
      <p className="text-sm text-steel"><Tx k="admin_accept_help" /></p>
      {acceptOrdersLockedOff() ? <p className="text-sm text-bad"><Tx k="admin_accept_locked" /></p> : null}
      <label className="flex gap-2 text-sm font-medium"><input type="checkbox" name="maintenance_mode" defaultChecked={settings.maintenance_mode === "true"} /> <Tx k="admin_maint_mode" /></label>
      <label className="block text-sm font-medium"><Tx k="admin_maint_msg" />
        <textarea name="maintenance_message" defaultValue={settings.maintenance_message || ""} className="mt-1 min-h-20 w-full rounded-lg border border-line p-2 font-normal" />
      </label>
      <p className="text-sm text-steel"><Tx k="admin_maint_help" /></p>
      <button className="h-11 rounded-lg bg-coral-dk px-4 font-medium text-white"><Tx k="admin_save_settings" /></button>
    </form>
    <section className="mt-6 max-w-xl space-y-3 rounded-2xl border border-line bg-white p-4">
      <h2 className="font-semibold"><Tx k="admin_nav_payments" /></h2>
      <p className="text-sm"><Tx k="admin_pay_online" /> <span className={`rounded-full px-2 py-1 text-xs font-medium ${razorpayEnabled() ? "bg-navy text-white" : "bg-paper"}`}>{razorpayEnabled() ? t(lang, "admin_configured") : t(lang, "admin_not_configured")}</span></p>
      <p className="text-xs text-steel"><Tx k="admin_keys_help" /></p>
      {[{ id: 0, name: t(lang, "admin_whole_site") }, ...cities].map((city) => {
        const row = toggleFor(city.id);
        return (
          <form key={city.id} action={savePayments} className="grid gap-2 border-t border-line pt-3 md:grid-cols-4">
            <input type="hidden" name="cityId" value={city.id} />
            <p className="text-sm font-semibold">{city.name}</p>
            <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="cod" defaultChecked={row ? Boolean(row.cod) : true} /> <Tx k="admin_cod" /></label>
            <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="online" defaultChecked={row ? Boolean(row.online) : true} /> <Tx k="admin_online" /></label>
            <button className="h-11 rounded-lg bg-navy text-sm font-medium text-white"><Tx k="admin_save" /></button>
          </form>
        );
      })}
    </section>
    <section className="mt-6 max-w-xl space-y-3 rounded-2xl border border-line bg-white p-4">
      <h2 className="font-semibold"><Tx k="admin_2fa_owner" /></h2>
      <p className="text-sm text-steel"><Tx k="admin_2fa_help_set" /></p>
      {error === "2fa" ? <p className="text-sm text-bad">{adminFlash(lang, error)}</p> : null}
      {totp ? <p className="break-all rounded-lg bg-paper p-3 font-mono text-sm">{t(lang, "admin_setup_key", { key: totp })}</p> : null}
      <form action={beginTotp}><button className="h-11 rounded-lg border border-line px-3 text-sm font-medium"><Tx k="admin_gen_key" /></button></form>
      <form action={confirmTotp} className="flex gap-2">
        <input name="code" inputMode="numeric" placeholder={t(lang, "admin_code_app")} className="h-11 flex-1 rounded-lg border border-line px-3" />
        <button className="h-11 rounded-lg bg-navy px-3 text-sm font-medium text-white"><Tx k="admin_turn_on" /></button>
      </form>
      <form action={disableTotp} className="grid gap-2">
        <input name="password" type="password" placeholder={t(lang, "admin_password")} className="h-11 rounded-lg border border-line px-3" />
        <input name="code" inputMode="numeric" placeholder={t(lang, "admin_current_code")} className="h-11 rounded-lg border border-line px-3" />
        <button className="h-11 rounded-lg border border-bad px-3 text-sm font-medium text-bad"><Tx k="admin_turn_off" /></button>
      </form>
    </section>
    </div>
  );
}
