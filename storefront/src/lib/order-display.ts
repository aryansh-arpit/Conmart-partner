import { getSqlite } from "./db";
import { lookupPin } from "./read";
import { absoluteImageUrl } from "./site-url";
import { resolveProductPrimaryImage } from "./product-image";
import type { UiLang } from "./i18n";
import { t } from "./i18n";

export type OrderLineView = {
  id: number;
  name: string;
  qty: number;
  unitPaise: number;
  price: number;
  imageUrl: string | null;
  shadeCode: string;
  shadeName: string;
  shadeHex: string;
  variantId: number | null;
};

export type OrderCard = {
  items: OrderLineView[];
  itemsSummary: string;
  etaText: string;
  timing: string;
  addressLabel: string;
};

export function shortProductName(name: string): string {
  const trimmed = name.trim();
  const cut = trimmed.split(" · ")[0]?.trim();
  return cut || trimmed;
}

export function itemsSummary(names: string[]): string {
  if (!names.length) return "";
  const first = shortProductName(names[0] || "");
  const extra = names.length - 1;
  if (extra <= 0) return first;
  return `${first} + ${extra} more`;
}

export function shortTiming(timing: string): string {
  const text = timing.trim();
  const minutes = text.match(/^(\d+)\s*minutes?$/i);
  if (minutes) return `${minutes[1]} min`;
  return text.replace(/\bminutes\b/gi, "min");
}

export function arrivingText(lang: UiLang, timing: string): string {
  const short = shortTiming(timing);
  if (!short) return "";
  if (!/^\d/.test(short)) {
    if (lang === "hi") return "तेज़ डिलीवरी";
    if (lang === "hinglish") return "Fast delivery";
    return short;
  }
  if (lang === "hi") {
    const minutes = short.match(/^(\d+)\s*min$/i);
    return t(lang, "arriving_in", { timing: minutes ? `${minutes[1]} मिनट` : short });
  }
  return t(lang, "arriving_in", { timing: short });
}

function cityTiming(cityId: number): string {
  const row = getSqlite().prepare("SELECT delivery_time_text as timing FROM cities WHERE id = ?").get(cityId) as { timing: string } | undefined;
  return row?.timing || "";
}

/** Same per-pincode aim checkout and the header already show. Falls back to the city delivery_time_text. */
export function orderTiming(pincode: string, cityId: number): string {
  const pin = lookupPin(pincode);
  if (pin.status === "ok" && pin.timing) return pin.timing;
  return cityTiming(cityId);
}

function addressLabelFor(customerId: number | null, addressLine: string, pincode: string): string {
  if (!customerId) return "";
  const row = getSqlite()
    .prepare(
      `SELECT label FROM customer_addresses
       WHERE customer_id = ? AND deleted_at IS NULL AND pincode = ? AND lower(trim(line)) = lower(trim(?))
       ORDER BY last_used_at DESC, id DESC LIMIT 1`,
    )
    .get(customerId, pincode, addressLine) as { label: string } | undefined;
  return (row?.label || "").trim();
}

export function labelText(lang: UiLang, label: string): string {
  const key = label.trim().toLowerCase();
  if (key === "home" || label.trim() === "घर") return t(lang, "label_home");
  if (key === "work" || label.trim() === "काम") return t(lang, "label_work");
  if (key === "site" || label.trim() === "साइट") return t(lang, "label_site");
  if (key === "other" || label.trim() === "अन्य") return t(lang, "label_other");
  return label.trim();
}

export function paymentText(lang: UiLang, method: string): string {
  const key = method.trim().toLowerCase();
  if (key === "cod") return t(lang, "cod");
  if (key === "razorpay" || key === "upi") return t(lang, "razorpay");
  if (key === "khata") return t(lang, "khata");
  return method;
}

function nameTokens(value: string): string[] {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/).filter((token) => token.length > 2);
}

function namesAlign(itemName: string, productName: string): boolean {
  const item = nameTokens(itemName);
  const product = nameTokens(productName);
  if (!item.length || !product.length) return false;
  return item[0] === product[0] || productName.toLowerCase().includes(itemName.toLowerCase()) || itemName.toLowerCase().includes(product[0] || "");
}

