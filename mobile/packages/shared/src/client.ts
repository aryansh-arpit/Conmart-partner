import { createMockBackend, type MockBackend } from "./mock";
import { createMemoryTokenStore, type TokenStore } from "./storage";
import { clampDeliveryNote, isAddressType, isDeliverySlotId, sanitizeDeliveryInstructions } from "./delivery";
import { normalizePhone } from "./validate";
import {
  CART_ID_KEY,
  CUSTOMER_TOKEN_KEY,
  DEFAULT_API_BASE_URL,
  ORDERS_CLOSED_MESSAGE,
  type ApiCity,
  type AuthSession,
  type CartPayload,
  type CatalogPage,
  type CategoryCard,
  type CategoryDetail,
  type CheckoutQuote,
  type CustomOrderInput,
  type CustomQuote,
  type CustomQuoteInput,
  type Customer,
  type CustomerOrderSummary,
  type HealthResponse,
  type OtpRequestResult,
  type OrderDeliveryDetails,
  type PinCheck,
  type PlaceOrderInput,
  type PlaceOrderResult,
  type PodInput,
  type ProductPayload,
  type RiderJob,
  type RiderLocationInput,
  type RiderPublic,
  type RiderSession,
  type SearchHit,
  type SearchResult,
  type StoreConfig,
  type TrackPayload,
} from "./types";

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
  /** When true, a deployed 404 for a missing record is returned as null instead of throwing. */
  nullOnNotFound?: boolean;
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

