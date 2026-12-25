import { NextResponse } from "next/server";
import { customerFromToken } from "../customer-api";
import { findActivePartnerByPhone, ledgerForPartner, listQuotes, createQuote, updateQuote, publicQuote, addQuoteToCart, applyReferralCode, loadQuoteByToken, quotePayload, findActivePartnerByCode } from "../kaarigar";
import { getSqlite } from "../db";
import { lookupPin, lucknowId } from "../read";
import { ensureApiCart } from "../shop-api";
import { cartLines } from "../read";

function apiOk(data: unknown, status = 200) {
  return NextResponse.json({ ok: true, data }, { status });
}

function apiError(code: string, message: string, status = 400) {
  return NextResponse.json({ ok: false, error: { code, message } }, { status });
}

async function tokenFrom(request: Request): Promise<string> {
  const header = request.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(\S+)/i);
  if (match) return match[1];
  try {
    const { cookies } = await import("next/headers");
    const jar = await cookies();
    return jar.get("cm_customer")?.value || "";
  } catch {
    return "";
  }
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (!text.trim()) return {};
  const value = JSON.parse(text) as unknown;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("JSON body must be an object.");
  return value as Record<string, unknown>;
}

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function cityIdFrom(url: URL, body?: Record<string, unknown>): number {
  const pinRaw = String(body?.pincode || url.searchParams.get("pincode") || "");
  if (pinRaw) {
    const pin = lookupPin(pinRaw);
    if (pin.status === "ok") return pin.cityId;
  }
  const slug = String(body?.city || url.searchParams.get("city") || "").trim().toLowerCase();
  if (slug) {
    const city = getSqlite().prepare("SELECT id FROM cities WHERE slug = ?").get(slug) as { id: number } | undefined;
    if (city) return city.id;
  }
  return lucknowId();
}

async function requirePartner(request: Request): Promise<{ customer: NonNullable<ReturnType<typeof customerFromToken>>; partner: NonNullable<ReturnType<typeof findActivePartnerByPhone>> } | { error: Response }> {
  const customer = customerFromToken(await tokenFrom(request));
  if (!customer) return { error: apiError("unauthorized", "Sign in with the Kaarigar mobile OTP.", 401) };
  const partner = findActivePartnerByPhone(customer.phone);
  if (!partner) return { error: apiError("forbidden", "This mobile is not an active Kaarigar partner.", 403) };
  return { customer, partner };
}

function itemsFrom(body: Record<string, unknown>) {
  const raw = Array.isArray(body.items) ? body.items : [];
  return raw.map((line) => {
    const row = line as Record<string, unknown>;
    return {
      variantId: num(row.variantId),
      qty: num(row.qty) || 1,
      shadeId: num(row.shadeId) || null,
      shadeCode: String(row.shadeCode || ""),
      shadeName: String(row.shadeName || ""),
      shadeHex: String(row.shadeHex || ""),
    };
  });
}

