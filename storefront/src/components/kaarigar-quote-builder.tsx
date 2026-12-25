"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { formatInr } from "@/lib/money";
import { kaarigarText, type KaarigarLang } from "@/lib/kaarigar-copy";

type Hit = { id: number; slug: string; title: string; brand: string; pricePaise: number; variantId?: number; qty?: number };
type Line = { variantId: number; name: string; qty: number; unitPaise: number };

export function KaarigarQuoteBuilder({ lang, discountBps }: { lang: KaarigarLang; discountBps: number }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [siteNote, setSiteNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const subtotal = useMemo(() => lines.reduce((sum, line) => sum + line.unitPaise * line.qty, 0), [lines]);
  const discount = Math.round((subtotal * discountBps) / 10000);

  async function search(value: string) {
    setQ(value);
    if (value.trim().length < 2) {
      setHits([]);
      return;
    }
    const response = await fetch(`/api/v1/kaarigar/search?q=${encodeURIComponent(value)}&city=lucknow`, { credentials: "include" });
    const body = await response.json();
    setHits(body?.data?.products || []);
  }

  function add(hit: Hit) {
    const variantId = hit.variantId || hit.id;
    setLines((current) => {
      const existing = current.find((line) => line.variantId === variantId);
      if (existing) return current.map((line) => (line.variantId === variantId ? { ...line, qty: line.qty + 1 } : line));
      return [...current, { variantId, name: hit.title, qty: 1, unitPaise: hit.pricePaise }];
    });
  }

  async function save() {
    setSaving(true);
    setError("");
    const response = await fetch("/api/v1/kaarigar/quotes", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        items: lines.map((line) => ({ variantId: line.variantId, qty: line.qty })),
        customerName,
        customerPhone,
        siteNote,
        city: "lucknow",
      }),
    });
    const body = await response.json();
    setSaving(false);
    if (!body?.ok) {
      setError(body?.error?.message || "Could not save the quote.");
      return;
    }
    router.push(`/kaarigar/quotes/${body.data.quote.id}`);
    router.refresh();
  }

  return (
    <div className="space-y-3" data-testid="kaarigar-quote-builder">
      <input value={q} onChange={(event) => void search(event.target.value)} placeholder={kaarigarText(lang, "search")} className="h-12 w-full rounded-xl border border-line bg-white px-3" />
      <ul className="space-y-2">
        {hits.map((hit) => (
          <li key={`${hit.id}-${hit.variantId || 0}`} className="flex items-center justify-between gap-2 rounded-xl bg-white p-3">
            <div>
              <p className="font-medium">{hit.title}</p>
              <p className="text-sm text-steel">{formatInr(hit.pricePaise)}</p>
            </div>
            <button type="button" onClick={() => add(hit)} className="h-10 rounded-lg bg-navy px-3 text-sm text-white">{kaarigarText(lang, "add")}</button>
          </li>
        ))}
      </ul>
      <ul className="space-y-2">
        {lines.map((line) => (
          <li key={line.variantId} className="flex items-center justify-between gap-2 rounded-xl bg-white p-3">
            <div>
              <p className="font-medium">{line.name}</p>
              <p className="text-sm text-steel">{formatInr(line.unitPaise)}</p>
            </div>
            <input
              type="number"
              min={1}
              value={line.qty}
              onChange={(event) => setLines((current) => current.map((row) => (row.variantId === line.variantId ? { ...row, qty: Math.max(1, Number(event.target.value) || 1) } : row)))}
              className="h-10 w-16 rounded-lg border border-line px-2"
            />
          </li>
        ))}
      </ul>
      <input value={customerName} onChange={(event) => setCustomerName(event.target.value)} placeholder={kaarigarText(lang, "customerName")} className="h-11 w-full rounded-xl border border-line bg-white px-3" />
      <input value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} placeholder={kaarigarText(lang, "customerPhone")} className="h-11 w-full rounded-xl border border-line bg-white px-3" />
      <input value={siteNote} onChange={(event) => setSiteNote(event.target.value)} placeholder={kaarigarText(lang, "siteNote")} className="h-11 w-full rounded-xl border border-line bg-white px-3" />
      <div className="rounded-2xl bg-white p-3 text-sm">
        <p className="flex justify-between"><span>{kaarigarText(lang, "subtotal")}</span><span>{formatInr(subtotal)}</span></p>
        <p className="flex justify-between"><span>{kaarigarText(lang, "discountLine")}</span><span>-{formatInr(discount)}</span></p>
        <p className="flex justify-between font-semibold"><span>{kaarigarText(lang, "afterDiscount")}</span><span>{formatInr(subtotal - discount)}</span></p>
        <p className="mt-2 text-xs text-steel">{kaarigarText(lang, "deliveryNote")}</p>
      </div>
      {error ? <p className="text-sm text-bad">{error}</p> : null}
      <button type="button" disabled={!lines.length || saving} onClick={() => void save()} className="h-12 w-full rounded-xl bg-amber font-semibold text-navy disabled:opacity-60">{kaarigarText(lang, "save")}</button>
    </div>
  );
}
