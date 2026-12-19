import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { eq } from "drizzle-orm";
import { setStoreInventory } from "./admin-stock";
import { getDb, getSqlite } from "./db";
import { categories, faqs, productCategories, productImages, products, variants } from "./db/schema";
import { parseRupees } from "./money";
import { uniqueSlug } from "./slug";
import { autoGroupProducts } from "./catalog/auto-group";
import { syncProductPaintShade } from "./paint-shades";

export const CATALOG_COLUMNS = [
  "sku",
  "name",
  "category",
  "price",
  "compare_price",
  "summary",
  "details",
  "brand",
  "size",
  "grade",
  "image_urls",
  "in_stock",
  "qty",
  "gst_rate",
  "weight_grams",
  "faqs",
  "enabled",
] as const;

export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let cell = "";
  let row: string[] = [];
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (char !== "\r") cell += char;
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const [header, ...body] = rows.filter((line) => line.some((value) => value.trim()));
  if (!header) return [];
  const keys = header.map((key) => key.trim().toLowerCase().replace(/\s+/g, "_"));
  return body.map((values) => {
    const record: Record<string, string> = {};
    keys.forEach((key, index) => {
      record[key] = (values[index] || "").trim();
    });
    return record;
  });
}

export function toCsv(rows: Record<string, string>[], columns: readonly string[] = CATALOG_COLUMNS): string {
  const header = [...columns];
  const lines = [header.join(",")];
  for (const row of rows) {
    lines.push(header.map((key) => csvCell(row[key] || "")).join(","));
  }
  return lines.join("\n");
}

function csvCell(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function xmlText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function parseSharedStrings(xml: string): string[] {
  return [...xml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((match) =>
    match[1].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"),
  );
}

function columnIndex(cell: string): number {
  const letters = cell.replace(/\d/g, "");
  let index = 0;
  for (const char of letters) index = index * 26 + (char.charCodeAt(0) - 64);
  return index - 1;
}

export function parseWorkbook(data: Buffer): Record<string, string>[] {
  const files = unzipSync(new Uint8Array(data));
  const sheetKey = Object.keys(files).find((name) => /xl\/worksheets\/sheet1\.xml$/i.test(name));
  if (!sheetKey) throw new Error("The workbook needs a first sheet.");
  const sharedKey = Object.keys(files).find((name) => name.endsWith("sharedStrings.xml"));
  const shared = sharedKey ? parseSharedStrings(strFromU8(files[sharedKey])) : [];
  const xml = strFromU8(files[sheetKey]);
  const matrix: string[][] = [];
  for (const row of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const values: string[] = [];
    for (const cell of row[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g)) {
      const ref = cell[1].match(/r="([A-Z]+\d+)"/)?.[1] || "A1";
      const type = cell[1].match(/t="([^"]+)"/)?.[1] || "";
      const index = columnIndex(ref);
      let text = "";
      if (type === "s") {
        const pointer = Number(cell[2].match(/<v>(\d+)<\/v>/)?.[1] || 0);
        text = shared[pointer] || "";
      } else if (type === "inlineStr") {
        text = cell[2].match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] || "";
      } else {
        text = cell[2].match(/<v>([\s\S]*?)<\/v>/)?.[1] || "";
      }
      values[index] = text;
    }
    matrix.push(values.map((value) => value || ""));
  }
  const [header, ...body] = matrix.filter((line) => line.some((value) => value.trim()));
  if (!header) return [];
  const keys = header.map((key) => key.trim().toLowerCase().replace(/\s+/g, "_"));
  return body.map((values) => {
    const record: Record<string, string> = {};
    keys.forEach((key, index) => {
      record[key] = (values[index] || "").trim();
    });
    return record;
  });
}

