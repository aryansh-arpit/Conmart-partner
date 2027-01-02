import { catalogLineWeight, getCatalogProduct, listCatalogCategories, queryCatalog } from "./catalog";
import { checkPincode, cityProfile, listCities } from "./cities";
import { clampDeliveryNote, isAddressType, isDeliverySlotId, sanitizeDeliveryInstructions } from "./delivery";
import { quoteTotals } from "./pricing";
import {
  ORDERS_CLOSED_MESSAGE,
  type ApiCity,
  type CartLine,
  type CartPayload,
  type CatalogPage,
  type CategoryCard,
  type CategoryDetail,
  type CheckoutQuote,
  type CityRef,
  type CustomQuote,
  type CustomQuoteInput,
  type OrderDeliveryDetails,
  type PlaceOrderInput,
  type Customer,
  type CustomerOrderSummary,
  type OtpRequestResult,
  type PinCheck,
  type PlaceOrderResult,
  type PodInput,
  type ProductDetail,
  type ProductPayload,
  type RiderJob,
  type RiderLocationInput,
  type RiderPublic,
  type RiderSession,
  type SearchHit,
  type StoreConfig,
  type TrackPayload,
  type VariantView,
} from "./types";
import { isOtp, isPin, normalizePhone } from "./validate";
import { vehicleCanCarryLoad, vehicleForLoadKg, type VehicleType } from "./weight";

const PRACTICE_OTP = "4821";

function stableId(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 900000 + 10000;
}

function cityRef(slug: string): CityRef {
  const profile = cityProfile(slug);
  const index = listCities().findIndex((city) => city.slug === profile.slug);
  return { id: index >= 0 ? index + 1 : 1, slug: profile.slug, name: profile.name };
}

function parseToken(token: string | null, audience: "customer" | "rider"): string | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts[0] !== "mock" || parts[1] !== audience || !parts[2]) return null;
  return parts[2];
}

export class MockBackend {
  private lines: CartLine[] = [];
  private seq = 10;
  private riderOnline = false;
  private jobs = seedJobs();
  private placed = new Map<number, { token: string; number: string; cityName: string; totalPaise: number; createdAt: string; delivery: OrderDeliveryDetails }>();
  private placedSeq = 20000;

  storeConfig(): StoreConfig {
    return {
      acceptOrders: false,
      closedMessage: ORDERS_CLOSED_MESSAGE,
      storeName: "CONMART",
      tagline: "Construction materials, on site in 60 minutes.",
      phone: "",
      deliveryTiming: "60 minutes",
    };
  }

  cities(): ApiCity[] {
    return listCities().map((city, index) => ({
      id: index + 1,
      slug: city.slug,
      name: city.name,
      enabled: city.enabled,
      deliveryTimeText: city.deliveryMinutes,
      serviceRadiusKm: city.radiusKm,
      minOrderPaise: city.charges.minOrderPaise,
    }));
  }

  checkPincode(raw: string): PinCheck {
    const pin = checkPincode(raw);
    const acceptOrders = false;
    if (pin.status === "invalid") return { status: "invalid", code: pin.code, acceptOrders };
    if (pin.status === "unknown") return { status: "unknown", code: pin.code, acceptOrders };
    if (pin.status === "soon") return { status: "soon", code: pin.code, cityName: pin.cityName, acceptOrders };
    const profile = cityProfile(pin.citySlug);
    return {
      status: "ok",
      code: pin.code,
      cityId: cityRef(pin.citySlug).id,
      cityName: pin.cityName,
      citySlug: pin.citySlug,
      distanceKm: pin.distanceKm ?? 0,
      timing: pin.timing,
      charge: profile.charges,
      acceptOrders,
    };
  }

  categories(): CategoryCard[] {
    return listCatalogCategories().map((category) => ({
      id: stableId(category.slug),
      slug: category.slug,
      name: category.name,
      count: category.productCount,
      gstRateBps: category.gstRateBps,
      image: category.image,
    }));
  }

