import { sendPush } from "@/lib/actions/phase23";
import { requireStaff } from "@/lib/auth";
import { pushEnabled } from "@/lib/push";
import { getSqlite } from "@/lib/db";
import { deviceCount, listCampaigns } from "@/lib/phase23-data";
import { formatWhen } from "@/lib/money";

const field = "h-11 w-full rounded-lg border border-line px-2";

export default async function PushPage({ searchParams }: { searchParams: Promise<{ ok?: string; city?: string }> }) {
  await requireStaff("content.manage");
  const query = await searchParams;
  const cities = getSqlite().prepare("SELECT slug, name FROM cities ORDER BY name").all() as { slug: string; name: string }[];
  const city = query.city || "";
  const devices = deviceCount(city);
  const history = listCampaigns();
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl">Push campaigns</h1>
      {query.ok ? <p className="text-sm">{query.ok}</p> : null}
      <p className="text-sm">Expo push is {pushEnabled() ? "enabled" : "not enabled"}. With it off, or with zero tokens, the campaign is logged and nothing is sent.</p>
      <form className="flex flex-wrap items-end gap-2">
        <label className="text-sm font-semibold">Preview city
          <select name="city" defaultValue={city} className="mt-1 h-11 rounded-lg border border-line px-2 font-normal">
            <option value="">All cities</option>
            {cities.map((item) => <option key={item.slug} value={item.slug}>{item.name}</option>)}
          </select>
        </label>
        <button className="h-11 rounded-lg border border-line px-3 text-sm">Count devices</button>
        <p className="text-sm">{devices} customer device{devices === 1 ? "" : "s"}</p>
      </form>
      <form action={sendPush} className="grid max-w-xl gap-2">
        <input name="title" required placeholder="Title" className={field} />
        <textarea name="body" required placeholder="Body" className="min-h-24 rounded-lg border border-line p-2" />
        <select name="city" defaultValue={city} className={field}><option value="">All cities</option>{cities.map((item) => <option key={item.slug} value={item.slug}>{item.name}</option>)}</select>
        <select name="targetKind" className={field}><option value="url">URL</option><option value="category">Category slug</option><option value="product">Product slug</option></select>
        <input name="targetValue" placeholder="Deep link, category, or product" className={field} />
        <input name="testToken" placeholder="Optional test ExponentPushToken" className={field} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="dryRun" defaultChecked /> Dry run / do not send</label>
        <button className="h-11 rounded-lg bg-amber font-semibold text-navy">Log campaign</button>
      </form>
      <section className="space-y-2">
        <h2 className="font-semibold">History</h2>
        {history.map((row) => (
          <p key={String(row.id)} className="rounded-xl border border-line bg-white p-3 text-sm">
            {formatWhen(String(row.created_at))} · {row.status} · {row.title} · {row.city_slug || "all cities"} · {row.device_count} devices · sent {row.sent_count} · {row.deep_link} · {row.note}
          </p>
        ))}
      </section>
    </div>
  );
}
