import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { ordersAccepted, ORDERS_CLOSED_MESSAGE } from "../accept-orders";
import { createApiOrder, listCustomerOrders } from "../api-orders";
import { corsify, preflight } from "../cors";
import { createCustomRequest } from "../custom-request";
import { customerFromToken, requestCustomerOtp, revokeCustomerToken, verifyCustomerOtp } from "../customer-api";
import { bootstrap } from "../bootstrap";
import { prepareCheckout } from "../checkout";
import { feeContractFromQuote } from "../delivery-fee";
import fs from "node:fs";
import { getSqlite } from "../db";
import { adminFromBearer } from "../admin-api-auth";
import { currentStaff } from "../auth";
import { publicPodUrl, resolvePrivatePod } from "../pod-security";
import {
  completePod,
  isDeliveryStatus,
  listRiderJobs,
  sweepExpiredOffers,
  recordRiderLocation,
  rejectRiderOffer,
  riderJob,
  setRiderShift,
  trackingPayload,
  transitionDelivery,
} from "../delivery";
import { healthPayload } from "../health";
import { homePayload } from "../home-feed";
import { storePickupPhoto } from "../media";
import {
  POD_BODY_MAX_BYTES,
  assertPodBodySize,
  assertPodImageSize,
  decodePodBase64,
  isPodPhotoError,
  podErrorLang,
  podPhotoMessage,
  podPhotoMessages,
  PodPhotoError,
} from "../pod-photo";
import { openApiDocument } from "../openapi";
import { acceptPartnerSync, type SyncKind } from "../partner-sync";
import { cartLines, categoryChildren, categoryNode, listRootCategories, lookupPin, productBySlug, productCardTotal, productCards, type CatalogSort, type CartLine, type ProductCard } from "../read";
import { loadRider, loginRider, logoutRider, requestRiderOtp, riderFromToken } from "../rider-auth";
import {
  claimedAccountId,
  normalizePushToken,
  parsePushApp,
  parsePushPlatform,
  removePushToken,
  savePushToken,
  type PushApp,
} from "../push";
import {
  clientIp,
  clientIpFromHeaders,
  LIST_ORDER_SCAN_LIMIT,
  LIST_ORDER_SCAN_WINDOW_MS,
  rateLimit,
  rateLimitRetryAfter,
  VOICE_ORDER_PARSE_LIMIT,
  VOICE_ORDER_PARSE_WINDOW_MS,
} from "../security";
import { suggestCatalog, type SuggestProduct } from "../search-suggest";
import { searchIndexHttpResponse } from "../search-index";
import { readSuggestQuery, runSuggestQuery } from "../suggest-api";
import { parseAndMatchVoiceOrder, validateVoiceOrderText } from "../voice-order";
import { answerChatQuestionLive, latestChatQuestion, readChatAction, readChatState, readChatTurns } from "../chat-search";
import { readListOrderScanRequest, scanPaperList } from "../list-order";
import { absoluteImageUrl } from "../site-url";
import { buildGoogleRss, buildMetaCsv, FEED_CACHE_CONTROL, loadCatalogFeedItems } from "../catalog-feeds";
import { chatAbsoluteImageUrl } from "../product-image";
import { imageContract } from "../image-renditions";
import { createSupportCase, listCustomerSupport } from "../support-cases";
import { riderLedger } from "../rider-ledger";
import { claimPurchaseEvent } from "../purchase-event";
import { addCartItem, ensureApiCart, listCities, placeCartOrder, placeCustomApiOrder, quoteCustom, setCartQty, storeConfig } from "../shop-api";
import { handleAdminApi } from "./admin";
import { handleOpsApi } from "./ops";
import { alertsJson, listRiderAlerts, readAlertCursor } from "../order-alerts";
import { normalizeFcmToken, parseDeviceId, parseRegisterBody, removeFcmToken, saveFcmToken } from "../fcm-tokens";
import { requestLang } from "../api-lang";
import { apiLangError } from "../api-errors";
import { CART_NOT_FOUND, LOGIN_REQUIRED, PAYMENT_METHOD_UNAVAILABLE, SLOT_INVALID } from "../api-messages";
import { getSetting } from "../settings";
import { customerCancelOrder, cancelPreview, keepLateOrder } from "../customer-cancel";
import { parseEventId, readRiderEvent, writeRiderEvent } from "../rider-events";
import { assertOrderScope } from "../order-scope";
import {
  guestTrackLookup,
  listActiveOrders,
  listRecentDeliveredOrders,
  liveOrdersSummary,
  TRACK_POLL_SECONDS,
  trackDetailForCustomer,
  trackDetailForToken,
} from "../order-tracking";
import { pinNotServiceableMessage, validateAddressBody, validateCheckoutFields, validateProfilePatch, validateQuotePin } from "../checkout-validate";
import {
  createAddress,
  customerProfile,
  deleteAddress,
  getAddressDto,
  listAddressDtos,
  patchCustomerProfile,
  setDefaultAddress,
  updateAddress,
  ADDRESS_LIMIT,
} from "../saved-addresses";

function apiOk(data: unknown, status = 200) {
  return NextResponse.json({ ok: true, data }, { status });
}

function apiError(code: string, message: string, status = 400) {
  return NextResponse.json({ ok: false, error: { code, message } }, { status });
}

async function apiPodPhotoError(request: Request, error: PodPhotoError) {
  const lang = await podErrorLang(request);
  const messages = podPhotoMessages(error.code);
  return NextResponse.json(
    { ok: false, error: { code: error.code, message: podPhotoMessage(error.code, lang), messages } },
    { status: error.status },
  );
}

function apiValidation(error: string, fieldErrors: Record<string, string>) {
  return NextResponse.json(
    {
      ok: false,
      error,
      code: "VALIDATION",
      fieldErrors,
      message: error,
    },
    { status: 400 },
  );
}

function apiPinBlocked(error: string) {
  return NextResponse.json(
    {
      ok: false,
      error,
      code: "PIN_NOT_SERVICEABLE",
      fieldErrors: { pincode: error },
      message: error,
    },
    { status: 422 },
  );
}

function sent(body: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key) && body[key] != null && String(body[key]).trim() !== "";
}

function apiRateLimited(key: string, message: string) {
  return NextResponse.json(
    { ok: false, error: { code: "rate", message } },
    { status: 429, headers: { "Retry-After": String(rateLimitRetryAfter(key)) } },
  );
}

function cookieBase(maxAge: number) {
  return { httpOnly: true, sameSite: "lax" as const, secure: process.env.ENV === "production", path: "/", maxAge };
}

async function cookieJar() {
  try {
    return await cookies();
  } catch {
    return null;
  }
}

async function tokenFrom(request: Request, cookieName: string): Promise<string> {
  const header = request.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(\S+)/i);
  if (match) return match[1];
  const jar = await cookieJar();
  return jar?.get(cookieName)?.value || "";
}

async function readJson(request: Request, max = 1_000_000): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > max) throw new Error("too_large");
  if (!text.trim()) return {};
  const value = JSON.parse(text) as unknown;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("JSON body must be an object.");
  return value as Record<string, unknown>;
}

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function cityBySlug(slug: string | null, includeDisabled = false): { id: number; slug: string; name: string; enabled: number } | { error: string } {
  const sqlite = getSqlite();
  if (slug) {
    const city = sqlite.prepare("SELECT id, slug, name, enabled FROM cities WHERE slug = ?").get(slug) as
      | { id: number; slug: string; name: string; enabled: number }
      | undefined;
    if (!city) return { error: "That city is not in the directory." };
    if (!city.enabled && !includeDisabled) return { error: `${city.name} is listed, but delivery is not open there yet.` };
    return city;
  }
  const city = sqlite.prepare("SELECT id, slug, name, enabled FROM cities WHERE enabled = 1 ORDER BY name LIMIT 1").get() as
    | { id: number; slug: string; name: string; enabled: number }
    | undefined;
  if (!city) return { error: "No city is open yet." };
  return city;
}

