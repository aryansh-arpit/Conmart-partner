"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { clearPreauth, loginStaff, logoutStaff, readPreauth, requireStaff, setPreauth } from "../auth";
import { getDb, getSqlite, many, nowIso, sql } from "../db";
import { buildCtaLink } from "../home-feed";
import { storeMedia } from "../media";
import { seedPincodeCentres } from "../drop-point";
import { defaultEtaProfile } from "../travel-eta";
import {
  banners,
  categories,
  cities,
  coupons,
  facetDefs,
  customers,
  faqs,
  inventory,
  khataEntries,
  notificationTemplates,
  orderEvents,
  orderItems,
  orders,
  pincodes,
  productCategories,
  productImages,
  products,
  riderPayouts,
  staff,
  stores,
  variants,
  cityPrices,
} from "../db/schema";
import { audit, notifyOrder } from "../notify";
import { scheduleOrderStatusPush } from "../push";
import { scheduleStaffHooterStopIfPlaced } from "../fcm-hooter";
import { lowestCustomEstimate } from "../custom-pricing";
import type { CustomConfig } from "../catalog-import";
import { parseRupees, rupeesToPaise } from "../money";
import { hashPassword, passwordNeedsUpgrade, verifyPassword } from "../passwords";
import { assertSameOrigin, clientIp, rateLimit } from "../security";
import { decryptSecret, encryptSecret, newTotpSecret, verifyTotp } from "../totp";
import { loginSchema } from "../validate";
import { allowedTargets, isRole, type OrderStatus } from "../permissions";
import { normalizePhone, validGstin, normalizeGstin } from "../phone";
import { setSetting } from "../settings";
import { uniqueSlug } from "../slug";
import { syncProductPaintShade } from "../paint-shades";
import { importCatalogRows, parseCsv, parseWorkbook } from "../tabular";
import { safeAdminPath, saveCategoryRecord } from "../admin-phase1";
import { setStoreInventory } from "../admin-stock";

function safeReturn(value: FormDataEntryValue | null, fallback: string) {
  return safeAdminPath(value) || fallback;
}

function go(path: string, message: string) {
  redirect(`${path}${path.includes("?") ? "&" : "?"}ok=${encodeURIComponent(message)}`);
}

export async function staffLogin(formData: FormData) {
  await assertSameOrigin();
  const parsed = loginSchema.safeParse({
    email: String(formData.get("email") || ""),
    password: String(formData.get("password") || ""),
  });
  const email = parsed.success ? parsed.data.email.toLowerCase() : "";
  const password = parsed.success ? parsed.data.password : "";
  if (!rateLimit(`login:${await clientIp()}:${email}`, 8, 15 * 60 * 1000)) redirect("/admin/login?error=rate");
  const row = email ? getDb().select().from(staff).where(eq(staff.email, email)).get() : undefined;
  if (!parsed.success || !row || !row.active || !verifyPassword(password, row.passwordHash) || !isRole(row.role)) {
    audit(null, "login.fail", "staff", email || "unknown", "rejected");
    redirect("/admin/login?error=1");
  }
  if (passwordNeedsUpgrade(row.passwordHash)) {
    getDb().update(staff).set({ passwordHash: hashPassword(password) }).where(eq(staff.id, row.id)).run();
  }
  if (row.totpEnabled) {
    await setPreauth(row.id);
    redirect("/admin/login/2fa");
  }
  audit(row.id, "login.ok", "staff", String(row.id), row.role);
  await loginStaff(row.id);
  if (row.role === "rider") redirect("/rider");
  if (row.role === "store_manager") redirect("/desk");
  redirect("/admin");
}

export async function verifyStaffTotp(formData: FormData) {
  await assertSameOrigin();
  const staffId = await readPreauth();
  const code = String(formData.get("code") || "");
  if (!staffId || !rateLimit(`2fa:${staffId}`, 6, 10 * 60 * 1000)) redirect("/admin/login?error=rate");
  const row = getDb().select().from(staff).where(eq(staff.id, staffId)).get();
  if (!row || !row.active || !row.totpSecret || !verifyTotp(decryptSecret(row.totpSecret), code)) {
    audit(staffId, "login.2fa.fail", "staff", String(staffId || ""), "rejected");
    redirect("/admin/login/2fa?error=1");
  }
  await clearPreauth();
  audit(row.id, "login.ok", "staff", String(row.id), "2fa");
  await loginStaff(row.id);
  if (row.role === "rider") redirect("/rider");
  if (row.role === "store_manager") redirect("/desk");
  redirect("/admin");
}

export async function beginTotp() {
  const user = await requireStaff("settings.manage");
  const secret = newTotpSecret();
  getDb().update(staff).set({ totpSecret: encryptSecret(secret), totpEnabled: false }).where(eq(staff.id, user.id)).run();
  audit(user.id, "2fa.begin", "staff", String(user.id), "secret issued");
  redirect("/admin/settings");
}

export async function confirmTotp(formData: FormData) {
  const user = await requireStaff("settings.manage");
  const row = getDb().select().from(staff).where(eq(staff.id, user.id)).get();
  const code = String(formData.get("code") || "");
  if (!row?.totpSecret || !verifyTotp(decryptSecret(row.totpSecret), code)) redirect("/admin/settings?error=2fa");
  getDb().update(staff).set({ totpEnabled: true }).where(eq(staff.id, user.id)).run();
  audit(user.id, "2fa.enable", "staff", String(user.id), "enabled");
  redirect("/admin/settings?ok=Two-factor authentication is on");
}

