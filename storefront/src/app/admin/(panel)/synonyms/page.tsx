import { deleteCustomSynonymAction, saveCustomSynonymAction } from "@/lib/actions/synonyms";
import { requireStaff } from "@/lib/auth";
import { bootstrap } from "@/lib/bootstrap";
import { BUILTIN_SYNONYM_GROUPS, catalogSearchPrompt } from "@/lib/search-synonyms";
import { listCustomSynonymGroups } from "@/lib/search-synonym-store";
import { suggestCatalog } from "@/lib/search-suggest";

export default async function SynonymsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; q?: string }> }) {
  await requireStaff("settings.manage");
  bootstrap();
  const { ok, error, q } = await searchParams;
  const custom = listCustomSynonymGroups();
  const query = (q || "").trim();
  const preview = query ? suggestCatalog(query, "lucknow", { limit: 8 }) : null;
  return (
    <div className="space-y-5">
      <div>
        <h1 className="display text-4xl">Search Synonyms</h1>
        <p className="mt-1 max-w-3xl text-sm text-steel">
          Built-in Hindi, Hinglish, and Lucknow trade names expand shop search, the mobile search API, and the Help chat.
          Add a local term here and it is stored in settings as <code>search_custom_synonyms</code>. No schema change is required.
        </p>
      </div>
      {ok ? <p className="text-sm">{ok}</p> : null}
      {error ? <p className="text-sm text-bad">{error}</p> : null}

      <section className="rounded-2xl border border-line bg-white p-4">
        <h2 className="font-semibold">Test a search phrase</h2>
        <form action="/admin/synonyms" className="mt-2 flex flex-wrap gap-2">
          <input name="q" defaultValue={query} placeholder="commode hai kya?" className="h-11 min-w-[220px] flex-1 rounded-lg border border-line px-3" />
          <button className="h-11 rounded-lg bg-navy px-4 text-sm font-semibold text-white">Test search</button>
        </form>
        {preview ? (
          <div className="mt-3 space-y-2 text-sm">
            <p><span className="font-semibold">Cleaned query:</span> {preview.cleanedQuery || "—"}</p>
            <p><span className="font-semibold">Expanded terms:</span> {preview.expandedTerms.join(", ") || "—"}</p>
            <p className="font-semibold">{preview.total} matching product{preview.total === 1 ? "" : "s"}</p>
            {preview.products.map((product) => (
              <p key={product.id}>{product.title} · {product.brand}</p>
            ))}
            {!preview.products.length ? <p className="text-steel">No products matched.</p> : null}
          </div>
        ) : null}
      </section>

      <section className="rounded-2xl border border-line bg-white p-4">
        <h2 className="font-semibold">Add or edit a custom Lucknow term</h2>
        <p className="mt-1 text-sm text-steel">Enter at least two equivalent words or phrases, separated by commas. Example: <code>lota, health faucet, jet spray</code>.</p>
        <form action={saveCustomSynonymAction} className="mt-3 grid gap-2">
          <input type="hidden" name="id" value="" />
          <textarea name="terms" required placeholder="local name, catalog name" className="min-h-20 rounded-lg border border-line p-2" />
          <button className="h-11 w-fit rounded-lg bg-amber px-4 font-semibold text-navy">Save custom group</button>
        </form>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Custom groups</h2>
        {!custom.length ? <p className="text-sm text-steel">No custom groups yet.</p> : null}
        {custom.map((group) => (
          <div key={group.id} className="rounded-2xl border border-line bg-white p-3">
            <form action={saveCustomSynonymAction} className="grid gap-2">
              <input type="hidden" name="id" value={group.id} />
              <textarea name="terms" defaultValue={group.terms.join(", ")} className="min-h-16 rounded-lg border border-line p-2" />
              <div className="flex gap-2">
                <button className="h-11 rounded-lg bg-navy px-3 text-sm text-white">Update</button>
              </div>
            </form>
            <form action={deleteCustomSynonymAction} className="mt-2">
              <input type="hidden" name="id" value={group.id} />
              <button className="h-11 rounded-lg border border-bad px-3 text-sm text-bad">Delete</button>
            </form>
          </div>
        ))}
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Built-in groups</h2>
        <p className="text-sm text-steel">{catalogSearchPrompt()}</p>
        {BUILTIN_SYNONYM_GROUPS.map((group) => (
          <div key={group.id} className="rounded-2xl border border-line bg-white p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-steel">{group.id}</p>
            <p className="mt-1 text-sm">{group.terms.join(" · ")}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
