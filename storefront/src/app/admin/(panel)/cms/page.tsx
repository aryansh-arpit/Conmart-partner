import { Tx } from "@/components/language";
import { adminFlash } from "@/components/admin-ui";
import { savePage } from "@/lib/actions/phase23";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { t, type MessageKey } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";

const PAGES: [string, MessageKey][] = [
  ["privacy", "admin_cms_privacy"],
  ["terms", "admin_cms_terms"],
  ["refunds", "admin_cms_refunds"],
  ["shipping", "admin_cms_shipping"],
  ["about", "admin_cms_about"],
  ["contact", "admin_cms_contact"],
];

const field = "h-11 w-full rounded-lg border border-line px-2";

export default async function CmsPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  await requireStaff("settings.manage");
  const { ok } = await searchParams;
  const lang = await readStaffLang("admin");
  const stored = new Map(
    (getSqlite().prepare("SELECT slug, title, body, seo_title as seoTitle, meta_description as meta FROM cms_pages").all() as { slug: string; title: string; body: string; seoTitle: string; meta: string }[]).map((row) => [row.slug, row]),
  );
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl font-semibold"><Tx k="admin_nav_cms" /></h1>
      {ok ? <p className="text-sm">{adminFlash(lang, ok)}</p> : null}
      <p className="text-sm text-steel"><Tx k="admin_cms_help" /></p>
      {PAGES.map(([slug, label]) => {
        const row = stored.get(slug);
        return (
          <form key={slug} action={savePage} className="grid max-w-2xl gap-2 rounded-2xl border border-line bg-white p-3">
            <h2 className="font-semibold"><Tx k={label} /></h2>
            <input type="hidden" name="slug" value={slug} />
            <input name="title" defaultValue={row?.title || ""} placeholder={t(lang, "admin_title")} className={field} />
            <input name="seoTitle" defaultValue={row?.seoTitle || ""} placeholder={t(lang, "admin_seo_title")} className={field} />
            <input name="meta" defaultValue={row?.meta || ""} placeholder={t(lang, "admin_meta")} className={field} />
            <p className="text-xs text-steel">Slug /{`policies/${slug}`}</p>
            <textarea name="body" defaultValue={row?.body || ""} placeholder={t(lang, "admin_page_body")} className="min-h-40 rounded-lg border border-line p-2" />
            <button className="h-11 rounded-lg bg-navy text-sm font-medium text-white"><Tx k="admin_save_page" /></button>
          </form>
        );
      })}
    </div>
  );
}
