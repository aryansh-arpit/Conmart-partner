import { BarcodeWedge } from "@/components/ops/barcode-wedge";
import { ErrorBanner, PageMain, TapLink } from "@/components/ops/ui";
import { productsInCategory, searchOpsProducts } from "@/lib/ops/catalog";
import { opsErrorText } from "@/lib/ops/errors";
import { listRootCategories } from "@/lib/read";
import { requireOps } from "@/lib/ops/session";
import { tapClass } from "@/components/ops/ui";

export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] || "" : value || "";
}

export default async function LookupPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireOps("lookup");
  const query = await searchParams;
  const q = one(query.q).slice(0, 40);
  const cat = Number(one(query.cat)) || 0;
  const categories = listRootCategories();
  const hits = q ? searchOpsProducts(q) : cat ? productsInCategory(cat) : [];
  return (
    <PageMain>
      <h1 className="text-4xl font-extrabold">Stock dekho</h1>
      <ErrorBanner message={opsErrorText(one(query.error))} />
      <BarcodeWedge mode="lookup" />
      <form action="/ops/lookup" className="flex gap-2">
        <input
          name="q"
          defaultValue={q}
          placeholder="Naam ya SKU"
          className="h-14 min-w-0 flex-1 rounded-2xl border-2 border-black bg-white px-4 text-xl font-bold"
        />
        <button className={tapClass("primary")}>Dhundo</button>
      </form>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
        {categories.map((category) => (
          <TapLink key={category.id} href={`/ops/lookup?cat=${category.id}`} className="h-auto min-h-14 px-3 py-3 text-lg">
            {category.name}
          </TapLink>
        ))}
      </div>
      <div className="grid gap-2">
        {hits.map((hit) => (
          <TapLink key={hit.id} href={`/ops/lookup/${hit.id}`} className="h-auto min-h-14 w-full justify-start px-4 text-left text-lg">
            {hit.name}
            {hit.sku ? ` · ${hit.sku}` : ""}
            {hit.brand ? ` · ${hit.brand}` : ""}
          </TapLink>
        ))}
      </div>
      {q && !hits.length ? <p className="text-xl">Kuch nahi mila.</p> : null}
    </PageMain>
  );
}