  catalog(input: { city: string; category?: string; q?: string; limit?: number; offset?: number }): CatalogPage {
    const limit = input.limit ?? 24;
    const offset = input.offset ?? 0;
    const page = queryCatalog({
      citySlug: input.city,
      categorySlug: input.category,
      q: input.q,
      page: Math.floor(offset / limit) + 1,
      pageSize: limit,
    });
    return {
      city: cityRef(input.city),
      acceptOrders: false,
      products: page.items.map((item) => ({
        id: stableId(item.slug),
        slug: item.slug,
        name: item.title,
        brand: item.brand,
        summary: "",
        pricePaise: item.pricePaise,
        comparePaise: item.comparePaise,
        image: item.image,
        qty: item.inStock ? 40 : 0,
        variantId: stableId(`${item.slug}:0`),
      })),
    };
  }

  category(slug: string, city: string): CategoryDetail {
    const found = this.categories().find((category) => category.slug === slug);
    const products = this.catalog({ city, category: slug, limit: 48 }).products;
    return {
      category: {
        id: found?.id ?? stableId(slug),
        slug,
        name: found?.name ?? slug,
        description: "",
        parentId: null,
        parentSlug: null,
        parentName: null,
      },
      children: [],
      products,
    };
  }

  product(slug: string, city: string): ProductPayload | null {
    const stored = getCatalogProduct(slug, city);
    if (!stored) return null;
    const variants: VariantView[] = stored.variants.map((variant, index) => ({
      id: stableId(`${slug}:${index}`),
      name: variant.name,
      sku: variant.sku,
      brand: stored.brand,
      size: variant.size,
      grade: "",
      pricePaise: variant.pricePaise,
      comparePaise: variant.comparePaise,
      qty: variant.inStock ? 40 : 0,
      weightKg: stored.unitWeightKg,
      weightEstimated: stored.weightEstimated,
    }));
    const detail: ProductDetail = {
      id: stableId(slug),
      slug,
      name: stored.title,
      summary: stored.summary,
      detailsHtml: stored.summary,
      brand: stored.brand,
      sku: stored.variants[0]?.sku ?? slug,
      gstRateBps: stored.gstRateBps,
      hsn: "",
      listing: stored.madeToOrder ? "custom" : "priced",
      image: stored.image,
      images: stored.image ? [{ url: stored.image, thumb: stored.image }] : [],
      faqs: stored.faqs,
      specs: stored.specs,
      addons: stored.addons.map((addon) => ({ ...addon, variantId: stableId(`${addon.slug}:0`) })),
      variants,
      categoryName: stored.categoryName,
      categorySlug: stored.categorySlug,
      custom: stored.madeToOrder
        ? { measure: "area", formulaEnabled: false, confirmed: false, rates: [], sizes: [] }
        : null,
    };
    return { city: cityRef(city), product: detail };
  }

  search(query: string, city: string): { categories: { id: number; slug: string; name: string }[]; products: SearchHit[] } {
    const page = queryCatalog({ citySlug: city, q: query, page: 1, pageSize: 8 });
    return {
      categories: this.categories()
        .filter((category) => category.name.toLowerCase().includes(query.toLowerCase()))
        .slice(0, 3),
      products: page.items.map((item) => ({
        id: stableId(item.slug),
        slug: item.slug,
        title: item.title,
        brand: item.brand,
        image: item.image,
        pricePaise: item.pricePaise,
        comparePaise: item.comparePaise,
        categoryName: item.categoryName,
      })),
    };
  }

  /** Recompute unit weights from the catalog so lines added before weight estimates existed are corrected too. */
  private weighed(line: CartLine): CartLine {
    const found = catalogLineWeight(line.slug, line.name);
    if (!found) return { ...line, weightEstimated: line.weightEstimated ?? false };
    const grams = found.weightKg != null ? Math.round(found.weightKg * 1000) : 0;
    return { ...line, slug: found.slug, weightGrams: grams, weightEstimated: found.estimated };
  }