function coord(value: unknown): number | undefined {
  if (value == null || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

const CATALOG_SORTS = new Set<CatalogSort>(["price_asc", "price_desc", "name", "newest"]);

function publicProduct(slug: string, cityId: number) {
  const product = productBySlug(slug, cityId);
  if (!product) return null;
  let custom: unknown = null;
  if (product.listing === "custom" && product.customConfig) {
    try {
      const parsed = JSON.parse(product.customConfig) as { measure: string; formulaEnabled: boolean; confirmed: boolean; rates: unknown; sizes: unknown };
      custom = { measure: parsed.measure, formulaEnabled: parsed.formulaEnabled, confirmed: parsed.confirmed, rates: parsed.rates, sizes: parsed.sizes };
    } catch {
      custom = null;
    }
  }
  const imagesMeta = imageContract(product.image);
  const imageUrl = imagesMeta.imageUrl;
  return {
    ...product,
    customConfig: undefined,
    custom,
    ...imagesMeta,
    image: imageUrl,
    imageUrl: imageUrl,
    images: product.images.map((image) => ({
      url: absoluteImageUrl(image.url) || "",
      thumb: absoluteImageUrl(image.thumb),
      imageUrl: absoluteImageUrl(image.url),
    })),
    variants: product.variants.map((variant) => ({
      ...variant,
      imageUrl: absoluteImageUrl(variant.imageUrl),
      qty: variant.sellable ?? variant.qty,
      sellable: variant.sellable ?? variant.qty,
      reserved: variant.reserved ?? 0,
    })),
  };
}

function apiCard(card: ProductCard) {
  const images = imageContract(card.image);
  const sellable = card.sellable ?? card.qty;
  return { ...card, ...images, qty: sellable, sellable, reserved: card.reserved ?? 0 };
}

function apiLine(line: CartLine) {
  const imageUrl = absoluteImageUrl(line.image);
  const sellable = line.sellable ?? line.stock;
  return { ...line, image: imageUrl, imageUrl, stock: sellable, sellable, reserved: line.reserved ?? 0 };
}

function apiSuggestProduct(product: SuggestProduct) {
  const imageUrl = absoluteImageUrl(product.image);
  const sellable = product.qty ?? 0;
  return { ...product, image: imageUrl, imageUrl, qty: sellable, sellable, reserved: product.reserved ?? 0 };
}

async function cartContext(request: Request, body: Record<string, unknown>) {
  const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
  const jar = await cookieJar();
  const cart = ensureApiCart({
    cartId: String(body.cartId || new URL(request.url).searchParams.get("cartId") || jar?.get("cm_cart")?.value || ""),
    customerId: customer?.id ?? null,
  });
  if (!cart.ok) return { ok: false as const, customer, code: cart.code, messages: cart.messages };
  jar?.set("cm_cart", cart.cartId, cookieBase(60 * 60 * 24 * 30));
  return { ok: true as const, customer, cartId: cart.cartId };
}

async function cartDenied(request: Request) {
  const lang = await requestLang(request);
  return apiLangError("CART_NOT_FOUND", CART_NOT_FOUND, 404, lang);
}

export async function handleV1(request: Request, parts: string[]): Promise<Response> {
  if (request.method.toUpperCase() === "OPTIONS") return preflight(request);
  const response = await dispatchV1(request, parts);
  return corsify(request, response);
}

export async function dispatchV1(request: Request, parts: string[]): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === "GET" && parts.length === 1 && parts[0] === "openapi.json") {
    return NextResponse.json(openApiDocument());
  }
  if (method === "GET" && parts.length === 1 && parts[0] === "health") return healthPayload();
  try {
    bootstrap();
  } catch {
    return apiError("boot", "Store is not ready.", 503);
  }
  try {
    const url = new URL(request.url);
    const key = `${method} ${parts.join("/")}`;

    if (method === "GET" && parts[0] === "pod" && parts[1]) {
      return servePodPhoto(request, num(parts[1]), url);
    }

    if (method === "GET" && parts.length === 2 && parts[0] === "feeds" && (parts[1] === "google.xml" || parts[1] === "meta.csv")) {
      try {
        const items = loadCatalogFeedItems();
        const body = parts[1] === "google.xml" ? buildGoogleRss(items) : buildMetaCsv(items);
        const contentType = parts[1] === "google.xml" ? "application/xml; charset=utf-8" : "text/csv; charset=utf-8";
        return new NextResponse(body, {
          status: 200,
          headers: { "Content-Type": contentType, "Cache-Control": FEED_CACHE_CONTROL },
        });
      } catch {
        return new NextResponse("Feed unavailable", { status: 503, headers: { "Cache-Control": "no-store" } });
      }
    }

    if (parts[0] === "admin") return handleAdminApi(request, parts.slice(1));
    if (parts[0] === "ops") return handleOpsApi(request, parts.slice(1));
    if (parts[0] === "kaarigar" || parts[0] === "quotes" || parts[0] === "k") {
      const { handleKaarigarApi } = await import("./kaarigar");
      const handled = await handleKaarigarApi(request, parts);
      if (handled) return handled;
    }

    if (key === "GET config") return apiOk(storeConfig());
    if (key === "GET cities") return apiOk({ cities: listCities().map((city) => ({ ...city, enabled: city.enabled === 1 })) });
    if (key === "POST pincode/check") {
      const body = await readJson(request);
      const pin = lookupPin(String(body.pincode || ""));
      return apiOk({ ...pin, acceptOrders: ordersAccepted() });
    }
    if (key === "GET home") {
      const requested = (url.searchParams.get("city") || "").replace(/[^a-z0-9-]/gi, "").slice(0, 40);
      const city = cityBySlug(requested || null, true);
      if ("error" in city) return apiError("city", city.error, 404);
      const response = apiOk(homePayload(city.slug, "app", true));
      response.headers.set("Cache-Control", "public, max-age=60");
      return response;
    }

    if (key === "GET search/index") {
      const requested = (url.searchParams.get("city") || "").replace(/[^a-z0-9-]/gi, "").slice(0, 40);
      const city = cityBySlug(requested || null);
      if ("error" in city) return apiError("city", city.error, 404);
      return searchIndexHttpResponse(request, city.slug);
    }

    if (key === "GET search/suggest") {
      const requested = (url.searchParams.get("city") || "").replace(/[^a-z0-9-]/gi, "").slice(0, 40);
      const city = cityBySlug(requested || null);
      if ("error" in city) return apiError("city", city.error, 404);
      const query = readSuggestQuery(url, city.slug);
      const found = runSuggestQuery({ ...query, city: city.slug });
      if (found.unknownCategory) return apiError("not_found", "That category was not found.", 404);
      return apiOk({
        city,
        query: query.q,
        category: found.category,
        categories: found.categories,
        products: found.products.map(apiSuggestProduct),
        total: found.total,
        limit: query.limit,
        cleanedQuery: found.cleanedQuery,
        expandedTerms: found.expandedTerms,
      });
    }

    if (key === "GET catalog" || key === "GET categories" || key.startsWith("GET categories/") || key.startsWith("GET products/") || key === "GET search") {
      const requested = (url.searchParams.get("city") || "").replace(/[^a-z0-9-]/gi, "").slice(0, 40);
      const city = cityBySlug(requested || null);
      if ("error" in city) return apiError("city", city.error, 404);
      if (key === "GET catalog") {
        const limit = Math.min(100, Math.max(1, num(url.searchParams.get("limit")) || 24));
        const offset = Math.max(0, num(url.searchParams.get("offset")));
        const sortRaw = url.searchParams.get("sort") || "";
        const sort = CATALOG_SORTS.has(sortRaw as CatalogSort) ? (sortRaw as CatalogSort) : undefined;
        const brand = url.searchParams.get("brand") || "";
        const query = url.searchParams.get("q") || "";
        const categorySlug = url.searchParams.get("category") || "";
        const filter = { cityId: city.id, query, categorySlug, brand, sort };
        const products = productCards({ ...filter, limit, offset }).map(apiCard);
        const total = productCardTotal(filter);
        return apiOk({ city, acceptOrders: ordersAccepted(), products, total });
      }
      if (key === "GET categories") return apiOk({ categories: listRootCategories() });
      if (parts[0] === "categories" && parts[1]) {
        const node = categoryNode(parts[1]);
        if (!node) return apiError("not_found", "That category was not found.", 404);
        const limit = Math.min(100, Math.max(1, num(url.searchParams.get("limit")) || 48));
        const offset = Math.max(0, num(url.searchParams.get("offset")));
        const filter = { cityId: city.id, categorySlug: node.slug };
        return apiOk({
          category: node,
          children: categoryChildren(node.id),
          products: productCards({ ...filter, limit, offset }).map(apiCard),
          total: productCardTotal(filter),
          limit,
          offset,
        });
      }
      if (parts[0] === "products" && parts[1]) {
        const product = publicProduct(parts[1], city.id);
        if (!product) return apiError("not_found", "That product was not found.", 404);
        return apiOk({ city, product });
      }
      const limit = Math.min(50, Math.max(1, num(url.searchParams.get("limit")) || 20));
      const page = Math.max(1, Math.floor(num(url.searchParams.get("page")) || 1));
      const found = suggestCatalog(url.searchParams.get("q") || "", city.slug, { limit, offset: (page - 1) * limit });
      return apiOk({
        city,
        categories: found.categories,
        products: found.products.map(apiSuggestProduct),
        total: found.total,
        page,
        limit,
        cleanedQuery: found.cleanedQuery,
        expandedTerms: found.expandedTerms,
      });
    }

    if (key === "GET chat" || key === "POST chat") {
      const ip = await clientIp();
      if (!rateLimit(`chat:${ip}`, 40, 10 * 60 * 1000)) {
        return apiRateLimited(`chat:${ip}`, "Too many questions. Try again later.");
      }
      const body = method === "POST" ? await readJson(request, 24_000) : {};
      const q = method === "GET" ? String(url.searchParams.get("q") || "").trim().slice(0, 800) : latestChatQuestion(body);
      if (!q) return apiError("invalid", "Send a question.", 400);
      const requested = String((method === "GET" ? url.searchParams.get("city") : body.city || body.citySlug) || url.searchParams.get("city") || "")
        .replace(/[^a-z0-9-]/gi, "")
        .slice(0, 40);
      const city = cityBySlug(requested || null);
      if ("error" in city) return apiError("city", city.error, 404);
      const history = readChatTurns(body.messages || body.history);
      const cookiePin = (request.headers.get("cookie") || "").match(/(?:^|;\s*)cm_pin=([^;]+)/);
      const pinRaw = String(body.pincode || url.searchParams.get("pincode") || (cookiePin ? decodeURIComponent(cookiePin[1]) : ""));
      const judged = pinRaw ? lookupPin(pinRaw) : null;
      const chatCustomer = customerFromToken(await tokenFrom(request, "cm_customer"));
      const result = await answerChatQuestionLive(q, {
        citySlug: city.slug,
        cityName: city.name,
        rain: body.rain === true,
        history,
        lang: await requestLang(request),
        etaTiming: judged?.status === "ok" ? judged.timing : "",
        etaPin: judged?.status === "ok" ? judged.code : "",
        customerId: chatCustomer?.id ?? null,
        state: readChatState(body.state),
        action: readChatAction(body.action),
      });
      return apiOk({
        reply: result.reply,
        products: result.products.map((product) => {
          const imageUrl = chatAbsoluteImageUrl(product.imageUrl || product.image);
          const qty = Number(product.qty ?? 0) || 0;
          return {
            ...product,
            image: imageUrl,
            imageUrl,
            qty,
            inStock: qty > 0,
          };
        }),
        shades: result.shades || [],
        actions: result.actions || [],
        blocks: result.blocks || [],
        state: result.state || null,
        displayText: result.displayText || result.reply,
        cleanedQuery: result.cleanedQuery,
        expandedTerms: result.expandedTerms,
        city: { id: city.id, slug: city.slug, name: city.name },
      });
    }

    if (key === "POST voice-order/parse") {
      const ip = await clientIp();
      const limitKey = `voice-order:${ip}`;
      if (!rateLimit(limitKey, VOICE_ORDER_PARSE_LIMIT, VOICE_ORDER_PARSE_WINDOW_MS)) {
        return apiRateLimited(limitKey, "Too many list matches. Try again later.");
      }
      const body = await readJson(request, 16_000);
      const checked = validateVoiceOrderText(body.text);
      if (!checked.ok) return apiError("invalid", checked.error, 400);
      const requested = String(body.city || url.searchParams.get("city") || "").replace(/[^a-z0-9-]/gi, "").slice(0, 40);
      const city = cityBySlug(requested || null);
      if ("error" in city) return apiError("city", city.error, 404);
      return apiOk(parseAndMatchVoiceOrder(checked.text, city.slug));
    }

    if (key === "POST list-order/scan") {
      const ip = await clientIp();
      const limitKey = `list-order-scan:${ip}`;
      if (!rateLimit(limitKey, LIST_ORDER_SCAN_LIMIT, LIST_ORDER_SCAN_WINDOW_MS)) {
        return apiRateLimited(limitKey, "Too many paper-list scans. Try again later.");
      }
      const parsed = await readListOrderScanRequest(request);
      if (!parsed.ok) return apiError("invalid", parsed.error, parsed.status || 400);
      const requested = parsed.city.replace(/[^a-z0-9-]/gi, "").slice(0, 40);
      const city = cityBySlug(requested || null);
      if ("error" in city) return apiError("city", city.error, 404);
      return apiOk(await scanPaperList(parsed.image, city.slug));
    }

    if (key === "POST auth/otp") {
      if (!rateLimit(`api-otp:${await clientIp()}`, 10, 60 * 60 * 1000)) return apiError("rate", "Too many codes. Try again later.", 429);
      const body = await readJson(request);
      const result = requestCustomerOtp(String(body.phone || ""));
      return result.ok ? apiOk(result) : apiError(result.code, result.error, result.code === "otp_dispatch_disabled" ? 403 : 400);
    }
    if (key === "POST auth/verify") {
      if (!rateLimit(`api-verify:${await clientIp()}`, 20, 60 * 60 * 1000)) return apiError("rate", "Too many attempts.", 429);
      const body = await readJson(request);
      const result = verifyCustomerOtp(String(body.phone || ""), String(body.code || ""));
      if (!result.ok) return apiError(result.code, result.error, 401);
      const jar = await cookieJar();
      jar?.set("cm_customer", result.token, cookieBase(60 * 60 * 24 * 30));
      return apiOk({ token: result.token, customer: result.customer });
    }
    if (key === "GET auth/me") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      if (!customer) return apiError("unauthorized", "Sign in required.", 401);
      return apiOk({ customer, profile: customerProfile(customer.id), addresses: listAddressDtos(customer.id) });
    }
    if (key === "PATCH me/profile") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      if (!customer) return apiError("unauthorized", "Sign in required.", 401);
      const lang = await requestLang(request);
      const body = await readJson(request);
      const parsed = validateProfilePatch(body, lang);
      if (!parsed.ok) return apiValidation(parsed.error, parsed.fieldErrors);
      const profile = patchCustomerProfile(customer.id, parsed.data);
      return NextResponse.json({ profile });
    }
    if (key === "GET me/wallet") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      if (!customer) return apiError("unauthorized", "Sign in required.", 401);
      const { walletView } = await import("../wallet");
      const page = Math.max(1, Math.floor(num(url.searchParams.get("page")) || 1));
      const pageSize = Math.min(100, Math.max(1, Math.floor(num(url.searchParams.get("pageSize") || url.searchParams.get("limit")) || 20)));
      const view = walletView(customer.id, page, pageSize);
      const response = apiOk({
        balancePaise: view.balancePaise,
        enabled: view.enabled,
        page: view.page,
        pageSize: view.pageSize,
        total: view.total,
        ledger: view.ledger.map((row) => ({
          id: row.id,
          type: row.type,
          amountPaise: row.amountPaise,
          reason: row.reason,
          orderId: row.orderId,
          refundId: row.refundId,
          returnId: row.returnId,
          note: row.note,
          createdAt: row.createdAt,
          balanceAfter: row.balanceAfter,
        })),
      });
      response.headers.set("Cache-Control", "no-store");
      return response;
    }
    if (key === "GET me/addresses") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      if (!customer) return apiError("unauthorized", "Sign in required.", 401);
      return NextResponse.json({ addresses: listAddressDtos(customer.id), max: ADDRESS_LIMIT });
    }
    if (key === "POST me/addresses") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      if (!customer) return apiError("unauthorized", "Sign in required.", 401);
      const lang = await requestLang(request);
      const body = await readJson(request);
      const parsed = validateAddressBody(body, { lang });
      if (!parsed.ok) return apiValidation(parsed.error, parsed.fieldErrors);
      const created = createAddress(customer.id, {
        label: parsed.data.label,
        name: parsed.data.name || "",
        phone: parsed.data.phone || "",
        address: parsed.data.address || "",
        area: parsed.data.area,
        landmark: parsed.data.landmark,
        pincode: parsed.data.pincode || "",
        lat: parsed.data.lat,
        lon: parsed.data.lon,
        isDefault: parsed.data.isDefault,
      });
      if (!created.ok && created.code === "ADDRESS_LIMIT") {
        return NextResponse.json({ error: created.error, code: "ADDRESS_LIMIT" }, { status: 409 });
      }
      if (!created.ok) return apiValidation(created.error, {});
      return NextResponse.json({ address: created.address }, { status: 201 });
    }
    if (parts[0] === "me" && parts[1] === "addresses" && parts[2]) {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      if (!customer) return apiError("unauthorized", "Sign in required.", 401);
      const id = num(parts[2]);
      const lang = await requestLang(request);
      if (method === "PATCH" && parts.length === 3) {
        const current = getAddressDto(id, customer.id);
        if (!current) return apiError("not_found", "That address was not found.", 404);
        const body = await readJson(request);
        const parsed = validateAddressBody(body, { lang, partial: true, current: { name: current.name, phone: current.phone, address: current.address, pincode: current.pincode } });
        if (!parsed.ok) return apiValidation(parsed.error, parsed.fieldErrors);
        const updated = updateAddress(id, customer.id, parsed.data);
        if (!updated.ok) return apiError("not_found", updated.error, 404);
        return NextResponse.json({ address: updated.address });
      }
      if (method === "DELETE" && parts.length === 3) {
        const removed = deleteAddress(id, customer.id);
        if (!removed.ok) return apiError("not_found", removed.error, 404);
        return NextResponse.json({ ok: true });
      }
      if (method === "POST" && parts[3] === "default") {
        const updated = setDefaultAddress(id, customer.id);
        if (!updated.ok) return apiError("not_found", updated.error, 404);
        return NextResponse.json({ address: updated.address });
      }
    }
    if (key === "POST auth/logout") {
      const token = await tokenFrom(request, "cm_customer");
      revokeCustomerToken(token);
      const jar = await cookieJar();
      jar?.delete("cm_customer");
      return apiOk({ loggedOut: true });
    }
    if (key === "POST devices/push-token" || key === "DELETE devices/push-token") {
      return pushTokenRoute(request, method === "DELETE");
    }

    if (key === "GET cart" || key === "POST cart/items" || key === "PATCH cart/items" || (method === "DELETE" && parts[0] === "cart" && parts[1] === "items")) {
      const body = method === "GET" || method === "DELETE" ? {} : await readJson(request);
      const cart = await cartContext(request, body);
      if (!cart.ok) return cartDenied(request);
      const { cartId } = cart;
      const requested = (url.searchParams.get("city") || String(body.city || "")).replace(/[^a-z0-9-]/gi, "").slice(0, 40);
      const city = cityBySlug(requested || null, key === "GET cart");
      if (key === "POST cart/items") {
        const added = addCartItem(cartId, num(body.variantId), num(body.qty) || 1, {
          shadeId: num(body.shadeId) || null,
          shadeCode: String(body.shadeCode || ""),
          shadeName: String(body.shadeName || ""),
          shadeHex: String(body.shadeHex || ""),
        }, "error" in city ? undefined : city.id);
        if (!added.ok) return apiError("invalid", added.error, 400);
      } else if (key === "PATCH cart/items") {
        const updated = setCartQty(cartId, num(body.itemId), num(body.qty));
        if (!updated.ok) return apiError("invalid", updated.error, 400);
      } else if (method === "DELETE") {
        const itemId = num(parts[2] || url.searchParams.get("itemId"));
        const removed = setCartQty(cartId, itemId, 0);
        if (!removed.ok) return apiError("invalid", removed.error, 400);
      }
      const lines = "error" in city ? [] : cartLines(cartId, city.id).map(apiLine);
      return apiOk({ cartId, city: "error" in city ? null : city, acceptOrders: ordersAccepted(), lines });
    }

    if (key === "POST checkout/quote") {
      const body = await readJson(request);
      const lang = await requestLang(request);
      const pinCheck = validateQuotePin(String(body.pincode || ""), lang);
      if (!pinCheck.ok) return apiValidation(pinCheck.error, pinCheck.fieldErrors);
      const judged = lookupPin(pinCheck.pincode);
      if (judged.status !== "ok") return apiPinBlocked(pinNotServiceableMessage(pinCheck.pincode, lang));
      const cart = await cartContext(request, body);
      if (!cart.ok) return cartDenied(request);
      const { cartId, customer } = cart;
      const prepared = prepareCheckout({ cartId, pinRaw: pinCheck.pincode, couponCode: String(body.coupon || ""), customerId: customer?.id, slotId: num(body.slotId || body.slot) || null, slotDate: String(body.slotDate || body.date || ""), dropLat: coord(body.dropLat), dropLon: coord(body.dropLon), kaarigarCode: String(body.kaarigarCode || ""), quoteToken: String(body.quoteToken || "") });
      if (!prepared.ok && prepared.code === "SLOT_INVALID") return apiLangError("SLOT_INVALID", SLOT_INVALID, 400, lang);
      if (!prepared.ok && prepared.code === "LOAD_NOT_SERVICEABLE" && prepared.messages) return apiLangError("LOAD_NOT_SERVICEABLE", prepared.messages, 422, lang);
      const acceptOrders = ordersAccepted();
      const prefill = customer ? { profile: customerProfile(customer.id), addresses: listAddressDtos(customer.id) } : { profile: null, addresses: [] };
      return apiOk({
        acceptOrders,
        closedMessage: acceptOrders ? "" : ORDERS_CLOSED_MESSAGE,
        cartId,
        quote: prepared.ok ? prepared.quote : null,
        kaarigarDiscountPaise: prepared.ok ? prepared.discountPick.kaarigarDiscountPaise : 0,
        kaarigar: prepared.ok && prepared.attribution ? { name: prepared.attribution.partner.name, code: prepared.attribution.partner.code } : null,
        discountApplied: prepared.ok ? prepared.discountPick.applied : "none",
        deliveryFee: prepared.ok ? feeContractFromQuote(prepared.deliveryFee) : null,
        lines: prepared.ok ? prepared.lines : [],
        pin: prepared.ok ? { code: prepared.pin.code, cityName: prepared.pin.cityName, timing: prepared.pin.timing } : null,
        error: prepared.ok ? "" : prepared.error,
        profile: prefill.profile,
        addresses: prefill.addresses,
        wallet: customer
          ? (() => {
              const { walletBalancePaise, walletEnabled } = require("../wallet") as typeof import("../wallet");
              return { enabled: walletEnabled(), balancePaise: walletBalancePaise(customer.id) };
            })()
          : { enabled: false, balancePaise: 0 },
      });
    }

    if (key === "GET orders" || key === "GET me/orders") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      if (!customer) return apiError("unauthorized", "Sign in required.", 401);
      return apiOk({ orders: listCustomerOrders(customer.id, await requestLang(request)).map((order) => ({ ...order, trackPath: `/orders/${order.id}/track?t=${order.token}` })) });
    }
    if (key === "GET me/orders/active") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      if (!customer) return apiError("unauthorized", "Sign in required.", 401);
      const lang = await requestLang(request);
      const orders = listActiveOrders(customer.id, lang);
      const summary = liveOrdersSummary(orders);
      const response = apiOk({
        orders,
        recentDelivered: listRecentDeliveredOrders(customer.id, lang, 3),
        liveCount: summary.liveCount,
        mostUrgent: summary.mostUrgent,
        pollSeconds: TRACK_POLL_SECONDS,
      });
      response.headers.set("Cache-Control", "no-store");
      return response;
    }
    if (method === "GET" && parts[0] === "me" && parts[1] === "orders" && parts[2] && parts[2] !== "active") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      if (!customer) return apiError("unauthorized", "Sign in required.", 401);
      const lang = await requestLang(request);
      const detail = trackDetailForCustomer(num(parts[2]), customer.id, lang);
      if (!detail) return apiError("not_found", "We could not find that delivery.", 404);
      const response = apiOk(detail);
      response.headers.set("Cache-Control", "no-store");
      return response;
    }
    if (method === "GET" && parts[0] === "orders" && parts[2] === "status") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      const lang = await requestLang(request);
      const detail = trackDetailForToken(num(parts[1]), url.searchParams.get("token") || url.searchParams.get("t") || "", customer?.id ?? null, lang);
      if (!detail) return apiError("not_found", "We could not find that delivery.", 404);
      const response = apiOk(detail);
      response.headers.set("Cache-Control", "no-store");
      return response;
    }
    if (key === "POST track") {
      const ip = await clientIp();
      if (!rateLimit(`guest-track:${ip}`, 40, 10 * 60 * 1000)) return apiRateLimited(`guest-track:${ip}`, "Too many tries. Wait a few minutes and try again.");
      const body = await readJson(request);
      const lang = await requestLang(request);
      const detail = guestTrackLookup(String(body.number || body.orderNumber || ""), String(body.phone || ""), lang);
      if (!detail) return apiError("not_found", "We could not find that order. Check the order number and mobile number.", 404);
      const response = apiOk(detail);
      response.headers.set("Cache-Control", "no-store");
      return response;
    }
    if (key === "POST orders") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      const body = await readJson(request);
      const lang = await requestLang(request);
      if (!customer && getSetting("api_guest_checkout") !== "true") {
        return apiLangError("LOGIN_REQUIRED", LOGIN_REQUIRED, 401, lang);
      }
      let name = String(body.name || customer?.name || "");
      let phone = String(body.phone || customer?.phone || "");
      let address = String(body.address || "");
      let area = String(body.area || "");
      let landmark = String(body.landmark || "");
      let pincode = String(body.pincode || "");
      let dropLat = coord(body.dropLat);
      let dropLon = coord(body.dropLon);
      if (customer && body.addressId != null && body.addressId !== "") {
        const saved = getAddressDto(num(body.addressId), customer.id);
        if (!saved) return apiValidation("Choose a saved address that belongs to this account.", { addressId: "Choose a saved address that belongs to this account." });
        if (!sent(body, "name")) name = saved.name || name;
        if (!sent(body, "phone")) phone = saved.phone || phone;
        if (!sent(body, "address")) address = saved.address;
        if (!sent(body, "area")) area = saved.area;
        if (!sent(body, "landmark")) landmark = saved.landmark;
        if (!sent(body, "pincode") || (saved.serviceable && lookupPin(String(body.pincode || "")).status !== "ok")) pincode = saved.pincode;
        if (dropLat == null && saved.lat != null) dropLat = saved.lat;
        if (dropLon == null && saved.lon != null) dropLon = saved.lon;
      }
      const checked = validateCheckoutFields(
        { ...body, name, phone, address, area, landmark, pincode, payment: body.payment || body.paymentMethod || "cod" },
        { lang, allowUpi: true },
      );
      if (!checked.ok) return apiValidation(checked.error, checked.fieldErrors);
      const judged = lookupPin(checked.data.pincode);
      if (judged.status !== "ok") return apiPinBlocked(pinNotServiceableMessage(checked.data.pincode, lang));
      const saveAddress = customer ? body.saveAddress !== false && body.saveAddress !== "false" : false;
      if (body.cartId || (!body.lines && customer)) {
        const cart = await cartContext(request, body);
        if (!cart.ok) return cartDenied(request);
        const { cartId } = cart;
        const placed = await placeCartOrder({
          cartId,
          customerId: customer?.id,
          name: checked.data.name,
          phone: checked.data.phone,
          address: checked.data.address,
          area: checked.data.area,
          landmark: checked.data.landmark,
          pincode: checked.data.pincode,
          coupon: checked.data.coupon,
          note: checked.data.note,
          payment: checked.data.payment,
          email: checked.data.email,
          gstin: checked.data.gstin,
          dropLat,
          dropLon,
          saveAddress,
          idempotencyKey: String(body.idempotencyKey || request.headers.get("idempotency-key") || ""),
          slotId: num(body.slotId || body.slot) || null,
          slotDate: String(body.slotDate || body.date || ""),
          kaarigarCode: String(body.kaarigarCode || ""),
          quoteToken: String(body.quoteToken || ""),
          useWallet: body.useWallet === true || body.useWallet === "true" || body.useWallet === 1,
          walletAmountPaise: body.walletAmountPaise == null || body.walletAmountPaise === "" ? null : num(body.walletAmountPaise),
        });
        if (!placed.ok) {
          if (placed.code === "pincode") return apiPinBlocked(pinNotServiceableMessage(checked.data.pincode, lang));
          if (placed.code === "PAYMENT_METHOD_UNAVAILABLE") return apiLangError(placed.code, PAYMENT_METHOD_UNAVAILABLE, 400, lang);
          if (placed.code === "SLOT_INVALID") return apiLangError(placed.code, SLOT_INVALID, 400, lang);
          if (placed.code === "LOAD_NOT_SERVICEABLE" && "messages" in placed && placed.messages) return apiLangError(placed.code, placed.messages, 422, lang);
          return apiError(placed.code, placed.error, placed.code === "orders_closed" ? 403 : 400);
        }
        return apiOk(placed, 201);
      }
      const lines = Array.isArray(body.lines) ? body.lines : [];
      const placed = await createApiOrder({
        customerId: customer?.id,
        name: checked.data.name,
        phone: checked.data.phone,
        address: checked.data.address,
        area: checked.data.area,
        landmark: checked.data.landmark,
        pincode: checked.data.pincode,
        note: checked.data.note,
        payment: checked.data.payment,
        email: checked.data.email,
        gstin: checked.data.gstin,
        dropLat,
        dropLon,
        saveAddress,
        idempotencyKey: String(body.idempotencyKey || request.headers.get("idempotency-key") || ""),
        coupon: checked.data.coupon,
        slotId: num(body.slotId || body.slot) || null,
        slotDate: String(body.slotDate || body.date || ""),
        kaarigarCode: String(body.kaarigarCode || ""),
        quoteToken: String(body.quoteToken || ""),
        useWallet: body.useWallet === true || body.useWallet === "true" || body.useWallet === 1,
        walletAmountPaise: body.walletAmountPaise == null || body.walletAmountPaise === "" ? null : num(body.walletAmountPaise),
        lines: lines.map((line) => {
          const row = line as { variantId?: unknown; qty?: unknown; shadeId?: unknown; shadeCode?: unknown; shadeName?: unknown; shadeHex?: unknown };
          return {
            variantId: num(row.variantId),
            qty: num(row.qty),
            shadeId: num(row.shadeId) || null,
            shadeCode: String(row.shadeCode || ""),
            shadeName: String(row.shadeName || ""),
            shadeHex: String(row.shadeHex || ""),
          };
        }),
      });
      if (!placed.ok) {
        if (placed.code === "pincode") return apiPinBlocked(pinNotServiceableMessage(checked.data.pincode, lang));
        if (placed.code === "PAYMENT_METHOD_UNAVAILABLE") return apiLangError(placed.code, PAYMENT_METHOD_UNAVAILABLE, 400, lang);
        if (placed.code === "SLOT_INVALID") return apiLangError(placed.code, SLOT_INVALID, 400, lang);
        if (placed.code === "LOAD_NOT_SERVICEABLE" && placed.messages) return apiLangError(placed.code, placed.messages, 422, lang);
        return apiError(placed.code, placed.error, placed.code === "orders_closed" ? 403 : 400);
      }
      return apiOk(placed, 201);
    }
    if (key === "GET me/returns/items") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      if (!customer) return apiLangError("LOGIN_REQUIRED", LOGIN_REQUIRED, 401, await requestLang(request));
      const { listDeliveredReturnItems } = await import("../guided-return");
      return apiOk({ items: listDeliveredReturnItems(customer.id) });
    }
    if (method === "POST" && parts[0] === "orders" && parts[2] === "returns" && parts[3] === "photo") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      const lang = await requestLang(request);
      if (!customer) return apiLangError("LOGIN_REQUIRED", LOGIN_REQUIRED, 401, lang);
      const body = await readJson(request, 6_000_000);
      const { saveReturnPhoto } = await import("../guided-return");
      const saved = saveReturnPhoto({ customerId: customer.id, photoBase64: String(body.photoBase64 || ""), contentType: String(body.contentType || "") });
      if (!saved.ok) return apiLangError("VALIDATION", { en: "Send a JPEG, PNG, or WebP photo under 4 MB.", hi: "4 MB से छोटी JPEG, PNG या WebP फ़ोटो भेजें।", hinglish: "4 MB se chhoti JPEG, PNG ya WebP photo bhejo." }, 400, lang);
      return apiOk({ photoUrl: saved.photoUrl });
    }
    if (method === "GET" && parts[0] === "returns" && parts[1] === "photos" && parts[2]) {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      const staff = await currentStaff();
      if (!customer && !staff) return apiError("unauthorized", "Sign in required.", 401);
      if (customer && !parts[2].startsWith(`${customer.id}-`) && !staff) return apiError("not_found", "Photo not found.", 404);
      const { returnPhotoFile } = await import("../guided-return");
      const file = returnPhotoFile(parts[2]);
      if (!file) return apiError("not_found", "Photo not found.", 404);
      const bytes = fs.readFileSync(file);
      const type = file.endsWith(".png") ? "image/png" : file.endsWith(".webp") ? "image/webp" : "image/jpeg";
      return new NextResponse(bytes, { headers: { "content-type": type, "cache-control": "private, no-store" } });
    }
    if (method === "POST" && parts[0] === "orders" && parts[2] === "returns") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      const lang = await requestLang(request);
      if (!customer) return apiLangError("LOGIN_REQUIRED", LOGIN_REQUIRED, 401, lang);
      const body = await readJson(request, 6_000_000);
      const { mapGuidedReason, openGuidedReturn, saveReturnPhoto } = await import("../guided-return");
      let photoUrl = String(body.photoUrl || "");
      if (!photoUrl && body.photoBase64) {
        const saved = saveReturnPhoto({ customerId: customer.id, photoBase64: String(body.photoBase64), contentType: String(body.contentType || "image/jpeg") });
        if (saved.ok) photoUrl = saved.photoUrl;
      }
      const opened = openGuidedReturn({
        orderId: num(parts[1]),
        customerId: customer.id,
        itemId: num(body.itemId),
        qty: num(body.qty) || 1,
        reason: mapGuidedReason(String(body.reasonCode || body.reason || "")),
        reasonText: String(body.reasonText || ""),
        photoUrl,
      });
      if (!opened.ok) return apiLangError(opened.code, opened.messages, opened.status, lang);
      return apiOk(opened, 201);
    }
    if (method === "POST" && parts[0] === "returns" && parts[2] === "exchange-order") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      const lang = await requestLang(request);
      if (!customer) return apiLangError("LOGIN_REQUIRED", LOGIN_REQUIRED, 401, lang);
      const body = await readJson(request);
      const { createExchangeOrder } = await import("../guided-return");
      const created = createExchangeOrder({
        returnCaseId: num(parts[1]),
        customerId: customer.id,
        replacementVariantId: num(body.replacementVariantId),
        qty: num(body.qty) || 1,
      });
      if (!created.ok) return apiLangError(created.code, created.messages, created.status, lang);
      return apiOk(created, 201);
    }
    if (method === "POST" && parts[0] === "orders" && parts[2] === "support") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      const lang = await requestLang(request);
      const body = await readJson(request);
      const created = createSupportCase({
        orderId: num(parts[1]),
        customerId: customer?.id ?? null,
        token: String(body.token || body.t || url.searchParams.get("token") || url.searchParams.get("t") || ""),
        message: String(body.message || body.note || ""),
        subject: String(body.type || "").trim().toLowerCase() === "return" ? String(body.subject || "return") : String(body.subject || ""),
      });
      if (!created.ok) return apiLangError(created.code, created.messages, created.status, lang);
      return apiOk({ case: created.case }, 201);
    }
    if (key === "GET me/support") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      if (!customer) return apiLangError("LOGIN_REQUIRED", LOGIN_REQUIRED, 401, await requestLang(request));
      return apiOk({ cases: listCustomerSupport(customer.id) });
    }
    if (method === "POST" && parts[0] === "orders" && parts[2] === "purchase-event") {
      const claimed = claimPurchaseEvent(num(parts[1]));
      return apiOk({ fired: claimed, once: true });
    }
    if (method === "POST" && parts[0] === "orders" && parts[2] === "cancel") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      const lang = await requestLang(request);
      const orderId = num(parts[1]);
      const body = await readJson(request);
      const token = String(body.token || body.t || url.searchParams.get("token") || url.searchParams.get("t") || "");
      const order = getSqlite().prepare(`SELECT id, customer_id as customerId, public_token as publicToken FROM orders WHERE id = ?`).get(orderId) as
        | { id: number; customerId: number | null; publicToken: string }
        | undefined;
      if (!order) return apiLangError("not_found", { en: "Order not found.", hi: "ऑर्डर नहीं मिला।", hinglish: "Order nahi mila." }, 404, lang);
      const owns = Boolean(customer && order.customerId === customer.id);
      const tokenOk = Boolean(token && token === order.publicToken);
      if (!owns && !tokenOk) return apiError("unauthorized", "Sign in required.", 401);
      const cancelled = customerCancelOrder(orderId, customer ? `customer:${customer.id}` : "guest-track", {
        reasonCode: String(body.reasonCode || ""),
        reason: String(body.reason || ""),
        reasonText: String(body.reasonText || ""),
        comment: String(body.comment || ""),
        confirmExchange: body.confirmExchange === true,
        confirmAddress: body.confirmAddress === true,
        addressLine: String(body.addressLine || body.address || ""),
        area: String(body.area || ""),
        landmark: String(body.landmark || ""),
        pincode: String(body.pincode || ""),
      });
      if (!cancelled.ok) return apiLangError(cancelled.code, cancelled.messages, cancelled.status, lang);
      return apiOk({
        id: orderId,
        status: cancelled.cancelled === false ? "open" : "cancelled",
        cancelled: cancelled.cancelled !== false,
        replayed: cancelled.replayed,
        outcome: cancelled.outcome || (cancelled.cancelled === false ? "declined" : "cancelled"),
        guidance: cancelled.guidance || null,
        riderFeePaise: cancelled.riderFeePaise || 0,
        walletCreditPaise: cancelled.walletCreditPaise || 0,
        codCollectPaise: cancelled.codCollectPaise || 0,
      });
    }
    if (method === "GET" && parts[0] === "orders" && parts[2] === "cancel-preview") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      const lang = await requestLang(request);
      const orderId = num(parts[1]);
      const token = String(url.searchParams.get("token") || url.searchParams.get("t") || "");
      const order = getSqlite().prepare(`SELECT id, customer_id as customerId, public_token as publicToken FROM orders WHERE id = ?`).get(orderId) as
        | { id: number; customerId: number | null; publicToken: string }
        | undefined;
      if (!order) return apiLangError("not_found", { en: "Order not found.", hi: "ऑर्डर नहीं मिला।", hinglish: "Order nahi mila." }, 404, lang);
      const owns = Boolean(customer && order.customerId === customer.id);
      const tokenOk = Boolean(token && token === order.publicToken);
      if (!owns && !tokenOk) return apiError("unauthorized", "Sign in required.", 401);
      const preview = cancelPreview(orderId, lang === "hi" || lang === "hinglish" || lang === "en" ? lang : "en");
      if (!preview) return apiLangError("not_found", { en: "Order not found.", hi: "ऑर्डर नहीं मिला।", hinglish: "Order nahi mila." }, 404, lang);
      return apiOk(preview);
    }
    if (method === "POST" && parts[0] === "orders" && parts[2] === "late-keep") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      const lang = await requestLang(request);
      const orderId = num(parts[1]);
      const body = await readJson(request);
      const token = String(body.token || body.t || url.searchParams.get("token") || url.searchParams.get("t") || "");
      const order = getSqlite().prepare(`SELECT id, customer_id as customerId, public_token as publicToken FROM orders WHERE id = ?`).get(orderId) as
        | { id: number; customerId: number | null; publicToken: string }
        | undefined;
      if (!order) return apiLangError("not_found", { en: "Order not found.", hi: "ऑर्डर नहीं मिला।", hinglish: "Order nahi mila." }, 404, lang);
      const owns = Boolean(customer && order.customerId === customer.id);
      const tokenOk = Boolean(token && token === order.publicToken);
      if (!owns && !tokenOk) return apiError("unauthorized", "Sign in required.", 401);
      const kept = keepLateOrder(orderId);
      if (!kept.ok) return apiLangError(kept.code, kept.messages, kept.status, lang);
      return apiOk({ id: orderId, waivedPaise: kept.waivedPaise, replayed: kept.replayed, walletCreditedPaise: kept.walletCreditedPaise });
    }
    if (method === "GET" && parts[0] === "orders" && parts[2] === "track") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      const result = trackingPayload(num(parts[1]), { token: url.searchParams.get("token") || url.searchParams.get("t") || "", customerId: customer?.id });
      if (!result.ok) return apiError(result.code, result.error, 404);
      const data = result.data.pod?.photoUrl
        ? { ...result.data, pod: { ...result.data.pod, photoUrl: absoluteImageUrl(result.data.pod.photoUrl) || result.data.pod.photoUrl } }
        : result.data;
      const lang = await requestLang(request);
      const detail = trackDetailForToken(num(parts[1]), url.searchParams.get("token") || url.searchParams.get("t") || "", customer?.id ?? null, lang);
      const riderCall = detail?.rider?.call ? detail.rider : null;
      return apiOk({
        ...data,
        steps: detail?.steps || [],
        step: detail?.step || "",
        statusLabel: detail?.statusLabel || "",
        etaText: detail?.etaText || data.etaText,
        etaState: detail?.etaState || "none",
        isLate: Boolean(detail?.isLate),
        canCancel: Boolean(detail?.canCancel),
        canOpenCancelSheet: Boolean(detail?.canOpenCancelSheet),
        lateForCancel: Boolean(detail?.lateForCancel),
        dispatchedOnTime: Boolean(detail?.dispatchedOnTime),
        lateApology: detail?.lateApology || "",
        duePaise: detail?.duePaise ?? 0,
        riderCall,
        pollSeconds: 25,
      });
    }

    if (key === "POST custom/quote") {
      const body = await readJson(request);
      const quote = quoteCustom({
        slug: String(body.slug || ""),
        rate: String(body.rate || ""),
        width: num(body.width),
        height: num(body.height),
        length: num(body.length),
        sides: String(body.sides || ""),
      });
      if (!quote.ok) return apiError("invalid", quote.error, 400);
      return apiOk(quote);
    }
    if (key === "POST custom/order") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      const body = await readJson(request);
      const placed = placeCustomApiOrder({
        slug: String(body.slug || ""),
        rate: String(body.rate || ""),
        width: num(body.width),
        height: num(body.height),
        length: num(body.length),
        sides: String(body.sides || ""),
        name: String(body.name || customer?.name || ""),
        phone: String(body.phone || customer?.phone || ""),
        address: String(body.address || ""),
        area: String(body.area || ""),
        pincode: String(body.pincode || ""),
        note: String(body.note || ""),
        intent: body.intent === "quote" ? "quote" : "order",
        customerId: customer?.id,
      });
      if (!placed.ok) return apiError(placed.code, placed.error, placed.code === "orders_closed" ? 403 : 400);
      return apiOk(placed, 201);
    }
    if (key === "POST custom/request") {
      const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
      const body = await readJson(request);
      const saved = createCustomRequest({
        citySlug: String(body.city || url.searchParams.get("city") || ""),
        text: String(body.text || body.note || ""),
        name: String(body.name || customer?.name || ""),
        phone: String(body.phone || customer?.phone || ""),
        pincode: String(body.pincode || ""),
        customerId: customer?.id,
      });
      if (!saved.ok) return apiError(saved.code, saved.error, saved.code === "city" ? 404 : 400);
      return apiOk(saved, 201);
    }

    if (key === "POST rider/auth") {
      if (!rateLimit(`rider-auth:${await clientIp()}`, 20, 15 * 60 * 1000)) return apiError("rate", "Too many attempts.", 429);
      const body = await readJson(request);
      if (String(body.intent || "") === "otp") {
        const otp = requestRiderOtp(String(body.phone || ""));
        return otp.ok ? apiOk(otp) : apiError("disabled", otp.error, 403);
      }
      const result = loginRider(String(body.phone || ""), String(body.pin || body.otp || ""));
      if (!result.ok) return apiError("unauthorized", result.error, 401);
      const jar = await cookieJar();
      jar?.set("cm_rider", result.token, cookieBase(60 * 60 * 24 * 14));
      return apiOk({ token: result.token, rider: result.rider });
    }

    if (key === "POST rider/logout") {
      const token = await tokenFrom(request, "cm_rider");
      logoutRider(token);
      const jar = await cookieJar();
      jar?.delete("cm_rider");
      return apiOk({ loggedOut: true });
    }

    if (parts[0] === "rider") {
      const rider = riderFromToken(await tokenFrom(request, "cm_rider"));
      if (!rider) return apiError("unauthorized", "Rider sign-in required.", 401);
      if (key === "GET rider/me" || key === "GET rider/availability") {
        const fresh = loadRider(rider.id);
        return apiOk({ rider: fresh });
      }
      if (key === "POST rider/availability") {
        const body = await readJson(request);
        const saved = setRiderShift({
          riderId: rider.id,
          online: typeof body.online === "boolean" ? body.online : undefined,
          actor: "rider",
        });
        if (!saved.ok) return apiError("invalid", saved.error, 400);
        return apiOk({ rider: loadRider(rider.id) });
      }
      if (key === "GET rider/orders") return apiOk({ orders: listRiderJobs(rider.id) });
      if (key === "GET rider/ledger") return apiOk(riderLedger(rider.id));
      if (key === "GET rider/alerts") {
        sweepExpiredOffers();
        return alertsJson(listRiderAlerts(rider.id, readAlertCursor(url)));
      }
      if (key === "GET rider/sla-alerts") {
        const { listSlaAlerts } = await import("../sla/engine");
        const alerts = listSlaAlerts({ riderId: rider.id, roles: ["rider"] });
        return apiOk({ alerts, openCount: alerts.length });
      }
      if (key === "POST rider/push-tokens" || key === "DELETE rider/push-tokens") {
        return await riderPushTokens(request, rider.id, method === "DELETE");
      }
      if (method === "GET" && parts[1] === "orders" && parts[2] && !parts[3]) {
        const job = riderJob(rider.id, num(parts[2]));
        if (!job) return apiError("not_found", "That job is not assigned to you.", 404);
        return apiOk({ order: job });
      }
      if (method === "POST" && parts[1] === "orders" && parts[3] === "reject") {
        const body = await readJson(request);
        const rejected = rejectRiderOffer(num(parts[2]), rider.id, String(body.reason || ""));
        if (!rejected.ok) return apiError("invalid", rejected.error, 400);
        return apiOk({ rejected: true, orders: listRiderJobs(rider.id) });
      }
      if (key === "POST rider/location") {
        const body = await readJson(request);
        const source = body.source === "simulated" || body.source === "manual" ? body.source : "gps";
        const saved = recordRiderLocation(rider.id, { lat: num(body.lat), lon: num(body.lon), accuracy: body.accuracy == null ? null : num(body.accuracy), source });
        if (!saved.ok) return apiError("invalid", saved.error, 400);
        return apiOk(saved);
      }
      if (method === "POST" && parts[1] === "orders" && (parts[3] === "status" || parts[3] === "failed")) {
        const body = await readJson(request, 8_000_000);
        const eventId = parseEventId(body.eventId);
        if (eventId) {
          const replay = readRiderEvent(eventId);
          if (replay) {
            try {
              return apiOk(JSON.parse(replay.resultJson));
            } catch {
              return apiOk({ status: "replayed" });
            }
          }
        }
        const status = parts[3] === "failed" ? "FAILED" : String(body.status || "").toUpperCase();
        if (!isDeliveryStatus(status)) return apiError("invalid", "Unknown delivery status.", 400);
        let pickupPhotoUrl = "";
        if (status === "PICKED_UP" && body.photoBase64) {
          try {
            const bytes = Buffer.from(String(body.photoBase64), "base64");
            if (bytes.length) pickupPhotoUrl = await storePickupPhoto(bytes, String(body.contentType || "image/jpeg"));
          } catch (error) {
            return apiError("invalid", error instanceof Error ? error.message : "Could not store the photo.", 400);
          }
        }
        const moved = transitionDelivery(num(parts[2]), rider.id, status, {
          reason: String(body.reason || ""),
          actor: `rider:${rider.id}`,
          pickupPhotoUrl,
        });
        if (!moved.ok) {
          if (moved.messages && moved.code) {
            const lang = await requestLang(request);
            return NextResponse.json(
              { ok: false, error: { code: moved.code, message: moved.messages[lang] || moved.messages.en, messages: moved.messages } },
              { status: 409 },
            );
          }
          return apiError("invalid", moved.error, 400);
        }
        const payload = { status, pickupPhotoUrl: absoluteImageUrl(pickupPhotoUrl) };
        if (eventId) writeRiderEvent({ orderId: num(parts[2]), riderId: rider.id, eventId, status, result: payload });
        return apiOk(payload);
      }
      if (method === "POST" && parts[1] === "orders" && parts[3] === "pod") {
        try {
          const pod = await readPod(request);
          const saved = await completePod({ orderId: num(parts[2]), riderId: rider.id, ...pod, actor: `rider:${rider.id}` });
          if (!saved.ok) {
            if (saved.code === "POD_PHOTO_TOO_LARGE" || saved.code === "POD_PHOTO_INVALID") {
              return apiPodPhotoError(request, new PodPhotoError(saved.code));
            }
            if (saved.messages && saved.code) {
              const lang = await requestLang(request);
              const status = saved.code === "POD_OTP_LOCKED" ? 429 : 400;
              return NextResponse.json(
                { ok: false, error: { code: saved.code, message: saved.messages[lang] || saved.messages.en, messages: saved.messages } },
                { status },
              );
            }
            return apiError("invalid", saved.error, 400);
          }
          return apiOk({ status: "DELIVERED", paymentStatus: saved.paymentStatus, collectedPaise: saved.collectedPaise, mismatch: saved.mismatch });
        } catch (error) {
          if (isPodPhotoError(error)) return apiPodPhotoError(request, error);
          if (error instanceof Error && error.message === "too_large") return apiPodPhotoError(request, new PodPhotoError("POD_PHOTO_TOO_LARGE"));
          throw error;
        }
      }
    }

    if (method === "POST" && parts[0] === "partner" && parts[1] === "sync" && parts[2]) {
      const kind = parts[2] as SyncKind;
      if (kind !== "catalog" && kind !== "stock" && kind !== "orders") return apiError("not_found", "Unknown sync.", 404);
      const raw = await request.text();
      const result = acceptPartnerSync(kind, raw, request.headers.get("x-conmart-signature"));
      return NextResponse.json(result.body, { status: result.status });
    }

    return apiError("not_found", "That API path does not exist.", 404);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed";
    if (message === "too_large") return apiError("payload_too_large", "Request is too large.", 413);
    if (message.startsWith("JSON") || message.includes("JSON")) return apiError("invalid_json", "Request body must be JSON.", 400);
    return apiError("error", "Could not complete that request.", 400);
  }
}

