import { ErrorBanner, PageMain, tapClass } from "@/components/ops/ui";
import { createWarehouseAction } from "@/lib/ops/admin-actions";
import { listCities } from "@/lib/ops/admin";
import { opsErrorText } from "@/lib/ops/errors";
import { requireOps } from "@/lib/ops/session";

export const dynamic = "force-dynamic";

export default async function NewWarehousePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireOps("admin");
  const query = await searchParams;
  const cityRows = listCities();
  return (
    <PageMain>
      <h1 className="text-4xl font-extrabold">Naya warehouse</h1>
      <ErrorBanner message={opsErrorText(query.error)} />
      <form action={createWarehouseAction} className="space-y-4">
        <label className="block text-xl font-bold">
          City
          <select name="cityId" required className="mt-1 h-14 w-full rounded-2xl border-2 border-black bg-white px-3 text-xl font-bold">
            {cityRows.map((city) => (
              <option key={city.id} value={city.id}>
                {city.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xl font-bold">
          Code
          <input name="code" required autoCapitalize="characters" className="mt-1 h-14 w-full rounded-2xl border-2 border-black px-4 text-2xl font-bold uppercase" />
        </label>
        <label className="block text-xl font-bold">
          Naam
          <input name="name" required className="mt-1 h-14 w-full rounded-2xl border-2 border-black px-4 text-2xl font-bold" />
        </label>
        <button className={tapClass("primary", "h-16 w-full text-2xl")}>Warehouse banao</button>
      </form>
    </PageMain>
  );
}
