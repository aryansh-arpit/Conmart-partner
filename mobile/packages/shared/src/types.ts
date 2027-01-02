import type { CityCharge } from "./pricing";
import type { VehicleType } from "./weight";
import type { AddressType, DeliveryInstructionCode, DeliverySlotId, PaymentMethod, SiteContact } from "./delivery";

export const DEFAULT_API_BASE_URL = "https://www.conmart.in";

/** Ordering stays off until `GET /api/v1/config` returns acceptOrders: true. */
export const ACCEPT_ORDERS_DEFAULT = false;

export const ORDERS_CLOSED_MESSAGE =
  "Conmart is not accepting new orders right now. You can keep browsing, and anything in your cart stays saved.";

export const HINGLISH_SUGGEST_CHIPS = ["sariya", "cement", "tiles", "paint", "nal", "putty"] as const;

export const CUSTOMER_TOKEN_KEY = "conmart.customer.token";
export const RIDER_TOKEN_KEY = "conmart.rider.token";
export const CART_ID_KEY = "conmart.customer.cart";

export type HealthResponse = {
  ok: boolean;
  service?: string;
  products?: number;
  error?: string;
};

export type ApiErrorBody = {
  code: string;
  message: string;
};

export type ApiEnvelope<T> = { ok: true; data: T } | { ok: false; error: ApiErrorBody };

export type StoreConfig = {
  acceptOrders: boolean;
  closedMessage: string;
  storeName: string;
  tagline: string;
  phone: string;
  deliveryTiming: string;
};

export type ApiCity = {
  id: number;
  slug: string;
  name: string;
  enabled: boolean;
  deliveryTimeText: string;
  serviceRadiusKm: number;
  minOrderPaise: number;
};

export type CityRef = {
  id: number;
  slug: string;
  name: string;
};

export type PinCheck =
  | { status: "invalid"; code: string; acceptOrders: boolean }
  | { status: "unknown"; code: string; acceptOrders: boolean }
  | { status: "soon"; code: string; cityName: string; acceptOrders: boolean }
  | {
      status: "ok";
      code: string;
      cityId: number;
      cityName: string;
      citySlug: string;
      distanceKm: number;
      timing: string;
      charge?: CityCharge;
      acceptOrders: boolean;
    };

export type CategoryCard = {
  id: number;
  slug: string;
  name: string;
  count: number;
  gstRateBps: number;
  image?: string | null;
};

export type ChildCategory = {
  id: number;
  slug: string;
  name: string;
  count: number;
};

export type CategoryNode = {
  id: number;
  slug: string;
  name: string;
  description: string;
  parentId: number | null;
  parentSlug: string | null;
  parentName: string | null;
};

export type ProductCard = {
  id: number;
  slug: string;
  name: string;
  brand: string;
  summary: string;
  pricePaise: number;
  comparePaise: number | null;
  image: string | null;
  qty: number;
  variantId: number;
};

export type CatalogPage = {
  city: CityRef;
  acceptOrders: boolean;
  products: ProductCard[];
};

export type CategoryDetail = {
  category: CategoryNode;
  children: ChildCategory[];
  products: ProductCard[];
};

export type VariantView = {
  id: number;
  name: string;
  sku: string;
  brand: string;
  size: string;
  grade: string;
  pricePaise: number;
  comparePaise: number | null;
  qty: number;
  /** Unit weight in kg: stated pack weight, otherwise a category estimate; null when unknown. */
  weightKg?: number | null;
  /** True when weightKg is a category/subcategory estimate. */
  weightEstimated?: boolean;
};

export type ProductImage = {
  url: string;
  thumb: string | null;
};

export type ProductAddon = {
  slug: string;
  title: string;
  reason: string;
  image: string | null;
  pricePaise: number;
  comparePaise: number | null;
  /** Numeric variant id accepted by the cart API. */
  variantId: number;
  inStock: boolean;
  madeToOrder: boolean;
  /** Unit weight in kg: stated pack weight, otherwise a category estimate; null/absent when unknown. */
  weightKg?: number | null;
  weightEstimated?: boolean;
};

export type ProductDetail = {
  id: number;
  slug: string;
  name: string;
  summary: string;
  detailsHtml: string;
  brand: string;
  sku: string;
  gstRateBps: number;
  hsn: string;
  listing: string;
  image: string | null;
  images: ProductImage[];
  faqs: { question: string; answer: string }[];
  /** Label/value specifications from the storefront product page (optional for older API payloads). */
  specs?: { label: string; value: string }[];
  /** "Frequently used with this" items (optional for older API payloads). */
  addons?: ProductAddon[];
  variants: VariantView[];
  categoryName: string | null;
  categorySlug: string | null;
  custom: {
    measure: string;
    formulaEnabled: boolean;
    confirmed: boolean;
    rates: { code: string; label: string; ratePaise: number }[];
    sizes: unknown;
  } | null;
};

export type ProductPayload = {
  city: CityRef;
  product: ProductDetail;
};

export type SearchCategory = {
  id: number;
  slug: string;
  name: string;
};

export type SearchHit = {
  id: number;
  slug: string;
  title: string;
  brand: string;
  image: string | null;
  pricePaise: number;
  comparePaise: number | null;
  categoryName: string;
};

export type SearchResult = {
  source: "v1" | "suggest" | "mock" | "empty";
  city: CityRef | null;
  categories: SearchCategory[];
  products: SearchHit[];
};

export type Customer = {
  id: number;
  name: string;
  phone: string;
  email: string;
};

export type OtpRequestResult = {
  ok: true;
  devCode?: string;
};

export type AuthSession = {
  token: string;
  customer: Customer;
};