export async function disableTotp(formData: FormData) {
  const user = await requireStaff("settings.manage");
  const row = getDb().select().from(staff).where(eq(staff.id, user.id)).get();
  const password = String(formData.get("password") || "");
  const code = String(formData.get("code") || "");
  if (!row || !verifyPassword(password, row.passwordHash) || !row.totpSecret || !verifyTotp(decryptSecret(row.totpSecret), code)) {
    redirect("/admin/settings?error=2fa");
  }
  getDb().update(staff).set({ totpEnabled: false, totpSecret: null }).where(eq(staff.id, user.id)).run();
  audit(user.id, "2fa.disable", "staff", String(user.id), "disabled");
  redirect("/admin/settings?ok=Two-factor authentication is off");
}

export async function staffLogout() {
  await logoutStaff();
  redirect("/admin/login");
}

export async function setOrderStatus(formData: FormData) {
  const user = await requireStaff("orders.update");
  const id = Number(formData.get("id"));
  const status = String(formData.get("status") || "") as OrderStatus;
  const note = String(formData.get("note") || "").slice(0, 300);
  const { readCheckoutLang } = await import("../auth");
  const { applyStaffOrderStatus } = await import("../admin-order-status");
  const result = await applyStaffOrderStatus({
    orderId: id,
    status,
    note,
    actor: user.email,
    staffId: user.id,
    role: user.role,
    storeId: user.storeId,
    lang: await readCheckoutLang(),
  });
  if (!result.ok) {
    if (result.error === "missing") redirect("/admin/orders?error=missing");
    if (result.error === "not-allowed") redirect("/admin/orders?error=not-allowed");
    redirect(`/admin/orders/${id}?error=${encodeURIComponent(result.error)}`);
  }
  go(`/admin/orders/${id}`, result.status === "cancelled" ? "Order cancelled" : "Status updated");
}

export async function assignRider(formData: FormData) {
  const user = await requireStaff("orders.assign");
  const id = Number(formData.get("id"));
  const riderId = Number(formData.get("riderId"));
  const rider = getDb().select().from(staff).where(eq(staff.id, riderId)).get();
  if (!rider || rider.role !== "rider") redirect(`/admin/orders/${id}?error=rider`);
  getDb().update(orders).set({ riderId, updatedAt: nowIso() }).where(eq(orders.id, id)).run();
  getDb().insert(orderEvents).values({ orderId: id, status: "assigned", note: rider.name, actor: user.email, createdAt: nowIso() }).run();
  audit(user.id, "order.assign", "order", String(id), rider.name);
  go(`/admin/orders/${id}`, "Rider assigned");
}

export async function unlockPodOtpAction(formData: FormData) {
  const user = await requireStaff("orders.update");
  if (user.role !== "owner" && user.role !== "store_manager" && user.role !== "support") redirect(`/admin/orders/${Number(formData.get("id"))}?error=unlock`);
  const id = Number(formData.get("id"));
  const { unlockPodOtp } = await import("../pod-security");
  const saved = unlockPodOtp(id, { id: user.id, name: user.name, email: user.email });
  if (!saved.ok) redirect(`/admin/orders/${id}?error=${encodeURIComponent(saved.error)}`);
  go(`/admin/orders/${id}`, "Delivery OTP unlocked");
}

export async function handoverOrderAction(formData: FormData) {
  const user = await requireStaff("orders.update");
  const id = Number(formData.get("id"));
  const riderId = Number(formData.get("riderId"));
  const { assertOrderScope } = await import("../order-scope");
  if (!assertOrderScope(user, id).ok) redirect(`/admin/orders/${id}?error=scope`);
  const { handoverOrder } = await import("../handover");
  const saved = handoverOrder({ orderId: id, riderId, actor: user.email, staffId: user.id, staffName: user.name || user.email, staffKind: "admin" });
  if (!saved.ok) redirect(`/admin/orders/${id}?error=${encodeURIComponent(saved.error)}`);
  go(`/admin/orders/${id}`, saved.replayed ? "Already handed over" : "Handed over to rider");
}

export async function refundOrder(formData: FormData) {
  const user = await requireStaff("orders.refund");
  const id = Number(formData.get("id"));
  const { assertOrderScope } = await import("../order-scope");
  if (!assertOrderScope(user, id).ok) redirect(`/admin/orders/${id}?error=scope`);
  const amount = parseRupees(String(formData.get("amount") || ""));
  if (!id || amount == null) redirect(`/admin/orders/${id}?error=refund`);
  const { recordRefund } = await import("../refunds");
  const key = String(formData.get("idempotencyKey") || "").trim() || `web-${id}-${amount}-${user.id}-${Date.now()}`;
  const saved = await recordRefund({
    orderId: id,
    amountPaise: amount,
    reason: String(formData.get("reason") || "Admin refund"),
    actor: user.email,
    staffId: user.id,
    idempotencyKey: key,
  });
  if (!saved.ok) redirect(`/admin/orders/${id}?error=${encodeURIComponent(saved.messages.en)}`);
  go(`/admin/orders/${id}`, saved.replayed ? "Refund already recorded" : saved.messages.en);
}

export async function adjustWalletAction(formData: FormData) {
  const user = await requireStaff("customers.write");
  const customerId = Number(formData.get("customerId"));
  const type = String(formData.get("type") || "") === "debit" ? "debit" : "credit";
  const amount = parseRupees(String(formData.get("amount") || ""));
  const reason = String(formData.get("reason") || "").trim();
  if (!customerId || amount == null || amount <= 0) redirect(`/admin/customers/${customerId}?error=wallet-amount`);
  if (!reason) redirect(`/admin/customers/${customerId}?error=wallet-reason`);
  const { adminAdjustWallet } = await import("../wallet");
  const key = String(formData.get("idempotencyKey") || "").trim() || `admin-wallet-${customerId}-${user.id}-${Date.now()}`;
  const saved = adminAdjustWallet({ customerId, type, amountPaise: amount, reason, staffId: user.id, idempotencyKey: key });
  if (!saved.ok) redirect(`/admin/customers/${customerId}?error=${encodeURIComponent(saved.messages.en)}`);
  audit(user.id, "wallet.adjust", "customer", String(customerId), `${type} ${amount} ${reason}`.slice(0, 240));
  go(`/admin/customers/${customerId}`, saved.replayed ? "Wallet adjustment already recorded" : "Wallet adjusted");
}

