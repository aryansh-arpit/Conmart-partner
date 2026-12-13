import { getCatalogProduct, listCatalogCategories, queryCatalog } from "./catalog";
import { checkPincode, cityProfile, listCities } from "./cities";
import { DELIVERY_GST_BPS, DEV_COUPON, quoteTotals } from "./pricing";
import type {
  AuthChallenge,
  AuthSession,
  Cart,
  CartItem,
  CartItemInput,
  Category,
  CheckoutConfig,
  CustomRequest,
  CustomRequestInput,
  Customer,
  CustomerOrder,
  CustomerOrderStatus,
  OrderTimelineEntry,
  PlaceOrderResult,
  PodInput,
  PodResult,
  Product,
  ProductPage,
  ProductQuery,
  QuoteRequest,
  QuoteResult,
  RiderLocationInput,
  RiderLoginInput,
  RiderOrder,
  RiderProfile,
  RiderSession,
  RiderStatus,
} from "./types";
import { ACCEPT_ORDERS_DEFAULT, PAYMENT_METHODS } from "./types";
import { isOtp, isPin, normalizePhone } from "./validate";
import { vehicleClassForKg, weightClass, type VehicleClass } from "./weight";

const PRACTICE_DELIVERY_OTP = "4821";
const ORDERS_PAUSED =
  "Orders are paused. Your cart and quote stay on this phone. Nothing is sent to the store until Conmart turns ordering on.";

const FLOW: { status: CustomerOrderStatus; label: string }[] = [
  { status: "PLACED", label: "Order placed" },
  { status: "CONFIRMED", label: "Store confirmed" },
  { status: "PACKED", label: "Packed at the dark store" },
  { status: "ASSIGNED", label: "Rider assigned" },
  { status: "PICKED_UP", label: "Picked up" },
  { status: "OUT_FOR_DELIVERY", label: "Out for delivery" },
  { status: "DELIVERED", label: "Delivered" },
];

function timeline(end: CustomerOrderStatus, endAt: number): OrderTimelineEntry[] {
  const endIndex = FLOW.findIndex((step) => step.status === end);
  const last = endIndex >= 0 ? endIndex : 0;
  return FLOW.slice(0, last + 1).map((step, index) => ({
    status: step.status,
    label: step.label,
    at: new Date(endAt - (last - index) * 8 * 60 * 1000).toISOString(),
  }));
}

function sampleOrders(now = Date.now()): CustomerOrder[] {
  const drift = Math.sin(now / 60000) * 0.012;
  return [
    {
      id: "CM-SAMPLE-1",
      number: "CM-10021",
      citySlug: "lucknow",
      status: "OUT_FOR_DELIVERY",
      placedAt: new Date(now - 50 * 60 * 1000).toISOString(),
      items: [{ title: "UltraTech OPC 53 Cement", qty: 4, unit: "bag", unitPricePaise: 39000 }],
      totalPaise: 160900,
      paymentMethod: "cod",
      addressLine: "12 Hazratganj, Lucknow 226001",
      sample: true,
      deliveryOtp: PRACTICE_DELIVERY_OTP,
      rider: {
        name: "Conmart rider",
        vehicle: "pickup",
        etaMinutes: 18,
        lat: 26.85 + drift,
        lon: 80.95 + drift / 2,
        updatedAt: new Date(now - 2 * 60 * 1000).toISOString(),
      },
      timeline: timeline("OUT_FOR_DELIVERY", now - 2 * 60 * 1000),
    },
    {
      id: "CM-SAMPLE-2",
      number: "CM-10008",
      citySlug: "lucknow",
      status: "DELIVERED",
      placedAt: new Date(now - 26 * 60 * 60 * 1000).toISOString(),
      items: [{ title: "Asian Paints Interior Emulsion", qty: 2, unit: "pack", unitPricePaise: 45000 }],
      totalPaise: 94900,
      paymentMethod: "upi",
      addressLine: "Gomti Nagar, Lucknow 226010",
      sample: true,
      deliveryOtp: null,
      rider: {
        name: "Conmart rider",
        vehicle: "scooter",
        etaMinutes: null,
        lat: null,
        lon: null,
        updatedAt: new Date(now - 24 * 60 * 60 * 1000).toISOString(),
      },
      timeline: timeline("DELIVERED", now - 24 * 60 * 60 * 1000),
    },
  ];
}