export async function handleKaarigarApi(request: Request, parts: string[]): Promise<Response | null> {
  const method = request.method.toUpperCase();
  const url = new URL(request.url);

  if (parts[0] === "quotes" && parts[1] && method === "GET" && parts.length === 2) {
    const quote = publicQuote(parts[1]);
    if (!quote) return apiError("not_found", "That quote was not found.", 404);
    return apiOk({ quote });
  }

  if (parts[0] === "quotes" && parts[1] && parts[2] === "cart" && method === "POST") {
    const body = await readJson(request);
    const customer = customerFromToken(await tokenFrom(request));
    const cart = ensureApiCart({ cartId: String(body.cartId || ""), customerId: customer?.id ?? null });
    if (!cart.ok) return apiError(cart.code, cart.messages.en, 404);
    const added = addQuoteToCart({ token: parts[1], cartId: cart.cartId, cityId: cityIdFrom(url, body), customerId: customer?.id ?? null });
    if (!added.ok) return apiError(added.status === 404 ? "not_found" : "invalid", added.error, added.status);
    const lines = cartLines(cart.cartId, cityIdFrom(url, body));
    return apiOk({ cartId: cart.cartId, kaarigarCode: added.kaarigarCode, quoteToken: added.quoteToken, skipped: added.skipped, lines });
  }

  if (parts[0] === "k" && parts[1] && (method === "GET" || method === "POST")) {
    const body = method === "POST" ? await readJson(request) : {};
    const customer = customerFromToken(await tokenFrom(request));
    const cart = ensureApiCart({
      cartId: String(body.cartId || url.searchParams.get("cartId") || ""),
      customerId: customer?.id ?? null,
    });
    if (!cart.ok) return apiError(cart.code, cart.messages.en, 404);
    const applied = applyReferralCode({ code: parts[1], cartId: cart.cartId, cityId: cityIdFrom(url, body) });
    if (!applied.ok) return apiError("not_found", applied.error, applied.status);
    return apiOk({ cartId: cart.cartId, ...applied });
  }

  if (parts[0] !== "kaarigar") return null;

  if (parts[1] === "me" && method === "GET") {
    const gate = await requirePartner(request);
    if ("error" in gate) return gate.error;
    return apiOk({
      partner: {
        id: gate.partner.id,
        name: gate.partner.name,
        code: gate.partner.code,
        phone: gate.partner.phone,
        cityId: gate.partner.cityId,
        discountBps: gate.partner.discountBps,
        commissionBps: gate.partner.commissionBps,
      },
      referralPath: `/k/${gate.partner.code}`,
    });
  }

  if (parts[1] === "ledger" && method === "GET") {
    const gate = await requirePartner(request);
    if ("error" in gate) return gate.error;
    return apiOk(ledgerForPartner(gate.partner.id));
  }

  if (parts[1] === "quotes" && parts.length === 2 && method === "GET") {
    const gate = await requirePartner(request);
    if ("error" in gate) return gate.error;
    return apiOk({ quotes: listQuotes(gate.partner.id) });
  }

  if (parts[1] === "quotes" && parts.length === 2 && method === "POST") {
    const gate = await requirePartner(request);
    if ("error" in gate) return gate.error;
    const body = await readJson(request);
    const created = createQuote({
      partner: gate.partner,
      items: itemsFrom(body),
      customerName: String(body.customerName || ""),
      customerPhone: String(body.customerPhone || ""),
      siteNote: String(body.siteNote || ""),
      cityId: cityIdFrom(url, body),
      pincode: String(body.pincode || ""),
    });
    if (!created.ok) return apiError("invalid", created.error, 400);
    return apiOk({ quote: created.quote }, 201);
  }

  if (parts[1] === "quotes" && parts[2] && parts.length === 3 && method === "GET") {
    const gate = await requirePartner(request);
    if ("error" in gate) return gate.error;
    const id = num(parts[2]);
    const row = getSqlite().prepare("SELECT token FROM kaarigar_quotes WHERE id = ? AND partner_id = ?").get(id, gate.partner.id) as { token: string } | undefined;
    if (!row) return apiError("not_found", "Quote not found.", 404);
    const quote = loadQuoteByToken(row.token);
    if (!quote) return apiError("not_found", "Quote not found.", 404);
    return apiOk({ quote: quotePayload(quote, { markOpened: false }) });
  }

  if (parts[1] === "quotes" && parts[2] && parts.length === 3 && method === "PATCH") {
    const gate = await requirePartner(request);
    if ("error" in gate) return gate.error;
    const body = await readJson(request);
    const updated = updateQuote(gate.partner.id, num(parts[2]), {
      items: Array.isArray(body.items) ? itemsFrom(body) : undefined,
      customerName: body.customerName != null ? String(body.customerName) : undefined,
      customerPhone: body.customerPhone != null ? String(body.customerPhone) : undefined,
      siteNote: body.siteNote != null ? String(body.siteNote) : undefined,
    });
    if (!updated.ok) return apiError("invalid", updated.error, 400);
    return apiOk({ quote: updated.quote });
  }

  if (parts[1] === "quotes" && parts[2] && parts[3] === "share" && method === "POST") {
    const gate = await requirePartner(request);
    if ("error" in gate) return gate.error;
    const row = getSqlite().prepare("SELECT token FROM kaarigar_quotes WHERE id = ? AND partner_id = ?").get(num(parts[2]), gate.partner.id) as { token: string } | undefined;
    if (!row) return apiError("not_found", "Quote not found.", 404);
    const quote = loadQuoteByToken(row.token);
    if (!quote) return apiError("not_found", "Quote not found.", 404);
    const payload = quotePayload(quote, { markOpened: false });
    return apiOk({ shareUrl: payload.shareUrl, sharePath: payload.sharePath, whatsappUrl: payload.whatsappUrl, token: payload.token });
  }

  if (parts[1] === "search" && method === "GET") {
    const gate = await requirePartner(request);
    if ("error" in gate) return gate.error;
    const { suggestCatalog } = await import("../search-suggest");
    const citySlug = (url.searchParams.get("city") || "lucknow").replace(/[^a-z0-9-]/gi, "").slice(0, 40) || "lucknow";
    const found = suggestCatalog(url.searchParams.get("q") || "", citySlug, { limit: 12 });
    const sqlite = getSqlite();
    const products = found.products.map((product) => {
      const variant = sqlite.prepare("SELECT id FROM variants WHERE product_id = ? AND enabled = 1 ORDER BY id LIMIT 1").get(product.id) as { id: number } | undefined;
      return { ...product, variantId: variant?.id || 0 };
    });
    return apiOk({ products });
  }

  if (parts[1] === "code" && parts[2] && method === "GET") {
    const partner = findActivePartnerByCode(parts[2], cityIdFrom(url));
    if (!partner) return apiError("not_found", "That Kaarigar code is not active.", 404);
    return apiOk({ kaarigar: { name: partner.name, code: partner.code }, discountBps: partner.discountBps });
  }

  return apiError("not_found", "That API path does not exist.", 404);
}