function requestIp(request: Request): string {
  return clientIpFromHeaders(request.headers);
}

async function optionalToken(request: Request, cookieName: string): Promise<string> {
  const header = request.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(\S+)/i);
  if (match) return match[1];
  try {
    const jar = await cookieJar();
    return jar?.get(cookieName)?.value || "";
  } catch {
    return "";
  }
}

async function riderPushTokens(request: Request, riderId: number, remove: boolean): Promise<Response> {
  const header = request.headers.get("authorization") || "";
  if (!/^Bearer\s+\S+/i.test(header)) return apiError("unauthorized", "Rider sign-in required.", 401);
  if (!rateLimit(`fcm-rider-token:${requestIp(request)}`, 600, 15 * 60 * 1000)) return apiError("rate", "Too many attempts.", 429);
  if (!rateLimit(`fcm-rider-token:account:${riderId}`, 40, 60 * 60 * 1000)) return apiError("rate", "Too many attempts.", 429);
  let body: Record<string, unknown>;
  try {
    body = await readJson(request);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "too_large") return apiError("payload_too_large", "Request is too large.", 413);
    return apiError("invalid_json", "Request body must be JSON.", 400);
  }
  if (remove) {
    const token = normalizeFcmToken(body.token);
    if (!token) return apiError("invalid", "token must be an FCM registration token.", 400);
    if (body.deviceId != null && body.deviceId !== "" && !parseDeviceId(body.deviceId)) return apiError("invalid", "deviceId must be a UUID.", 400);
    const removed = removeFcmToken({ token, staffId: null, riderId, app: "rider" });
    return apiOk({ removed });
  }
  const parsed = parseRegisterBody(body, "rider");
  if (!parsed.ok) return apiError("invalid", parsed.error, 400);
  const saved = saveFcmToken({
    ...parsed.value,
    staffId: null,
    riderId,
    storeId: 0,
    cityId: 0,
  });
  if (!saved.ok) return apiError(saved.code, saved.error, saved.code === "unauthorized" ? 401 : 400);
  return apiOk({ app: "rider", platform: "android", transport: "fcm", deviceId: parsed.value.deviceId, riderId });
}

