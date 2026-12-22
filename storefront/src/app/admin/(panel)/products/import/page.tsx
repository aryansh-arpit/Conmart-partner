import Link from "next/link";
import { notFound } from "next/navigation";
import { Tx } from "@/components/language";
import { adminFlash } from "@/components/admin-ui";
import { commitImportAction } from "@/lib/actions/admin-phase1";
import { loadImportRun } from "@/lib/admin-phase1";
import { requireStaff } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";

export default async function ImportPreviewPage({ searchParams }: { searchParams: Promise<{ run?: string; error?: string; ok?: string; imported?: string }> }) {
  await requireStaff("cities.manage");
  const query = await searchParams;
  const lang = await readStaffLang("admin");
  const run = loadImportRun(Number(query.run || 0));
  if (!run) notFound();
  const valid = run.preview.create + run.preview.update;
  const importedIds = (query.imported || "")
    .split(",")
    .map((value) => Number(value.trim()))
    .filter((id) => Number.isInteger(id) && id > 0);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="display text-3xl font-semibold sm:text-4xl"><Tx k="admin_import_preview" /></h1>
          <p className="text-sm text-steel">{run.filename} · {run.store?.name || t(lang, "admin_no_store")} · {run.status}</p>
        </div>
        <Link href="/admin/products" className="text-sm font-medium text-navy"><Tx k="admin_back_products" /></Link>
      </div>
      {query.error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-bad">{adminFlash(lang, query.error)}</p> : null}
      {query.ok ? <p className="rounded-xl bg-white px-3 py-2 text-sm">{adminFlash(lang, query.ok)}</p> : null}
      {run.status === "committed" ? (
        <p className="rounded-xl border border-line bg-white px-3 py-2 text-sm">
          <Link href={importedIds.length ? `/admin/product-analyzer?imported=${importedIds.join(",")}` : "/admin/product-analyzer"} className="font-medium text-navy">
            <Tx k="admin_analyze_imported" />
          </Link>
        </p>
      ) : null}
      <div className="grid grid-cols-3 gap-2">
        <Stat k="admin_create" value={run.preview.create} />
        <Stat k="admin_update" value={run.preview.update} />
        <Stat k="admin_errors" value={run.preview.errors} />
      </div>
      <div className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full min-w-[32rem] text-left text-sm">
          <thead className="border-b border-line"><tr><th className="p-2 font-medium"><Tx k="admin_row" /></th><th className="font-medium">SKU</th><th className="font-medium"><Tx k="name" /></th><th className="font-medium"><Tx k="admin_result" /></th></tr></thead>
          <tbody>
            {run.preview.lines.slice(0, 400).map((line) => (
              <tr key={line.line} className="border-b border-line">
                <td className="p-2">{line.line}</td>
                <td>{line.sku}</td>
                <td>{line.name}</td>
                <td className={line.action === "error" ? "text-bad" : ""}>{line.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {run.preview.lines.length > 400 ? <p className="text-sm text-steel"><Tx k="admin_first_400" /></p> : null}
      {run.status !== "committed" && valid > 0 ? (
        <form action={commitImportAction}>
          <input type="hidden" name="run" value={run.id} />
          <button className="h-11 rounded-lg bg-coral-dk px-4 font-medium text-white">{t(lang, "admin_import_valid", { n: valid, store: run.store?.name || "" })}</button>
        </form>
      ) : null}
      {run.status === "committed" ? <p className="text-sm">{run.summary}</p> : null}
    </div>
  );
}

function Stat({ k, value }: { k: "admin_create" | "admin_update" | "admin_errors"; value: number }) {
  return <div className="rounded-2xl border border-line bg-white p-3"><p className="text-xs text-steel"><Tx k={k} /></p><p className="text-2xl font-semibold">{value}</p></div>;
}
