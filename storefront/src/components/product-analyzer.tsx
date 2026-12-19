"use client";

import { useEffect, useMemo, useState } from "react";
import type { CatalogScanResult, ProductAnalysis } from "@/lib/catalog/product-analyzer";

type Mode = "single" | "queue";
type Tab = "all" | "CAN_GROUP_EXISTING" | "EXPANDABLE_MISSING_VARIANTS" | "review" | "STANDALONE" | "ALREADY_GROUPED";

const TABS: { id: Tab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "CAN_GROUP_EXISTING", label: "Can Group Now" },
  { id: "EXPANDABLE_MISSING_VARIANTS", label: "Missing Variants" },
  { id: "review", label: "Needs Review" },
  { id: "STANDALONE", label: "Standalone" },
  { id: "ALREADY_GROUPED", label: "Already Grouped" },
];

function badge(verdict: string): string {
  if (verdict === "CAN_GROUP_EXISTING") return "bg-emerald-50 text-emerald-800";
  if (verdict === "EXPANDABLE_MISSING_VARIANTS") return "bg-amber-50 text-amber-900";
  if (verdict === "ALREADY_GROUPED") return "bg-slate-100 text-slate-700";
  return "bg-white text-steel";
}

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error || "Request failed");
  return body;
}

export function ProductAnalyzerDesk({ importedIds }: { importedIds: number[] }) {
  const [mode, setMode] = useState<Mode>(importedIds.length ? "queue" : "queue");
  const [scan, setScan] = useState<CatalogScanResult | null>(null);
  const [tab, setTab] = useState<Tab>("all");
  const [categoryId, setCategoryId] = useState("");
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<ProductAnalysis | null>(null);
  const [productId, setProductId] = useState("");
  const [draftName, setDraftName] = useState("");
  const [draftBrand, setDraftBrand] = useState("");
  const [draftDescription, setDraftDescription] = useState("");
  const [pickerQ, setPickerQ] = useState("");
  const [pickerRows, setPickerRows] = useState<{ id: number; sku: string; name: string; brand: string }[]>([]);
  const [loading, setLoading] = useState(true);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (tab === "review") params.set("confidence", "review");
    else if (tab !== "all") params.set("verdict", tab);
    if (categoryId) params.set("categoryId", categoryId);
    if (q) params.set("q", q);
    if (importedIds.length) params.set("imported", importedIds.join(","));
    params.set("limit", "50");
    return params.toString();
  }, [tab, categoryId, q, importedIds]);

  async function reload() {
    setLoading(true);
    const response = await fetch(`/api/admin/product-analyzer?${query}`, { cache: "no-store" });
    setScan(await readJson<CatalogScanResult>(response));
    setLoading(false);
  }

  useEffect(() => {
    reload().catch((err: Error) => {
      setError(err.message);
      setLoading(false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      fetch(`/api/admin/product-analyzer?picker=1&q=${encodeURIComponent(pickerQ)}&limit=30`, { cache: "no-store" })
        .then((response) => readJson<{ products: { id: number; sku: string; name: string; brand: string }[] }>(response))
        .then((payload) => setPickerRows(payload.products))
        .catch((err: Error) => setError(err.message));
    }, 150);
    return () => window.clearTimeout(handle);
  }, [pickerQ]);

  async function research(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/product-analyzer/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await readJson<{ result?: ProductAnalysis; results?: ProductAnalysis[] }>(response);
      if (payload.result) {
        setSelected(payload.result);
        setMode("single");
      } else if (payload.results?.[0]) {
        setSelected(payload.results[0]);
        setNotice(`Researched ${payload.results.length} products. Open a row to review each card.`);
        await reload();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Research failed");
    } finally {
      setBusy(false);
    }
  }

  async function apply(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/product-analyzer/apply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await readJson<{ applied: number; groupsCreated: number; groupsUpdated: number; backupPath: string | null }>(response);
      setNotice(`Applied ${payload.applied} proposal(s). Created ${payload.groupsCreated} group(s), updated ${payload.groupsUpdated}.`);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Apply failed");
    } finally {
      setBusy(false);
    }
  }

  async function createDrafts(id: number) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/product-analyzer/create-drafts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ productId: id }),
      });
      const payload = await readJson<{ created: { sku: string }[] }>(response);
      setNotice(`Created ${payload.created.length} disabled draft SKU(s). Add price, MRP, stock, and image before enabling.`);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create drafts");
    } finally {
      setBusy(false);
    }
  }

  const summary = scan?.summary;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="display text-3xl sm:text-4xl">Product Analyzer</h1>
          <p className="text-sm text-steel">Group sibling SKUs, map categories, and research missing India-market variants.</p>
        </div>
        <div className="flex rounded-lg border border-line bg-white p-1 text-sm font-semibold">
          <button className={`h-10 rounded-md px-3 ${mode === "single" ? "bg-navy text-white" : ""}`} onClick={() => setMode("single")}>Analyze Single / New Product</button>
          <button className={`h-10 rounded-md px-3 ${mode === "queue" ? "bg-navy text-white" : ""}`} onClick={() => setMode("queue")}>Catalog & Batch Queue</button>
        </div>
      </div>

      {loading && !summary ? <p className="text-sm text-steel">Scanning the catalog…</p> : null}
      {summary ? (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
          <Kpi label="Total" value={summary.total} />
          <Kpi label="Can Group Now" value={summary.CAN_GROUP_EXISTING} />
          <Kpi label="Missing Variants" value={summary.EXPANDABLE_MISSING_VARIANTS} />
          <Kpi label="Needs Review" value={summary.needsReview} />
          <Kpi label="Standalone" value={summary.STANDALONE} />
          <Kpi label="Already Grouped" value={summary.ALREADY_GROUPED} />
        </div>
      ) : null}

      {error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-bad">{error}</p> : null}
      {notice ? <p className="rounded-xl bg-white px-3 py-2 text-sm">{notice}</p> : null}
      {importedIds.length ? <p className="text-sm text-steel">Showing {importedIds.length} newly imported product(s).</p> : null}

      {mode === "single" ? (
        <section className="space-y-3 rounded-2xl border border-line bg-white p-3">
          <div className="grid gap-2 md:grid-cols-2">
            <label className="text-sm font-semibold">Find an existing SKU
              <input value={pickerQ} onChange={(event) => setPickerQ(event.target.value)} placeholder="Name or SKU" className="mt-1 h-11 w-full rounded-lg border border-line px-3 font-normal" />
            </label>
            <label className="text-sm font-semibold">Existing product
              <select value={productId} onChange={(event) => setProductId(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal">
                <option value="">Choose a SKU</option>
                {pickerRows.map((row) => (
                  <option key={row.id} value={row.id}>{row.sku} · {row.name}</option>
                ))}
              </select>
            </label>
            <label className="text-sm font-semibold">Or type a new product name
              <input value={draftName} onChange={(event) => setDraftName(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-line px-3 font-normal" />
            </label>
            <label className="text-sm font-semibold">Brand
              <input value={draftBrand} onChange={(event) => setDraftBrand(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-line px-3 font-normal" />
            </label>
            <label className="text-sm font-semibold md:col-span-2">Description
              <textarea value={draftDescription} onChange={(event) => setDraftDescription(event.target.value)} className="mt-1 min-h-24 w-full rounded-lg border border-line px-3 py-2 font-normal" />
            </label>
          </div>
          <button
            disabled={busy}
            className="h-11 rounded-lg bg-navy px-4 text-sm font-semibold text-white"
            onClick={() => {
              if (productId) research({ productId: Number(productId) });
              else research({ name: draftName, brand: draftBrand, description: draftDescription });
            }}
          >
            Research Live on Web
          </button>
          {selected ? <AnalysisCard analysis={selected} busy={busy} onApply={() => selected.productId && apply({ productId: selected.productId })} onDrafts={() => selected.productId && createDrafts(selected.productId)} /> : null}
        </section>
      ) : (
        <section className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {TABS.map((item) => (
              <button key={item.id} className={`h-10 rounded-lg px-3 text-sm font-semibold ${tab === item.id ? "bg-navy text-white" : "border border-line bg-white"}`} onClick={() => setTab(item.id)}>
                {item.label}
              </button>
            ))}
          </div>
          <div className="grid gap-2 md:grid-cols-4">
            <input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search name, SKU, brand" className="h-11 rounded-lg border border-line px-3" />
            <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)} className="h-11 rounded-lg border border-line px-2">
              <option value="">All categories</option>
              {(scan?.categories || []).map((category) => (
                <option key={category.id} value={category.id}>{category.parentId ? `– ${category.name}` : category.name}</option>
              ))}
            </select>
            <a className="inline-flex h-11 items-center justify-center rounded-lg border border-line bg-white text-sm font-semibold" href={`/api/admin/product-analyzer?${query}&format=csv`}>Export CSV</a>
            <button
              className="h-11 rounded-lg border border-line bg-white text-sm font-semibold"
              disabled={busy}
              onClick={() => {
                const ids = importedIds.length ? importedIds : (scan?.rows || []).map((row) => row.productId).filter((id): id is number => Boolean(id)).slice(0, 10);
                research({ productIds: ids });
              }}
            >
              Analyze Selected Category / Newly Imported
            </button>
          </div>
          <button
            className="h-11 rounded-lg bg-amber px-4 text-sm font-semibold text-navy"
            disabled={busy}
            onClick={() => {
              if (!window.confirm("Approve all high-confidence grouping proposals? A database backup is taken first.")) return;
              apply({ approveAllHighConfidence: true, productIds: importedIds.length ? importedIds : undefined });
            }}
          >
            Approve All High-Confidence
          </button>
          <div className="overflow-x-auto rounded-2xl border border-line bg-white">
            <table className="w-full min-w-[52rem] text-left text-sm">
              <thead className="border-b border-line text-steel">
                <tr>
                  <th className="p-2">Product</th>
                  <th className="p-2">Verdict</th>
                  <th className="p-2">Confidence</th>
                  <th className="p-2">Category</th>
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody>
                {(scan?.rows || []).map((row) => (
                  <tr key={row.productId || row.sku} className="border-b border-line align-top">
                    <td className="p-2">
                      <p className="font-semibold">{row.name}</p>
                      <p className="text-xs text-steel">{row.sku}{row.brand ? ` · ${row.brand}` : ""}</p>
                      <p className="mt-1 text-xs text-steel">{row.reason}</p>
                    </td>
                    <td className="p-2"><span className={`rounded-full px-2 py-1 text-xs font-semibold ${badge(row.verdict)}`}>{row.verdict}</span></td>
                    <td className="p-2">{row.confidence}</td>
                    <td className="p-2">{row.suggestedSubCategory?.name || row.suggestedCategory?.name || row.categoryName || "—"}</td>
                    <td className="p-2">
                      <div className="flex flex-wrap gap-2">
                        <button className="h-10 font-semibold text-navy" onClick={() => row.productId && research({ productId: row.productId })}>Research Live</button>
                        <button className="h-10 font-semibold text-navy" onClick={() => row.productId && apply({ productId: row.productId })}>Approve & Apply</button>
                        <button className="h-10 font-semibold text-navy" onClick={() => row.productId && createDrafts(row.productId)}>Create Drafts</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {selected ? <AnalysisCard analysis={selected} busy={busy} onApply={() => selected.productId && apply({ productId: selected.productId })} onDrafts={() => selected.productId && createDrafts(selected.productId)} /> : null}
        </section>
      )}
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-3">
      <p className="text-xs text-steel">{label}</p>
      <p className="text-2xl font-semibold">{value}</p>
    </div>
  );
}

function AnalysisCard({
  analysis,
  busy,
  onApply,
  onDrafts,
}: {
  analysis: ProductAnalysis;
  busy: boolean;
  onApply: () => void;
  onDrafts: () => void;
}) {
  return (
    <article className="space-y-3 rounded-2xl border border-line bg-paper p-3" data-analysis-card>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">{analysis.name}</h2>
        <span className={`rounded-full px-2 py-1 text-xs font-semibold ${badge(analysis.verdict)}`}>{analysis.verdict}</span>
        <span className="text-xs font-semibold uppercase text-steel">{analysis.confidence}</span>
        <span className="text-xs text-steel">{analysis.researchMode === "gemini" ? "Live web research" : "Rules fallback"}</span>
      </div>
      <p className="text-sm">{analysis.reason}</p>
      <p className="text-sm"><span className="font-semibold">Suggested category:</span> {analysis.suggestedCategory?.name || "—"}{analysis.suggestedSubCategory ? ` / ${analysis.suggestedSubCategory.name}` : ""}</p>
      <div>
        <h3 className="font-semibold">Extracted attributes</h3>
        <dl className="mt-1 grid gap-1 sm:grid-cols-2">
          {Object.entries(analysis.attributes).map(([key, value]) => (
            <div key={key} className="rounded-lg bg-white px-2 py-1 text-sm"><span className="text-steel">{key}:</span> {value}</div>
          ))}
        </dl>
      </div>
      {analysis.matchingExistingProducts ? (
        <div className="rounded-xl border border-line bg-white p-3">
          <h3 className="font-semibold">{analysis.matchingExistingProducts.action === "extend" ? "Extend existing group" : "Create group"} · {analysis.matchingExistingProducts.title}</h3>
          <p className="text-xs text-steel">Axes: {analysis.matchingExistingProducts.axes.join(", ") || "none"}</p>
          <ul className="mt-2 space-y-1 text-sm">
            {analysis.matchingExistingProducts.members.map((member) => (
              <li key={member.productId}>{member.sku} · {member.name} · ₹{(member.pricePaise / 100).toFixed(0)} · stock {member.qty}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <div>
        <h3 className="font-semibold">Missing market variants</h3>
        <ul className="mt-1 space-y-1 text-sm">
          {analysis.missingMarketVariants.map((variant) => (
            <li key={variant.name}>{variant.name} — {variant.reason}</li>
          ))}
        </ul>
      </div>
      {analysis.sources.length ? (
        <div>
          <h3 className="font-semibold">Sources</h3>
          <ul className="mt-1 space-y-1 text-sm">
            {analysis.sources.map((source) => (
              <li key={source.url}><a className="font-semibold text-navy underline" href={source.url} target="_blank" rel="noreferrer">{source.title}</a></li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button disabled={busy || !analysis.productId} className="h-11 rounded-lg bg-navy px-3 text-sm font-semibold text-white" onClick={onApply}>Approve & Apply</button>
        <button disabled={busy || !analysis.productId} className="h-11 rounded-lg border border-line bg-white px-3 text-sm font-semibold" onClick={onDrafts}>Create Missing Variant Drafts</button>
      </div>
    </article>
  );
}
