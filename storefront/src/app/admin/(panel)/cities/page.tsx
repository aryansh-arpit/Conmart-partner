import Link from "next/link";
import { Tx } from "@/components/language";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";
import { formatInr } from "@/lib/money";

export default async function CitiesPage() {
  await requireStaff("cities.manage");
  const lang = await readStaffLang("admin");
  const rows = getSqlite().prepare("SELECT c.id, c.name, c.enabled, c.min_order_paise as minOrder, c.delivery_base_paise as delivery, (SELECT COUNT(*) FROM pincodes p WHERE p.city_id = c.id) as pins FROM cities c ORDER BY c.name").all() as { id: number; name: string; enabled: number; minOrder: number; delivery: number; pins: number }[];
  return (
    <div className="space-y-3">
      <h1 className="display text-4xl font-semibold"><Tx k="admin_cities_title" /></h1>
      {rows.map((city) => (
        <Link key={city.id} href={`/admin/cities/${city.id}`} className="block rounded-2xl border border-line bg-white p-3">
          <p className="font-semibold">{city.name} · {city.enabled ? t(lang, "admin_live") : t(lang, "admin_off")}</p>
          <p className="text-sm text-steel">{t(lang, "admin_pins_line", { n: city.pins, min: formatInr(city.minOrder), fee: formatInr(city.delivery) })}</p>
        </Link>
      ))}
    </div>
  );
}
