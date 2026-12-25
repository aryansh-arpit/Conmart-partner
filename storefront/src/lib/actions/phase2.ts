"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { acceptOrdersLockedOff } from "../accept-orders";
import { audit } from "../notify";
import { requireStaff } from "../auth";
import { getSqlite } from "../db";
import { assignRider, autoAssignRider } from "../delivery";
import { isVehicle } from "../fleet";
import { storeMedia } from "../media";
import { outboundSync } from "../partner-sync";
import { productImages } from "../db/schema";
import { getDb } from "../db";
import { removeRider, saveRiderRecord } from "../rider-auth";
import { setSetting } from "../settings";

function go(path: string, message: string): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}ok=${encodeURIComponent(message)}`);
}

function fail(path: string, message: string): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(message)}`);
}

export async function setAcceptOrders(formData: FormData) {
  const user = await requireStaff("settings.manage");
  if (acceptOrdersLockedOff()) redirect("/admin?error=accept-locked");
  const next = formData.get("accept") === "true";
  setSetting("accept_orders", next ? "true" : "false");
  audit(user.id, "settings.accept_orders", "settings", "accept_orders", next ? "on" : "off");
  const nextPath = String(formData.get("next") || "");
  const dest = nextPath.startsWith("/admin") && !nextPath.startsWith("//") ? nextPath.split("?")[0] : "/admin";
  redirect(`${dest}?notice=${encodeURIComponent(next ? "Orders are on." : "Orders are off.")}`);
}

export async function uploadProductImage(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const productId = Number(formData.get("productId"));
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) fail(`/admin/products/${productId}`, "Choose an image.");
  try {
    const stored = await storeMedia({
      bytes: Buffer.from(await file.arrayBuffer()),
      contentType: file.type || "image/jpeg",
      folder: "products",
      filename: file.name || "image.jpg",
    });
    getDb().insert(productImages).values({ productId, url: stored.url, sortOrder: 0, isCover: false }).run();
    audit(user.id, "image.upload", "product", String(productId), stored.storage);
  } catch (error) {
    fail(`/admin/products/${productId}`, error instanceof Error ? error.message : "Upload failed.");
  }
  go(`/admin/products/${productId}`, "Image uploaded");
}

export async function saveDeliveryRider(formData: FormData) {
  const user = await requireStaff("riders.manage");
  const id = Number(formData.get("id") || 0);
  const vehicle = String(formData.get("vehicleType") || "");
  if (!isVehicle(vehicle)) fail("/admin/riders", "Choose a vehicle type.");
  const saved = saveRiderRecord({
    id: id || undefined,
    name: String(formData.get("name") || ""),
    phone: String(formData.get("phone") || ""),
    pin: String(formData.get("pin") || ""),
    cityId: Number(formData.get("cityId") || 0) || null,
    warehouseId: Number(formData.get("warehouseId") || 0) || null,
    vehicleType: vehicle,
    maxLoadKg: Number(formData.get("maxLoadKg") || 0),
    online: formData.get("online") === "on",
    active: formData.get("active") === "on" || !id,
    test: formData.get("test") === "on",
  });
  if (!saved.ok) fail("/admin/riders", saved.error);
  audit(user.id, "rider.save", "rider", String(saved.id), vehicle);
  go("/admin/riders", "Rider saved");
}

export async function deleteDeliveryRider(formData: FormData) {
  const user = await requireStaff("riders.manage");
  const result = removeRider(Number(formData.get("id") || 0));
  if (!result.ok) fail("/admin/riders", result.error);
  audit(user.id, "rider.remove", "rider", String(formData.get("id") || ""), result.removed);
  go("/admin/riders", result.removed === "deleted" ? "Rider removed" : "Rider deactivated because they have deliveries");
}

