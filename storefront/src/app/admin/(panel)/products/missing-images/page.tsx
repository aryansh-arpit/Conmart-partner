import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { missingImageReport } from "@/lib/finance-reports";

export default async function MissingImagesPage() {
  await requireStaff("products.read");
  const rows = missingImageReport();
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl">Missing images</h1>
      <p className="text-sm text-steel">{rows.length} products have no photo. Details and price are still shown with a placeholder.</p>
      <div className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full min-w-[32rem] text-left text-sm">
          <thead><tr className="border-b border-line"><th className="p-2">SKU</th><th>Name</th><th></th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-line">
                <td className="p-2">{row.sku || "—"}</td>
                <td>{row.name}</td>
                <td><Link className="underline" href={`/admin/products/${row.id}`}>Edit</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
