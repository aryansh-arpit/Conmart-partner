import { beginTotp, confirmTotp, disableTotp, saveSettings } from "@/lib/actions/admin";
import { savePayments } from "@/lib/actions/phase23";
import { acceptOrdersLockedOff } from "@/lib/accept-orders";
import { razorpayEnabled, requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { listPaymentToggles } from "@/lib/phase23-data";
import { allSettings } from "@/lib/settings";
import { saveGlobalDeliveryEngine } from "@/lib/actions/delivery-fee-admin";
import { deliveryFeeEngineRequested, engineEnableBlockReason } from "@/lib/delivery-fee";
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

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireStaff("settings.manage");
  const { ok, error } = await searchParams;
  const totp = pendingTotpSetupKey(user.id);
  const settings = allSettings();
  const cities = getSqlite().prepare("SELECT id, name FROM cities ORDER BY name").all() as { id: number; name: string }[];
  const toggles = listPaymentToggles();
  const toggleFor = (cityId: number) => toggles.find((row) => row.cityId === cityId);
  const liveCities = getSqlite().prepare("SELECT id, name FROM cities WHERE enabled = 1 ORDER BY name").all() as { id: number; name: string }[];
  const engineBlocks = liveCities.map((city) => ({ city, reason: engineEnableBlockReason(city.id) })).filter((row) => row.reason);
  const fields = ["store_name", "legal_name", "tagline", "phone", "email", "whatsapp", "address", "gstin", "state_name", "state_code", "delivery_timing", "theme_navy", "theme_amber", "logo_url", "default_gst_bps", "delivery_gst_bps"];
  return (
    <div>
    <form action={saveSettings} className="max-w-xl space-y-2">
      <h1 className="display text-4xl">Settings</h1>
      {ok ? <p className="text-sm">{ok}</p> : null}
      {fields.map((key) => (
        <label key={key} className="block text-sm font-semibold">{key.replaceAll("_", " ")}
          <input name={key} defaultValue={settings[key]} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
        </label>
      ))}
      <label className="flex gap-2 text-sm"><input type="checkbox" name="prices_include_gst" defaultChecked={settings.prices_include_gst === "true"} /> Prices include GST</label>
      <label className="flex gap-2 text-sm"><input type="checkbox" name="accept_outside_hours" defaultChecked={settings.accept_outside_hours === "true"} /> Accept orders outside store hours</label>
      <label className="flex gap-2 text-sm"><input type="checkbox" name="accept_orders" defaultChecked={settings.accept_orders === "true"} disabled={acceptOrdersLockedOff()} /> Accept customer orders</label>
      <p className="text-sm text-steel">This stays off until you turn it on. Checkout and the apps will not place orders while it is off. Nothing is texted or emailed from this switch.</p>
      {acceptOrdersLockedOff() ? <p className="text-sm text-bad">ACCEPT_ORDERS=false on the server keeps checkout closed.</p> : null}
      <label className="flex gap-2 text-sm"><input type="checkbox" name="maintenance_mode" defaultChecked={settings.maintenance_mode === "true"} /> Maintenance mode</label>
      <label className="block text-sm font-semibold">Maintenance message
        <textarea name="maintenance_message" defaultValue={settings.maintenance_message || ""} className="mt-1 min-h-20 w-full rounded-lg border border-line p-2 font-normal" />
      </label>
      <p className="text-sm text-steel">Maintenance stays off until you turn it on. Admin, warehouse, store desk, and the health check stay open.</p>
      <button className="h-11 rounded-lg bg-amber px-4 font-semibold text-navy">Save settings</button>
    </form>
    <section className="mt-6 max-w-xl space-y-3 rounded-2xl border border-line bg-white p-4">
      <h2 className="font-semibold">Distance delivery fee engine</h2>
      <p className="text-sm text-steel">This is the same switch as distance_fee_engine. It stays off until godown coordinates are set. While off, every order pays the flat city base fee.</p>
      {engineBlocks.map((row) => <p key={row.city.id} className="text-sm text-bad">{row.city.name}: {row.reason}</p>)}
      <form action={saveGlobalDeliveryEngine} className="space-y-2">
        <label className="flex gap-2 text-sm"><input type="checkbox" name="distance_fee_engine" defaultChecked={deliveryFeeEngineRequested()} disabled={engineBlocks.length > 0 && !deliveryFeeEngineRequested()} /> Turn on distance fee engine</label>
        <button className="h-11 rounded-lg bg-navy px-3 text-sm text-white">Save engine switch</button>
      </form>
    </section>
    <section className="mt-6 max-w-xl space-y-3 rounded-2xl border border-line bg-white p-4">
      <h2 className="font-semibold">Payments</h2>
      <p className="text-sm">Online (Razorpay): <span className={`rounded-full px-2 py-1 text-xs font-semibold ${razorpayEnabled() ? "bg-navy text-white" : "bg-paper"}`}>{razorpayEnabled() ? "Configured" : "Not configured"}</span></p>
      <p className="text-xs text-steel">Keys stay in server environment variables. This page never shows them. A city row overrides the site-wide row.</p>
      {[{ id: 0, name: "Whole site" }, ...cities].map((city) => {
        const row = toggleFor(city.id);
        return (
          <form key={city.id} action={savePayments} className="grid gap-2 border-t border-line pt-3 md:grid-cols-4">
            <input type="hidden" name="cityId" value={city.id} />
            <p className="text-sm font-semibold">{city.name}</p>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="cod" defaultChecked={row ? Boolean(row.cod) : true} /> COD</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="online" defaultChecked={row ? Boolean(row.online) : true} /> Online</label>
            <button className="h-11 rounded-lg bg-navy text-sm text-white">Save</button>
          </form>
        );
      })}
    </section>
    <section className="mt-6 max-w-xl space-y-3 rounded-2xl border border-line bg-white p-4">
      <h2 className="font-semibold">Owner two-factor authentication</h2>
      <p className="text-sm text-steel">Optional. After it is on, this login also needs a 6-digit code from an authenticator app. Add the key manually. The issuer is Conmart.</p>
      {error === "2fa" ? <p className="text-sm text-bad">The code or password did not match.</p> : null}
      {totp ? <p className="break-all rounded-lg bg-paper p-3 font-mono text-sm">Setup key: {totp}</p> : null}
      <form action={beginTotp}><button className="h-11 rounded-lg border border-line px-3 text-sm">Generate a new key</button></form>
      <form action={confirmTotp} className="flex gap-2">
        <input name="code" inputMode="numeric" placeholder="Code from the app" className="h-11 flex-1 rounded-lg border border-line px-3" />
        <button className="h-11 rounded-lg bg-navy px-3 text-sm text-white">Turn on</button>
      </form>
      <form action={disableTotp} className="grid gap-2">
        <input name="password" type="password" placeholder="Password" className="h-11 rounded-lg border border-line px-3" />
        <input name="code" inputMode="numeric" placeholder="Current code" className="h-11 rounded-lg border border-line px-3" />
        <button className="h-11 rounded-lg border border-bad px-3 text-sm text-bad">Turn off</button>
      </form>
    </section>
    </div>
  );
}