function riderOrder(partial: Omit<RiderOrder, "weightClass" | "vehicleClass" | "practiceOtpHint" | "totalWeightKg"> & { totalWeightKg?: number }): RiderOrder {
  const totalWeightKg =
    partial.totalWeightKg ??
    partial.items.reduce((sum, item) => sum + item.qty * item.weightKg, 0);
  return {
    ...partial,
    totalWeightKg,
    weightClass: weightClass(totalWeightKg),
    vehicleClass: vehicleClassForKg(totalWeightKg),
    practiceOtpHint: PRACTICE_DELIVERY_OTP,
  };
}

function seedRiderOrders(): RiderOrder[] {
  return [
    riderOrder({
      id: "RD-1001",
      number: "CM-10021",
      status: "ASSIGNED",
      citySlug: "lucknow",
      customerName: "Site contact",
      phone: "9800000010",
      addressLine: "12 Hazratganj, near the cathedral",
      pincode: "226001",
      items: [{ title: "UltraTech OPC 53 Cement", qty: 20, unit: "bag", weightKg: 50 }],
      paymentMethod: "cod",
      codAmountPaise: 780000,
      notes: "Call before the lane. Stairs, no lift.",
    }),
    riderOrder({
      id: "RD-1002",
      number: "CM-10022",
      status: "ASSIGNED",
      citySlug: "lucknow",
      customerName: "Site contact",
      phone: "9800000011",
      addressLine: "44 Civil Lines site gate",
      pincode: "226001",
      items: [{ title: "Tata Tiscon TMT Fe500D 12mm", qty: 4, unit: "bundle", weightKg: 80 }],
      paymentMethod: "upi",
      codAmountPaise: null,
      notes: "Leave the bundle inside the gate.",
    }),
    riderOrder({
      id: "RD-1003",
      number: "CM-10018",
      status: "PICKED_UP",
      citySlug: "lucknow",
      customerName: "Site contact",
      phone: "9800000012",
      addressLine: "Gomti Nagar, house 18",
      pincode: "226010",
      items: [{ title: "Asian Paints Interior Emulsion", qty: 2, unit: "pack", weightKg: 4 }],
      paymentMethod: "razorpay",
      codAmountPaise: null,
      notes: "Prepaid. Do not collect cash.",
    }),
  ];
}

const NEXT_STATUS: Record<RiderStatus, RiderStatus | null> = {
  ASSIGNED: "ACCEPTED",
  ACCEPTED: "PICKED_UP",
  PICKED_UP: "OUT_FOR_DELIVERY",
  OUT_FOR_DELIVERY: null,
  DELIVERED: null,
  FAILED: null,
};

function parseToken(token: string | null, audience: "customer" | "rider"): string | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts[0] !== "mock" || parts[1] !== audience || !parts[2]) return null;
  return parts[2];
}

function cartView(items: CartItem[]): Cart {
  return {
    items: items.map((item) => ({ ...item })),
    subtotalPaise: items.reduce((sum, item) => sum + item.unitPricePaise * item.qty, 0),
    totalWeightKg: items.reduce((sum, item) => sum + item.weightKg * item.qty, 0),
  };
}

export class MockBackend {
  private lines: CartItem[] = [];
  private requests: CustomRequest[] = [];
  private requestSeq = 1000;
  private riderOrders = seedRiderOrders();
  private riderOnline = false;
  private locations: RiderLocationInput[] = [];

  checkoutConfig(): CheckoutConfig {
    return {
      accept_orders: ACCEPT_ORDERS_DEFAULT,
      payments: [...PAYMENT_METHODS],
      message: ORDERS_PAUSED,
    };
  }

  listCities() {
    return listCities();
  }

  checkServiceability(pincode: string) {
    return checkPincode(pincode);
  }

  categories(): Category[] {
    return listCatalogCategories();
  }

  products(query: ProductQuery): ProductPage {
    return queryCatalog(query);
  }

  product(slug: string, citySlug: string): Product | null {
    return getCatalogProduct(slug, citySlug);
  }

  cart(): Cart {
    return cartView(this.lines);
  }

  addItem(input: CartItemInput): Cart {
    const qty = Math.min(999, Math.max(1, Math.round(input.qty)));
    const existing = this.lines.find((item) => item.variantId === input.variantId && item.slug === input.slug);
    if (existing) {
      existing.qty = Math.min(999, existing.qty + qty);
    } else {
      this.lines.push({
        ...input,
        qty,
        id: `line_${this.lines.length + 1}_${input.variantId}`,
      });
    }
    return this.cart();
  }

