import type { Metadata } from "next";
import Link from "next/link";
import { StorefrontImage } from "@/components/storefront-image";
import { t } from "@/lib/i18n";
import { listRootCategories } from "@/lib/read";
import { pageMetadata, SEO_OVERRIDES } from "@/lib/seo";
import { shopContext } from "@/lib/shop-context";

const categoriesSeo = SEO_OVERRIDES["/categories"];

export const metadata: Metadata = pageMetadata({
  title: categoriesSeo.title,
  description: categoriesSeo.description,
  path: "/categories",
});

const TILE = [
  "bg-[linear-gradient(145deg,#FFF3EF,#FBE2DA)] text-[#B8422B]",
  "bg-[linear-gradient(145deg,#EAF4F3,#D3E8E6)] text-[#0F6B68]",
  "bg-[linear-gradient(145deg,#F3F1EA,#E6E1D2)] text-[#6E5B3C]",
  "bg-[linear-gradient(145deg,#EEF0F6,#DCE0EC)] text-[#3C4A6E]",
];

export default async function CategoriesPage() {
  const shop = await shopContext();
  const categories = listRootCategories();
  return (
    <div className="pb-8">
      <h1 className="text-xl font-semibold md:text-2xl">{t(shop.lang, "cat_all")}</h1>
      <p className="mt-1 text-sm text-steel">{t(shop.lang, "cat_browse")}</p>
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
        {categories.map((category, index) => (
          <Link key={category.id} href={`/c/${category.slug}`} className="cm-card flex items-center gap-3 p-3">
            <span className={`grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl text-xl font-semibold ${category.imageUrl ? "bg-white" : TILE[index % 4]}`}>
              {category.imageUrl ? <StorefrontImage src={category.imageUrl} alt={category.name} width={96} height={96} sizes="56px" className="h-full w-full object-contain p-1" /> : category.name.slice(0, 1)}
            </span>
            <span className="min-w-0">
              <span className="block font-semibold leading-tight">{category.name}</span>
              <span className="mt-1 block text-xs font-semibold text-coral-dk">{t(shop.lang, "products_count_arrow", { n: category.count })}</span>
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
