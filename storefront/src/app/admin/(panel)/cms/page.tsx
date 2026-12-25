import { savePage } from "@/lib/actions/phase23";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";

const PAGES = [
  ["privacy", "Privacy Policy"],
  ["terms", "Terms & Conditions"],
  ["refunds", "Return / Refund Policy"],
  ["shipping", "Shipping Policy"],
  ["about", "About Us"],
  ["contact", "Contact"],
] as const;

const field = "h-11 w-full rounded-lg border border-line px-2";

export default async function CmsPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  await requireStaff("settings.manage");
  const { ok } = await searchParams;
  const stored = new Map(
    (getSqlite().prepare("SELECT slug, title, body, seo_title as seoTitle, meta_description as meta FROM cms_pages").all() as { slug: string; title: string; body: string; seoTitle: string; meta: string }[]).map((row) => [row.slug, row]),
  );
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl">CMS</h1>
      {ok ? <p className="text-sm">{ok}</p> : null}
      <p className="text-sm text-steel">Leave the body empty to keep the current public page. Paragraphs are separated by a blank line.</p>
      {PAGES.map(([slug, label]) => {
        const row = stored.get(slug);
        return (
          <form key={slug} action={savePage} className="grid max-w-2xl gap-2 rounded-2xl border border-line bg-white p-3">
            <h2 className="font-semibold">{label}</h2>
            <input type="hidden" name="slug" value={slug} />
            <input name="title" defaultValue={row?.title || ""} placeholder="Title" className={field} />
            <input name="seoTitle" defaultValue={row?.seoTitle || ""} placeholder="SEO title" className={field} />
            <input name="meta" defaultValue={row?.meta || ""} placeholder="Meta description" className={field} />
            <p className="text-xs text-steel">Slug /{`policies/${slug}`}</p>
            <textarea name="body" defaultValue={row?.body || ""} placeholder="Page body" className="min-h-40 rounded-lg border border-line p-2" />
            <button className="h-11 rounded-lg bg-navy text-sm text-white">Save page</button>
          </form>
        );
      })}
    </div>
  );
}
