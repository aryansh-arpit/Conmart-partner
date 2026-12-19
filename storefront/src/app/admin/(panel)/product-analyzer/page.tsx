import { ProductAnalyzerDesk } from "@/components/product-analyzer";
import { requireStaff } from "@/lib/auth";

export default async function ProductAnalyzerPage({ searchParams }: { searchParams: Promise<{ imported?: string }> }) {
  await requireStaff("products.read");
  const query = await searchParams;
  const importedIds = (query.imported || "")
    .split(",")
    .map((value) => Number(value.trim()))
    .filter((id) => Number.isInteger(id) && id > 0);
  return <ProductAnalyzerDesk importedIds={importedIds} />;
}