async function pushTokenRoute(request: Request, remove: boolean): Promise<Response> {
  if (!rateLimit(`push-token:${requestIp(request)}`, 30, 15 * 60 * 1000)) return apiError("rate", "Too many attempts.", 429);
  const body = await readJson(request);
  const token = normalizePushToken(body.token);
  if (!token) return apiError("invalid", "token must be an ExponentPushToken.", 400);
  if (remove) {
    const customer = customerFromToken(await optionalToken(request, "cm_customer"));
    const rider = riderFromToken(await optionalToken(request, "cm_rider"));
    if (!customer && !rider) return apiError("unauthorized", "Sign in required.", 401);
    const kind = customer ? "customer" : "rider";
    const id = customer?.id ?? rider?.id ?? 0;
    if (!rateLimit(`push-token:${kind}:${id}`, 40, 60 * 60 * 1000)) return apiError("rate", "Too many attempts.", 429);
    const removed = removePushToken(token, { customerId: customer?.id ?? null, riderId: rider?.id ?? null });
    return apiOk({ removed });
  }
  const app = parsePushApp(body.app);
  const platform = parsePushPlatform(body.platform);
  if (!app) return apiError("invalid", "app must be customer or rider.", 400);
  if (!platform) return apiError("invalid", "platform must be ios or android.", 400);
  const citySlug = typeof body.citySlug === "string" ? body.citySlug : "";
  if (app === "customer") {
    return saveDevice(request, "cm_customer", "customer", async (sessionId) => {
      const claimed = claimedAccountId(body.userId);
      if (claimed === "bad") return apiError("invalid", "userId is not valid.", 400);
      if (claimed != null && claimed !== sessionId) return apiError("forbidden", "userId does not match the signed-in customer.", 403);
      return null;
    }, { token, app, platform, citySlug });
  }
  return saveDevice(request, "cm_rider", "rider", async (sessionId) => {
    const claimed = claimedAccountId(body.riderId);
    if (claimed === "bad") return apiError("invalid", "riderId is not valid.", 400);
    if (claimed != null && claimed !== sessionId) return apiError("forbidden", "riderId does not match the signed-in rider.", 403);
    return null;
  }, { token, app, platform, citySlug });
}

