import { getSqlite, nowIso } from "./db";
import { normalizePhone } from "./phone";

export function createCustomRequest(input: {
  citySlug: string;
  text: string;
  name?: string;
  phone?: string;
  pincode?: string;
  customerId?: number | null;
}): { ok: true; id: number } | { ok: false; code: string; error: string } {
  const slug = input.citySlug.trim().toLowerCase();
  const city = getSqlite().prepare("SELECT id, name FROM cities WHERE slug = ?").get(slug) as { id: number; name: string } | undefined;
  if (!city) return { ok: false, code: "city", error: "That city is not in the directory." };
  const text = input.text.trim();
  if (text.length < 8 || text.length > 2000) return { ok: false, code: "invalid", error: "Describe what you need in a short note." };
  const phone = input.phone ? normalizePhone(input.phone) || "" : "";
  const name = (input.name || "").trim().slice(0, 80);
  const pincode = (input.pincode || "").replace(/\D/g, "").slice(0, 6);
  const inserted = getSqlite()
    .prepare(
      `INSERT INTO custom_requests (city_id, customer_id, name, phone, pincode, body, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`,
    )
    .run(city.id, input.customerId ?? null, name, phone || "", pincode, text, nowIso());
  return { ok: true, id: Number(inserted.lastInsertRowid) };
}