export async function saveProduct(formData: FormData) {
  const user = await requireStaff("products.read");
  const stockOnly = !user || user.role === "store_manager";
  const id = Number(formData.get("id") || 0);
  if (stockOnly && user.role !== "owner") {
    redirect("/admin/products?error=not-allowed");
  }
  await requireStaff("cities.manage");
  const name = String(formData.get("name") || "").trim();
  const sku = String(formData.get("sku") || "").trim();
  if (!name) redirect("/admin/products?error=name");
  const db = getDb();
  const slugs = new Set(db.select().from(products).all().map((product) => product.slug));
  const minRaw = String(formData.get("min_order_qty") ?? "").trim();
  const maxRaw = String(formData.get("max_order_qty") ?? "").trim();
  const minOrderQty = minRaw === "" ? 1 : Math.max(1, Math.round(Number(minRaw) || 1));
  const maxOrderQty = maxRaw === "" ? null : Math.max(1, Math.round(Number(maxRaw) || 1));
  if (maxOrderQty != null && maxOrderQty < minOrderQty) redirect(`/admin/products/${id || "new"}?error=qty`);
  const values = {
    name,
    sku,
    summary: String(formData.get("summary") || ""),
    detailsHtml: String(formData.get("details") || ""),
    brand: String(formData.get("brand") || ""),
    unit: String(formData.get("unit") || ""),
    hsn: String(formData.get("hsn") || ""),
    gstRateBps: Math.round(Number(formData.get("gst_rate") || 18) * 100),
    weightGrams: Number(formData.get("weight_grams") || 0) || 0,
    enabled: formData.get("enabled") === "on",
    featured: formData.get("featured") === "on",
    searchText: `${name} ${sku} ${String(formData.get("brand") || "")}`.toLowerCase(),
    minOrderQty,
    maxOrderQty,
  };
  let productId = id;
  if (id) {
    db.update(products).set(values).where(eq(products.id, id)).run();
  } else {
    const price = parseRupees(String(formData.get("price") || "")) ?? 0;
    const inserted = db.insert(products).values({ ...values, slug: uniqueSlug(sku ? `${name}-${sku}` : name, slugs) }).run();
    productId = Number(inserted.lastInsertRowid);
    const variant = db
      .insert(variants)
      .values({
        productId,
        sku,
        name: String(formData.get("size") || "Standard"),
        brand: values.brand,
        size: String(formData.get("size") || ""),
        grade: String(formData.get("grade") || ""),
        pricePaise: price,
        enabled: true,
      })
      .run();
    const stockStoreId = Number(formData.get("stock_store_id") || 0);
    const stockRaw = String(formData.get("stock_qty") ?? "").trim();
    const stockQty = stockRaw === "" ? 0 : Math.max(0, Math.round(Number(stockRaw) || 0));
    if (stockStoreId) {
      setStoreInventory({
        storeId: stockStoreId,
        variantId: Number(variant.lastInsertRowid),
        qty: stockQty,
        reason: "admin_adjust",
        referenceType: "product",
        referenceId: String(productId),
        note: "new product",
      });
    }
  }
  const categoryId = Number(formData.get("categoryId") || 0);
  if (categoryId) {
    db.delete(productCategories).where(eq(productCategories.productId, productId)).run();
    db.insert(productCategories).values({ productId, categoryId }).run();
  }
  const shadePickerRaw = String(formData.get("shade_picker") || formData.get("shadePicker") || "").trim();
  syncProductPaintShade(productId, {
    shadePicker: shadePickerRaw || undefined,
    shadeRequired: String(formData.get("shade_required") ?? formData.get("shadeRequired") ?? ""),
    preserveExisting: Boolean(id) && !shadePickerRaw,
  });
  audit(user.id, id ? "product.update" : "product.create", "product", String(productId), name);
  go(`/admin/products/${productId}`, "Product saved");
}

export async function saveVariant(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const productId = Number(formData.get("productId"));
  const price = parseRupees(String(formData.get("price") || ""));
  if (price == null) redirect(`/admin/products/${productId}?error=price`);
  const id = Number(formData.get("id") || 0);
  const values = {
    sku: String(formData.get("sku") || ""),
    name: String(formData.get("name") || "Standard"),
    brand: String(formData.get("brand") || ""),
    size: String(formData.get("size") || ""),
    grade: String(formData.get("grade") || ""),
    pricePaise: price,
    comparePaise: parseRupees(String(formData.get("compare") || "")),
    enabled: formData.get("enabled") === "on",
  };
  if (id) getDb().update(variants).set(values).where(eq(variants.id, id)).run();
  else getDb().insert(variants).values({ ...values, productId }).run();
  audit(user.id, "variant.save", "product", String(productId), values.name);
  go(`/admin/products/${productId}`, "Variant saved");
}

export async function saveStock(formData: FormData) {
  const user = await requireStaff("products.stock");
  const productId = Number(formData.get("productId"));
  const variantId = Number(formData.get("variantId"));
  const storeId = Number(formData.get("storeId"));
  if (user.role === "store_manager" && user.storeId && user.storeId !== storeId) redirect(`/admin/products/${productId}?error=not-allowed`);
  const qty = Math.max(0, Math.round(Number(formData.get("qty") || 0)));
  const back = safeReturn(formData.get("return"), `/admin/products/${productId}`);
  setStoreInventory({
    storeId,
    variantId,
    qty,
    inStock: formData.has("inStock") ? formData.get("inStock") === "on" && qty > 0 : qty > 0,
    reason: "admin_adjust",
    referenceType: "variant",
    referenceId: String(variantId),
    note: `admin ${user.email}`,
  });
  audit(user.id, "stock.update", "variant", String(variantId), `${storeId}:${qty}`);
  go(back, "Stock saved");
}