async function saveDevice(
  request: Request,
  cookieName: string,
  app: PushApp,
  checkClaim: (sessionId: number) => Promise<Response | null>,
  input: { token: string; app: PushApp; platform: "ios" | "android"; citySlug: string },
): Promise<Response> {
  const session = app === "customer"
    ? customerFromToken(await optionalToken(request, cookieName))
    : riderFromToken(await optionalToken(request, cookieName));
  if (!session) return apiError("unauthorized", app === "customer" ? "Sign in required." : "Rider sign-in required.", 401);
  const claimError = await checkClaim(session.id);
  if (claimError) return claimError;
  if (!rateLimit(`push-token:${app}:${session.id}`, 40, 60 * 60 * 1000)) return apiError("rate", "Too many attempts.", 429);
  const saved = savePushToken({
    token: input.token,
    app,
    platform: input.platform,
    citySlug: input.citySlug,
    customerId: app === "customer" ? session.id : null,
    riderId: app === "rider" ? session.id : null,
  });
  if (!saved.ok) return apiError(saved.code, saved.error, saved.code === "city" ? 404 : saved.code === "unauthorized" ? 401 : 400);
  return apiOk({ app, platform: input.platform, citySlug: saved.citySlug, customerId: saved.customerId, riderId: saved.riderId });
}