export function resolveOrderItemImage(variantId: number | null | undefined, itemName: string): string | null {
  const sqlite = getSqlite();
  if (variantId) {
    const variant = sqlite
      .prepare(`SELECT v.product_id as productId, p.name as productName, v.name as variantName FROM variants v JOIN products p ON p.id = v.product_id WHERE v.id = ?`)
      .get(variantId) as { productId: number; productName: string; variantName: string } | undefined;
    if (variant && (namesAlign(itemName, variant.productName) || namesAlign(itemName, variant.variantName))) {
      return resolveProductPrimaryImage(variant.productId);
    }
  }
  const token = nameTokens(itemName)[0] || itemName.trim();
  const named = sqlite
    .prepare(
      `SELECT id, name FROM products
       WHERE lower(name) = lower(?) OR lower(name) LIKE lower(?) || '%' OR lower(name) LIKE lower(?) || '%'
       ORDER BY CASE WHEN lower(name) LIKE lower(?) || '%' THEN 0 ELSE 1 END, id LIMIT 8`,
    )
    .all(itemName.trim(), itemName.trim(), token, itemName.trim()) as { id: number; name: string }[];
  const match = named.find((row) => namesAlign(itemName, row.name));
  if (match) return resolveProductPrimaryImage(match.id);
  return null;
}

export function loadOrderCard(orderId: number, opts?: { absoluteImages?: boolean }): OrderCard {
  const sqlite = getSqlite();
  const order = sqlite
    .prepare("SELECT customer_id as customerId, address_line as addressLine, pincode, city_id as cityId FROM orders WHERE id = ?")
    .get(orderId) as { customerId: number | null; addressLine: string; pincode: string; cityId: number } | undefined;
  if (!order) return { items: [], itemsSummary: "", etaText: "", timing: "", addressLabel: "" };

  const rows = sqlite
    .prepare(
      `SELECT oi.id, oi.name, oi.qty, oi.unit_paise as unitPaise, oi.variant_id as variantId,
              oi.shade_code as shadeCode, oi.shade_name as shadeName, oi.shade_hex as shadeHex
       FROM order_items oi
       WHERE oi.order_id = ?
       ORDER BY oi.id`,
    )
    .all(orderId) as {
    id: number;
    name: string;
    qty: number;
    unitPaise: number;
    variantId: number | null;
    shadeCode: string;
    shadeName: string;
    shadeHex: string;
  }[];

  const items = rows.map((row) => {
    const image = resolveOrderItemImage(row.variantId, row.name);
    return {
      id: row.id,
      name: row.name,
      qty: row.qty,
      unitPaise: row.unitPaise,
      price: row.unitPaise,
      imageUrl: opts?.absoluteImages ? absoluteImageUrl(image) : image,
      shadeCode: row.shadeCode || "",
      shadeName: row.shadeName || "",
      shadeHex: row.shadeHex || "",
      variantId: row.variantId,
    };
  });
  const timing = orderTiming(order.pincode, order.cityId);
  return {
    items,
    itemsSummary: itemsSummary(items.map((item) => item.name)),
    timing,
    etaText: timing ? (/^\d/.test(shortTiming(timing)) ? `Arriving in ${shortTiming(timing)}` : timing) : "",
    addressLabel: addressLabelFor(order.customerId, order.addressLine, order.pincode),
  };
}

export function orderStillArriving(status: string, deliveryStatus?: string): boolean {
  const orderStatus = status.trim().toLowerCase();
  const delivery = (deliveryStatus || "").trim().toUpperCase();
  if (orderStatus === "cancelled" || orderStatus === "delivered") return false;
  if (delivery === "DELIVERED" || delivery === "CANCELLED" || delivery === "FAILED") return false;
  return true;
}

export function overdueEtaText(lang: UiLang): string {
  if (lang === "hi") return "थोड़ी देरी — जल्द पहुँच रहा है";
  if (lang === "hinglish") return "Thodi der — jaldi pahunch raha hai";
  return "Running late — arriving soon";
}

/** Late copy is only for an order that is already out for delivery. */
export function showsLateDeliveryCopy(status: string, deliveryStatus = ""): boolean {
  const orderStatus = status.trim().toLowerCase();
  const delivery = deliveryStatus.trim().toUpperCase();
  if (orderStatus === "cancelled" || orderStatus === "delivered") return false;
  if (delivery === "DELIVERED" || delivery === "CANCELLED" || delivery === "FAILED") return false;
  return orderStatus === "out_for_delivery" || delivery === "OUT_FOR_DELIVERY";
}