export async function saveCityPrice(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const productId = Number(formData.get("productId"));
  const variantId = Number(formData.get("variantId"));
  const cityId = Number(formData.get("cityId"));
  const raw = String(formData.get("price") || "").trim();
  const db = getDb();
  if (!raw) {
    db.delete(cityPrices).where(and(eq(cityPrices.variantId, variantId), eq(cityPrices.cityId, cityId))).run();
  } else {
    const price = parseRupees(raw);
    if (price == null) redirect(`/admin/products/${productId}?error=price`);
    const existing = db.select().from(cityPrices).all().find((row) => row.variantId === variantId && row.cityId === cityId);
    if (existing) {
      db.update(cityPrices)
        .set({ pricePaise: price })
        .where(and(eq(cityPrices.variantId, variantId), eq(cityPrices.cityId, cityId)))
        .run();
    } else db.insert(cityPrices).values({ variantId, cityId, pricePaise: price }).run();
  }
  audit(user.id, "price.city", "variant", String(variantId), `${cityId}:${raw}`);
  go(`/admin/products/${productId}`, "City price saved");
}

export async function addFaq(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const productId = Number(formData.get("productId"));
  const question = String(formData.get("question") || "").trim();
  const answer = String(formData.get("answer") || "").trim();
  if (question && answer) {
    getDb().insert(faqs).values({ productId, question, answer, sortOrder: 0 }).run();
    audit(user.id, "faq.add", "product", String(productId), question);
  }
  go(`/admin/products/${productId}`, "FAQ saved");
}

export async function addImage(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const productId = Number(formData.get("productId"));
  const url = String(formData.get("url") || "").trim();
  if (url.startsWith("https://") || url.startsWith("/")) {
    getDb().insert(productImages).values({ productId, url, sortOrder: 9, isCover: formData.get("cover") === "on" }).run();
    audit(user.id, "image.add", "product", String(productId), url);
  }
  go(`/admin/products/${productId}`, "Image saved");
}

export async function importCatalog(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const file = formData.get("file");
  if (!(file instanceof File)) redirect("/admin/products?error=file");
  const buffer = Buffer.from(await file.arrayBuffer());
  const rows = file.name.toLowerCase().endsWith(".csv") ? parseCsv(buffer.toString("utf8")) : parseWorkbook(buffer);
  const storeId = Number(formData.get("storeId") || 0);
  const store = storeId ? getDb().select().from(stores).where(eq(stores.id, storeId)).get() : undefined;
  if (!store) redirect("/admin/products?error=store");
  const result = importCatalogRows(rows, store.id);
  audit(user.id, "catalog.import", "product", file.name, `${result.created} created, ${result.updated} updated`);
  go("/admin/products", `Imported ${result.created} new, ${result.updated} updated, grouped ${result.grouped}`);
}

export async function saveCategory(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const id = Number(formData.get("id") || 0);
  const name = String(formData.get("name") || "").trim();
  if (!name) redirect("/admin/categories?error=name");
  let imageUrl: string | null = null;
  const postedUrl = String(formData.get("image_url") || "").trim();
  if (postedUrl.startsWith("https://") || postedUrl.startsWith("/")) imageUrl = postedUrl;
  const file = formData.get("file");
  if (file instanceof File && file.size > 0) {
    try {
      const stored = await storeMedia({ bytes: Buffer.from(await file.arrayBuffer()), contentType: file.type || "image/jpeg", folder: "categories", filename: file.name || "category.jpg" });
      imageUrl = stored.url;
    } catch (error) {
      redirect(`/admin/categories?error=${encodeURIComponent(error instanceof Error ? error.message : "Upload failed")}`);
    }
  }
  const parentRaw = String(formData.get("parent_id") || "").trim();
  const saved = saveCategoryRecord({
    id,
    name,
    slug: String(formData.get("slug") || ""),
    description: String(formData.get("description") || ""),
    parentId: parentRaw ? Number(parentRaw) : null,
    sortOrder: Number(formData.get("sort") || 0) || 0,
    gstRateBps: Math.round(Number(formData.get("gst_rate") || 18) * 100),
    enabled: formData.get("enabled") === "on" || formData.get("enabled") === "1",
    imageUrl,
    applyGst: formData.get("apply_gst") === "on",
  });
  if (!saved.ok) redirect(`/admin/categories?error=${encodeURIComponent(saved.error)}`);
  audit(user.id, "category.save", "category", String(saved.id), name);
  go("/admin/categories", "Category saved");
}