async function readPod(request: Request): Promise<{ otp: string; recipient: string; note: string; collectedPaise: number | null; collectedAmount: number | null; photo: { bytes: Buffer; contentType: string; filename: string } }> {
  const declared = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(declared) && declared > 0) assertPodBodySize(declared);
  const type = request.headers.get("content-type") || "";
  if (type.includes("application/json")) {
    let body: Record<string, unknown>;
    try {
      body = await readJson(request, POD_BODY_MAX_BYTES);
    } catch (error) {
      if (error instanceof Error && error.message === "too_large") throw new PodPhotoError("POD_PHOTO_TOO_LARGE");
      throw error;
    }
    const bytes = decodePodBase64(String(body.photoBase64 || ""));
    if (!bytes.length) throw new PodPhotoError("POD_PHOTO_INVALID");
    assertPodImageSize(bytes.length);
    return {
      otp: String(body.otp || ""),
      recipient: String(body.recipient || ""),
      note: String(body.note || ""),
      collectedPaise: body.collectedPaise == null || body.collectedPaise === "" ? null : num(body.collectedPaise),
      collectedAmount: body.collectedAmount == null || body.collectedAmount === "" ? (body.amount == null || body.amount === "" ? null : num(body.amount)) : num(body.collectedAmount),
      photo: { bytes, contentType: String(body.contentType || "image/jpeg"), filename: "pod.jpg" },
    };
  }
  const form = await request.formData();
  const file = form.get("photo");
  if (!(file instanceof File)) throw new PodPhotoError("POD_PHOTO_INVALID");
  if (file.size > POD_BODY_MAX_BYTES) throw new PodPhotoError("POD_PHOTO_TOO_LARGE");
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!bytes.length) throw new PodPhotoError("POD_PHOTO_INVALID");
  assertPodImageSize(bytes.length);
  const collectedPaiseRaw = form.get("collectedPaise");
  const collectedAmountRaw = form.get("collectedAmount") || form.get("amount");
  return {
    otp: String(form.get("otp") || ""),
    recipient: String(form.get("recipient") || ""),
    note: String(form.get("note") || ""),
    collectedPaise: collectedPaiseRaw == null || String(collectedPaiseRaw) === "" ? null : num(collectedPaiseRaw),
    collectedAmount: collectedAmountRaw == null || String(collectedAmountRaw) === "" ? null : num(collectedAmountRaw),
    photo: { bytes, contentType: file.type || "image/jpeg", filename: file.name || "pod.jpg" },
  };
}

