"use client";

import { useEffect, useMemo, useState } from "react";
import { Tx, useLang } from "@/components/language";
import type { MessageKey } from "@/lib/i18n";
import type { CatalogScanResult, ProductAnalysis } from "@/lib/catalog/product-analyzer";

type Mode = "single" | "queue";
type Tab = "all" | "CAN_GROUP_EXISTING" | "EXPANDABLE_MISSING_VARIANTS" | "review" | "STANDALONE" | "ALREADY_GROUPED";

const TABS: { id: Tab; label: MessageKey }[] = [
  { id: "all", label: "status_all" },
  { id: "CAN_GROUP_EXISTING", label: "admin_can_group" },
  { id: "EXPANDABLE_MISSING_VARIANTS", label: "admin_missing_variants" },
  { id: "review", label: "admin_needs_review" },
  { id: "STANDALONE", label: "admin_standalone" },
  { id: "ALREADY_GROUPED", label: "admin_already_grouped" },
];

const VERDICT_KEYS: Record<string, MessageKey> = {
  CAN_GROUP_EXISTING: "admin_can_group",
  EXPANDABLE_MISSING_VARIANTS: "admin_missing_variants",
  STANDALONE: "admin_standalone",
  ALREADY_GROUPED: "admin_already_grouped",
};

function badge(verdict: string): string {
  if (verdict === "CAN_GROUP_EXISTING") return "bg-emerald-50 text-emerald-800";
  if (verdict === "EXPANDABLE_MISSING_VARIANTS") return "bg-amber-50 text-amber-900";
  if (verdict === "ALREADY_GROUPED") return "bg-slate-100 text-slate-700";
  return "bg-white text-steel";
}

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error || "admin_request_failed");
  return body;
}