  cart(city: string): CartPayload {
    return { cartId: "cart_local", city: cityRef(city), acceptOrders: false, lines: this.lines.map((line) => this.weighed(line)) };
  }

  addItem(input: { city: string; variantId: number; qty: number; preview?: Partial<CartLine> }): CartPayload {
    const qty = Math.min(999, Math.max(1, Math.round(input.qty)));
    const existing = this.lines.find((line) => line.variantId === input.variantId);
    if (existing) existing.qty = Math.min(999, existing.qty + qty);
    else {
      this.seq += 1;
      const preview = input.preview ?? {};
      this.lines.push({
        itemId: this.seq,
        variantId: input.variantId,
        productId: preview.productId ?? input.variantId,
        name: preview.name ?? "Material",
        slug: preview.slug ?? `item-${input.variantId}`,
        variantName: preview.variantName ?? "Standard",
        qty,
        unitPaise: preview.unitPaise ?? 0,
        gstRateBps: preview.gstRateBps ?? 1800,
        weightGrams: preview.weightGrams ?? 1000,
        image: preview.image ?? null,
        stock: preview.stock ?? 40,
        listing: preview.listing ?? "priced",
      });
    }
    return this.cart(input.city);
  }

  setQty(itemId: number, qty: number, city: string): CartPayload {
    if (qty <= 0) this.lines = this.lines.filter((line) => line.itemId !== itemId);
    else {
      const line = this.lines.find((item) => item.itemId === itemId);
      if (line) line.qty = Math.min(999, Math.round(qty));
    }
    return this.cart(city);
  }

  quote(pincode: string, coupon: string): CheckoutQuote {
    const pin = this.checkPincode(pincode);
    const base = {
      acceptOrders: false,
      closedMessage: ORDERS_CLOSED_MESSAGE,
      cartId: "cart_local",
      lines: this.lines.map((line) => this.weighed(line)),
      pin: pin.status === "ok" ? { code: pin.code, cityName: pin.cityName, timing: pin.timing } : null,
    };
    if (pin.status !== "ok" || !pin.charge) {
      const error =
        pin.status === "invalid"
          ? "Enter a 6-digit pincode we can check."
          : pin.status === "soon"
            ? `${pin.cityName} is listed, but delivery is not open there yet.`
            : "That pincode is outside our delivery map.";
      return { ...base, quote: null, error };
    }
    const code = coupon.trim().toUpperCase();
    const priced = quoteTotals({
      lines: this.lines.map((raw) => this.weighed(raw)).map((line) => ({
        unitPaise: line.unitPaise,
        qty: line.qty,
        gstRateBps: line.gstRateBps,
        weightGrams: line.weightGrams,
      })),
      coupon: code === "WELCOME10" ? { code, type: "percent", value: 1000, minOrderPaise: 0, maxDiscountPaise: 20000 } : null,
      city: pin.charge,
      distanceKm: pin.distanceKm,
    });
    if (code && code !== "WELCOME10") return { ...base, quote: null, error: "That coupon is not active." };
    if (!priced.ok) return { ...base, quote: null, error: priced.error };
    return { ...base, quote: priced.quote, error: "" };
  }

  /** The local fallback never accepts real orders: ordering stays paused (acceptOrders is false). */
  placeOrder(): PlaceOrderResult {
    return { ok: false, code: "orders_closed", message: ORDERS_CLOSED_MESSAGE };
  }

