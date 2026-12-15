import { beginTotp, confirmTotp, disableTotp, saveSettings } from "@/lib/actions/admin";
import { acceptOrdersLockedOff } from "@/lib/accept-orders";
import { requireStaff } from "@/lib/auth";
import { allSettings } from "@/lib/settings";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; totp?: string }> }) {
  await requireStaff("settings.manage");
  const { ok, error, totp } = await searchParams;
  const settings = allSettings();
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
      <button className="h-11 rounded-lg bg-amber px-4 font-semibold text-navy">Save settings</button>
    </form>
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
