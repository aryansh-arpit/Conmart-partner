import Link from "next/link";
import { placeCustomOrder } from "@/lib/actions/store";
import type { CustomConfig } from "@/lib/catalog-import";
import { customPrice, type CustomMeasure } from "@/lib/custom-pricing";
import { t, type Lang } from "@/lib/i18n";
import { translateFlash } from "@/lib/i18n/flash";
import { formatInr } from "@/lib/money";
import { shopContext } from "@/lib/shop-context";

function customError(lang: Lang, error: string) {
  if (error === "No rate is set.") return t(lang, "custom_no_rate");
  if (error === "This option has no confirmed rate. Request a quote.") return t(lang, "custom_unconfirmed");
  if (error === "Enter width and height in feet.") return t(lang, "custom_need_wh");
  if (error === "Enter the length in feet.") return t(lang, "custom_need_len");
  return translateFlash(lang, error);
}

export async function CustomBuilder({
  productId,
  slug,
  config,
  preset,
  error,
}: {
  productId: number;
  slug: string;
  config: CustomConfig;
  preset: { rate: string; width: string; height: string; length: string; sides: string };
  error?: string;
}) {
  const shop = await shopContext();
  const lang = shop.lang;
  const rate = config.rates.find((item) => item.code === preset.rate) || config.rates[0];
  const measure: CustomMeasure = config.measure === "frame3" && preset.sides === "4" ? "frame4" : config.measure;
  const priced = rate
    ? customPrice({
        enabled: config.formulaEnabled,
        measure,
        ratePaise: rate.ratePaise,
        widthFt: Number(preset.width) || config.sizes[0]?.widthFt || 0,
        heightFt: Number(preset.height) || config.sizes[0]?.heightFt || 0,
        lengthFt: Number(preset.length) || Number(preset.width) || config.sizes[0]?.widthFt || 0,
        addonsPaise: 0,
      })
    : { ok: false as const, error: "No rate is set." };
  const unit = config.measure === "area" ? "sq ft" : config.measure === "flat" ? "booking" : "running ft";
  return (
    <form action={placeCustomOrder} className="space-y-3 rounded-2xl border border-line bg-white p-4">
      <input type="hidden" name="productId" value={productId} />
      <p className="text-sm text-steel">{t(lang, "custom_note")} {config.confirmed ? t(lang, "custom_rates_ok") : t(lang, "custom_rates_default")}</p>
      <label className="block text-sm font-semibold">{t(lang, "custom_material")}
        <select name="rate" defaultValue={rate?.code} className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal">
          {config.rates.map((item) => (
            <option key={item.code} value={item.code}>{item.label} · {formatInr(item.ratePaise)} / {unit}</option>
          ))}
        </select>
      </label>
      {config.sizes.length ? (
        <div className="flex gap-2 overflow-x-auto">
          {config.sizes.map((size) => {
            const href = `/p/${slug}?rate=${encodeURIComponent(rate?.code || "")}&width=${size.widthFt}&height=${size.heightFt}&length=${size.widthFt}&sides=${preset.sides}`;
            const active = String(size.widthFt) === preset.width && String(size.heightFt) === (preset.height || "0");
            return <Link key={size.code} href={href} className={`shrink-0 rounded-full border px-3 py-2 text-xs font-semibold ${active ? "border-navy bg-navy text-white" : "border-line"}`}>{size.label}</Link>;
          })}
        </div>
      ) : null}
      {config.measure !== "flat" ? (
        <div className="grid grid-cols-2 gap-2">
          <label className="text-sm font-semibold">{config.measure === "length" ? t(lang, "custom_length") : t(lang, "custom_width")}
            <input name={config.measure === "length" ? "length" : "width"} defaultValue={preset.length || preset.width || String(config.sizes[0]?.widthFt || "")} inputMode="decimal" className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal" />
          </label>
          {config.measure === "length" ? null : (
            <label className="text-sm font-semibold">{t(lang, "custom_height")}
              <input name="height" defaultValue={preset.height || String(config.sizes[0]?.heightFt || "")} inputMode="decimal" className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal" />
            </label>
          )}
        </div>
      ) : null}
      {config.measure === "frame3" ? (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="sides" value="4" defaultChecked={preset.sides === "4"} /> {t(lang, "custom_frame4")}</label>
      ) : null}
      <p className="text-lg font-semibold">{priced.ok ? t(lang, "custom_estimate", { price: formatInr(priced.totalPaise) }) : customError(lang, priced.error)}</p>
      {priced.ok ? <p className="text-xs text-steel">{t(lang, "custom_gst_note", { qty: priced.measureQty, unit, rate: formatInr(rate?.ratePaise || 0) })}</p> : null}
      <label className="block text-sm font-semibold">{t(lang, "name")}
        <input name="name" required className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal" />
      </label>
      <label className="block text-sm font-semibold">{t(lang, "custom_mobile")}
        <input name="phone" required inputMode="tel" className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal" />
      </label>
      <label className="block text-sm font-semibold">{t(lang, "custom_site")}
        <input name="address" required className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal" />
      </label>
      <label className="block text-sm font-semibold">{t(lang, "custom_pin")}
        <input name="pincode" required inputMode="numeric" maxLength={6} className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal" />
      </label>
      <label className="block text-sm font-semibold">{t(lang, "custom_notes")}
        <input name="note" className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal" />
      </label>
      {error ? <p className="text-sm text-bad">{error === "closed" ? t(lang, "flash_orders_closed") : error === "pin" ? t(lang, "custom_err_pin") : error === "details" ? t(lang, "custom_err_details") : t(lang, "custom_err_rate")}</p> : null}
      <div className="grid gap-2 sm:grid-cols-2">
        <button name="intent" value="order" className="h-12 rounded-xl bg-coral-dk font-semibold text-white">{t(lang, "custom_order")}</button>
        <button name="intent" value="quote" className="h-12 rounded-xl border border-navy font-semibold text-navy">{t(lang, "custom_quote")}</button>
      </div>
    </form>
  );
}