  /**
   * Practice order used only for local testing and smoke checks. It stores the delivery
   * preferences and echoes them from placeOrder and track. It is not reachable from the
   * app while ordering is paused, because the client checks acceptOrders first.
   */
  placeOrderForTesting(input: PlaceOrderInput): PlaceOrderResult {
    const pin = this.checkPincode(input.pincode);
    if (pin.status !== "ok") return { ok: false, code: "not_serviceable", message: "That pincode is not serviceable." };
    const priced = this.quote(input.pincode, input.coupon ?? "");
    if (!priced.quote) return { ok: false, code: "quote_failed", message: priced.error || "The cart could not be priced." };
    this.placedSeq += 1;
    const id = this.placedSeq;
    const token = "local" + id;
    const siteName = input.siteContact?.name?.trim() ?? "";
    const sitePhone = input.siteContact?.phone ? normalizePhone(input.siteContact.phone) : null;
    const delivery: OrderDeliveryDetails = {
      citySlug: pin.citySlug,
      addressType: isAddressType(input.addressType) ? input.addressType : null,
      deliverySlot: isDeliverySlotId(input.deliverySlot) ? input.deliverySlot : "express",
      deliveryInstructions: sanitizeDeliveryInstructions(input.deliveryInstructions),
      deliveryNote: clampDeliveryNote(input.deliveryNote ?? input.note ?? ""),
      siteContact: siteName || sitePhone ? { name: siteName.slice(0, 80), phone: sitePhone ?? "" } : null,
      paymentMethod: "cod",
    };
    const number = "CM" + id;
    this.placed.set(id, { token, number, cityName: pin.cityName, totalPaise: priced.quote.totalPaise, createdAt: new Date().toISOString(), delivery });
    return { ok: true, orderId: id, number, token, totalPaise: priced.quote.totalPaise, delivery: { ...delivery } };
  }

  requestOtp(phoneRaw: string): OtpRequestResult {
    if (!normalizePhone(phoneRaw)) throw new Error("Enter a 10-digit Indian mobile number.");
    return { ok: true };
  }

  verifyOtp(phoneRaw: string, codeRaw: string): { token: string; customer: Customer } {
    const phone = normalizePhone(phoneRaw);
    if (!phone || !isOtp(codeRaw)) throw new Error("Enter the 6-digit code.");
    return { token: `mock.customer.${phone}`, customer: { id: stableId(phone), name: "", phone, email: "" } };
  }

  customerFromToken(token: string | null): Customer | null {
    const phone = parseToken(token, "customer");
    if (!phone) return null;
    return { id: stableId(phone), name: "", phone, email: "" };
  }

  orders(token: string | null): CustomerOrderSummary[] {
    if (!parseToken(token, "customer")) return [];
    return [
      {
        id: 10021,
        number: "CM10021",
        status: "out_for_delivery",
        deliveryStatus: "OUT_FOR_DELIVERY",
        totalPaise: 160900,
        createdAt: new Date(Date.now() - 50 * 60 * 1000).toISOString(),
        token: "sample10021",
        trackPath: "/orders/10021/track?t=sample10021",
      },
      {
        id: 10008,
        number: "CM10008",
        status: "delivered",
        deliveryStatus: "DELIVERED",
        totalPaise: 94900,
        createdAt: new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString(),
        token: "sample10008",
        trackPath: "/orders/10008/track?t=sample10008",
      },
    ];
  }