export function workbookBuffer(rows: Record<string, string>[], columns: readonly string[] = CATALOG_COLUMNS): Buffer {
  const header = [...columns];
  const all = [header, ...rows.map((row) => header.map((key) => row[key] || ""))];
  const sheetRows = all
    .map((line, rowIndex) => {
      const cells = line
        .map((value, column) => `<c r="${columnName(column)}${rowIndex + 1}" t="inlineStr"><is><t>${xmlText(value)}</t></is></c>`)
        .join("");
      return `<row r="${rowIndex + 1}">${cells}</row>`;
    })
    .join("");
  const sheet = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`;
  const files = {
    "[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`),
    "_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(`<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Catalog" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`),
    "xl/worksheets/sheet1.xml": strToU8(sheet),
  };
  return Buffer.from(zipSync(files));
}

function columnName(index: number): string {
  let n = index + 1;
  let name = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

function truthy(value: string | undefined, fallback: boolean): boolean {
  if (!value) return fallback;
  return !["0", "false", "no", "out"].includes(value.toLowerCase());
}

export function importCatalogRows(rows: Record<string, string>[], storeId: number): { created: number; updated: number; errors: string[]; grouped: number; groupsCreated: number; groupsUpdated: number; productIds: number[] } {
  const db = getDb();
  const errors: string[] = [];
  let created = 0;
  let updated = 0;
  const productIds: number[] = [];
  const slugs = new Set(db.select().from(products).all().map((product) => product.slug));
  db.transaction((tx) => {
    rows.forEach((row, index) => {
      const sku = row.sku || row.product_sku || "";
      const name = row.name || row.product_name || "";
      const price = parseRupees(row.price || row.price_inr || "");
      if (!name || price == null) {
        errors.push(`Row ${index + 2}: name and price are required.`);
        return;
      }
      const categoryName = row.category || "General";
      let category = tx.select().from(categories).all().find((item) => item.name.toLowerCase() === categoryName.toLowerCase());
      if (!category) {
        const inserted = tx
          .insert(categories)
          .values({ name: categoryName, slug: uniqueSlug(categoryName, new Set(tx.select().from(categories).all().map((item) => item.slug))), description: "", enabled: true })
          .run();
        category = tx.select().from(categories).where(eq(categories.id, Number(inserted.lastInsertRowid))).get();
      }
      if (!category) return;
      const gstRate = row.gst_rate ? Math.round(Number(row.gst_rate) * 100) : category.gstRateBps;
      const existing = sku ? tx.select().from(products).all().find((product) => product.sku === sku) : undefined;
      const summary = row.summary || "";
      const details = row.details || row.description || summary;
      const minOrderQty = row.min_order_qty ? Math.max(1, Math.round(Number(row.min_order_qty) || 1)) : undefined;
      const maxOrderQty = row.max_order_qty ? Math.max(1, Math.round(Number(row.max_order_qty) || 1)) : undefined;
      const hsn = row.hsn?.trim();
      let productId: number;
      if (existing) {
        productId = existing.id;
        tx.update(products)
          .set({
            name,
            summary,
            detailsHtml: details,
            brand: row.brand || "",
            unit: row.size || "",
            gstRateBps: Number.isFinite(gstRate) ? gstRate : 1800,
            weightGrams: Number(row.weight_grams || 0) || 0,
            enabled: truthy(row.enabled, true),
            searchText: `${name} ${sku} ${row.brand || ""} ${categoryName}`.toLowerCase(),
            ...(hsn ? { hsn } : {}),
            ...(minOrderQty ? { minOrderQty } : {}),
            ...(maxOrderQty ? { maxOrderQty } : {}),
          })
          .where(eq(products.id, productId))
          .run();
        updated += 1;
        productIds.push(productId);
      } else {
        const slug = uniqueSlug(sku ? `${name}-${sku}` : name, slugs);
        const inserted = tx
          .insert(products)
          .values({
            slug,
            sku,
            name,
            summary,
            detailsHtml: details,
            brand: row.brand || "",
            unit: row.size || "",
            enabled: truthy(row.enabled, true),
            featured: false,
            gstRateBps: Number.isFinite(gstRate) ? gstRate : 1800,
            weightGrams: Number(row.weight_grams || 0) || 0,
            searchText: `${name} ${sku} ${row.brand || ""} ${categoryName}`.toLowerCase(),
            ...(hsn ? { hsn } : {}),
            ...(minOrderQty ? { minOrderQty } : {}),
            ...(maxOrderQty ? { maxOrderQty } : {}),
          })
          .run();
        productId = Number(inserted.lastInsertRowid);
        created += 1;
        productIds.push(productId);
      }
      tx.delete(productCategories).where(eq(productCategories.productId, productId)).run();
      tx.insert(productCategories).values({ productId, categoryId: category.id }).run();
      const shadePickerRaw = (row.shade_picker || row.shadePicker || "").trim();
      const shadeRequiredRaw = row.shade_required ?? row.shadeRequired;
      syncProductPaintShade(productId, {
        shadePicker: shadePickerRaw || undefined,
        shadeRequired: shadeRequiredRaw,
        preserveExisting: Boolean(existing) && !shadePickerRaw,
      });
      const images = (row.image_urls || row.images || "").split("|").map((url) => url.trim()).filter(Boolean);
      if (images.length) {
        tx.delete(productImages).where(eq(productImages.productId, productId)).run();
        images.forEach((url, imageIndex) => {
          tx.insert(productImages).values({ productId, url, sortOrder: imageIndex, isCover: imageIndex === 0 }).run();
        });
      }
      const variantSku = (row.variant_sku || sku).trim();
      const variant =
        (variantSku ? tx.select().from(variants).all().find((item) => item.productId === productId && item.sku === variantSku) : undefined) ||
        tx.select().from(variants).where(eq(variants.productId, productId)).get();
      const compare = row.compare_price ? parseRupees(row.compare_price) : null;
      let variantId: number;
      if (variant) {
        variantId = variant.id;
        tx.update(variants)
          .set({
            sku: variantSku || sku,
            name: row.variant_name || row.size || variant.name || "Standard",
            brand: row.brand || "",
            size: row.size || "",
            grade: row.grade || "",
            pricePaise: price,
            comparePaise: compare,
          })
          .where(eq(variants.id, variantId))
          .run();
      } else {
        const inserted = tx
          .insert(variants)
          .values({
            productId,
            sku: variantSku || sku,
            name: row.variant_name || row.size || "Standard",
            brand: row.brand || "",
            size: row.size || "",
            grade: row.grade || "",
            pricePaise: price,
            comparePaise: compare,
            enabled: true,
          })
          .run();
        variantId = Number(inserted.lastInsertRowid);
      }
      const qtyRaw = (row.qty ?? "").trim();
      const hasQty = qtyRaw !== "" && Number.isFinite(Number(qtyRaw));
      const current = getSqlite().prepare(`SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?`).get(variantId, storeId);
      if (hasQty || !current) {
        const qty = hasQty ? Math.max(0, Math.round(Number(qtyRaw))) : 0;
        setStoreInventory({
          storeId,
          variantId,
          qty,
          inStock: qty > 0 && truthy(row.in_stock, true),
          reason: "admin_import",
          referenceType: "import",
          referenceId: sku || String(productId),
          note: "catalog import",
        });
      }
      if (row.faqs) {
        tx.delete(faqs).where(eq(faqs.productId, productId)).run();
        row.faqs.split(";;").forEach((pair, faqIndex) => {
          const [question, answer] = pair.split("|");
          if (question && answer) {
            tx.insert(faqs).values({ productId, question: question.trim(), answer: answer.trim(), sortOrder: faqIndex }).run();
          }
        });
      }
    });
  });
  const grouped = autoGroupProducts();
  return { created, updated, errors, grouped: grouped.productsGrouped, groupsCreated: grouped.groupsCreated, groupsUpdated: grouped.groupsUpdated, productIds };
}
