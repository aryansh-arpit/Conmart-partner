"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  archiveProducts,
  assignDeliveryPartner,
  bulkEditProducts,
  commitImportRun,
  deleteProductImage,
  duplicateProduct,
  moveProductImage,
  restoreProducts,
  safeAdminPath,
  saveImportPreview,
  setCoverImage,
  setProductEnabled,
  setVariantPrice,
  updateOrderAddress,
  updateOrderNote,
} from "../admin-phase1";
import { setStoreInventory } from "../admin-stock";
import { requireStaff } from "../auth";
import { getSqlite } from "../db";
import { storeMedia } from "../media";
import { audit } from "../notify";
import { parseRupees } from "../money";
import { parseCsv, parseWorkbook } from "../tabular";
import { autoGroupProducts, autoGroupSummary } from "../catalog/auto-group";

function go(path: string, message: string): never {
  const safe = safeAdminPath(path) || "/admin";
  redirect(`${safe}${safe.includes("?") ? "&" : "?"}ok=${encodeURIComponent(message)}`);
}

function fail(path: string, message: string): never {
  const safe = safeAdminPath(path) || "/admin";
  redirect(`${safe}${safe.includes("?") ? "&" : "?"}error=${encodeURIComponent(message)}`);
}

function back(formData: FormData, fallback: string) {
  return safeAdminPath(formData.get("return")) || fallback;
}

