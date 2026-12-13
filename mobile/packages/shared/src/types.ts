import type { VehicleClass, WeightClass } from "./weight";

export const DEFAULT_API_BASE_URL = "https://www.conmart.in";

/** Ordering stays off until the API explicitly returns true. */
export const ACCEPT_ORDERS_DEFAULT = false;

export const HINGLISH_SUGGEST_CHIPS = ["sariya", "cement", "tiles", "paint", "nal", "putty"] as const;

export const CUSTOMER_TOKEN_KEY = "conmart.customer.token";
export const RIDER_TOKEN_KEY = "conmart.rider.token";

export type HealthResponse = {
  ok: boolean;
  service?: string;
  products?: number;
  error?: string;
};

/** Live `GET /api/search/suggest` payload. */
export type SuggestCategory = {
  id: number;
  slug: string;
  name: string;
};

export type SuggestProduct = {
  id: number;
  slug: string;
  title: string;
  brand: string;
  image: string | null;
  pricePaise: number;
  comparePaise: number | null;
  categoryName: string;
};

export type SuggestResponse = {
  categories: SuggestCategory[];
  products: SuggestProduct[];
};

export type PaymentMethod = "cod" | "upi" | "razorpay" | "khata";

export const PAYMENT_METHODS: readonly PaymentMethod[] = ["cod", "upi", "razorpay", "khata"];

export type PaymentLabel = Record<PaymentMethod, string>;

export const PAYMENT_LABEL: PaymentLabel = {
  cod: "Cash on delivery",
  upi: "UPI",
  razorpay: "Razorpay",
  khata: "Khata (credit)",
};

export type Customer = {
  id: string;
  name: string;
  phone: string;
};

export type AuthChallenge = {
  sent: boolean;
  fallback: boolean;
  message: string;
};

export type AuthSession = {
  token: string;
  customer: Customer;
  fallback: boolean;
};

export type Category = {
  id: string;
  slug: string;
  name: string;
  productCount: number;
  gstRateBps: number;
};

export type ProductVariant = {
  id: string;
  sku: string;
  name: string;
  size: string;
  unit: string;
  pricePaise: number;
  comparePaise: number | null;
  weightKg: number;
  inStock: boolean;
};

export type ProductSpec = {
  label: string;
  value: string;
};

export type Product = {
  id: string;
  slug: string;
  title: string;
  brand: string;
  categorySlug: string;
  categoryName: string;
  summary: string;
  image: string | null;
  images: string[];
  specs: ProductSpec[];
  gstRateBps: number;
  madeToOrder: boolean;
  variants: ProductVariant[];
};

export type ProductSummary = {
  id: string;
  slug: string;
  title: string;
  brand: string;
  categorySlug: string;
  categoryName: string;
  image: string | null;
  pricePaise: number;
  comparePaise: number | null;
  unit: string;
  weightKg: number;
  inStock: boolean;
  madeToOrder: boolean;
};

export type ProductSort = "relevance" | "price_asc" | "price_desc" | "name";

export type ProductQuery = {
  citySlug: string;
  categorySlug?: string;
  q?: string;
  sort?: ProductSort;
  page?: number;
  pageSize?: number;
  brand?: string;
  inStock?: boolean;
};

export type ProductPage = {
  items: ProductSummary[];
  page: number;
  pageSize: number;
  total: number;
  brands: string[];
};

export type CartItemInput = {
  slug: string;
  title: string;
  brand: string;
  image: string | null;
  variantId: string;
  variantName: string;
  unit: string;
  qty: number;
  unitPricePaise: number;
  weightKg: number;
  gstRateBps: number;
  citySlug: string;
};

export type CartItem = CartItemInput & {
  id: string;
};

export type Cart = {
  items: CartItem[];
  subtotalPaise: number;
  totalWeightKg: number;
};

export type CheckoutConfig = {
  accept_orders: boolean;
  payments: PaymentMethod[];
  message: string;
};