  updateItem(id: string, qty: number): Cart {
    const next = Math.round(qty);
    if (next < 1) this.lines = this.lines.filter((item) => item.id !== id);
    else {
      const item = this.lines.find((row) => row.id === id);
      if (item) item.qty = Math.min(999, next);
    }
    return this.cart();
  }

  removeItem(id: string): Cart {
    this.lines = this.lines.filter((item) => item.id !== id);
    return this.cart();
  }

  quote(input: QuoteRequest, acceptOrders = ACCEPT_ORDERS_DEFAULT): QuoteResult {
    const service = checkPincode(input.pincode);
    if (!service.serviceable || service.distanceKm == null) {
      return { ok: false, accept_orders: acceptOrders, error: service.message };
    }
    const code = (input.couponCode ?? "").trim().toUpperCase();
    let coupon = null;
    if (code) {
      if (code !== DEV_COUPON.code) return { ok: false, accept_orders: acceptOrders, error: "That coupon is not active." };
      coupon = DEV_COUPON;
    }
    const profile = cityProfile(service.citySlug);
    const priced = quoteTotals({
      lines: this.lines.map((item) => ({
        unitPaise: item.unitPricePaise,
        qty: item.qty,
        gstRateBps: item.gstRateBps,
        weightGrams: Math.round(item.weightKg * 1000),
      })),
      coupon,
      city: profile.charges,
      distanceKm: service.distanceKm,
      deliveryGstBps: DELIVERY_GST_BPS,
    });
    if (!priced.ok) return { ok: false, accept_orders: acceptOrders, error: priced.error };
    return {
      ok: true,
      accept_orders: acceptOrders,
      currency: "INR",
      pricesIncludeGst: true,
      couponCode: coupon ? coupon.code : null,
      subtotalPaise: priced.quote.subtotalPaise,
      discountPaise: priced.quote.discountPaise,
      deliveryPaise: priced.quote.deliveryPaise,
      taxPaise: priced.quote.taxPaise,
      totalPaise: priced.quote.totalPaise,
      totalWeightKg: priced.quote.totalWeightKg,
      weightClass: weightClass(priced.quote.totalWeightKg),
      vehicleClass: vehicleClassForKg(priced.quote.totalWeightKg),
    };
  }

  placeOrder(_input: unknown, acceptOrders = ACCEPT_ORDERS_DEFAULT): PlaceOrderResult {
    if (!acceptOrders) {
      return { ok: false, accept_orders: false, code: "ACCEPT_ORDERS_OFF", message: ORDERS_PAUSED };
    }
    return {
      ok: false,
      accept_orders: true,
      code: "PLACE_ORDER_UNAVAILABLE",
      message: "Ordering is enabled, but the place-order API did not respond. Nothing was sent.",
    };
  }

  requestOtp(phoneRaw: string): AuthChallenge {
    const phone = normalizePhone(phoneRaw);
    if (!phone) throw new Error("Enter a 10-digit mobile number.");
    return {
      sent: true,
      fallback: true,
      message: "Login API is not live yet. Enter any 6-digit code to continue on this phone.",
    };
  }

  verifyOtp(phoneRaw: string, otpRaw: string): AuthSession {
    const phone = normalizePhone(phoneRaw);
    if (!phone) throw new Error("Enter a 10-digit mobile number.");
    if (!isOtp(otpRaw)) throw new Error("Enter the 6-digit code.");
    const customer: Customer = { id: `cust_${phone}`, name: "Conmart customer", phone };
    return { token: `mock.customer.${phone}`, customer, fallback: true };
  }

  customerFromToken(token: string | null): Customer | null {
    const phone = parseToken(token, "customer");
    if (!phone) return null;
    return { id: `cust_${phone}`, name: "Conmart customer", phone };
  }

  orders(token: string | null): CustomerOrder[] {
    if (!parseToken(token, "customer")) return [];
    return sampleOrders();
  }

  order(token: string | null, id: string): CustomerOrder {
    const found = this.orders(token).find((row) => row.id === id || row.number === id);
    if (!found) throw new Error("That order is not on this phone.");
    return found;
  }

  createRequest(input: CustomRequestInput): CustomRequest {
    const phone = normalizePhone(input.phone);
    if (!phone) throw new Error("Enter a 10-digit mobile number.");
    if (!input.item.trim()) throw new Error("Tell us what you need.");
    if (!input.quantity.trim()) throw new Error("Add a quantity.");
    this.requestSeq += 1;
    const created: CustomRequest = {
      id: `QR-${this.requestSeq}`,
      status: "RECEIVED",
      createdAt: new Date().toISOString(),
      citySlug: input.citySlug || "lucknow",
      phone,
      item: input.item.trim(),
      size: input.size.trim(),
      quantity: input.quantity.trim(),
      notes: input.notes.trim(),
    };
    this.requests.unshift(created);
    return created;
  }