function buildUrl(base: string, path: string, params?: Record<string, unknown>): string {
  const root = base.replace(/\/+$/, "");
  const suffix = path.startsWith("/") ? path : `/${path}`;
  const query = Object.entries(params ?? {})
    .filter(([, value]) => value != null && value !== "")
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join("&");
  return query ? `${root}${suffix}?${query}` : `${root}${suffix}`;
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

function errorOf(payload: unknown, fallback: string): { code: string; message: string } {
  if (isRecord(payload) && isRecord(payload.error)) {
    const code = typeof payload.error.code === "string" ? payload.error.code : "API_ERROR";
    const message = typeof payload.error.message === "string" ? payload.error.message : fallback;
    return { code, message };
  }
  if (isRecord(payload) && typeof payload.message === "string") return { code: "API_ERROR", message: payload.message };
  if (isRecord(payload) && typeof payload.error === "string") return { code: "API_ERROR", message: payload.error };
  return { code: "API_ERROR", message: fallback };
}

/** Production currently 404s the whole /api/v1 tree. A live Phase 2 server 404s unknown paths with this envelope. */
function isUndeployed(status: number, payload: unknown): boolean {
  if (status !== 404) return false;
  if (!isRecord(payload) || payload.ok !== false || !isRecord(payload.error)) return true;
  const code = payload.error.code;
  const message = payload.error.message;
  return code === "not_found" && typeof message === "string" && /does not exist/i.test(message);
}

function numberField(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function stringField(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function citySlug(value: string): string {
  return value.replace(/[^a-z0-9-]/gi, "").slice(0, 40) || "lucknow";
}

export class ConmartClient {
  readonly baseUrl: string;
  private readonly tokenStore: TokenStore;
  private readonly tokenKey: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly mock: MockBackend;
  private fallback = false;
  /** When v1 looks undeployed, skip the network round trip until this time (ms). */
  private skipV1Until = 0;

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
      const response = await this.fetchImpl(buildUrl(this.baseUrl, "/api/health"), {
        headers: { Accept: "application/json" },
        signal: timeoutSignal(this.timeoutMs),
      });
      const payload = await readJson(response);
      if (!response.ok || !isRecord(payload) || typeof payload.ok !== "boolean") {
        return { ok: false, error: errorOf(payload, `Health check failed (${response.status}).`).message };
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

  /** Prefer `/api/v1/search`. If that route is not deployed, use the live `/api/search/suggest` endpoint. */
  async search(query: string, city: string): Promise<SearchResult> {
    const q = query.trim().slice(0, 40);
    if (!q) return { source: "empty", city: null, categories: [], products: [] };
    const slug = citySlug(city);
    if (this.fallback && Date.now() < this.skipV1Until) return this.legacySuggest(q, slug);
    try {
      const url = buildUrl(this.baseUrl, "/api/v1/search", { q, city: slug });
      const response = await this.fetchImpl(url, {
        headers: { Accept: "application/json" },
        signal: timeoutSignal(this.timeoutMs),
      });
      const payload = await readJson(response);
      if (isUndeployed(response.status, payload)) {
        this.fallback = true;
        this.skipV1Until = Date.now() + 5 * 60 * 1000;
        return this.legacySuggest(q, slug);
      }
      if (!response.ok || (isRecord(payload) && payload.ok === false)) {
        const err = errorOf(payload, "Search is unavailable right now.");
        throw new ApiError(response.status, err.message, err.code);
      }
      if (!isRecord(payload) || payload.ok !== true || payload.data == null) {
        this.fallback = true;
        this.skipV1Until = Date.now() + 5 * 60 * 1000;
        return this.legacySuggest(q, slug);
      }
      this.fallback = false;
      return { source: "v1", ...normalizeSearch(payload.data) };
    } catch (error) {
      if (error instanceof ApiError) throw error;
      this.fallback = true;
        this.skipV1Until = Date.now() + 5 * 60 * 1000;
      return this.legacySuggest(q, slug);
    }
  }

  async storeConfig(): Promise<StoreConfig> {
    const data = await this.requestV1<unknown>("/api/v1/config", undefined, () => this.mock.storeConfig());
    return normalizeStoreConfig(data);
  }

  async listCities(): Promise<ApiCity[]> {
    const data = await this.requestV1<{ cities?: unknown }>("/api/v1/cities", undefined, () => ({ cities: this.mock.cities() }));
    if (!Array.isArray(data.cities)) return [];
    return data.cities.flatMap((row) => {
      if (!isRecord(row) || typeof row.slug !== "string" || typeof row.name !== "string") return [];
      const enabled = row.enabled === true || row.enabled === 1;
      return [
        {
          id: numberField(row.id) ?? 0,
          slug: row.slug,
          name: row.name,
          enabled,
          deliveryTimeText: stringField(row.deliveryTimeText) ?? "60 minutes",
          serviceRadiusKm: numberField(row.serviceRadiusKm) ?? 20,
          minOrderPaise: numberField(row.minOrderPaise) ?? 49900,
        },
      ];
    });
  }

  checkPincode(pincode: string): Promise<PinCheck> {
    return this.requestV1("/api/v1/pincode/check", { method: "POST", body: { pincode } }, () => this.mock.checkPincode(pincode));
  }

  catalog(input: { city: string; category?: string; q?: string; limit?: number; offset?: number }): Promise<CatalogPage> {
    return this.requestV1(
      "/api/v1/catalog",
      { search: { city: citySlug(input.city), category: input.category, q: input.q, limit: input.limit ?? 24, offset: input.offset ?? 0 } },
      () => this.mock.catalog(input),
    );
  }

  async categories(): Promise<CategoryCard[]> {
    const data = await this.requestV1<{ categories?: CategoryCard[] }>("/api/v1/categories", undefined, () => ({
      categories: this.mock.categories(),
    }));
    return data.categories ?? [];
  }

  category(slug: string, city: string): Promise<CategoryDetail> {
    return this.requestV1(`/api/v1/categories/${encodeURIComponent(slug)}`, { search: { city: citySlug(city) } }, () =>
      this.mock.category(slug, city),
    );
  }

  product(slug: string, city: string): Promise<ProductPayload | null> {
    return this.requestV1(
      `/api/v1/products/${encodeURIComponent(slug)}`,
      { search: { city: citySlug(city) }, nullOnNotFound: true },
      () => this.mock.product(slug, city),
    );
  }

  async requestOtp(phone: string): Promise<OtpRequestResult> {
    const data = await this.requestV1<OtpRequestResult>("/api/v1/auth/otp", { method: "POST", body: { phone } }, () =>
      this.mock.requestOtp(phone),
    );
    return data?.ok ? data : { ok: true };
  }

  async verifyOtp(phone: string, code: string): Promise<AuthSession> {
    const session = await this.requestV1<AuthSession>("/api/v1/auth/verify", { method: "POST", body: { phone, code } }, () =>
      this.mock.verifyOtp(phone, code),
    );
    if (session.token) await this.tokenStore.set(this.tokenKey, session.token);
    return session;
  }

  async logout(): Promise<void> {
    await this.tokenStore.remove(this.tokenKey);
  }

  async currentCustomer(): Promise<Customer | null> {
    const token = await this.tokenStore.get(this.tokenKey);
    if (!token) return null;
    try {
      const data = await this.requestV1<{ customer: Customer | null }>("/api/v1/auth/me", undefined, () => ({
        customer: this.mock.customerFromToken(token),
      }));
      return data.customer;
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        await this.tokenStore.remove(this.tokenKey);
        return null;
      }
      throw error;
    }
  }

  async cart(city: string): Promise<CartPayload> {
    const cartId = await this.rememberedCart();
    const data = await this.requestV1<CartPayload>(
      "/api/v1/cart",
      { search: { city: citySlug(city), cartId } },
      () => this.mock.cart(city),
    );
    await this.rememberCart(data.cartId);
    return data;
  }

  async addCartItem(input: { city: string; variantId: number; qty: number; preview?: Partial<CartPayload["lines"][number]> }): Promise<CartPayload> {
    const cartId = await this.rememberedCart();
    const data = await this.requestV1<CartPayload>(
      "/api/v1/cart/items",
      { method: "POST", body: { variantId: input.variantId, qty: input.qty, city: citySlug(input.city), cartId } },
      () => this.mock.addItem(input),
    );
    await this.rememberCart(data.cartId);
    return data;
  }

  async setCartQty(input: { city: string; itemId: number; qty: number }): Promise<CartPayload> {
    const cartId = await this.rememberedCart();
    const data = await this.requestV1<CartPayload>(
      "/api/v1/cart/items",
      { method: "PATCH", body: { itemId: input.itemId, qty: input.qty, city: citySlug(input.city), cartId } },
      () => this.mock.setQty(input.itemId, input.qty, input.city),
    );
    await this.rememberCart(data.cartId);
    return data;
  }

  async removeCartItem(city: string, itemId: number): Promise<CartPayload> {
    const cartId = await this.rememberedCart();
    const data = await this.requestV1<CartPayload>(
      `/api/v1/cart/items/${encodeURIComponent(String(itemId))}`,
      { method: "DELETE", search: { city: citySlug(city), cartId } },
      () => this.mock.setQty(itemId, 0, city),
    );
    await this.rememberCart(data.cartId);
    return data;
  }

  async quote(input: { pincode: string; coupon?: string }): Promise<CheckoutQuote> {
    const cartId = await this.rememberedCart();
    const data = await this.requestV1<CheckoutQuote>(
      "/api/v1/checkout/quote",
      { method: "POST", body: { pincode: input.pincode, coupon: input.coupon ?? "", cartId } },
      () => this.mock.quote(input.pincode, input.coupon ?? ""),
    );
    if (data.cartId) await this.rememberCart(data.cartId);
    return { ...data, acceptOrders: data.acceptOrders === true };
  }

  async placeOrder(input: PlaceOrderInput): Promise<PlaceOrderResult> {
    const config = await this.storeConfig();
    if (!config.acceptOrders) {
      return { ok: false, code: "orders_closed", message: config.closedMessage || ORDERS_CLOSED_MESSAGE };
    }
    try {
      const cartId = await this.rememberedCart();
      const data = await this.requestV1<PlaceOrderResult>(
        "/api/v1/orders",
        { method: "POST", body: { ...normalizePlaceOrderInput(input), cartId } },
        () => this.mock.placeOrder(),
      );
      if (isRecord(data) && data.ok === true && typeof data.orderId === "number" && typeof data.number === "string") {
        return data as PlaceOrderResult;
      }
      return { ok: false, code: "place_failed", message: "The order could not be placed." };
    } catch (error) {
      if (error instanceof ApiError) return { ok: false, code: error.code, message: error.message };
      throw error;
    }
  }

  async orders(): Promise<CustomerOrderSummary[]> {
    const data = await this.withToken((token) =>
      this.requestV1<{ orders?: CustomerOrderSummary[] }>("/api/v1/orders", undefined, () => ({
        orders: this.mock.orders(token).map((order) => ({ ...order, trackPath: `/orders/${order.id}/track?t=${order.token}` })),
      })),
    );
    return data.orders ?? [];
  }

  async track(id: number, token: string): Promise<TrackPayload> {
    const data = await this.requestV1(`/api/v1/orders/${encodeURIComponent(String(id))}/track`, { search: { token } }, () => this.mock.track(id, token));
    return { ...data, delivery: normalizeDeliveryDetails(data.delivery) ?? deliveryFromOrder(data) };
  }

  customQuote(input: CustomQuoteInput): Promise<CustomQuote> {
    return this.requestV1("/api/v1/custom/quote", { method: "POST", body: input }, () => this.mock.customQuote(input));
  }

  async customOrder(input: CustomOrderInput): Promise<PlaceOrderResult> {
    const config = await this.storeConfig();
    if (!config.acceptOrders) {
      return { ok: false, code: "orders_closed", message: config.closedMessage || ORDERS_CLOSED_MESSAGE };
    }
    try {
      const data = await this.requestV1<PlaceOrderResult>("/api/v1/custom/order", { method: "POST", body: input }, () =>
        this.mock.placeOrder(),
      );
      if (isRecord(data) && data.ok === true && typeof data.number === "string") return data;
      return { ok: false, code: "place_failed", message: "The quote could not be saved." };
    } catch (error) {
      if (error instanceof ApiError) return { ok: false, code: error.code, message: error.message };
      throw error;
    }
  }

  async riderLogin(input: { phone: string; pin: string }): Promise<RiderSession> {
    const session = await this.requestV1<RiderSession>("/api/v1/rider/auth", { method: "POST", body: { phone: input.phone, pin: input.pin } }, () =>
      this.mock.riderLogin(input.phone, input.pin),
    );
    if (session.token) await this.tokenStore.set(this.tokenKey, session.token);
    return session;
  }

  riderRequestOtp(phone: string): Promise<OtpRequestResult> {
    return this.requestV1("/api/v1/rider/auth", { method: "POST", body: { phone, intent: "otp" } }, () => this.mock.riderOtp(phone));
  }

  async riderLogout(): Promise<void> {
    await this.tokenStore.remove(this.tokenKey);
  }

  async riderMe(): Promise<RiderPublic | null> {
    const token = await this.tokenStore.get(this.tokenKey);
    if (!token) return null;
    try {
      const data = await this.requestV1<{ rider: RiderPublic | null }>("/api/v1/rider/me", undefined, () => ({
        rider: this.mock.riderFromToken(token),
      }));
      return data.rider;
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        await this.tokenStore.remove(this.tokenKey);
        return null;
      }
      throw error;
    }
  }

  async setRiderAvailability(online: boolean): Promise<RiderPublic> {
    const data = await this.withToken((token) =>
      this.requestV1<{ rider: RiderPublic }>("/api/v1/rider/availability", { method: "POST", body: { online } }, () => ({
        rider: this.mock.setOnline(token, online),
      })),
    );
    return data.rider;
  }

  riderOrders(): Promise<RiderJob[]> {
    return this.withToken((token) =>
      this.requestV1("/api/v1/rider/orders", undefined, () => ({ orders: this.mock.riderOrders(token) })).then((data) =>
        Array.isArray((data as { orders?: RiderJob[] }).orders) ? (data as { orders: RiderJob[] }).orders : [],
      ),
    );
  }

  async riderOrder(id: number): Promise<RiderJob> {
    const orders = await this.riderOrders();
    const found = orders.find((order) => order.id === id);
    if (!found) throw new ApiError(404, "That order is not on your shift.", "not_found");
    return found;
  }

  updateRiderStatus(id: number, status: string, reason?: string): Promise<{ status: string }> {
    return this.requestV1(`/api/v1/rider/orders/${encodeURIComponent(String(id))}/status`, { method: "POST", body: { status, reason: reason ?? "" } }, () =>
      this.mock.updateStatus(id, status, reason),
    );
  }

  postRiderLocation(input: RiderLocationInput): Promise<{ ok: true; etaMinutes: number | null }> {
    return this.requestV1("/api/v1/rider/location", { method: "POST", body: { ...input, source: input.source ?? "gps" } }, () =>
      this.mock.postLocation(input),
    );
  }

  async submitPod(id: number, input: PodInput): Promise<{ ok: true; status: "DELIVERED" } | { ok: false; message: string }> {
    try {
      const data = await this.requestV1<{ status: "DELIVERED" }>(
        `/api/v1/rider/orders/${encodeURIComponent(String(id))}/pod`,
        {
          method: "POST",
          body: {
            otp: input.otp,
            recipient: input.recipient,
            note: input.note ?? "",
            photoBase64: input.photoBase64,
            contentType: input.contentType ?? "image/jpeg",
          },
        },
        () => this.mock.submitPod(id, input),
      );
      return { ok: true, status: data.status };
    } catch (error) {
      if (error instanceof ApiError) return { ok: false, message: error.message };
      throw error;
    }
  }

  private async legacySuggest(q: string, city: string): Promise<SearchResult> {
    try {
      const url = buildUrl(this.baseUrl, "/api/search/suggest", { q, city });
      const response = await this.fetchImpl(url, {
        headers: { Accept: "application/json" },
        signal: timeoutSignal(this.timeoutMs),
      });
      const payload = await readJson(response);
      if (!response.ok) throw new ApiError(response.status, "Search is unavailable right now.");
      const normalized = normalizeSearch(payload);
      if (payload == null || (normalized.products.length === 0 && normalized.categories.length === 0)) {
        const local = this.mock.search(q, city);
        if (local.products.length || local.categories.length) {
          return { source: "mock", city: null, categories: local.categories, products: local.products };
        }
      }
      return { source: "suggest", city: null, categories: normalized.categories, products: normalized.products };
    } catch {
      const local = this.mock.search(q, city);
      return { source: "mock", city: null, categories: local.categories, products: local.products };
    }
  }

  private async rememberedCart(): Promise<string> {
    return (await this.tokenStore.get(CART_ID_KEY)) || "";
  }

  private async rememberCart(cartId: string | undefined): Promise<void> {
    if (cartId) await this.tokenStore.set(CART_ID_KEY, cartId);
  }

  private async withToken<T>(run: (token: string | null) => Promise<T>): Promise<T> {
    return run(await this.tokenStore.get(this.tokenKey));
  }

  private async requestV1<T>(path: string, init: RequestInitBody | undefined, mock: () => T | Promise<T>): Promise<T> {
    const url = buildUrl(this.baseUrl, path, init?.search as Record<string, unknown> | undefined);
    if (this.fallback && Date.now() < this.skipV1Until) return await mock();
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
      const payload = await readJson(response);
      if (isUndeployed(response.status, payload)) {
        this.fallback = true;
        this.skipV1Until = Date.now() + 5 * 60 * 1000;
        return await mock();
      }
      if (init?.nullOnNotFound && response.status === 404) return null as T;
      if (!response.ok || (isRecord(payload) && payload.ok === false)) {
        const err = errorOf(payload, `Request failed (${response.status}).`);
        throw new ApiError(response.status || 400, err.message, err.code);
      }
      if (!isRecord(payload) || payload.ok !== true || !("data" in payload) || payload.data == null) {
        // Not a Conmart v1 envelope (e.g. an HTML page or empty body): treat v1 as not deployed.
        this.fallback = true;
        this.skipV1Until = Date.now() + 5 * 60 * 1000;
        return await mock();
      }
      this.fallback = false;
      return payload.data as T;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      this.fallback = true;
        this.skipV1Until = Date.now() + 5 * 60 * 1000;
      return await mock();
    }
  }
}

function normalizeSearch(payload: unknown): { city: SearchResult["city"]; categories: SearchResult["categories"]; products: SearchHit[] } {
  const record = isRecord(payload) ? payload : {};
  const categories = Array.isArray(record.categories) ? record.categories : [];
  const products = Array.isArray(record.products) ? record.products : [];
  const city = isRecord(record.city) && typeof record.city.slug === "string" && typeof record.city.name === "string"
    ? { id: numberField(record.city.id) ?? 0, slug: record.city.slug, name: record.city.name }
    : null;
  return {
    city,
    categories: categories.flatMap((row) => {
      if (!isRecord(row) || typeof row.slug !== "string" || typeof row.name !== "string") return [];
      return [{ id: numberField(row.id) ?? 0, slug: row.slug, name: row.name }];
    }),
    products: products.flatMap((row) => {
      if (!isRecord(row)) return [];
      const title = stringField(row.title) ?? stringField(row.name);
      const slug = stringField(row.slug);
      if (!title || !slug) return [];
      return [
        {
          id: numberField(row.id) ?? 0,
          slug,
          title,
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

/** Cleans the checkout payload before it goes to POST /api/v1/orders. */
function normalizePlaceOrderInput(input: PlaceOrderInput): PlaceOrderInput {
  const deliveryNote = clampDeliveryNote(input.deliveryNote ?? input.note ?? "");
  const siteName = input.siteContact?.name?.trim().slice(0, 80) ?? "";
  const sitePhone = input.siteContact?.phone ? normalizePhone(input.siteContact.phone) ?? "" : "";
  const out: PlaceOrderInput = {
    ...input,
    note: deliveryNote || (input.note ?? ""),
    deliveryNote,
    deliveryInstructions: sanitizeDeliveryInstructions(input.deliveryInstructions),
    deliverySlot: isDeliverySlotId(input.deliverySlot) ? input.deliverySlot : "express",
    siteContact: siteName || sitePhone ? { name: siteName, phone: sitePhone } : null,
    paymentMethod: "cod",
  };
  if (isAddressType(input.addressType)) out.addressType = input.addressType;
  else delete out.addressType;
  if (input.citySlug) out.citySlug = citySlug(input.citySlug);
  return out;
}

function normalizeDeliveryDetails(value: unknown): OrderDeliveryDetails | null {
  if (!isRecord(value)) return null;
  const site = isRecord(value.siteContact) ? value.siteContact : null;
  const siteName = site ? stringField(site.name) ?? "" : "";
  const sitePhone = site ? stringField(site.phone) ?? "" : "";
  return {
    citySlug: stringField(value.citySlug) ?? "",
    addressType: isAddressType(value.addressType) ? value.addressType : null,
    deliverySlot: isDeliverySlotId(value.deliverySlot) ? value.deliverySlot : null,
    deliveryInstructions: sanitizeDeliveryInstructions(value.deliveryInstructions),
    deliveryNote: clampDeliveryNote(value.deliveryNote),
    siteContact: siteName || sitePhone ? { name: siteName, phone: sitePhone } : null,
    paymentMethod: "cod",
  };
}

/** A live server may return the preferences flat on the order instead of nested under delivery. */
function deliveryFromOrder(order: unknown): OrderDeliveryDetails | null {
  if (!isRecord(order)) return null;
  if (!("deliveryInstructions" in order) && !("deliveryNote" in order) && !("deliverySlot" in order) && !("siteContact" in order)) return null;
  return normalizeDeliveryDetails(order);
}

function normalizeStoreConfig(payload: unknown): StoreConfig {
  const record = isRecord(payload) ? payload : {};
  const acceptOrders = record.acceptOrders === true;
  const closedMessage = stringField(record.closedMessage) ?? (acceptOrders ? "" : ORDERS_CLOSED_MESSAGE);
  return {
    acceptOrders,
    closedMessage,
    storeName: stringField(record.storeName) ?? "CONMART",
    tagline: stringField(record.tagline) ?? "",
    phone: stringField(record.phone) ?? "",
    deliveryTiming: stringField(record.deliveryTiming) ?? "60 minutes",
  };
}

export function createConmartClient(options?: ConmartClientOptions): ConmartClient {
  return new ConmartClient(options);
}