async function servePodPhoto(request: Request, orderId: number, url: URL): Promise<Response> {
  if (!orderId) return apiError("not_found", "That photo was not found.", 404);
  const order = getSqlite()
    .prepare("SELECT id, customer_id as customerId, delivery_rider_id as riderId, public_token as publicToken, pod_photo_url as photo, store_id as storeId FROM orders WHERE id = ?")
    .get(orderId) as { id: number; customerId: number | null; riderId: number | null; publicToken: string; photo: string; storeId: number | null } | undefined;
  if (!order?.photo) return apiError("not_found", "That photo was not found.", 404);
  let staff: { id: number; storeId?: number | null } | null = adminFromBearer(request);
  if (!staff) {
    try {
      staff = await currentStaff();
    } catch {
      staff = null;
    }
  }
  const rider = riderFromToken(await tokenFrom(request, "cm_rider"));
  const customer = customerFromToken(await tokenFrom(request, "cm_customer"));
  const token = url.searchParams.get("token") || url.searchParams.get("t") || "";
  const staffOk = Boolean(staff) && assertOrderScope(staff, { id: order.id, storeId: order.storeId }).ok;
  const allowed =
    staffOk ||
    Boolean(rider && order.riderId === rider.id) ||
    Boolean(customer && order.customerId === customer.id) ||
    Boolean(token && token === order.publicToken);
  if (!allowed) return apiError("unauthorized", "Sign in to view this delivery photo.", 401);
  let file = resolvePrivatePod(order.photo);
  if (!file && order.photo.startsWith("/uploads/pod/")) {
    const { migratePublicPodFiles } = await import("../pod-security");
    migratePublicPodFiles();
    const refreshed = getSqlite().prepare("SELECT pod_photo_url as photo FROM orders WHERE id = ?").get(orderId) as { photo: string };
    file = resolvePrivatePod(refreshed.photo);
  }
  if (!file) return apiError("not_found", "That photo was not found.", 404);
  return new NextResponse(fs.readFileSync(file.file), {
    headers: { "content-type": file.contentType, "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
  });
}