  track(id: number, token: string): TrackPayload {
    const placed = this.placed.get(id);
    if (placed) {
      if (token && token !== placed.token) throw new Error("We could not find that delivery.");
      return {
        id,
        number: placed.number,
        status: "placed",
        deliveryStatus: "ASSIGNED",
        cityName: placed.cityName,
        placedAt: placed.createdAt,
        etaMinutes: null,
        vehicleClass: "",
        riderName: "",
        vehicleType: "",
        location: null,
        timeline: [{ status: "PLACED", note: "", at: placed.createdAt }],
        pod: null,
        failureReason: "",
        deliveryOtp: null,
        delivery: { ...placed.delivery },
      };
    }
    const order = this.orders("mock.customer.9800000010").find((row) => row.id === id);
    if (!order || (token && token !== order.token)) throw new Error("We could not find that delivery.");
    const drift = Math.sin(Date.now() / 60000) * 0.01;
    const active = order.deliveryStatus === "OUT_FOR_DELIVERY";
    return {
      id: order.id,
      number: order.number,
      status: order.status,
      deliveryStatus: order.deliveryStatus,
      cityName: "Lucknow",
      placedAt: order.createdAt,
      etaMinutes: active ? 18 : null,
      vehicleClass: "loader",
      riderName: active ? "Conmart rider" : "",
      vehicleType: active ? "loader" : "",
      location: active ? { lat: 26.85 + drift, lon: 80.95, updatedAt: new Date().toISOString() } : null,
      timeline: active
        ? [
            { status: "ASSIGNED", note: "", at: order.createdAt },
            { status: "ACCEPTED", note: "", at: order.createdAt },
            { status: "PICKED_UP", note: "", at: order.createdAt },
            { status: "OUT_FOR_DELIVERY", note: "", at: new Date().toISOString() },
          ]
        : [{ status: "DELIVERED", note: "", at: order.createdAt }],
      pod: active ? null : { recipient: "Site contact", note: "", photoUrl: "", verifiedAt: order.createdAt },
      failureReason: "",
      deliveryOtp: active ? PRACTICE_OTP : null,
      delivery: active
        ? {
            citySlug: "lucknow",
            addressType: "site",
            deliverySlot: "express",
            deliveryInstructions: ["call_on_arrival", "unload_at_site"],
            deliveryNote: "Unload near the site gate, not on the road.",
            siteContact: { name: "Site supervisor", phone: "" },
            paymentMethod: "cod",
          }
        : {
            citySlug: "lucknow",
            addressType: "home",
            deliverySlot: "today_evening",
            deliveryInstructions: ["leave_at_door_gate", "dont_ring_bell"],
            deliveryNote: "",
            siteContact: null,
            paymentMethod: "cod",
          },
    };
  }

  customQuote(input: CustomQuoteInput): CustomQuote {
    if (!input.slug.trim()) throw new Error("That made-to-order product was not found.");
    const width = input.width ?? 0;
    const height = input.height ?? 0;
    if (width <= 0 || height <= 0) throw new Error("Enter width and height in feet.");
    const totalPaise = Math.round(width * height * 25000);
    return {
      ok: true,
      acceptOrders: false,
      closedMessage: ORDERS_CLOSED_MESSAGE,
      product: input.slug,
      rate: input.rate || "Standard",
      measure: "area",
      priced: { ok: true, measureQty: width * height, materialPaise: totalPaise, totalPaise },
    };
  }

  riderLogin(phoneRaw: string, pinRaw: string): RiderSession {
    const phone = normalizePhone(phoneRaw);
    if (!phone || !isPin(pinRaw)) throw new Error("Phone or PIN did not match.");
    return { token: `mock.rider.${phone}`, rider: this.rider(phone) };
  }

  riderOtp(phoneRaw: string): OtpRequestResult {
    if (!normalizePhone(phoneRaw)) throw new Error("Enter a valid mobile number.");
    return { ok: true };
  }

  riderFromToken(token: string | null): RiderPublic | null {
    const phone = parseToken(token, "rider");
    return phone ? this.rider(phone) : null;
  }

  setOnline(token: string | null, online: boolean): RiderPublic {
    const rider = this.riderFromToken(token);
    if (!rider) throw new Error("Rider sign-in required.");
    this.riderOnline = online;
    return { ...rider, online };
  }

  riderOrders(token: string | null): RiderJob[] {
    if (!this.riderFromToken(token)) return [];
    const rider = this.rider(parseToken(token, "rider") || "");
    return this.jobs.map((job) => ({
      ...job,
      items: job.items.map((item) => ({ ...item })),
      fits: vehicleCanCarryLoad(rider.vehicleType, rider.maxLoadKg, job.loadGrams / 1000),
    }));
  }

  updateStatus(id: number, status: string, reason?: string): { status: string } {
    const job = this.jobs.find((row) => row.id === id);
    if (!job) throw new Error("This order is not assigned to you.");
    const next: Record<string, string[]> = {
      ASSIGNED: ["ACCEPTED", "FAILED"],
      ACCEPTED: ["PICKED_UP", "FAILED"],
      PICKED_UP: ["OUT_FOR_DELIVERY", "FAILED"],
      OUT_FOR_DELIVERY: ["FAILED"],
    };
    if (status === "DELIVERED") throw new Error("Delivered orders need a photo and the delivery OTP.");
    if (!(next[job.deliveryStatus] ?? []).includes(status)) throw new Error("That status change is not available.");
    if (status === "FAILED" && (reason ?? "").trim().length < 3) throw new Error("Add a failure reason.");
    job.deliveryStatus = status;
    if (status === "FAILED") job.failureReason = (reason ?? "").trim();
    if (status === "OUT_FOR_DELIVERY") job.practiceOtpHint = PRACTICE_OTP;
    return { status };
  }

