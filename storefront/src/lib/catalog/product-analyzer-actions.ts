import fs from "node:fs";
import path from "node:path";
import { databaseFile, getSqlite } from "../db";
import { audit } from "../notify";
import { uniqueSlug } from "../slug";
import {
  analyzeProductRules,
  extractAttributes,
  loadAnalyzerCatalog,
  loadProductById,
  scanCatalog,
  type GroupProposal,
  type MissingMarketVariant,
  type ProductAnalysis,
} from "./product-analyzer";

export type ApplyProposal = {
  productId: number;
  applyCategory?: boolean;
  categoryId?: number | null;
  subCategoryId?: number | null;
  group?: GroupProposal | null;
};

export type ApplyResult = {
  applied: number;
  backupPath: string | null;
  groupsCreated: number;
  groupsUpdated: number;
  productsGrouped: number;
  categoriesUpdated: number;
};

function backupDir(dbPath: string): string {
  const preferred = path.join(path.dirname(dbPath), "..", "backups");
  try {
    fs.mkdirSync(preferred, { recursive: true });
    fs.accessSync(preferred, fs.constants.W_OK);
    return preferred;
  } catch {
    const fallback = path.dirname(dbPath);
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

export async function backupSqliteDatabase(): Promise<string> {
  const dbPath = databaseFile();
  const dir = backupDir(dbPath);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dest = path.join(dir, `storefront-${stamp}.db`);
  await getSqlite().backup(dest);
  return dest;
}

function assignCategory(productId: number, categoryId: number | null | undefined, subCategoryId: number | null | undefined) {
  const sqlite = getSqlite();
  const target = subCategoryId || categoryId;
  if (!target) return false;
  const exists = sqlite.prepare(`SELECT id FROM categories WHERE id = ?`).get(target) as { id: number } | undefined;
  if (!exists) return false;
  sqlite.prepare(`DELETE FROM product_categories WHERE product_id = ?`).run(productId);
  sqlite.prepare(`INSERT INTO product_categories (product_id, category_id) VALUES (?, ?)`).run(productId, target);
  return true;
}

function ensureGroup(proposal: GroupProposal): { groupId: number; created: boolean } {
  const sqlite = getSqlite();
  if (proposal.action === "extend" && proposal.groupId) {
    const existing = sqlite.prepare(`SELECT id FROM product_groups WHERE id = ?`).get(proposal.groupId) as { id: number } | undefined;
    if (existing) {
      sqlite.prepare(`UPDATE product_groups SET axes = ? WHERE id = ?`).run(JSON.stringify(proposal.axes), proposal.groupId);
      return { groupId: proposal.groupId, created: false };
    }
  }
  const used = new Set((sqlite.prepare(`SELECT slug FROM product_groups`).all() as { slug: string }[]).map((row) => row.slug));
  const slug = uniqueSlug(`${proposal.brand} ${proposal.title}`.trim() || proposal.title, used);
  const inserted = sqlite
    .prepare(`INSERT INTO product_groups (slug, name, brand, axes) VALUES (?, ?, ?, ?)`)
    .run(slug, proposal.title, proposal.brand, JSON.stringify(proposal.axes));
  return { groupId: Number(inserted.lastInsertRowid), created: true };
}

function addMembers(groupId: number, proposal: GroupProposal): number {
  const sqlite = getSqlite();
  const already = sqlite.prepare(`SELECT group_id as groupId FROM product_group_members WHERE product_id = ?`);
  const insert = sqlite.prepare(
    `INSERT OR IGNORE INTO product_group_members (group_id, product_id, options, swatch_hex, sort_order) VALUES (?, ?, ?, NULL, ?)`,
  );
  let added = 0;
  proposal.members.forEach((member, index) => {
    if (!member.productId) return;
    const membership = already.get(member.productId) as { groupId: number } | undefined;
    if (membership) return;
    insert.run(groupId, member.productId, JSON.stringify(member.options || {}), index);
    added += 1;
  });
  return added;
}

function applyOne(proposal: ApplyProposal, result: ApplyResult) {
  if (proposal.applyCategory !== false) {
    if (assignCategory(proposal.productId, proposal.categoryId, proposal.subCategoryId)) result.categoriesUpdated += 1;
  }
  if (proposal.group && proposal.group.members.length) {
    const group = ensureGroup(proposal.group);
    if (group.created) result.groupsCreated += 1;
    else result.groupsUpdated += 1;
    result.productsGrouped += addMembers(group.groupId, proposal.group);
  }
  result.applied += 1;
}

export async function applyAnalyzerProposals(options: {
  staffId: number | null;
  proposals?: ApplyProposal[];
  approveAllHighConfidence?: boolean;
  productIds?: number[];
}): Promise<ApplyResult> {
  let proposals = options.proposals || [];
  if (options.approveAllHighConfidence) {
    const scan = scanCatalog({ productIds: options.productIds, limit: 5000, offset: 0, verdict: "CAN_GROUP_EXISTING", confidence: "high" });
    proposals = scan.rows
      .filter((row) => row.productId && row.matchingExistingProducts)
      .map((row) => ({
        productId: row.productId!,
        applyCategory: true,
        categoryId: row.suggestedCategory?.id || null,
        subCategoryId: row.suggestedSubCategory?.id || null,
        group: row.matchingExistingProducts,
      }));
  }
  if (!proposals.length) {
    return { applied: 0, backupPath: null, groupsCreated: 0, groupsUpdated: 0, productsGrouped: 0, categoriesUpdated: 0 };
  }
  const backupPath = proposals.length > 1 ? await backupSqliteDatabase() : null;
  const result: ApplyResult = { applied: 0, backupPath, groupsCreated: 0, groupsUpdated: 0, productsGrouped: 0, categoriesUpdated: 0 };
  const sqlite = getSqlite();
  sqlite.transaction(() => {
    for (const proposal of proposals) applyOne(proposal, result);
  })();
  audit(
    options.staffId,
    "catalog.analyzer.apply",
    "product",
    proposals.map((item) => item.productId).join(","),
    JSON.stringify({ applied: result.applied, groupsCreated: result.groupsCreated, groupsUpdated: result.groupsUpdated, backupPath }),
  );
  return result;
}

function nextDraftSku(): string {
  const sqlite = getSqlite();
  const used = new Set(
    (sqlite.prepare(`SELECT sku FROM products WHERE sku != '' UNION SELECT sku FROM variants WHERE sku != ''`).all() as { sku: string }[]).map((row) => row.sku),
  );
  for (let n = 1; n < 100000; n += 1) {
    const sku = `CM-DRAFT-${String(n).padStart(4, "0")}`;
    if (!used.has(sku)) return sku;
  }
  return `CM-DRAFT-${Date.now()}`;
}

function draftName(source: ProductAnalysis, variant: MissingMarketVariant): string {
  if (variant.name.trim()) return variant.name.trim();
  const bits = [source.brand, source.attributes.productType || source.name, ...Object.values(variant.attributes)].filter(Boolean);
  return bits.join(" — ");
}

export async function createMissingVariantDrafts(options: {
  staffId: number | null;
  productId: number;
  variants?: MissingMarketVariant[];
}): Promise<{ created: { id: number; sku: string; name: string }[]; groupId: number | null }> {
  const source = loadProductById(options.productId);
  if (!source) throw new Error("Product not found.");
  const analysis = analyzeProductRules(source, loadAnalyzerCatalog());
  const variants = (options.variants?.length ? options.variants : analysis.missingMarketVariants).slice(0, 16);
  if (!variants.length) return { created: [], groupId: source.groupId };
  const sqlite = getSqlite();
  const created: { id: number; sku: string; name: string }[] = [];
  let groupId = source.groupId;
  sqlite.transaction(() => {
    if (!groupId) {
      const proposal = analysis.matchingExistingProducts || {
        action: "create" as const,
        groupId: null,
        title: source.name,
        brand: source.brand,
        axes: Object.keys(extractAttributes(source)).filter((key) => !["brand", "productType", "series"].includes(key)),
        members: [
          {
            productId: source.id,
            sku: source.sku,
            name: source.name,
            options: {},
            pricePaise: source.pricePaise,
            qty: source.qty,
          },
        ],
      };
      const group = ensureGroup({ ...proposal, action: proposal.groupId ? "extend" : "create" });
      groupId = group.groupId;
      addMembers(group.groupId, {
        ...proposal,
        members: proposal.members.length
          ? proposal.members
          : [{ productId: source.id, sku: source.sku, name: source.name, options: {}, pricePaise: source.pricePaise, qty: source.qty }],
      });
    }
    const slugs = new Set((sqlite.prepare(`SELECT slug FROM products`).all() as { slug: string }[]).map((row) => row.slug));
    const stores = sqlite.prepare(`SELECT id FROM stores`).all() as { id: number }[];
    const categoryId = source.subCategoryId || source.categoryId;
    variants.forEach((variant, index) => {
      const sku = nextDraftSku();
      const name = draftName(analysis, variant);
      const slug = uniqueSlug(`${name}-${sku}`, slugs);
      const inserted = sqlite
        .prepare(
          `INSERT INTO products (slug, sku, name, summary, details_html, brand, unit, enabled, featured, gst_rate_bps, weight_grams, search_text, listing)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 1800, 0, ?, 'priced')`,
        )
        .run(slug, sku, name, name, `<p>${name}</p>`, source.brand, Object.values(variant.attributes).join(" / "), `${name} ${sku} ${source.brand}`.toLowerCase());
      const productId = Number(inserted.lastInsertRowid);
      if (categoryId) sqlite.prepare(`INSERT INTO product_categories (product_id, category_id) VALUES (?, ?)`).run(productId, categoryId);
      const variantInsert = sqlite
        .prepare(`INSERT INTO variants (product_id, sku, name, brand, size, grade, price_paise, compare_paise, enabled) VALUES (?, ?, ?, ?, ?, '', 0, NULL, 0)`)
        .run(productId, sku, name, source.brand, Object.values(variant.attributes).join(" / "));
      const variantId = Number(variantInsert.lastInsertRowid);
      for (const store of stores) {
        sqlite.prepare(`INSERT INTO inventory (variant_id, store_id, qty, in_stock) VALUES (?, ?, 0, 0)`).run(variantId, store.id);
      }
      sqlite
        .prepare(`INSERT OR IGNORE INTO product_group_members (group_id, product_id, options, swatch_hex, sort_order) VALUES (?, ?, ?, NULL, ?)`)
        .run(groupId, productId, JSON.stringify(variant.attributes || {}), 100 + index);
      created.push({ id: productId, sku, name });
    });
  })();
  audit(options.staffId, "catalog.analyzer.drafts", "product", String(options.productId), JSON.stringify({ created: created.map((row) => row.sku), groupId }));
  return { created, groupId };
}

export function proposalFromAnalysis(analysis: ProductAnalysis): ApplyProposal | null {
  if (!analysis.productId) return null;
  return {
    productId: analysis.productId,
    applyCategory: Boolean(analysis.suggestedCategory || analysis.suggestedSubCategory),
    categoryId: analysis.suggestedCategory?.id || null,
    subCategoryId: analysis.suggestedSubCategory?.id || null,
    group: analysis.matchingExistingProducts,
  };
}