export type CartLine = {
  itemId: number;
  variantId: number;
  productId: number;
  name: string;
  slug: string;
  variantName: string;
  qty: number;
  unitPaise: number;
  gstRateBps: number;
  weightGrams: number;
  /** True when weightGrams comes from a category estimate. */
  weightEstimated?: boolean;
  image: string | null;
  stock: number;
  listing: string;
};

export type CartPayload = {
  cartId: string;
  city: CityRef | null;
  acceptOrders: boolean;
  lines: CartLine[];
};

export type QuoteMoney = {
  subtotalPaise: number;
  discountPaise: number;
  deliveryPaise: number;
  taxPaise: number;
  totalPaise: number;
};

export type CheckoutQuote = {
  acceptOrders: boolean;
  closedMessage: string;
  cartId: string;
  quote: QuoteMoney | null;
  lines: CartLine[];
  pin: { code: string; cityName: string; timing: string } | null;
  error: string;
};

export type PlaceOrderInput = {
  name: string;
  phone: string;
  address: string;
  /** Address line 2 / area. */
  area?: string;
  landmark?: string;
  pincode: string;
  coupon?: string;
  /** Legacy free-text note. The app also sends it equal to deliveryNote for older backends. */
  note?: string;
  /** City the customer is ordering in (multi-city). The server still resolves the city from the pincode. */
  citySlug?: string;
  addressType?: AddressType;
  deliverySlot?: DeliverySlotId;
  /** Selected delivery instruction codes, e.g. ["leave_at_door_gate", "dont_ring_bell"]. */
  deliveryInstructions?: DeliveryInstructionCode[];
  /** Free-text "Other instructions", max 250 chars. */
  deliveryNote?: string;
  /** Person at the site/home to hand over to, if different from the orderer. */
  siteContact?: SiteContact | null;
  paymentMethod?: PaymentMethod;
};

export type PlaceOrderResult =
  | {
      ok: true;
      orderId: number;
      number: string;
      token: string;
      totalPaise: number;
      /** Echoed by the local fallback so the app can confirm what was saved. */
      delivery?: OrderDeliveryDetails;
    }
  | { ok: false; code: string; message: string };

/** Delivery preferences saved on an order and echoed back on tracking. */
export type OrderDeliveryDetails = {
  citySlug: string;
  addressType: AddressType | null;
  deliverySlot: DeliverySlotId | null;
  deliveryInstructions: DeliveryInstructionCode[];
  deliveryNote: string;
  siteContact: SiteContact | null;
  paymentMethod: PaymentMethod;
};

export type CustomerOrderSummary = {
  id: number;
  number: string;
  status: string;
  deliveryStatus: string;
  totalPaise: number;
  createdAt: string;
  token: string;
  trackPath: string;
};

export type TrackPayload = {
  id: number;
  number: string;
  status: string;
  deliveryStatus: string;
  cityName: string;
  placedAt: string;
  etaMinutes: number | null;
  vehicleClass: string;
  riderName: string;
  vehicleType: string;
  location: { lat: number; lon: number; updatedAt: string } | null;
  timeline: { status: string; note: string; at: string }[];
  pod: { recipient: string; note: string; photoUrl: string; verifiedAt: string } | null;
  failureReason: string;
  /** Not in the Phase 2 track payload. Present only on the local fallback so a practice delivery can finish. */
  deliveryOtp?: string | null;
  /** Delivery preferences for this order, when the server (or local fallback) returns them. */
  delivery?: OrderDeliveryDetails | null;
};

export type CustomQuoteInput = {
  slug: string;
  rate?: string;
  width?: number;
  height?: number;
  length?: number;
  sides?: string;
};

export type CustomQuote = {
  ok: true;
  acceptOrders: boolean;
  closedMessage: string;
  product: string;
  rate: string;
  measure: string;
  priced: { ok: true; measureQty: number; materialPaise: number; totalPaise: number } | { ok: false; error: string };
};

export type CustomOrderInput = CustomQuoteInput & {
  name: string;
  phone: string;
  address: string;
  area?: string;
  pincode: string;
  note?: string;
  intent: "quote" | "order";
};

export type RiderPublic = {
  id: number;
  name: string;
  phone: string;
  cityId: number | null;
  warehouseId: number | null;
  vehicleType: VehicleType;
  maxLoadKg: number;
  online: boolean;
  active: boolean;
  demo: boolean;
  lastLat: number | null;
  lastLon: number | null;
  lastPingAt: string | null;
};

export type RiderSession = {
  token: string;
  rider: RiderPublic;
};

export type RiderJob = {
  id: number;
  number: string;
  deliveryStatus: string;
  customerName: string;
  phone: string;
  dropAddress: string;
  pincode: string;
  pickupName: string;
  pickupAddress: string;
  items: { name: string; qty: number }[];
  loadGrams: number;
  vehicleClass: string;
  fits: boolean;
  etaMinutes: number | null;
  failureReason: string;
  practiceOtpHint?: string;
};

export type RiderLocationInput = {
  lat: number;
  lon: number;
  accuracy?: number | null;
  source?: "gps" | "manual" | "simulated";
};

export type PodInput = {
  otp: string;
  recipient: string;
  note?: string;
  photoBase64: string;
  contentType?: string;
};

export type DeliveryStatus = "ASSIGNED" | "ACCEPTED" | "PICKED_UP" | "OUT_FOR_DELIVERY" | "DELIVERED" | "FAILED";

export function pinSummary(pin: PinCheck): string {
  if (pin.status === "invalid") return "Enter a 6-digit pincode we can check.";
  if (pin.status === "unknown") return "That pincode is outside our delivery map.";
  if (pin.status === "soon") return `${pin.cityName} is listed, but delivery is not open there yet.`;
  return `We deliver to ${pin.code}, ${pin.cityName}. Aim: ${pin.timing}.`;
}