export async function setAdminScope(formData: FormData) {
  const user = await requireStaff("dashboard");
  let cityId = Number(formData.get("city") || 0) || 0;
  let storeId = Number(formData.get("store") || 0) || 0;
  if (user.storeId) storeId = user.storeId;
  const sqlite = getSqlite();
  if (cityId && !sqlite.prepare(`SELECT id FROM cities WHERE id = ?`).get(cityId)) cityId = 0;
  const store = storeId
    ? (sqlite.prepare(`SELECT id, city_id as cityId FROM stores WHERE id = ?`).get(storeId) as { id: number; cityId: number } | undefined)
    : undefined;
  if (!store) storeId = 0;
  else if (!cityId) cityId = 0;
  else if (store.cityId !== cityId) storeId = 0;
  const jar = await cookies();
  jar.set("cm_admin_scope", `${cityId}:${storeId}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 180,
  });
  const next = safeAdminPath(formData.get("next")) || "/admin";
  const url = new URL(next, "http://local");
  url.searchParams.set("city", String(cityId));
  url.searchParams.set("store", String(storeId));
  redirect(`${url.pathname}${url.search}`);
}

export async function quickSetPrice(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const variantId = Number(formData.get("variantId") || 0);
  const cityId = Number(formData.get("cityId") || 0);
  const price = parseRupees(String(formData.get("price") || ""));
  const dest = back(formData, "/admin/products");
  if (price == null) fail(dest, "Enter a valid price.");
  setVariantPrice(variantId, cityId, price);
  audit(user.id, "price.quick", "variant", String(variantId), `${cityId}:${price}`);
  go(dest, "Price saved");
}

export async function quickSetStock(formData: FormData) {
  const user = await requireStaff("products.stock");
  const variantId = Number(formData.get("variantId") || 0);
  let storeId = Number(formData.get("storeId") || 0);
  if (user.storeId) storeId = user.storeId;
  const qty = Math.max(0, Math.round(Number(formData.get("qty") || 0)));
  const dest = back(formData, "/admin/products");
  if (!storeId) fail(dest, "Choose a store before editing stock.");
  setStoreInventory({
    storeId,
    variantId,
    qty,
    reason: "admin_adjust",
    referenceType: "variant",
    referenceId: String(variantId),
    note: `admin ${user.email}`,
  });
  audit(user.id, "stock.quick", "variant", String(variantId), `${storeId}:${qty}`);
  go(dest, "Stock saved");
}

export async function toggleProduct(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const id = Number(formData.get("id") || 0);
  setProductEnabled(id, formData.get("enabled") === "1");
  audit(user.id, "product.enabled", "product", String(id), formData.get("enabled") === "1" ? "on" : "off");
  go(back(formData, "/admin/products"), "Product updated");
}

export async function duplicateProductAction(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const id = Number(formData.get("id") || 0);
  const copy = duplicateProduct(id);
  audit(user.id, "product.duplicate", "product", String(copy.id), copy.sku);
  go(`/admin/products/${copy.id}`, `Duplicated as ${copy.sku}`);
}

export async function archiveProductAction(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const ids = formData.getAll("id").map((value) => Number(value)).filter((id) => id > 0);
  const count = archiveProducts(ids);
  audit(user.id, "product.archive", "product", ids.join(","), String(count));
  go(back(formData, "/admin/products"), `Archived ${count}`);
}

export async function restoreProductAction(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const ids = formData.getAll("id").map((value) => Number(value)).filter((id) => id > 0);
  const count = restoreProducts(ids);
  audit(user.id, "product.restore", "product", ids.join(","), String(count));
  go(back(formData, "/admin/products?archived=1"), `Restored ${count}`);
}

export async function bulkEditAction(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const ids = formData.getAll("ids").map((value) => Number(value));
  const result = bulkEditProducts({
    ids,
    op: String(formData.get("op") || ""),
    gstPercent: Number(formData.get("gst") || 0),
    percent: Number(formData.get("percent") || 0),
    categoryId: Number(formData.get("categoryId") || 0),
    cityId: Number(formData.get("cityId") || 0),
  });
  const dest = back(formData, "/admin/products");
  if (result.error) fail(dest, result.error);
  audit(user.id, "product.bulk", "product", ids.join(","), `${formData.get("op")}:${result.updated}`);
  go(dest, `Updated ${result.updated}`);
}

export async function previewImportAction(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const file = formData.get("file");
  const storeId = Number(formData.get("storeId") || 0);
  if (!(file instanceof File) || file.size === 0) fail("/admin/products", "Choose a CSV or Excel file.");
  const buffer = Buffer.from(await file.arrayBuffer());
  let rows: Record<string, string>[];
  try {
    rows = file.name.toLowerCase().endsWith(".csv") ? parseCsv(buffer.toString("utf8")) : parseWorkbook(buffer);
  } catch (error) {
    fail("/admin/products", error instanceof Error ? error.message : "Could not read that file.");
  }
  const saved = saveImportPreview({
    staffId: user.id,
    storeId,
    cityId: Number(formData.get("cityId") || 0),
    filename: file.name,
    rows,
  });
  if (!saved.ok) fail("/admin/products", saved.error);
  redirect(`/admin/products/import?run=${saved.id}`);
}

export async function autoGroupAction(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const dryRun = String(formData.get("dryRun") || "") === "1";
  const result = autoGroupProducts({ dryRun });
  audit(user.id, dryRun ? "catalog.autogroup.preview" : "catalog.autogroup", "product", "", autoGroupSummary(result));
  go("/admin/products", autoGroupSummary(result));
}

export async function commitImportAction(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const id = Number(formData.get("run") || 0);
  const result = commitImportRun(id);
  if (!result.ok) fail(`/admin/products/import?run=${id}`, result.error);
  audit(user.id, "catalog.import", "import", String(id), `${result.created} created, ${result.updated} updated, store ${result.store.id}`);
  const imported = (result.productIds || []).join(",");
  redirect(`/admin/products/import?run=${id}&ok=${encodeURIComponent(`Imported ${result.created} new and ${result.updated} updated into ${result.store.name}.`)}${imported ? `&imported=${imported}` : ""}`);
}

export async function uploadProductImages(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const productId = Number(formData.get("productId") || 0);
  const files = formData.getAll("files").filter((item): item is File => item instanceof File && item.size > 0);
  const url = String(formData.get("url") || "").trim();
  if (!files.length && !url) fail(`/admin/products/${productId}`, "Choose images or paste a URL.");
  const sqlite = getSqlite();
  let sort = (sqlite.prepare(`SELECT COALESCE(MAX(sort_order), -1) as n FROM product_images WHERE product_id = ?`).get(productId) as { n: number }).n;
  const hasCover = sqlite.prepare(`SELECT id FROM product_images WHERE product_id = ? AND is_cover = 1`).get(productId);
  for (const file of files) {
    const stored = await storeMedia({ bytes: Buffer.from(await file.arrayBuffer()), contentType: file.type || "image/jpeg", folder: "products", filename: file.name || "image.jpg" });
    sort += 1;
    const cover = hasCover ? 0 : sort === 0 ? 1 : 0;
    sqlite.prepare(`INSERT INTO product_images (product_id, url, sort_order, is_cover) VALUES (?, ?, ?, ?)`).run(productId, stored.url, sort, !hasCover && sort === 1 ? 1 : cover);
  }
  if (url.startsWith("https://") || url.startsWith("/")) {
    sort += 1;
    sqlite.prepare(`INSERT INTO product_images (product_id, url, sort_order, is_cover) VALUES (?, ?, ?, ?)`).run(productId, url, sort, hasCover || files.length ? 0 : 1);
  }
  audit(user.id, "image.upload", "product", String(productId), String(files.length));
  go(`/admin/products/${productId}`, "Images saved");
}

export async function imageAction(formData: FormData) {
  await requireStaff("cities.manage");
  const productId = Number(formData.get("productId") || 0);
  const imageId = Number(formData.get("imageId") || 0);
  const op = String(formData.get("op") || "");
  if (op === "delete") deleteProductImage(productId, imageId);
  else if (op === "cover") setCoverImage(productId, imageId);
  else if (op === "up" || op === "down") moveProductImage(productId, imageId, op);
  go(`/admin/products/${productId}`, "Images updated");
}

export async function assignOrderRider(formData: FormData) {
  const user = await requireStaff("orders.assign");
  const id = Number(formData.get("id") || 0);
  const riderId = Number(formData.get("riderId") || 0);
  const { assertOrderScope } = await import("../order-scope");
  if (!assertOrderScope(user, id).ok) fail(`/admin/orders/${id}`, "That order is outside your store.");
  const result = assignDeliveryPartner(id, riderId, user.email);
  if (!result.ok) fail(`/admin/orders/${id}`, result.error);
  audit(user.id, "order.assign", "order", String(id), result.riderName);
  go(`/admin/orders/${id}`, `Assigned ${result.riderName}`);
}

export async function saveOrderAddress(formData: FormData) {
  const user = await requireStaff("orders.update");
  const id = Number(formData.get("id") || 0);
  const result = updateOrderAddress(
    id,
    {
      address: String(formData.get("address") || ""),
      area: String(formData.get("area") || ""),
      landmark: String(formData.get("landmark") || ""),
      pincode: String(formData.get("pincode") || ""),
    },
    user.email,
  );
  if (!result.ok) fail(`/admin/orders/${id}`, result.error);
  audit(user.id, "order.address", "order", String(id), "updated");
  go(`/admin/orders/${id}`, "Address saved");
}

export async function saveOrderNote(formData: FormData) {
  const user = await requireStaff("orders.update");
  const id = Number(formData.get("id") || 0);
  const result = updateOrderNote(id, String(formData.get("note") || ""), user.email);
  if (!result.ok) fail(`/admin/orders/${id}`, result.error);
  audit(user.id, "order.note", "order", String(id), "updated");
  go(`/admin/orders/${id}`, "Note saved");
}
