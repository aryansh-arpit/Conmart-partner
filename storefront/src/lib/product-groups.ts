import { many, one, sql } from "./db";
import { sellableCitySql } from "./sellable";
import type { ListingItem } from "./listing";
import type { GroupMemberView, ProductGroupView } from "./product-group-view";
import { consistentComparePaise } from "./mrp-display";

export type { GroupMemberView, ProductGroupView };
export { findGroupMember, groupOptionAvailable } from "./product-group-view";

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function tableReady(): boolean {
  try {
    return Boolean(one<{ name: string }>(sql`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'product_groups'`));
  } catch {
    return false;
  }
}

export function productGroupFor(productId: number, cityId: number): ProductGroupView | null {
  if (!tableReady()) return null;
  const membership = one<{ groupId: number }>(sql`SELECT group_id as groupId FROM product_group_members WHERE product_id = ${productId}`);
  if (!membership) return null;
  const group = one<{ id: number; slug: string; name: string; brand: string; axes: string }>(sql`
    SELECT id, slug, name, brand, axes FROM product_groups WHERE id = ${membership.groupId}
  `);
  if (!group) return null;
  const members = many<{
    productId: number;
    slug: string;
    name: string;
    options: string;
    swatchHex: string | null;
    sortOrder: number;
    pricePaise: number;
    comparePaise: number | null;
    qty: number;
    image: string | null;
  }>(sql`
    SELECT p.id as productId, p.slug, p.name, m.options, m.swatch_hex as swatchHex, m.sort_order as sortOrder,
      COALESCE(cp.price_paise, v.price_paise) as pricePaise,
      v.compare_paise as comparePaise,
      ${sql.raw(sellableCitySql("v.id", String(cityId)))} as qty,
      (SELECT COALESCE(pi.thumb_url, pi.url) FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_cover DESC, pi.sort_order LIMIT 1) as image
    FROM product_group_members m
    JOIN products p ON p.id = m.product_id AND p.enabled = 1 AND p.deleted_at IS NULL
    JOIN variants v ON v.id = (
      SELECT v2.id FROM variants v2 WHERE v2.product_id = p.id AND v2.enabled = 1 ORDER BY v2.price_paise LIMIT 1
    )
    LEFT JOIN city_prices cp ON cp.variant_id = v.id AND cp.city_id = ${cityId}
    WHERE m.group_id = ${group.id}
    ORDER BY m.sort_order, p.name
  `);
  return {
    id: group.id,
    slug: group.slug,
    name: group.name,
    brand: group.brand,
    axes: parseJson<string[]>(group.axes, []),
    members: members.map((member) => ({
      ...member,
      comparePaise: consistentComparePaise(member.pricePaise, member.comparePaise),
      options: parseJson<Record<string, string>>(member.options, {}),
    })),
  };
}

export function attachListingGroups<T extends ListingItem>(items: T[]): T[] {
  if (!items.length || !tableReady()) return items.map((item) => ({ ...item, groupId: item.groupId ?? null, optionCount: item.optionCount ?? 1 }));
  const ids = items.map((item) => item.id);
  const rows = many<{ productId: number; groupId: number }>(sql`
    SELECT product_id as productId, group_id as groupId FROM product_group_members
    WHERE product_id IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})
  `);
  const groupByProduct = new Map(rows.map((row) => [row.productId, row.groupId]));
  const counts = new Map<number, number>();
  for (const row of rows) counts.set(row.groupId, (counts.get(row.groupId) || 0) + 1);
  const groupIds = [...new Set(rows.map((row) => row.groupId))];
  const names = groupIds.length
    ? many<{ id: number; name: string }>(sql`SELECT id, name FROM product_groups WHERE id IN (${sql.join(groupIds.map((id) => sql`${id}`), sql`, `)})`)
    : [];
  const nameByGroup = new Map(names.map((row) => [row.id, row.name]));
  return items.map((item) => {
    const groupId = groupByProduct.get(item.id) ?? null;
    return { ...item, groupId, optionCount: groupId ? counts.get(groupId) || 1 : 1, groupName: groupId ? nameByGroup.get(groupId) || null : null };
  });
}

export function collapseGroupedListings<T extends ListingItem>(items: T[]): T[] {
  const seen = new Set<number>();
  const grouped = new Map<number, T[]>();
  const standalone: T[] = [];
  for (const item of items) {
    if (!item.groupId) {
      standalone.push(item);
      continue;
    }
    const list = grouped.get(item.groupId) || [];
    list.push(item);
    grouped.set(item.groupId, list);
  }
  const collapsed: T[] = [];
  for (const item of items) {
    if (!item.groupId) {
      collapsed.push(item);
      continue;
    }
    if (seen.has(item.groupId)) continue;
    seen.add(item.groupId);
    const members = grouped.get(item.groupId) || [item];
    const priced = [...members].sort((a, b) => Number(b.qty > 0) - Number(a.qty > 0) || a.pricePaise - b.pricePaise);
    const pick = priced[0];
    const available = members.filter((member) => member.qty > 0);
    const pool = available.length ? available : members;
    const pricedMember = [...pool].sort((a, b) => a.pricePaise - b.pricePaise)[0] || pick;
    collapsed.push({
      ...pick,
      name: pick.groupName || pick.name,
      pricePaise: pricedMember.pricePaise,
      comparePaise: pricedMember.comparePaise,
      qty: members.some((member) => member.qty > 0) ? Math.max(...members.map((member) => member.qty)) : 0,
      optionCount: members.length,
      groupId: item.groupId,
    });
  }
  return collapsed;
}
