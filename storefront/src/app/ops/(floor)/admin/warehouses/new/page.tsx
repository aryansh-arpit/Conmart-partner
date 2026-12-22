import { Tx } from "@/components/language";
import { ErrorBanner, PageMain, tapClass } from "@/components/ops/ui";
import { createWarehouseAction } from "@/lib/ops/admin-actions";
import { listCities } from "@/lib/ops/admin";
import { opsErrorText } from "@/lib/ops/errors";
import { requireOps } from "@/lib/ops/session";
import { readStaffLang } from "@/lib/lang-cookie";

export const dynamic = "force-dynamic";

export default async function NewWarehousePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireOps("admin");
  const lang = await readStaffLang("ops");
  const query = await searchParams;
  const cityRows = listCities();
  return (
    <PageMain>
      <h1 className="text-2xl font-semibold"><Tx k="ops_new_wh" /></h1>
      <ErrorBanner message={opsErrorText(query.error, lang)} />
      <form action={createWarehouseAction} className="space-y-4">
        <label className="block text-base font-medium">
          <Tx k="ops_city" />
          <select name="cityId" required className="mt-1 h-11 w-full rounded-xl border border-line bg-white px-3 text-base font-medium">
            {cityRows.map((city) => (
              <option key={city.id} value={city.id}>
                {city.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-base font-medium">
          <Tx k="ops_code" />
          <input name="code" required autoCapitalize="characters" className="mt-1 h-11 w-full rounded-xl border border-line px-4 text-base font-medium uppercase" />
        </label>
        <label className="block text-base font-medium">
          <Tx k="ops_name" />
          <input name="name" required className="mt-1 h-11 w-full rounded-xl border border-line px-4 text-base font-medium" />
        </label>
        <button className={tapClass("primary", "h-11 w-full text-base")}><Tx k="ops_make_wh" /></button>
      </form>
    </PageMain>
  );
}