  postLocation(input: RiderLocationInput): { ok: true; etaMinutes: number | null } {
    if (!Number.isFinite(input.lat) || !Number.isFinite(input.lon)) throw new Error("That location is not valid.");
    return { ok: true, etaMinutes: 18 };
  }

  submitPod(id: number, input: PodInput): { status: "DELIVERED" } {
    const job = this.jobs.find((row) => row.id === id);
    if (!job) throw new Error("This order is not assigned to you.");
    if (job.deliveryStatus !== "OUT_FOR_DELIVERY") throw new Error("Start the drop before collecting proof of delivery.");
    if (input.recipient.trim().length < 2) throw new Error("Add the recipient's name.");
    if (input.otp.replace(/\D/g, "") !== PRACTICE_OTP) throw new Error("That delivery OTP does not match.");
    if (!input.photoBase64) throw new Error("Add a delivery photo.");
    job.deliveryStatus = "DELIVERED";
    return { status: "DELIVERED" };
  }

  private rider(phone: string): RiderPublic {
    return {
      id: stableId(`rider:${phone}`),
      name: "Conmart rider",
      phone,
      cityId: 1,
      warehouseId: 1,
      vehicleType: "loader" satisfies VehicleType,
      maxLoadKg: 1000,
      online: this.riderOnline,
      active: true,
      demo: true,
      lastLat: null,
      lastLon: null,
      lastPingAt: null,
    };
  }
}

function seedJobs(): RiderJob[] {
  const heavy = 1500;
  const steel = 320;
  const paint = 8;
  return [
    {
      id: 1001,
      number: "CM10021",
      deliveryStatus: "ASSIGNED",
      customerName: "Site contact",
      phone: "9800000010",
      dropAddress: "12 Hazratganj, near the cathedral, 226001",
      pincode: "226001",
      pickupName: "Lucknow Gomti Nagar",
      pickupAddress: "Gomti Nagar, Lucknow",
      items: [{ name: "UltraTech OPC 53 Cement", qty: 30 }],
      loadGrams: heavy * 1000,
      vehicleClass: vehicleForLoadKg(heavy),
      fits: false,
      etaMinutes: 45,
      failureReason: "",
    },
    {
      id: 1002,
      number: "CM10022",
      deliveryStatus: "ASSIGNED",
      customerName: "Site contact",
      phone: "9800000011",
      dropAddress: "44 Hazratganj site gate, 226001",
      pincode: "226001",
      pickupName: "Lucknow Alambagh",
      pickupAddress: "Alambagh, Lucknow",
      items: [{ name: "TMT Fe500D 12mm", qty: 4 }],
      loadGrams: steel * 1000,
      vehicleClass: vehicleForLoadKg(steel),
      fits: true,
      etaMinutes: 30,
      failureReason: "",
    },
    {
      id: 1003,
      number: "CM10018",
      deliveryStatus: "PICKED_UP",
      customerName: "Site contact",
      phone: "9800000012",
      dropAddress: "Gomti Nagar, house 18, 226010",
      pincode: "226010",
      pickupName: "Lucknow Gomti Nagar",
      pickupAddress: "Gomti Nagar, Lucknow",
      items: [{ name: "Interior emulsion", qty: 2 }],
      loadGrams: paint * 1000,
      vehicleClass: vehicleForLoadKg(paint),
      fits: true,
      etaMinutes: 20,
      failureReason: "",
    },
  ];
}

export function createMockBackend(): MockBackend {
  return new MockBackend();
}