  riderLogin(input: RiderLoginInput): RiderSession {
    const phone = normalizePhone(input.phone);
    if (!phone) throw new Error("Enter a 10-digit mobile number.");
    const pin = (input.pin ?? "").trim();
    const otp = (input.otp ?? "").trim();
    if (!isPin(pin) && !isOtp(otp)) {
      throw new Error("Rider login is not live yet. Enter any 4-digit PIN or any 6-digit code.");
    }
    const rider = this.riderProfile(phone);
    return {
      token: `mock.rider.${phone}`,
      rider,
      fallback: true,
      message: "Rider login is not live yet. This PIN only signs you in on this phone.",
    };
  }

  riderFromToken(token: string | null): RiderProfile | null {
    const phone = parseToken(token, "rider");
    if (!phone) return null;
    return this.riderProfile(phone);
  }

  setOnline(token: string | null, online: boolean): RiderProfile {
    const rider = this.riderFromToken(token);
    if (!rider) throw new Error("Log in again to change your shift.");
    this.riderOnline = online;
    return { ...rider, online };
  }

  riderOrdersFor(token: string | null): RiderOrder[] {
    if (!this.riderFromToken(token)) return [];
    return this.riderOrders.map((order) => ({ ...order, items: order.items.map((item) => ({ ...item })) }));
  }

  riderOrder(token: string | null, id: string): RiderOrder {
    if (!this.riderFromToken(token)) throw new Error("Log in again to open this order.");
    const found = this.riderOrders.find((order) => order.id === id);
    if (!found) throw new Error("That order is not on your shift.");
    return { ...found, items: found.items.map((item) => ({ ...item })) };
  }

  updateStatus(token: string | null, id: string, status: RiderStatus, reason?: string): RiderOrder {
    const order = this.riderOrders.find((row) => row.id === id);
    if (!order || !this.riderFromToken(token)) throw new Error("That order is not on your shift.");
    if (status === "DELIVERED") {
      throw new Error("Mark delivered from proof of delivery, after the customer shares the code.");
    }
    if (status === "FAILED") {
      if (order.status !== "OUT_FOR_DELIVERY") throw new Error("You can mark a failed delivery once you are out for delivery.");
      if (!reason?.trim()) throw new Error("Add a reason for the failed delivery.");
      order.status = "FAILED";
      order.notes = reason.trim();
      return this.riderOrder(token, id);
    }
    const expected = NEXT_STATUS[order.status];
    if (expected !== status) throw new Error("That status step is not available yet.");
    order.status = status;
    return this.riderOrder(token, id);
  }

  postLocation(token: string | null, input: RiderLocationInput): { ok: true } {
    if (!this.riderFromToken(token)) throw new Error("Log in again to share location.");
    if (!Number.isFinite(input.lat) || !Number.isFinite(input.lon)) throw new Error("Location is incomplete.");
    this.locations.push(input);
    if (this.locations.length > 50) this.locations.shift();
    return { ok: true };
  }

  submitPod(token: string | null, id: string, input: PodInput): PodResult {
    const order = this.riderOrders.find((row) => row.id === id);
    if (!order || !this.riderFromToken(token)) return { ok: false, message: "That order is not on your shift." };
    if (order.status !== "OUT_FOR_DELIVERY") return { ok: false, message: "Start the delivery before collecting proof." };
    if (input.otp.trim() !== PRACTICE_DELIVERY_OTP) return { ok: false, message: "That delivery code does not match." };
    if (input.recipientName.trim().length < 2) return { ok: false, message: "Add the recipient name." };
    if (!input.photoUri) return { ok: false, message: "Add a delivery photo." };
    order.status = "DELIVERED";
    return { ok: true, order: this.riderOrder(token, id) };
  }

  private riderProfile(phone: string): RiderProfile {
    return {
      id: `rider_${phone}`,
      name: "Conmart rider",
      phone,
      citySlug: "lucknow",
      vehicle: "pickup" satisfies VehicleClass,
      loadCapacityKg: 750,
      online: this.riderOnline,
    };
  }
}

export function createMockBackend(): MockBackend {
  return new MockBackend();
}