export async function saveWarehouse(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const sqlite = getSqlite();
  const id = Number(formData.get("id") || 0);
  const cityId = Number(formData.get("cityId") || 0);
  const name = String(formData.get("name") || "").trim();
  const code = String(formData.get("code") || "").trim().toUpperCase();
  const address = String(formData.get("address") || "").trim();
  if (!cityId || name.length < 2 || code.length < 2) fail("/admin/warehouses", "City, name, and code are required.");
  const city = sqlite.prepare("SELECT id FROM cities WHERE id = ?").get(cityId);
  if (!city) fail("/admin/warehouses", "That city is not in the directory.");
  const lat = formData.get("lat") ? Number(formData.get("lat")) : null;
  const lon = formData.get("lon") ? Number(formData.get("lon")) : null;
  const pincodes = String(formData.get("pincodes") || "");
  const zones = String(formData.get("zones") || "");
  if (id) {
    sqlite
      .prepare("UPDATE warehouses SET city_id = ?, name = ?, code = ?, address = ?, lat = ?, lon = ?, pincodes = ?, zones = ?, active = ? WHERE id = ?")
      .run(cityId, name, code, address, lat, lon, pincodes, zones, formData.get("active") === "on" ? 1 : 0, id);
  } else {
    sqlite
      .prepare(
        `INSERT INTO warehouses (city_id, name, code, address, lat, lon, pincodes, zones, active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      )
      .run(cityId, name, code, address, lat, lon, pincodes, zones, new Date().toISOString());
  }
  audit(user.id, "warehouse.save", "warehouse", code, name);
  go("/admin/warehouses", "Warehouse saved");
}

export async function adjustWarehouseStock(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const warehouseId = Number(formData.get("warehouseId") || 0);
  const sku = String(formData.get("sku") || "").trim();
  const productId = Number(formData.get("productId") || 0);
  const qty = Number(formData.get("stockQty"));
  if (!warehouseId || !Number.isFinite(qty) || qty < 0) fail("/admin/warehouses", "Warehouse and stock quantity are required.");
  const sqlite = getSqlite();
  const product = sku
    ? (sqlite.prepare("SELECT id FROM products WHERE sku = ?").get(sku) as { id: number } | undefined)
    : (sqlite.prepare("SELECT id FROM products WHERE id = ?").get(productId) as { id: number } | undefined);
  if (!product) fail("/admin/warehouses", "That product was not found.");
  sqlite
    .prepare(
      `INSERT INTO warehouse_inventory (warehouse_id, product_id, stock_qty, low_stock_threshold, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(warehouse_id, product_id) DO UPDATE SET stock_qty = excluded.stock_qty, low_stock_threshold = excluded.low_stock_threshold, updated_at = excluded.updated_at`,
    )
    .run(warehouseId, product.id, Math.round(qty), Number(formData.get("threshold") || 5), new Date().toISOString());
  audit(user.id, "warehouse.stock", "warehouse", String(warehouseId), `${product.id}=${qty}`);
  go("/admin/warehouses", "Stock updated");
}

export async function dispatchAssign(formData: FormData) {
  const user = await requireStaff("orders.assign");
  const orderId = Number(formData.get("orderId") || 0);
  const { assertOrderScope } = await import("../order-scope");
  if (!assertOrderScope(user, orderId).ok) fail("/admin/dispatch", "That order is outside your store.");
  const mode = String(formData.get("mode") || "manual");
  const result = mode === "auto" ? autoAssignRider(orderId, user.email) : assignRider(orderId, Number(formData.get("riderId") || 0), user.email, "manual");
  if (!result.ok) fail("/admin/dispatch", result.error);
  audit(user.id, "dispatch.assign", "order", String(orderId), result.riderName);
  revalidatePath("/admin/dispatch");
  go("/admin/dispatch", `Assigned ${result.riderName}`);
}

export async function pushSyncPing() {
  const user = await requireStaff("settings.manage");
  const result = await outboundSync("orders", { source: "conmart-storefront", ping: true, at: new Date().toISOString() });
  audit(user.id, "sync.ping", "partner", "orders", result.detail);
  go("/admin/dispatch", result.skipped ? "Partner sync is not configured, so the ping was logged and skipped." : result.detail);
}
