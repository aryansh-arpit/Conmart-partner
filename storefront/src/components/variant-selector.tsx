"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { StorefrontImage } from "@/components/storefront-image";
import { formatInr } from "@/lib/money";
import { findGroupMember, groupOptionAvailable, groupSiblingHrefs, type ProductGroupView } from "@/lib/product-group-view";
import { visualSwatch } from "@/lib/pdp-variants";
import { useLang } from "@/components/language";

function axisKind(axis: string): "pill" | "finish" | "colour" | "light" {
  const key = axis.toLowerCase();
  if (key.includes("temp") || key.includes("kelvin")) return "light";
  if (key.includes("colour") || key.includes("color") || key.includes("shade")) return "colour";
  if (key.includes("finish")) return "finish";
  return "pill";
}

export function ProductGroupSelector({ group, currentProductId }: { group: ProductGroupView; currentProductId: number }) {
  const { t } = useLang();
  const router = useRouter();
  const current = group.members.find((member) => member.productId === currentProductId) || group.members[0];
  const [query, setQuery] = useState("");
  const [sheet, setSheet] = useState<string | null>(null);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const selected = current?.options || {};
  const axes = group.axes.length ? group.axes : Object.keys(selected);
  const busy = pending || Boolean(pendingKey);

  useEffect(() => {
    for (const href of groupSiblingHrefs(group, currentProductId)) router.prefetch(href);
  }, [group, currentProductId, router]);

  useEffect(() => {
    setPendingKey(null);
  }, [currentProductId]);

  const go = (axis: string, value: string) => {
    const match = findGroupMember(group, { ...selected, [axis]: value }, currentProductId);
    if (!match?.slug || match.productId === currentProductId) return;
    setPendingKey(`${axis}:${value}`);
    startTransition(() => {
      router.push(`/p/${match.slug}`);
    });
  };

  return (
    <div className="mt-4 space-y-4" data-pdp-group={group.slug} aria-busy={busy || undefined}>
      {axes.map((axis) => {
        const kind = axisKind(axis);
        const values = [...new Set(group.members.map((member) => member.options[axis]).filter(Boolean))];
        const visible = kind === "colour" && values.length > 12 ? values.filter((value) => value.toLowerCase().includes(query.toLowerCase())) : values;
        const pendingValue = pendingKey?.startsWith(`${axis}:`) ? pendingKey.slice(axis.length + 1) : "";
        return (
          <section key={axis}>
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold">
                {axis}: <span className="font-semibold text-navy">{pendingValue || selected[axis] || values[0]}</span>
                {pendingValue ? <span className="ml-2 text-[11px] font-semibold text-steel">{t("updating")}</span> : null}
              </p>
              {kind === "colour" && values.length > 12 ? (
                <button type="button" className="text-xs font-semibold text-navy" onClick={() => setSheet(axis)}>
                  {t("shade_search")}
                </button>
              ) : null}
            </div>
            <div className={`mt-2 flex gap-2 ${kind === "colour" && values.length > 12 ? "overflow-x-auto pb-1" : "flex-wrap"}`}>
              {(sheet === axis ? visible : values).map((value) => {
                const member = findGroupMember(group, { ...selected, [axis]: value });
                const active = selected[axis] === value;
                const waiting = pendingValue === value;
                const available = groupOptionAvailable(group, selected, axis, value);
                const out = !member || member.qty <= 0;
                const swatch = visualSwatch(value, kind === "light" ? "light" : kind === "colour" ? "color" : kind === "finish" ? "finish" : "option");
                return (
                  <button
                    key={value}
                    type="button"
                    disabled={!available || busy}
                    onClick={() => go(axis, value)}
                    aria-pressed={active}
                    aria-busy={waiting || undefined}
                    className={`inline-flex min-h-11 items-center gap-2 rounded-[12px] border px-2.5 py-1.5 text-left text-sm font-semibold ${
                      waiting ? "border-navy bg-[#eef6f5] ring-2 ring-navy" : active ? "border-navy ring-2 ring-navy" : "border-line bg-white"
                    } ${!available || out ? "opacity-50" : ""} ${!available ? "line-through" : ""} ${busy && !waiting ? "opacity-70" : ""}`}
                    data-group-option={value}
                    data-option-pending={waiting ? "1" : "0"}
                  >
                    {kind === "pill" ? null : member?.image && (kind === "finish" || kind === "colour") ? (
                      <span className="relative h-10 w-10 overflow-hidden rounded-md border border-line bg-white">
                        <StorefrontImage src={member.image} alt={member.name || value} width={80} height={80} className="h-full w-full object-contain" />
                        {active ? <span className="absolute right-0 top-0 bg-navy px-1 text-[10px] text-white">✓</span> : null}
                      </span>
                    ) : kind === "colour" ? (
                      <span className="h-6 w-6 rounded-full border border-black/10" style={{ background: member?.swatchHex || (swatch.kind === "color" ? swatch.color : "#ddd") }} />
                    ) : swatch.kind === "finish" ? (
                      <span className="h-7 w-7 rounded-md border" style={{ background: swatch.background }} />
                    ) : swatch.kind === "light" ? (
                      <span className="h-5 w-5 rounded-full" style={{ background: swatch.color, boxShadow: `0 0 0 3px ${swatch.glow}` }} />
                    ) : null}
                    <span>
                      <span className="block">{value}</span>
                      {member && kind !== "pill" ? <span className="block text-[11px] font-medium text-steel">{formatInr(member.pricePaise)}</span> : null}
                      {waiting ? <span className="block text-[11px] font-medium text-navy">{t("loading")}</span> : out ? <span className="block text-[11px] text-steel">{t("out_of_stock")}</span> : null}
                    </span>
                  </button>
                );
              })}
            </div>
            {sheet === axis ? (
              <div className="mt-2 rounded-[12px] border border-line bg-white p-3">
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("shade_search_ph")} className="h-11 w-full rounded-lg border border-line px-3" />
                <button type="button" className="mt-2 text-sm font-semibold text-navy" onClick={() => setSheet(null)}>
                  {t("nav_close")}
                </button>
              </div>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

export function useGroupSelection(group: ProductGroupView | null, productId: number) {
  return useMemo(() => group?.members.find((member) => member.productId === productId) || null, [group, productId]);
}
