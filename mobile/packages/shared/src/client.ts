import { createMockBackend, type MockBackend } from "./mock";
import { createMemoryTokenStore, type TokenStore } from "./storage";
import {
  ACCEPT_ORDERS_DEFAULT,
  CUSTOMER_TOKEN_KEY,
  DEFAULT_API_BASE_URL,
  PAYMENT_METHODS,
  type AuthChallenge,
  type AuthSession,
  type Cart,
  type CartItemInput,
  type Category,
  type CheckoutConfig,
  type CustomRequest,
  type CustomRequestInput,
  type Customer,
  type CustomerOrder,
  type HealthResponse,
  type PaymentMethod,
  type PlaceOrderInput,
  type PlaceOrderResult,
  type PodInput,
  type PodResult,
  type Product,
  type ProductPage,
  type ProductQuery,
  type QuoteRequest,
  type QuoteResult,
  type RiderLocationInput,
  type RiderLoginInput,
  type RiderOrder,
  type RiderProfile,
  type RiderSession,
  type RiderStatus,
  type SuggestResponse,
} from "./types";
import { vehicleClassForKg, weightClass, type VehicleClass, type WeightClass } from "./weight";
import type { CityProfile, Serviceability as CityServiceability } from "./cities";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, message: string, code = "API_ERROR") {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export type ConmartClientOptions = {
  baseUrl?: string;
  tokenStore?: TokenStore;
  tokenKey?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

type RequestInitBody = {
  method?: string;
  body?: unknown;
  search?: Record<string, string | number | boolean | null | undefined>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function resolveApiBaseUrl(value: string | undefined): string {
  const trimmed = (value ?? "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(trimmed)) return DEFAULT_API_BASE_URL;
  return trimmed;
}

export function readPublicApiBaseUrl(): string {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return resolveApiBaseUrl(proc?.env?.EXPO_PUBLIC_API_BASE_URL);
}

function timeoutSignal(ms: number): AbortSignal | undefined {
  const factory = (AbortSignal as { timeout?: (milliseconds: number) => AbortSignal }).timeout;
  if (!factory) return undefined;
  return factory(ms);
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function messageOf(payload: unknown, fallback: string): string {
  if (!isRecord(payload)) return fallback;
  if (typeof payload.message === "string" && payload.message.trim()) return payload.message;
  if (typeof payload.error === "string" && payload.error.trim()) return payload.error;
  return fallback;
}

function codeOf(payload: unknown): string {
  if (isRecord(payload) && typeof payload.code === "string") return payload.code;
  return "API_ERROR";
}

function numberField(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function stringField(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export class ConmartClient {
  readonly baseUrl: string;
  private readonly tokenStore: TokenStore;
  private readonly tokenKey: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly mock: MockBackend;
  private fallback = false;

  constructor(options: ConmartClientOptions = {}) {
    this.baseUrl = resolveApiBaseUrl(options.baseUrl);
    this.tokenStore = options.tokenStore ?? createMemoryTokenStore();
    this.tokenKey = options.tokenKey ?? CUSTOMER_TOKEN_KEY;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 12000;
    this.mock = createMockBackend();
  }

  usingFallback(): boolean {
    return this.fallback;
  }

  async health(): Promise<HealthResponse> {
    try {
      const response = await this.fetchImpl(new URL("/api/health", this.baseUrl), {
        headers: { Accept: "application/json" },
        signal: timeoutSignal(this.timeoutMs),
      });
      const payload = await readJson(response);
      if (!response.ok || !isRecord(payload) || typeof payload.ok !== "boolean") {
        return { ok: false, error: messageOf(payload, `Health check failed (${response.status}).`) };
      }
      const service = stringField(payload.service);
      const products = numberField(payload.products);
      const error = stringField(payload.error);
      return {
        ok: payload.ok,
        ...(service ? { service } : {}),
        ...(products != null ? { products } : {}),
        ...(error ? { error } : {}),
      };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "Conmart is unreachable." };
    }
  }

  async suggest(query: string, city: string): Promise<SuggestResponse> {
    const q = query.trim().slice(0, 40);
    if (!q) return { categories: [], products: [] };
    const citySlug = city.replace(/[^a-z0-9-]/gi, "").slice(0, 40) || "lucknow";
    const url = new URL("/api/search/suggest", this.baseUrl);
    url.searchParams.set("q", q);
    url.searchParams.set("city", citySlug);
    const response = await this.fetchImpl(url, {
      headers: { Accept: "application/json" },
      signal: timeoutSignal(this.timeoutMs),
    });
    const payload = await readJson(response);
    if (!response.ok) throw new ApiError(response.status, messageOf(payload, "Search is unavailable right now."));
    return normalizeSuggest(payload);
  }

  listCities(): Promise<CityProfile[]> {
    return this.requestV1("/api/v1/cities", undefined, () => this.mock.listCities());
  }

  checkServiceability(pincode: string): Promise<CityServiceability> {
    return this.requestV1("/api/v1/serviceability", { search: { pincode } }, () => this.mock.checkServiceability(pincode));
  }

  listCategories(citySlug: string): Promise<Category[]> {
    return this.requestV1("/api/v1/categories", { search: { city: citySlug } }, () => this.mock.categories());
  }

  listProducts(query: ProductQuery): Promise<ProductPage> {
    return this.requestV1("/api/v1/products", { search: productSearch(query) }, () => this.mock.products(query));
  }

  getProduct(slug: string, citySlug: string): Promise<Product | null> {
    return this.requestV1(
      `/api/v1/products/${encodeURIComponent(slug)}`,
      { search: { city: citySlug } },
      () => this.mock.product(slug, citySlug),
    );
  }

  getCart(): Promise<Cart> {
    return this.requestV1("/api/v1/cart", undefined, () => this.mock.cart());
  }

  addCartItem(input: CartItemInput): Promise<Cart> {
    return this.requestV1("/api/v1/cart/items", { method: "POST", body: input }, () => this.mock.addItem(input));
  }

  updateCartItem(id: string, qty: number): Promise<Cart> {
    return this.requestV1(`/api/v1/cart/items/${encodeURIComponent(id)}`, { method: "PATCH", body: { qty } }, () =>
      this.mock.updateItem(id, qty),
    );
  }

  removeCartItem(id: string): Promise<Cart> {
    return this.requestV1(`/api/v1/cart/items/${encodeURIComponent(id)}`, { method: "DELETE" }, () => this.mock.removeItem(id));
  }

  async checkoutConfig(): Promise<CheckoutConfig> {
    const body = await this.requestV1<unknown>("/api/v1/checkout/config", undefined, () => this.mock.checkoutConfig());
    return normalizeCheckoutConfig(body);
  }

  async quote(input: QuoteRequest): Promise<QuoteResult> {
    const config = await this.checkoutConfig();
    const body = await this.requestV1<unknown>("/api/v1/checkout/quote", { method: "POST", body: input }, () =>
      this.mock.quote(input, config.accept_orders),
    );
    return normalizeQuote(body, config.accept_orders);
  }

  async placeOrder(input: PlaceOrderInput): Promise<PlaceOrderResult> {
    const config = await this.checkoutConfig();
    if (!config.accept_orders) {
      return { ok: false, accept_orders: false, code: "ACCEPT_ORDERS_OFF", message: config.message };
    }
    const body = await this.requestV1<unknown>("/api/v1/checkout/place-order", { method: "POST", body: input }, () =>
      this.mock.placeOrder(input, true),
    );
    if (isRecord(body) && body.ok === false) {
      return {
        ok: false,
        accept_orders: typeof body.accept_orders === "boolean" ? body.accept_orders : true,
        code: stringField(body.code) ?? "PLACE_ORDER_FAILED",
        message: messageOf(body, "The order could not be placed."),
      };
    }
    if (isRecord(body) && body.ok === true && isRecord(body.order)) {
      return { ok: true, accept_orders: true, order: body.order as CustomerOrder };
    }
    return { ok: false, accept_orders: true, code: "PLACE_ORDER_FAILED", message: "The order could not be placed." };
  }

  requestOtp(phone: string): Promise<AuthChallenge> {
    return this.requestV1("/api/v1/auth/otp/request", { method: "POST", body: { phone } }, () => this.mock.requestOtp(phone));
  }

  async verifyOtp(phone: string, otp: string): Promise<AuthSession> {
    const session = await this.requestV1("/api/v1/auth/otp/verify", { method: "POST", body: { phone, otp } }, () =>
      this.mock.verifyOtp(phone, otp),
    );
    if (session.token) await this.tokenStore.set(this.tokenKey, session.token);
    return session;
  }

  async logout(): Promise<void> {
    try {
      await this.requestV1("/api/v1/auth/logout", { method: "POST", body: {} }, () => undefined);
    } finally {
      await this.tokenStore.remove(this.tokenKey);
    }
  }

  async currentCustomer(): Promise<Customer | null> {
    const token = await this.tokenStore.get(this.tokenKey);
    if (!token) return null;
    try {
      return await this.requestV1("/api/v1/auth/me", undefined, () => this.mock.customerFromToken(token));
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        await this.tokenStore.remove(this.tokenKey);
        return null;
      }
      throw error;
    }
  }

  listOrders(): Promise<CustomerOrder[]> {
    return this.withToken((token) => this.requestV1("/api/v1/orders", undefined, () => this.mock.orders(token)));
  }

  getOrder(id: string): Promise<CustomerOrder> {
    return this.withToken((token) =>
      this.requestV1(`/api/v1/orders/${encodeURIComponent(id)}`, undefined, () => this.mock.order(token, id)),
    );
  }

  createCustomRequest(input: CustomRequestInput): Promise<CustomRequest> {
    return this.requestV1("/api/v1/custom-requests", { method: "POST", body: input }, () => this.mock.createRequest(input));
  }

  async riderLogin(input: RiderLoginInput): Promise<RiderSession> {
    const session = await this.requestV1("/api/v1/rider/auth/login", { method: "POST", body: input }, () => this.mock.riderLogin(input));
    if (session.token) await this.tokenStore.set(this.tokenKey, session.token);
    return session;
  }

  async riderLogout(): Promise<void> {
    try {
      await this.requestV1("/api/v1/rider/auth/logout", { method: "POST", body: {} }, () => undefined);
    } finally {
      await this.tokenStore.remove(this.tokenKey);
    }
  }

  async riderMe(): Promise<RiderProfile | null> {
    const token = await this.tokenStore.get(this.tokenKey);
    if (!token) return null;
    try {
      return await this.requestV1("/api/v1/rider/me", undefined, () => this.mock.riderFromToken(token));
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        await this.tokenStore.remove(this.tokenKey);
        return null;
      }
      throw error;
    }
  }

  setRiderAvailability(online: boolean): Promise<RiderProfile> {
    return this.withToken((token) =>
      this.requestV1("/api/v1/rider/availability", { method: "POST", body: { online } }, () => this.mock.setOnline(token, online)),
    );
  }

  listRiderOrders(): Promise<RiderOrder[]> {
    return this.withToken((token) => this.requestV1("/api/v1/rider/orders", undefined, () => this.mock.riderOrdersFor(token)));
  }

  getRiderOrder(id: string): Promise<RiderOrder> {
    return this.withToken((token) =>
      this.requestV1(`/api/v1/rider/orders/${encodeURIComponent(id)}`, undefined, () => this.mock.riderOrder(token, id)),
    );
  }

  updateRiderStatus(id: string, status: RiderStatus, reason?: string): Promise<RiderOrder> {
    return this.withToken((token) =>
      this.requestV1(
        `/api/v1/rider/orders/${encodeURIComponent(id)}/status`,
        { method: "POST", body: { status, reason } },
        () => this.mock.updateStatus(token, id, status, reason),
      ),
    );
  }

  postRiderLocation(input: RiderLocationInput): Promise<{ ok: true }> {
    return this.withToken((token) =>
      this.requestV1("/api/v1/rider/location", { method: "POST", body: input }, () => this.mock.postLocation(token, input)),
    );
  }

  async submitPod(id: string, input: PodInput): Promise<PodResult> {
    try {
      const token = await this.tokenStore.get(this.tokenKey);
      return await this.requestV1(`/api/v1/rider/orders/${encodeURIComponent(id)}/pod`, { method: "POST", body: input }, () =>
        this.mock.submitPod(token, id, input),
      );
    } catch (error) {
      if (error instanceof ApiError) return { ok: false, message: error.message };
      throw error;
    }
  }

  private async withToken<T>(run: (token: string | null) => Promise<T>): Promise<T> {
    const token = await this.tokenStore.get(this.tokenKey);
    return run(token);
  }

  private async requestV1<T>(path: string, init: RequestInitBody | undefined, mock: () => T | Promise<T>): Promise<T> {
    const url = new URL(path, this.baseUrl);
    if (init?.search) {
      for (const [key, value] of Object.entries(init.search)) {
        if (value == null || value === "") continue;
        url.searchParams.set(key, String(value));
      }
    }
    try {
      const token = await this.tokenStore.get(this.tokenKey);
      const headers: Record<string, string> = { Accept: "application/json" };
      if (init?.body !== undefined) headers["Content-Type"] = "application/json";
      if (token) headers.Authorization = `Bearer ${token}`;
      const response = await this.fetchImpl(url, {
        method: init?.method ?? "GET",
        headers,
        body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
        signal: timeoutSignal(this.timeoutMs),
      });
      if (response.status === 404) {
        this.fallback = true;
        return await mock();
      }
      const payload = await readJson(response);
      if (!response.ok) throw new ApiError(response.status, messageOf(payload, `Request failed (${response.status}).`), codeOf(payload));
      return payload as T;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      this.fallback = true;
      return await mock();
    }
  }
}

function productSearch(query: ProductQuery): Record<string, string | number | boolean | undefined> {
  return {
    city: query.citySlug,
    category: query.categorySlug,
    q: query.q,
    sort: query.sort,
    page: query.page,
    pageSize: query.pageSize,
    brand: query.brand,
    inStock: query.inStock,
  };
}

function normalizeSuggest(payload: unknown): SuggestResponse {
  const categories = isRecord(payload) && Array.isArray(payload.categories) ? payload.categories : [];
  const products = isRecord(payload) && Array.isArray(payload.products) ? payload.products : [];
  return {
    categories: categories.flatMap((row) => {
      if (!isRecord(row) || typeof row.slug !== "string" || typeof row.name !== "string") return [];
      return [{ id: numberField(row.id) ?? 0, slug: row.slug, name: row.name }];
    }),
    products: products.flatMap((row) => {
      if (!isRecord(row) || typeof row.slug !== "string" || typeof row.title !== "string") return [];
      return [
        {
          id: numberField(row.id) ?? 0,
          slug: row.slug,
          title: row.title,
          brand: stringField(row.brand) ?? "",
          image: stringField(row.image),
          pricePaise: numberField(row.pricePaise) ?? 0,
          comparePaise: numberField(row.comparePaise),
          categoryName: stringField(row.categoryName) ?? "",
        },
      ];
    }),
  };
}

function normalizeCheckoutConfig(payload: unknown): CheckoutConfig {
  const accept_orders = readAcceptOrders(payload);
  const payments = isRecord(payload) && Array.isArray(payload.payments) ? payload.payments.filter(isPayment) : [...PAYMENT_METHODS];
  const message = isRecord(payload) && typeof payload.message === "string" && payload.message.trim()
    ? payload.message
    : accept_orders
      ? ""
      : "Orders are paused. Your cart and quote stay on this phone. Nothing is sent to the store until Conmart turns ordering on.";
  return {
    accept_orders,
    payments: payments.length ? payments : [...PAYMENT_METHODS],
    message,
  };
}

function readAcceptOrders(payload: unknown): boolean {
  if (!isRecord(payload)) return ACCEPT_ORDERS_DEFAULT;
  if (typeof payload.accept_orders === "boolean") return payload.accept_orders;
  if (typeof payload.acceptOrders === "boolean") return payload.acceptOrders;
  return ACCEPT_ORDERS_DEFAULT;
}

function isPayment(value: unknown): value is PaymentMethod {
  return value === "cod" || value === "upi" || value === "razorpay" || value === "khata";
}

function hasAcceptFlag(payload: Record<string, unknown>): boolean {
  return typeof payload.accept_orders === "boolean" || typeof payload.acceptOrders === "boolean";
}

function isWeightClass(value: unknown): value is WeightClass {
  return value === "light" || value === "medium" || value === "heavy" || value === "bulk";
}

function isVehicleClass(value: unknown): value is VehicleClass {
  return value === "bike" || value === "scooter" || value === "auto" || value === "pickup" || value === "mini_truck" || value === "truck";
}

function normalizeQuote(payload: unknown, acceptOrders: boolean): QuoteResult {
  if (!isRecord(payload) || typeof payload.ok !== "boolean") {
    return { ok: false, accept_orders: acceptOrders, error: "Quote is unavailable right now." };
  }
  const flag = hasAcceptFlag(payload) ? readAcceptOrders(payload) : acceptOrders;
  if (!payload.ok) {
    return { ok: false, accept_orders: flag, error: messageOf(payload, "Quote is unavailable right now.") };
  }
  const subtotalPaise = numberField(payload.subtotalPaise);
  const discountPaise = numberField(payload.discountPaise);
  const deliveryPaise = numberField(payload.deliveryPaise);
  const taxPaise = numberField(payload.taxPaise);
  const totalPaise = numberField(payload.totalPaise);
  const totalWeightKg = numberField(payload.totalWeightKg);
  const weight = isWeightClass(payload.weightClass) ? payload.weightClass : weightClass(totalWeightKg ?? 0);
  const vehicle = isVehicleClass(payload.vehicleClass) ? payload.vehicleClass : vehicleClassForKg(totalWeightKg ?? 0);
  if (subtotalPaise == null || discountPaise == null || deliveryPaise == null || taxPaise == null || totalPaise == null || totalWeightKg == null) {
    return { ok: false, accept_orders: flag, error: "Quote is unavailable right now." };
  }
  return {
    ok: true,
    accept_orders: flag,
    currency: "INR",
    pricesIncludeGst: true,
    couponCode: stringField(payload.couponCode),
    subtotalPaise,
    discountPaise,
    deliveryPaise,
    taxPaise,
    totalPaise,
    totalWeightKg,
    weightClass: weight,
    vehicleClass: vehicle,
  };
}

export function createConmartClient(options?: ConmartClientOptions): ConmartClient {
  return new ConmartClient(options);
}