export async function saveCity(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const id = Number(formData.get("id"));
  const rupee = (key: string) => parseRupees(String(formData.get(key) || "")) ?? 0;
  getDb()
    .update(cities)
    .set({
      enabled: formData.get("enabled") === "on",
      minOrderPaise: rupee("min_order"),
      deliveryBasePaise: rupee("delivery_base"),
      freeDeliveryAbovePaise: null,
      perKmPaise: rupee("per_km"),
      includedKm: Number(formData.get("included_km") || 0) || 0,
      perKgPaise: rupee("per_kg"),
      surgePercent: Number(formData.get("surge") || 0) || 0,
      deliveryTimeText: String(formData.get("timing") || "60 minutes"),
      serviceRadiusKm: Number(formData.get("radius") || 20) || 20,
      etaConfig: etaConfigFromForm(formData),
    })
    .where(eq(cities.id, id))
    .run();
  const lines = String(formData.get("pincodes") || "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  const db = getDb();
  db.delete(pincodes).where(eq(pincodes.cityId, id)).run();
  for (const line of lines) {
    const [codeRaw, distanceRaw, etaRaw] = line.split(",");
    const code = (codeRaw || "").replace(/\D/g, "");
    if (!/^[1-9]\d{5}$/.test(code)) continue;
    const distanceKm = Number(distanceRaw || 6) || 6;
    const etaMinutes = etaRaw && Number(etaRaw) > 0 ? Math.round(Number(etaRaw)) : null;
    db.insert(pincodes)
      .values({ cityId: id, code, enabled: true, distanceKm, etaMinutes })
      .onConflictDoUpdate({ target: pincodes.code, set: { cityId: id, distanceKm, etaMinutes, enabled: true } })
      .run();
  }
  seedPincodeCentres(getSqlite());
  audit(user.id, "city.save", "city", String(id), `${lines.length} pincodes`);
  go(`/admin/cities/${id}`, "City saved");
}

export async function saveStore(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const id = Number(formData.get("id") || 0);
  const name = String(formData.get("name") || "").trim();
  const values = {
    name,
    cityId: Number(formData.get("cityId")),
    address: String(formData.get("address") || ""),
    phone: String(formData.get("phone") || ""),
    opensAt: String(formData.get("opens") || "07:00"),
    closesAt: String(formData.get("closes") || "21:00"),
    radiusKm: Number(formData.get("radius") || 20) || 20,
    enabled: formData.get("enabled") === "on",
    isDarkStore: formData.get("dark") === "on",
    legalName: String(formData.get("legalName") || ""),
    gstin: String(formData.get("gstin") || "").trim().toUpperCase(),
    legalAddress: String(formData.get("legalAddress") || ""),
    stateCode: String(formData.get("stateCode") || "").replace(/\D/g, "").slice(-2),
  };
  if (id) getDb().update(stores).set(values).where(eq(stores.id, id)).run();
  else {
    const slugs = new Set(getDb().select().from(stores).all().map((store) => store.slug));
    getDb().insert(stores).values({ ...values, slug: uniqueSlug(name, slugs) }).run();
  }
  audit(user.id, "store.save", "store", String(id || name), name);
  go("/admin/stores", "Store saved");
}

export async function copyStock(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const storeId = Number(formData.get("storeId"));
  const source = getDb().select().from(stores).where(eq(stores.slug, "lucknow-dark-store")).get();
  if (!source) redirect("/admin/stores?error=source");
  const rows = getDb().select().from(inventory).all().filter((row) => row.storeId === source.id);
  for (const row of rows) {
    setStoreInventory({
      storeId,
      variantId: row.variantId,
      qty: row.qty,
      inStock: row.inStock,
      reason: "admin_adjust",
      referenceType: "copy",
      referenceId: String(source.id),
      note: "copy stock",
    });
  }
  audit(user.id, "stock.copy", "store", String(storeId), `${rows.length} rows`);
  go("/admin/stores", "Stock copied from Lucknow");
}

export async function saveCoupon(formData: FormData) {
  const user = await requireStaff("cities.manage");
  const id = Number(formData.get("id") || 0);
  const type = String(formData.get("type")) === "flat" ? "flat" : "percent";
  const rawValue = Number(formData.get("value") || 0);
  const value = type === "percent" ? Math.round(rawValue * 100) : rupeesToPaise(rawValue);
  const values = {
    code: String(formData.get("code") || "").trim().toUpperCase(),
    type,
    value,
    minOrderPaise: parseRupees(String(formData.get("min_order") || "0")) ?? 0,
    maxDiscountPaise: String(formData.get("max_discount") || "").trim() ? parseRupees(String(formData.get("max_discount"))) : null,
    cityId: Number(formData.get("cityId") || 0) || null,
    active: formData.get("active") === "on",
    usageLimit: String(formData.get("usage_limit") || "").trim() ? Number(formData.get("usage_limit")) : null,
    perCustomerLimit: String(formData.get("per_customer_limit") || "").trim() ? Number(formData.get("per_customer_limit")) : null,
    startsAt: optionalIso(String(formData.get("starts_at") || "")),
    endsAt: optionalIso(String(formData.get("ends_at") || "")),
  };
  if (!values.code) redirect("/admin/coupons?error=code");
  if (id) getDb().update(coupons).set(values).where(eq(coupons.id, id)).run();
  else getDb().insert(coupons).values({ ...values, usedCount: 0 }).run();
  audit(user.id, "coupon.save", "coupon", values.code, type);
  go("/admin/coupons", "Coupon saved");
}

function optionalIso(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function etaConfigFromForm(formData: FormData): string {
  const profile = defaultEtaProfile();
  let custom = false;
  for (const vehicle of ["bike", "e_rickshaw", "loader", "tempo", "tractor"] as const) {
    const speed = Number(formData.get(`speed_${vehicle}`));
    const loading = Number(formData.get(`load_${vehicle}`));
    if (Number.isFinite(speed) && speed > 0) {
      profile.speeds[vehicle] = speed;
      custom = true;
    }
    if (Number.isFinite(loading) && loading >= 0 && String(formData.get(`load_${vehicle}`) || "") !== "") {
      profile.loading[vehicle] = loading;
      custom = true;
    }
  }
  return custom ? JSON.stringify(profile) : "";
}

export async function saveBanner(formData: FormData) {
  const user = await requireStaff("content.manage");
  const id = Number(formData.get("id") || 0);
  let imageUrl = String(formData.get("image") || "").trim() || null;
  const file = formData.get("file");
  if (file instanceof File && file.size > 0) {
    try {
      const stored = await storeMedia({
        bytes: Buffer.from(await file.arrayBuffer()),
        contentType: file.type || "image/jpeg",
        folder: "banners",
        filename: file.name || "banner.jpg",
      });
      imageUrl = stored.url;
    } catch (error) {
      redirect(`/admin/banners?error=${encodeURIComponent(error instanceof Error ? error.message : "Upload failed")}`);
    }
  }
  const allCities = formData.get("allCities") === "on" || formData.getAll("citySlug").length === 0;
  const slugs = allCities
    ? ""
    : formData
        .getAll("citySlug")
        .map((value) => String(value).trim().toLowerCase())
        .filter(Boolean)
        .join(",");
  const platformRaw = String(formData.get("platform") || "both");
  const values = {
    title: String(formData.get("title") || "").trim(),
    subtitle: String(formData.get("subtitle") || ""),
    href: buildCtaLink(String(formData.get("linkKind") || "url"), String(formData.get("linkValue") || formData.get("href") || "/")),
    ctaLabel: String(formData.get("ctaLabel") || "").trim().slice(0, 40),
    imageUrl,
    sortOrder: Number(formData.get("sort") || 0) || 0,
    active: formData.get("active") === "on",
    cityId: null,
    citySlugs: slugs,
    platform: platformRaw === "web" || platformRaw === "app" ? platformRaw : "both",
    startsAt: optionalIso(String(formData.get("startsAt") || "")),
    endsAt: optionalIso(String(formData.get("endsAt") || "")),
  };
  if (!values.title) redirect("/admin/banners?error=title");
  if (id) getDb().update(banners).set(values).where(eq(banners.id, id)).run();
  else getDb().insert(banners).values(values).run();
  audit(user.id, "banner.save", "banner", String(id || values.title), values.title);
  go("/admin/banners", "Banner saved");
}

export async function deleteBanner(formData: FormData) {
  const user = await requireStaff("content.manage");
  const id = Number(formData.get("id") || 0);
  getDb().delete(banners).where(eq(banners.id, id)).run();
  audit(user.id, "banner.delete", "banner", String(id), "deleted");
  go("/admin/banners", "Banner deleted");
}

export async function moveBanner(formData: FormData) {
  await requireStaff("content.manage");
  const id = Number(formData.get("id") || 0);
  const dir = formData.get("dir") === "up" ? -1 : 1;
  const rows = getSqlite().prepare("SELECT id, sort_order as sortOrder FROM banners ORDER BY sort_order, id").all() as { id: number; sortOrder: number }[];
  const index = rows.findIndex((row) => row.id === id);
  const other = rows[index + dir];
  if (index < 0 || !other) redirect("/admin/banners");
  const current = rows[index];
  const left = current.sortOrder === other.sortOrder ? index : current.sortOrder;
  const right = current.sortOrder === other.sortOrder ? index + dir : other.sortOrder;
  getSqlite().prepare("UPDATE banners SET sort_order = ? WHERE id = ?").run(right, current.id);
  getSqlite().prepare("UPDATE banners SET sort_order = ? WHERE id = ?").run(left, other.id);
  go("/admin/banners", "Order updated");
}

export async function saveOfferDisplay(formData: FormData) {
  const user = await requireStaff("content.manage");
  const id = Number(formData.get("id") || 0);
  const allCities = formData.get("allCities") === "on" || formData.getAll("citySlug").length === 0;
  const slugs = allCities
    ? ""
    : formData
        .getAll("citySlug")
        .map((value) => String(value).trim().toLowerCase())
        .filter(Boolean)
        .join(",");
  getDb()
    .update(coupons)
    .set({
      showOnHome: formData.get("showOnHome") === "on",
      displayTitle: String(formData.get("displayTitle") || "").trim().slice(0, 80),
      description: String(formData.get("description") || "").trim().slice(0, 240),
      citySlugs: slugs,
      startsAt: optionalIso(String(formData.get("startsAt") || "")),
      endsAt: optionalIso(String(formData.get("endsAt") || "")),
    })
    .where(eq(coupons.id, id))
    .run();
  audit(user.id, "offer.display", "coupon", String(id), formData.get("showOnHome") === "on" ? "home" : "hidden");
  go("/admin/banners", "Offer display saved");
}

export async function saveCustomer(formData: FormData) {
  const user = await requireStaff("customers.write");
  const id = Number(formData.get("id"));
  const gstin = normalizeGstin(String(formData.get("gstin") || ""));
  if (!validGstin(gstin)) redirect(`/admin/customers/${id}?error=gstin`);
  getDb()
    .update(customers)
    .set({
      name: String(formData.get("name") || ""),
      email: String(formData.get("email") || ""),
      gstin,
      khataLimitPaise: parseRupees(String(formData.get("limit") || "0")) ?? 0,
    })
    .where(eq(customers.id, id))
    .run();
  const adjust = parseRupees(String(formData.get("adjust") || ""));
  if (adjust) {
    const customer = getDb().select().from(customers).where(eq(customers.id, id)).get();
    if (customer) {
      getDb().update(customers).set({ khataBalancePaise: customer.khataBalancePaise + adjust }).where(eq(customers.id, id)).run();
      getDb().insert(khataEntries).values({ customerId: id, amountPaise: adjust, note: String(formData.get("adjust_note") || "Adjustment"), createdAt: nowIso() }).run();
    }
  }
  audit(user.id, "customer.save", "customer", String(id), gstin);
  go(`/admin/customers/${id}`, "Customer saved");
}

export async function saveRider(formData: FormData) {
  const user = await requireStaff("riders.manage");
  const id = Number(formData.get("id") || 0);
  const name = String(formData.get("name") || "").trim();
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const phone = normalizePhone(String(formData.get("phone") || "")) || "";
  const commission = parseRupees(String(formData.get("commission") || "0")) ?? 0;
  const storeId = Number(formData.get("storeId") || 0) || null;
  if (id) {
    getDb().update(staff).set({ name, phone, commissionPaise: commission, storeId, active: formData.get("active") === "on" }).where(eq(staff.id, id)).run();
  } else {
    const password = String(formData.get("password") || "");
    if (password.length < 8) redirect("/admin/riders?error=password");
    getDb()
      .insert(staff)
      .values({
        name,
        email,
        phone,
        passwordHash: hashPassword(password),
        role: "rider",
        storeId,
        active: true,
        commissionPaise: commission,
        createdAt: nowIso(),
      })
      .run();
  }
  audit(user.id, "rider.save", "staff", email, name);
  go("/admin/riders", "Rider saved");
}

export async function payRider(formData: FormData) {
  const user = await requireStaff("riders.manage");
  const riderId = Number(formData.get("riderId"));
  const amount = parseRupees(String(formData.get("amount") || ""));
  if (!amount) redirect("/admin/riders?error=amount");
  getDb().insert(riderPayouts).values({ riderId, amountPaise: amount, note: String(formData.get("note") || ""), createdAt: nowIso() }).run();
  audit(user.id, "rider.payout", "staff", String(riderId), String(amount));
  go("/admin/riders", "Payout recorded");
}

export async function saveStaff(formData: FormData) {
  const user = await requireStaff("staff.manage");
  const id = Number(formData.get("id") || 0);
  const role = String(formData.get("role") || "support");
  if (!isRole(role) || role === "owner" && user.role !== "owner") redirect("/admin/staff?error=role");
  const name = String(formData.get("name") || "").trim();
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const storeId = Number(formData.get("storeId") || 0) || null;
  if (id) {
    getDb().update(staff).set({ name, role, storeId, active: formData.get("active") === "on" }).where(eq(staff.id, id)).run();
    const password = String(formData.get("password") || "");
    if (password) {
      if (password.length < 8) redirect("/admin/staff?error=password");
      getDb().update(staff).set({ passwordHash: hashPassword(password) }).where(eq(staff.id, id)).run();
    }
  } else {
    const password = String(formData.get("password") || "");
    if (password.length < 8) redirect("/admin/staff?error=password");
    getDb()
      .insert(staff)
      .values({ name, email, phone: "", passwordHash: hashPassword(password), role, storeId, active: true, commissionPaise: 0, createdAt: nowIso() })
      .run();
  }
  audit(user.id, "staff.save", "staff", email, role);
  go("/admin/staff", "Staff saved");
}

export async function saveTemplate(formData: FormData) {
  const user = await requireStaff("content.manage");
  const id = Number(formData.get("id"));
  getDb()
    .update(notificationTemplates)
    .set({
      name: String(formData.get("name") || ""),
      body: String(formData.get("body") || ""),
      active: formData.get("active") === "on",
    })
    .where(eq(notificationTemplates.id, id))
    .run();
  audit(user.id, "template.save", "template", String(id), "");
  go("/admin/notifications", "Template saved");
}

export async function saveSettings(formData: FormData) {
  const user = await requireStaff("settings.manage");
  const keys = [
    "store_name",
    "legal_name",
    "tagline",
    "phone",
    "email",
    "whatsapp",
    "address",
    "gstin",
    "state_name",
    "state_code",
    "delivery_timing",
    "theme_navy",
    "theme_amber",
    "logo_url",
    "default_gst_bps",
    "delivery_gst_bps",
  ];
  for (const key of keys) setSetting(key, String(formData.get(key) || ""));
  setSetting("prices_include_gst", formData.get("prices_include_gst") === "on" ? "true" : "false");
  setSetting("accept_outside_hours", formData.get("accept_outside_hours") === "on" ? "true" : "false");
  const { acceptOrdersLockedOff } = await import("../accept-orders");
  const wantOrders = formData.get("accept_orders") === "on" && !acceptOrdersLockedOff();
  setSetting("accept_orders", wantOrders ? "true" : "false");
  setSetting("maintenance_mode", formData.get("maintenance_mode") === "on" ? "true" : "false");
  setSetting("maintenance_message", String(formData.get("maintenance_message") || "").slice(0, 400));
  setSetting("served_pin_enforcement", String(formData.get("served_pin_enforcement") || "all_lucknow") === "listed" ? "listed" : "all_lucknow");
  setSetting("hours_enforced", formData.get("hours_enforced") === "on" ? "true" : "false");
  setSetting("store_hours_open", String(formData.get("store_hours_open") || "").slice(0, 5));
  setSetting("store_hours_close", String(formData.get("store_hours_close") || "").slice(0, 5));
  setSetting("order_cutoff_text", String(formData.get("order_cutoff_text") || "").slice(0, 200));
  setSetting("capacity_orders_per_hour", String(Math.max(0, Number(formData.get("capacity_orders_per_hour") || 0) || 0)));
  setSetting("unloading_note_enabled", formData.get("unloading_note_enabled") === "on" ? "true" : "false");
  setSetting("in_app_notifications", formData.get("in_app_notifications") === "on" ? "true" : "false");
  setSetting("sms_notifications", "false");
  setSetting("vehicle_max_length_cm", String(formData.get("vehicle_max_length_cm") || "").slice(0, 400));
  setSetting("wallet_enabled", formData.get("wallet_enabled") === "on" ? "true" : "false");
  setSetting("late_fee_waiver_enabled", formData.get("late_fee_waiver_enabled") === "on" ? "true" : "false");
  setSetting("late_fee_waiver_grace_min", String(Math.max(0, Math.floor(Number(formData.get("late_fee_waiver_grace_min") || 0) || 0))));
  setSetting("exchange_rider_fee_paise", String(Math.max(0, Math.floor(Number(formData.get("exchange_rider_fee_paise") || 4900) || 4900))));
  setSetting("address_change_rider_fee_paise", String(Math.max(0, Math.floor(Number(formData.get("address_change_rider_fee_paise") || 4900) || 4900))));
  setSetting("return_damage_window_hours", String(Math.max(1, Math.floor(Number(formData.get("return_damage_window_hours") || 12) || 12))));
  setSetting("return_change_of_mind_window_hours", String(Math.max(1, Math.floor(Number(formData.get("return_change_of_mind_window_hours") || 72) || 72))));
  setSetting("refund_method_en", String(formData.get("refund_method_en") || "").slice(0, 300));
  setSetting("refund_method_hi", String(formData.get("refund_method_hi") || "").slice(0, 300));
  setSetting("refund_method_hinglish", String(formData.get("refund_method_hinglish") || "").slice(0, 300));
  audit(user.id, "settings.save", "settings", "store", getSettingSafe());
  go("/admin/settings", "Settings saved");
}

function getSettingSafe() {
  return "updated";
}

export async function acceptOrder(formData: FormData) {
  const user = await requireStaff("orders.accept");
  const id = Number(formData.get("id"));
  const order = getDb().select().from(orders).where(eq(orders.id, id)).get();
  if (!order || order.status !== "placed") redirect("/desk");
  if (user.storeId && order.storeId && order.storeId !== user.storeId) redirect("/desk?error=not-allowed");
  getDb()
    .update(orders)
    .set({ status: "confirmed", storeId: order.storeId || user.storeId, updatedAt: nowIso() })
    .where(eq(orders.id, id))
    .run();
  getDb().insert(orderEvents).values({ orderId: id, status: "confirmed", note: "Accepted at store", actor: user.email, createdAt: nowIso() }).run();
  audit(user.id, "order.accept", "order", String(id), order.number);
  const { syncFromCommerce } = await import("../order-status-sync");
  syncFromCommerce(id, { actor: user.email, staffId: user.id, note: "Accepted at store", source: "commerce" });
  scheduleOrderStatusPush(id, "confirmed");
  scheduleStaffHooterStopIfPlaced(id, "placed", "confirmed", true);
  const { dispatchAfterConfirm } = await import("../confirm-dispatch");
  dispatchAfterConfirm(id, user.email);
  await notifyOrder(id);
  const { claimPurchaseEvent } = await import("../purchase-event");
  claimPurchaseEvent(id);
  const { enqueueOrderNotifications, processNotificationOutbox } = await import("../notification-outbox");
  enqueueOrderNotifications(id, "confirmed");
  await processNotificationOutbox();
  go("/desk", "Order accepted");
}

export async function riderStatus(formData: FormData) {
  const user = await requireStaff("rider");
  const id = Number(formData.get("id"));
  const status = String(formData.get("status") || "") as OrderStatus;
  const order = getDb().select().from(orders).where(eq(orders.id, id)).get();
  if (!order || order.riderId !== user.id) redirect("/rider?error=not-allowed");
  if (!allowedTargets(order.status as OrderStatus, "rider").includes(status)) redirect("/rider?error=status");
  const { riderRequiredBlock, riderRequiredMessage } = await import("../rider-required");
  const { readCheckoutLang } = await import("../auth");
  const riderGate = riderRequiredBlock(id, status);
  if (!riderGate.ok) redirect(`/rider?error=${encodeURIComponent(riderRequiredMessage(await readCheckoutLang()))}`);
  getDb()
    .update(orders)
    .set({
      status,
      paymentStatus: status === "delivered" && order.paymentMethod === "cod" ? "paid" : order.paymentStatus,
      updatedAt: nowIso(),
    })
    .where(eq(orders.id, id))
    .run();
  getDb().insert(orderEvents).values({ orderId: id, status, note: "Rider update", actor: user.email, createdAt: nowIso() }).run();
  const { syncFromCommerce } = await import("../order-status-sync");
  syncFromCommerce(id, { actor: user.email, staffId: user.id, note: "Rider update", source: "commerce" });
  scheduleOrderStatusPush(id, status);
  await notifyOrder(id);
  go("/rider", "Updated");
}

export async function saveFacetDef(formData: FormData) {
  const user = await requireStaff("settings.manage");
  const id = Number(formData.get("id"));
  const label = String(formData.get("label") || "").trim().slice(0, 80);
  if (!id || !label) go("/admin/facets", "Missing facet");
  getDb()
    .update(facetDefs)
    .set({ label, enabled: formData.get("enabled") === "on" })
    .where(eq(facetDefs.id, id))
    .run();
  audit(user.id, "facet.save", "facet", String(id), label);
  go("/admin/facets", "Facet saved");
}

export async function saveCustomRates(formData: FormData) {
  const user = await requireStaff("settings.manage");
  const id = Number(formData.get("id"));
  const row = getDb().select().from(products).where(eq(products.id, id)).get();
  if (!row || row.listing !== "custom" || !row.customConfig) {
    go("/admin/custom", "Missing custom product");
    return;
  }
  const config = JSON.parse(row.customConfig) as CustomConfig;
  config.formulaEnabled = formData.get("enabled") === "on";
  config.confirmed = formData.get("confirmed") === "on";
  for (const rate of config.rates) {
    const raw = String(formData.get(`rate:${rate.code}`) || "").trim();
    const paise = parseRupees(raw);
    if (paise != null) rate.ratePaise = paise;
  }
  const minPaise = lowestCustomEstimate({
    enabled: config.formulaEnabled,
    measure: config.measure,
    rates: config.rates,
    sizes: config.sizes,
  });
  getDb().update(products).set({ customConfig: JSON.stringify(config) }).where(eq(products.id, id)).run();
  getDb().update(variants).set({ pricePaise: minPaise || 0 }).where(eq(variants.productId, id)).run();
  audit(user.id, "custom.rates", "product", String(id), config.confirmed ? "confirmed" : "defaults");
  go("/admin/custom", "Rates saved");
}