export function ProductAnalyzerDesk({ importedIds }: { importedIds: number[] }) {
  const { t } = useLang();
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
        setNotice(t("admin_researched_n", { n: payload.results.length }));
        await reload();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("admin_research_failed"));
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
      setNotice(t("admin_applied_n", { applied: payload.applied, created: payload.groupsCreated, updated: payload.groupsUpdated }));
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("admin_apply_failed"));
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
      setNotice(t("admin_drafts_n", { n: payload.created.length }));
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("admin_drafts_failed"));
    } finally {
      setBusy(false);
    }
  }

  const summary = scan?.summary;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="display text-3xl font-semibold sm:text-4xl"><Tx k="admin_nav_analyzer" /></h1>
          <p className="text-sm text-steel"><Tx k="admin_analyzer_help" /></p>
        </div>
        <div className="flex rounded-lg border border-line bg-white p-1 text-sm font-medium">
          <button className={`h-10 rounded-md px-3 ${mode === "single" ? "bg-navy text-white" : ""}`} onClick={() => setMode("single")}><Tx k="admin_analyze_single" /></button>
          <button className={`h-10 rounded-md px-3 ${mode === "queue" ? "bg-navy text-white" : ""}`} onClick={() => setMode("queue")}><Tx k="admin_catalog_queue" /></button>
        </div>
      </div>

      {loading && !summary ? <p className="text-sm text-steel"><Tx k="admin_scanning" /></p> : null}
      {summary ? (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
          <Kpi label="admin_total" value={summary.total} />
          <Kpi label="admin_can_group" value={summary.CAN_GROUP_EXISTING} />
          <Kpi label="admin_missing_variants" value={summary.EXPANDABLE_MISSING_VARIANTS} />
          <Kpi label="admin_needs_review" value={summary.needsReview} />
          <Kpi label="admin_standalone" value={summary.STANDALONE} />
          <Kpi label="admin_already_grouped" value={summary.ALREADY_GROUPED} />
        </div>
      ) : null}

      {error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-bad">{error === "admin_request_failed" ? t("admin_request_failed") : error}</p> : null}
      {notice ? <p className="rounded-xl bg-white px-3 py-2 text-sm">{notice}</p> : null}
      {importedIds.length ? <p className="text-sm text-steel">{t("admin_imported_n", { n: importedIds.length })}</p> : null}

      {mode === "single" ? (
        <section className="space-y-3 rounded-2xl border border-line bg-white p-3">
          <div className="grid gap-2 md:grid-cols-2">
            <label className="text-sm font-medium"><Tx k="admin_find_sku" />
              <input value={pickerQ} onChange={(event) => setPickerQ(event.target.value)} placeholder={t("admin_name_or_sku")} className="mt-1 h-11 w-full rounded-lg border border-line px-3 font-normal" />
            </label>
            <label className="text-sm font-medium"><Tx k="admin_existing_product" />
              <select value={productId} onChange={(event) => setProductId(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal">
                <option value="">{t("admin_choose_sku")}</option>
                {pickerRows.map((row) => (
                  <option key={row.id} value={row.id}>{row.sku} · {row.name}</option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium"><Tx k="admin_or_new_name" />
              <input value={draftName} onChange={(event) => setDraftName(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-line px-3 font-normal" />
            </label>
            <label className="text-sm font-medium"><Tx k="brand" />
              <input value={draftBrand} onChange={(event) => setDraftBrand(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-line px-3 font-normal" />
            </label>
            <label className="text-sm font-medium md:col-span-2"><Tx k="admin_description" />
              <textarea value={draftDescription} onChange={(event) => setDraftDescription(event.target.value)} className="mt-1 min-h-24 w-full rounded-lg border border-line px-3 py-2 font-normal" />
            </label>
          </div>
          <button
            disabled={busy}
            className="h-11 rounded-lg bg-navy px-4 text-sm font-medium text-white"
            onClick={() => {
              if (productId) research({ productId: Number(productId) });
              else research({ name: draftName, brand: draftBrand, description: draftDescription });
            }}
          >
            <Tx k="admin_research_web" />
          </button>
          {selected ? <AnalysisCard analysis={selected} busy={busy} onApply={() => selected.productId && apply({ productId: selected.productId })} onDrafts={() => selected.productId && createDrafts(selected.productId)} /> : null}
        </section>
      ) : (
        <section className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {TABS.map((item) => (
              <button key={item.id} className={`h-10 rounded-lg px-3 text-sm font-medium ${tab === item.id ? "bg-navy text-white" : "border border-line bg-white"}`} onClick={() => setTab(item.id)}>
                <Tx k={item.label} />
              </button>
            ))}
          </div>
          <div className="grid gap-2 md:grid-cols-4">
            <input value={q} onChange={(event) => setQ(event.target.value)} placeholder={t("admin_search_nsb")} className="h-11 rounded-lg border border-line px-3" />
            <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)} className="h-11 rounded-lg border border-line px-2">
              <option value="">{t("admin_all_categories")}</option>
              {(scan?.categories || []).map((category) => (
                <option key={category.id} value={category.id}>{category.parentId ? `– ${category.name}` : category.name}</option>
              ))}
            </select>
            <a className="inline-flex h-11 items-center justify-center rounded-lg border border-line bg-white text-sm font-medium" href={`/api/admin/product-analyzer?${query}&format=csv`}><Tx k="admin_export_csv" /></a>
            <button
              className="h-11 rounded-lg border border-line bg-white text-sm font-medium"
              disabled={busy}
              onClick={() => {
                const ids = importedIds.length ? importedIds : (scan?.rows || []).map((row) => row.productId).filter((id): id is number => Boolean(id)).slice(0, 10);
                research({ productIds: ids });
              }}
            >
              <Tx k="admin_analyze_batch" />
            </button>
          </div>
          <button
            className="h-11 rounded-lg bg-coral-dk px-4 text-sm font-medium text-white"
            disabled={busy}
            onClick={() => {
              if (!window.confirm(t("admin_approve_confirm"))) return;
              apply({ approveAllHighConfidence: true, productIds: importedIds.length ? importedIds : undefined });
            }}
          >
            <Tx k="admin_approve_all" />
          </button>
          <div className="overflow-x-auto rounded-2xl border border-line bg-white">
            <table className="w-full min-w-[52rem] text-left text-sm">
              <thead className="border-b border-line text-steel">
                <tr>
                  <th className="p-2 font-medium"><Tx k="admin_product" /></th>
                  <th className="p-2 font-medium"><Tx k="admin_verdict" /></th>
                  <th className="p-2 font-medium"><Tx k="admin_confidence" /></th>
                  <th className="p-2 font-medium"><Tx k="admin_category" /></th>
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
                    <td className="p-2"><span className={`rounded-full px-2 py-1 text-xs font-semibold ${badge(row.verdict)}`}>{VERDICT_KEYS[row.verdict] ? t(VERDICT_KEYS[row.verdict]) : row.verdict}</span></td>
                    <td className="p-2">{row.confidence}</td>
                    <td className="p-2">{row.suggestedSubCategory?.name || row.suggestedCategory?.name || row.categoryName || "—"}</td>
                    <td className="p-2">
                      <div className="flex flex-wrap gap-2">
                        <button className="h-10 font-medium text-navy" onClick={() => row.productId && research({ productId: row.productId })}><Tx k="admin_research_live" /></button>
                        <button className="h-10 font-medium text-navy" onClick={() => row.productId && apply({ productId: row.productId })}><Tx k="admin_approve_apply" /></button>
                        <button className="h-10 font-medium text-navy" onClick={() => row.productId && createDrafts(row.productId)}><Tx k="admin_create_drafts" /></button>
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

function Kpi({ label, value }: { label: MessageKey; value: number }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-3">
      <p className="text-xs text-steel"><Tx k={label} /></p>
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
  const { t } = useLang();
  return (
    <article className="space-y-3 rounded-2xl border border-line bg-paper p-3" data-analysis-card>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">{analysis.name}</h2>
        <span className={`rounded-full px-2 py-1 text-xs font-semibold ${badge(analysis.verdict)}`}>{VERDICT_KEYS[analysis.verdict] ? t(VERDICT_KEYS[analysis.verdict]) : analysis.verdict}</span>
        <span className="text-xs font-semibold uppercase text-steel">{analysis.confidence}</span>
        <span className="text-xs text-steel">{analysis.researchMode === "gemini" ? t("admin_live_research") : t("admin_rules_fallback")}</span>
      </div>
      <p className="text-sm">{analysis.reason}</p>
      <p className="text-sm"><span className="font-semibold"><Tx k="admin_suggested_cat" /></span> {analysis.suggestedCategory?.name || "—"}{analysis.suggestedSubCategory ? ` / ${analysis.suggestedSubCategory.name}` : ""}</p>
      <div>
        <h3 className="font-semibold"><Tx k="admin_extracted" /></h3>
        <dl className="mt-1 grid gap-1 sm:grid-cols-2">
          {Object.entries(analysis.attributes).map(([key, value]) => (
            <div key={key} className="rounded-lg bg-white px-2 py-1 text-sm"><span className="text-steel">{key}:</span> {value}</div>
          ))}
        </dl>
      </div>
      {analysis.matchingExistingProducts ? (
        <div className="rounded-xl border border-line bg-white p-3">
          <h3 className="font-semibold">{analysis.matchingExistingProducts.action === "extend" ? t("admin_extend_group") : t("admin_create_group")} · {analysis.matchingExistingProducts.title}</h3>
          <p className="text-xs text-steel">{t("admin_axes", { axes: analysis.matchingExistingProducts.axes.join(", ") || t("admin_axes_none") })}</p>
          <ul className="mt-2 space-y-1 text-sm">
            {analysis.matchingExistingProducts.members.map((member) => (
              <li key={member.productId}>{member.sku} · {member.name} · ₹{(member.pricePaise / 100).toFixed(0)} · {t("admin_stock_n", { n: member.qty })}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <div>
        <h3 className="font-semibold"><Tx k="admin_missing_market" /></h3>
        <ul className="mt-1 space-y-1 text-sm">
          {analysis.missingMarketVariants.map((variant) => (
            <li key={variant.name}>{variant.name} — {variant.reason}</li>
          ))}
        </ul>
      </div>
      {analysis.sources.length ? (
        <div>
          <h3 className="font-semibold"><Tx k="admin_sources" /></h3>
          <ul className="mt-1 space-y-1 text-sm">
            {analysis.sources.map((source) => (
              <li key={source.url}><a className="font-semibold text-navy underline" href={source.url} target="_blank" rel="noreferrer">{source.title}</a></li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button disabled={busy || !analysis.productId} className="h-11 rounded-lg bg-navy px-3 text-sm font-medium text-white" onClick={onApply}><Tx k="admin_approve_apply" /></button>
        <button disabled={busy || !analysis.productId} className="h-11 rounded-lg border border-line bg-white px-3 text-sm font-medium" onClick={onDrafts}><Tx k="admin_create_missing_drafts" /></button>
      </div>
    </article>
  );
}
