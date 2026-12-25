import Link from "next/link";
import { notFound } from "next/navigation";
import { commitImportAction } from "@/lib/actions/admin-phase1";
import { loadImportRun } from "@/lib/admin-phase1";
import { requireStaff } from "@/lib/auth";

export default async function ImportPreviewPage({ searchParams }: { searchParams: Promise<{ run?: string; error?: string; ok?: string; imported?: string }> }) {
  await requireStaff("cities.manage");
  const query = await searchParams;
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
          <h1 className="display text-3xl sm:text-4xl">Import preview</h1>
          <p className="text-sm text-steel">{run.filename} · {run.store?.name || "No store"} · {run.status}</p>
        </div>
        <Link href="/admin/products" className="text-sm font-semibold text-navy">Back to products</Link>
      </div>
      {query.error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-bad">{query.error}</p> : null}
      {query.ok ? <p className="rounded-xl bg-white px-3 py-2 text-sm">{query.ok}</p> : null}
      {run.status === "committed" ? (
        <p className="rounded-xl border border-line bg-white px-3 py-2 text-sm">
          <Link href={importedIds.length ? `/admin/product-analyzer?imported=${importedIds.join(",")}` : "/admin/product-analyzer"} className="font-semibold text-navy">
            Analyze newly imported products →
          </Link>
        </p>
      ) : null}
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Create" value={run.preview.create} />
        <Stat label="Update" value={run.preview.update} />
        <Stat label="Errors" value={run.preview.errors} />
      </div>
      <div className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full min-w-[32rem] text-left text-sm">
          <thead className="border-b border-line"><tr><th className="p-2">Row</th><th>SKU</th><th>Name</th><th>Result</th></tr></thead>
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
      {run.preview.lines.length > 400 ? <p className="text-sm text-steel">Showing the first 400 rows. The import still uses every row.</p> : null}
      {run.status !== "committed" && valid > 0 ? (
        <form action={commitImportAction}>
          <input type="hidden" name="run" value={run.id} />
          <button className="h-11 rounded-lg bg-amber px-4 font-semibold text-navy">Import {valid} valid rows into {run.store?.name}</button>
        </form>
      ) : null}
      {run.status === "committed" ? <p className="text-sm">{run.summary}</p> : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return <div className="rounded-2xl border border-line bg-white p-3"><p className="text-xs text-steel">{label}</p><p className="text-2xl font-semibold">{value}</p></div>;
}
