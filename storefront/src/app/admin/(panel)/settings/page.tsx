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
import { saveSlaOverrideAction, saveSlaSettingsAction } from "@/lib/actions/sla";
import { listSlaRules, SLA_RULE_COPY, SLA_RULE_KEYS } from "@/lib/sla/rules";
import { emailStatusLabel, smtpConfigured } from "@/lib/sla/mailer";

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
  const slaRules = listSlaRules().filter((rule) => rule.cityId === 0 && rule.warehouseId === 0);
  let warehouses: { id: number; name: string }[] = [];
  try {
    warehouses = getSqlite().prepare("SELECT id, name FROM ops_warehouses WHERE active = 1 ORDER BY name").all() as { id: number; name: string }[];
  } catch {
    warehouses = [];
  }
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
      <h2 className="pt-4 text-xl font-extrabold">Delivery area, hours, and capacity</h2>
      <p className="text-sm text-steel">Hours are not decided yet. Defaults leave hours unenforced and hide cutoff text. Served-PIN enforcement defaults to all Lucknow, so an unlisted Lucknow pincode is not blocked.</p>
      <label className="block text-sm font-semibold">Served PIN enforcement
        <select name="served_pin_enforcement" defaultValue={settings.served_pin_enforcement || "all_lucknow"} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal">
          <option value="all_lucknow">All Lucknow (no blocking)</option>
          <option value="listed">Listed pincodes only</option>
        </select>
      </label>
      <label className="flex gap-2 text-sm"><input type="checkbox" name="hours_enforced" defaultChecked={settings.hours_enforced === "true"} /> Enforce store hours</label>
      <label className="block text-sm font-semibold">Hours open<input name="store_hours_open" defaultValue={settings.store_hours_open || ""} placeholder="HH:MM" className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" /></label>
      <label className="block text-sm font-semibold">Hours close<input name="store_hours_close" defaultValue={settings.store_hours_close || ""} placeholder="HH:MM" className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" /></label>
      <label className="block text-sm font-semibold">Cutoff text (leave blank to hide)<input name="order_cutoff_text" defaultValue={settings.order_cutoff_text || ""} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" /></label>
      <label className="block text-sm font-semibold">Capacity orders per hour (0 = unlimited)<input name="capacity_orders_per_hour" defaultValue={settings.capacity_orders_per_hour || "0"} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" /></label>
      <label className="flex gap-2 text-sm"><input type="checkbox" name="unloading_note_enabled" defaultChecked={settings.unloading_note_enabled === "true"} /> Ask for an unloading note at checkout</label>
      <label className="flex gap-2 text-sm"><input type="checkbox" name="in_app_notifications" defaultChecked={settings.in_app_notifications !== "false"} /> In-app notifications</label>
      <label className="flex gap-2 text-sm"><input type="checkbox" name="wallet_enabled" defaultChecked={settings.wallet_enabled !== "false"} /> Conmart Wallet (refunds credit the wallet; customers can pay with wallet balance)</label>
      <label className="flex gap-2 text-sm"><input type="checkbox" name="late_fee_waiver_enabled" defaultChecked={settings.late_fee_waiver_enabled !== "false"} /> Waive the delivery fee when an order is late</label>
      <label className="block text-sm font-semibold">Late fee waiver grace minutes
        <input name="late_fee_waiver_grace_min" defaultValue={settings.late_fee_waiver_grace_min || "0"} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
      </label>
      <label className="block text-sm font-semibold">Exchange rider fee (paise)
        <input name="exchange_rider_fee_paise" defaultValue={settings.exchange_rider_fee_paise || "4900"} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
      </label>
      <label className="block text-sm font-semibold">Address change rider fee (paise)
        <input name="address_change_rider_fee_paise" defaultValue={settings.address_change_rider_fee_paise || "4900"} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
      </label>
      <label className="block text-sm font-semibold">Damage/defect return window (hours)
        <input name="return_damage_window_hours" defaultValue={settings.return_damage_window_hours || "12"} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
      </label>
      <label className="block text-sm font-semibold">Change-of-mind exchange window (hours)
        <input name="return_change_of_mind_window_hours" defaultValue={settings.return_change_of_mind_window_hours || "72"} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
      </label>
      <label className="block text-sm font-semibold">Refund method (English)
        <input name="refund_method_en" defaultValue={settings.refund_method_en || ""} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
      </label>
      <label className="block text-sm font-semibold">Refund method (Hindi)
        <input name="refund_method_hi" defaultValue={settings.refund_method_hi || ""} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
      </label>
      <label className="block text-sm font-semibold">Refund method (Hinglish)
        <input name="refund_method_hinglish" defaultValue={settings.refund_method_hinglish || ""} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
      </label>
      <p className="text-sm text-steel">SMS stays off until DLT templates are approved.</p>
      <label className="block text-sm font-semibold">Max length per vehicle (cm, JSON or blank)
        <input name="vehicle_max_length_cm" defaultValue={settings.vehicle_max_length_cm || ""} placeholder='{"bike":180}' className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
      </label>
      <button className="h-11 rounded-lg bg-amber px-4 font-semibold text-navy">Save settings</button>
    </form>
    <section className="mt-6 max-w-3xl space-y-3 rounded-2xl border border-line bg-white p-4">
      <h2 className="font-semibold">Live order SLA alerts</h2>
      <p className="text-sm text-steel">Internal alerts for stuck live orders. Emails go only to staff lists. Customers never receive these. Status: {emailStatusLabel()}{smtpConfigured() ? "" : " · SMTP env missing"}.</p>
      <form action={saveSlaSettingsAction} className="space-y-3">
        <input type="hidden" name="cityId" value="0" />
        <input type="hidden" name="warehouseId" value="0" />
        <label className="flex gap-2 text-sm"><input type="checkbox" name="sla_alert_emails_enabled" defaultChecked={settings.sla_alert_emails_enabled === "true"} /> Send SLA alert emails</label>
        <p className="text-sm text-steel">Stays off until you turn it on. Without SMTP_HOST and ALERT_FROM_EMAIL the job logs a dry-run and does not send.</p>
        <label className="block text-sm font-semibold">Acknowledge pause (minutes)
          <input name="sla_ack_pause_minutes" defaultValue={settings.sla_ack_pause_minutes || "15"} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
        </label>
        <label className="block text-sm font-semibold">Digest when more than this many alerts fire in one tick
          <input name="sla_digest_cap" defaultValue={settings.sla_digest_cap || "5"} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
        </label>
        <label className="block text-sm font-semibold">Travel buffer before ETA (minutes)
          <input name="sla_travel_buffer_minutes" defaultValue={settings.sla_travel_buffer_minutes || "15"} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
        </label>
        <label className="block text-sm font-semibold">CC Support
          <input name="alert_cc_support" defaultValue={settings.alert_cc_support || ""} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" placeholder="support@conmart.in" />
        </label>
        <label className="block text-sm font-semibold">CC Sales
          <input name="alert_cc_sales" defaultValue={settings.alert_cc_sales || ""} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
        </label>
        <label className="block text-sm font-semibold">CC HO
          <input name="alert_cc_ho" defaultValue={settings.alert_cc_ho || ""} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
        </label>
        <label className="block text-sm font-semibold">Store manager emails
          <input name="alert_email_store_manager" defaultValue={settings.alert_email_store_manager || ""} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
        </label>
        <label className="block text-sm font-semibold">Warehouse emails
          <input name="alert_email_warehouse" defaultValue={settings.alert_email_warehouse || ""} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
        </label>
        <label className="block text-sm font-semibold">Dispatcher emails
          <input name="alert_email_dispatcher" defaultValue={settings.alert_email_dispatcher || ""} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
        </label>
        <label className="block text-sm font-semibold">Rider desk emails
          <input name="alert_email_rider" defaultValue={settings.alert_email_rider || ""} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
        </label>
        <label className="block text-sm font-semibold">Support role emails
          <input name="alert_email_support" defaultValue={settings.alert_email_support || ""} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
        </label>
        <label className="block text-sm font-semibold">HO emails
          <input name="alert_email_ho" defaultValue={settings.alert_email_ho || ""} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
        </label>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-steel">
                <th className="py-2">Rule</th>
                <th>On</th>
                <th>Minutes</th>
                <th>Roles</th>
                <th>Repeat</th>
                <th>Escalate after</th>
              </tr>
            </thead>
            <tbody>
              {SLA_RULE_KEYS.map((key) => {
                const rule = slaRules.find((row) => row.ruleKey === key);
                return (
                  <tr key={key} className="border-t border-line">
                    <td className="py-2 font-semibold">{SLA_RULE_COPY[key].title}</td>
                    <td><input type="checkbox" name={`${key}_enabled`} defaultChecked={rule?.enabled !== false} /></td>
                    <td><input name={`${key}_threshold`} defaultValue={String(rule?.thresholdMinutes ?? 0)} className="h-11 w-16 rounded-lg border border-line px-2" /></td>
                    <td><input name={`${key}_roles`} defaultValue={(rule?.responsibleRoles || []).join(",")} className="h-11 w-40 rounded-lg border border-line px-2" /></td>
                    <td><input name={`${key}_repeat`} defaultValue={String(rule?.repeatIntervalMinutes ?? 5)} className="h-11 w-16 rounded-lg border border-line px-2" /></td>
                    <td><input name={`${key}_escalate`} defaultValue={String(rule?.escalateAfterRepeats ?? 3)} className="h-11 w-16 rounded-lg border border-line px-2" /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-steel">These rows are the site-wide defaults. Use the override form for one city or warehouse.</p>
        <button className="h-11 rounded-lg bg-amber px-4 font-semibold text-navy">Save SLA alerts</button>
      </form>
      <form action={saveSlaOverrideAction} className="grid gap-2 border-t border-line pt-3 md:grid-cols-2">
        <label className="block text-sm font-semibold">Override city
          <select name="cityId" className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal">
            <option value="0">All cities</option>
            {cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">Override warehouse
          <select name="warehouseId" className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal">
            <option value="0">All warehouses</option>
            {warehouses.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">Rule
          <select name="ruleKey" className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal">
            {SLA_RULE_KEYS.map((key) => <option key={key} value={key}>{SLA_RULE_COPY[key].title}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked /> Enabled</label>
        <label className="block text-sm font-semibold">Minutes<input name="thresholdMinutes" defaultValue="5" className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" /></label>
        <label className="block text-sm font-semibold">Roles<input name="responsibleRoles" defaultValue="store_manager" className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" /></label>
        <label className="block text-sm font-semibold">Repeat minutes<input name="repeatIntervalMinutes" defaultValue="5" className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" /></label>
        <label className="block text-sm font-semibold">Escalate after<input name="escalateAfterRepeats" defaultValue="3" className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" /></label>
        <button className="h-11 rounded-lg bg-navy px-3 text-sm text-white md:col-span-2">Save city or warehouse override</button>
      </form>
    </section>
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