export type QuoteRequest = {
  citySlug: string;
  pincode: string;
  couponCode?: string | null;
};

export type QuoteSuccess = {
  ok: true;
  accept_orders: boolean;
  subtotalPaise: number;
  discountPaise: number;
  deliveryPaise: number;
  taxPaise: number;
  totalPaise: number;
  totalWeightKg: number;
  weightClass: WeightClass;
  vehicleClass: VehicleClass;
  couponCode: string | null;
  currency: "INR";
  pricesIncludeGst: true;
};

export type QuoteFailure = {
  ok: false;
  accept_orders: boolean;
  error: string;
};

export type QuoteResult = QuoteSuccess | QuoteFailure;

export type PlaceOrderInput = {
  citySlug: string;
  pincode: string;
  name: string;
  phone: string;
  address: string;
  area: string;
  landmark: string;
  gstin: string;
  notes: string;
  paymentMethod: PaymentMethod;
  couponCode?: string | null;
};

export type CustomerOrderStatus =
  | "PLACED"
  | "CONFIRMED"
  | "PACKED"
  | "ASSIGNED"
  | "PICKED_UP"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED"
  | "FAILED";

export type OrderTimelineEntry = {
  status: CustomerOrderStatus;
  label: string;
  at: string;
};

export type RiderSnapshot = {
  name: string;
  vehicle: VehicleClass;
  etaMinutes: number | null;
  lat: number | null;
  lon: number | null;
  updatedAt: string | null;
};

export type CustomerOrder = {
  id: string;
  number: string;
  citySlug: string;
  status: CustomerOrderStatus;
  placedAt: string;
  items: { title: string; qty: number; unit: string; unitPricePaise: number }[];
  totalPaise: number;
  paymentMethod: PaymentMethod | null;
  addressLine: string;
  sample: boolean;
  deliveryOtp: string | null;
  rider: RiderSnapshot | null;
  timeline: OrderTimelineEntry[];
};

export type PlaceOrderResult =
  | { ok: true; accept_orders: true; order: CustomerOrder }
  | { ok: false; accept_orders: boolean; code: string; message: string };

export type CustomRequestInput = {
  citySlug: string;
  phone: string;
  item: string;
  size: string;
  quantity: string;
  notes: string;
};

export type CustomRequest = CustomRequestInput & {
  id: string;
  status: "RECEIVED";
  createdAt: string;
};

export type RiderStatus = "ASSIGNED" | "ACCEPTED" | "PICKED_UP" | "OUT_FOR_DELIVERY" | "DELIVERED" | "FAILED";

export type RiderProfile = {
  id: string;
  name: string;
  phone: string;
  citySlug: string;
  vehicle: VehicleClass;
  loadCapacityKg: number;
  online: boolean;
};

export type RiderLoginInput = {
  phone: string;
  pin?: string;
  otp?: string;
};

export type RiderSession = {
  token: string;
  rider: RiderProfile;
  fallback: boolean;
  message: string;
};

export type RiderOrderItem = {
  title: string;
  qty: number;
  unit: string;
  weightKg: number;
};

export type RiderOrder = {
  id: string;
  number: string;
  status: RiderStatus;
  citySlug: string;
  customerName: string;
  phone: string;
  addressLine: string;
  pincode: string;
  items: RiderOrderItem[];
  totalWeightKg: number;
  weightClass: WeightClass;
  vehicleClass: VehicleClass;
  paymentMethod: PaymentMethod;
  codAmountPaise: number | null;
  notes: string;
  /** Shown only while the rider API is on the local fallback. */
  practiceOtpHint: string | null;
};

export type RiderLocationInput = {
  lat: number;
  lon: number;
  orderId?: string;
  accuracyM?: number | null;
  recordedAt: string;
};

export type PodInput = {
  otp: string;
  recipientName: string;
  photoUri: string | null;
};

export type PodResult =
  | { ok: true; order: RiderOrder }
  | { ok: false; message: string };
