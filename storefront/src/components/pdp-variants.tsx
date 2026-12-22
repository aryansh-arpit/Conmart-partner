"use client";

import {
  findVariantForOptions,
  optionIsOutOfStock,
  visualSwatch,
  type PdpVariant,
  type VariantAxis,
  type VariantOptionMap,
} from "@/lib/pdp-variants";
import { storefrontImageSrc } from "@/lib/storefront-image";
import { useLang } from "@/components/language";

function SwatchMark({ value, axis, imageUrl }: { value: string; axis: VariantAxis; imageUrl?: string | null }) {
  const swatch = visualSwatch(value, axis.kind, imageUrl);
  if (swatch.kind === "image") {
    return (
      <span className="relative block h-9 w-9 overflow-hidden rounded-md border border-line bg-white" data-swatch="image">
        {/* Native img keeps tiny option thumbs crisp and avoids a second encode of studio photos. */}
        <img src={storefrontImageSrc(swatch.src)} alt={value} className="h-full w-full object-contain" />
      </span>
    );
  }
  if (swatch.kind === "color") {
    return (
      <span
        className="block h-6 w-6 rounded-full border"
        style={{ background: swatch.color, borderColor: swatch.border || "rgba(20,32,28,.18)" }}
        data-swatch="color"
        data-swatch-value={value}
      />
    );
  }
  if (swatch.kind === "finish") {
    return (
      <span
        className="block h-7 w-7 rounded-md border shadow-[inset_0_1px_0_rgba(255,255,255,.45)]"
        style={{ background: swatch.background, borderColor: swatch.border || "rgba(20,32,28,.16)" }}
        data-swatch="finish"
        data-swatch-value={value}
      />
    );
  }
  if (swatch.kind === "light") {
    return (
      <span
        className="block h-6 w-6 rounded-full border border-black/10"
        style={{ background: swatch.color, boxShadow: `0 0 0 3px ${swatch.glow}` }}
        data-swatch="light"
        data-swatch-value={value}
      />
    );
  }
  return null;
}

export function VariantSelector({
  axes,
  variants,
  selected,
  onSelect,
}: {
  axes: VariantAxis[];
  variants: PdpVariant[];
  selected: VariantOptionMap;
  onSelect: (axis: string, value: string) => void;
}) {
  const { t } = useLang();
  if (!axes.length) return null;
  return (
    <div className="mt-4 space-y-4" data-pdp-variants={axes.map((axis) => axis.label).join(",")}>
      {axes.map((axis) => {
        const chosen = selected[axis.key] || axis.values[0];
        return (
          <section key={axis.key}>
            <p className="text-sm font-semibold">
              {axis.label}: <span className="font-semibold text-navy">{chosen}</span>
            </p>
            <div className="mt-2 flex flex-wrap gap-2" role="listbox" aria-label={axis.label}>
              {axis.values.map((value) => {
                const active = value === chosen;
                const out = optionIsOutOfStock(variants, selected, axis.key, value);
                const match = findVariantForOptions(variants, { ...selected, [axis.key]: value });
                const imageUrl = match?.imageUrl || null;
                const showVisual = axis.kind === "finish" || axis.kind === "color" || axis.kind === "light" || Boolean(imageUrl);
                return (
                  <button
                    key={value}
                    type="button"
                    role="option"
                    aria-selected={active}
                    aria-label={`${axis.label} ${value}${out ? t("variant_oos") : ""}`}
                    data-variant-option={value}
                    data-variant-axis={axis.label}
                    data-out-of-stock={out ? "1" : "0"}
                    onClick={() => onSelect(axis.key, value)}
                    className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-semibold transition ${
                      active ? "border-navy bg-navy text-white" : "border-line bg-white text-ink"
                    } ${out ? "opacity-50 line-through" : ""}`}
                  >
                    {showVisual ? <SwatchMark value={value} axis={axis} imageUrl={imageUrl} /> : null}
                    <span>{value}</span>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
