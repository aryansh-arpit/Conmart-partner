import Link from "next/link";
import { placeCustomOrder } from "@/lib/actions/store";
import type { CustomConfig } from "@/lib/catalog-import";
import { customPrice, type CustomMeasure } from "@/lib/custom-pricing";
import { formatInr } from "@/lib/money";

export function CustomBuilder({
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
      <p className="text-sm text-steel">Made to order. Not part of the pincode delivery aim. Fitting is extra. {config.confirmed ? "Rates are confirmed." : "These are default rates and must be confirmed before you rely on them."}</p>
      <label className="block text-sm font-semibold">Material / option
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
          <label className="text-sm font-semibold">{config.measure === "length" ? "Length (ft)" : "Width (ft)"}
            <input name={config.measure === "length" ? "length" : "width"} defaultValue={preset.length || preset.width || String(config.sizes[0]?.widthFt || "")} inputMode="decimal" className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal" />
          </label>
          {config.measure === "length" ? null : (
            <label className="text-sm font-semibold">Height (ft)
              <input name="height" defaultValue={preset.height || String(config.sizes[0]?.heightFt || "")} inputMode="decimal" className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal" />
            </label>
          )}
        </div>
      ) : null}
      {config.measure === "frame3" ? (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="sides" value="4" defaultChecked={preset.sides === "4"} /> 4-sided frame (with sill)</label>
      ) : null}
      <p className="text-lg font-semibold">{priced.ok ? `Estimate ${formatInr(priced.totalPaise)}` : priced.error}</p>
      {priced.ok ? <p className="text-xs text-steel">{priced.measureQty} {unit} × {formatInr(rate?.ratePaise || 0)}. GST included. The server recalculates this when you submit.</p> : null}
      <label className="block text-sm font-semibold">Name
        <input name="name" required className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal" />
      </label>
      <label className="block text-sm font-semibold">Mobile
        <input name="phone" required inputMode="tel" className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal" />
      </label>
      <label className="block text-sm font-semibold">Site address
        <input name="address" required className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal" />
      </label>
      <label className="block text-sm font-semibold">Lucknow pincode
        <input name="pincode" required inputMode="numeric" maxLength={6} className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal" />
      </label>
      <label className="block text-sm font-semibold">Notes
        <input name="note" className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal" />
      </label>
      {error ? <p className="text-sm text-bad">{error === "closed" ? "Conmart is not accepting new orders right now. You can keep browsing, and anything in your cart stays saved." : error === "pin" ? "That pincode is not open for delivery." : error === "details" ? "Add a name, mobile and address." : "Choose a rate and a size."}</p> : null}
      <div className="grid gap-2 sm:grid-cols-2">
        <button name="intent" value="order" className="h-12 rounded-xl bg-amber font-semibold text-navy">Order this estimate (COD)</button>
        <button name="intent" value="quote" className="h-12 rounded-xl border border-navy font-semibold text-navy">Request a quote</button>
      </div>
    </form>
  );
}
