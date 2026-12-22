import { Tx } from "@/components/language";
import { adminFlash } from "@/components/admin-ui";
import { CategoryManager, type CategoryItem } from "./category-manager";
import { saveCategory } from "@/lib/actions/admin";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { readStaffLang } from "@/lib/lang-cookie";

export default async function CategoriesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireStaff("categories.read");
  const { ok, error } = await searchParams;
  const lang = await readStaffLang("admin");
  const categories = getSqlite()
    .prepare(
      `SELECT c.id,
              c.parent_id AS parentId,
              c.name,
              c.slug,
              c.sort_order AS sort,
              c.gst_rate_bps AS gst,
              c.enabled,
              c.image_url AS imageUrl,
              COALESCE(c.description, '') AS description,
              COUNT(pc.product_id) AS productCount
       FROM categories c
       LEFT JOIN product_categories pc ON pc.category_id = c.id
       GROUP BY c.id
       ORDER BY c.sort_order, c.name`,
    )
    .all() as CategoryItem[];

  return (
    <div className="space-y-4">
      <h1 className="display text-3xl font-semibold sm:text-4xl"><Tx k="admin_nav_categories" /></h1>
      {ok ? <p className="rounded-xl bg-white px-3 py-2 text-sm">{adminFlash(lang, ok)}</p> : null}
      {error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-bad">{adminFlash(lang, error)}</p> : null}
      <CategoryManager categories={categories} action={saveCategory} />
    </div>
  );
}
