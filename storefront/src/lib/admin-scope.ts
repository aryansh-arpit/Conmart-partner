import { cookies } from "next/headers";

export async function resolveAdminScope(search: { city?: string; store?: string }) {
  const jar = await cookies();
  const [cookieCity, cookieStore] = (jar.get("cm_admin_scope")?.value || "0:0").split(":");
  const cityId = search.city !== undefined ? Number(search.city) || 0 : Number(cookieCity) || 0;
  const storeId = search.store !== undefined ? Number(search.store) || 0 : Number(cookieStore) || 0;
  return { cityId, storeId };
}
