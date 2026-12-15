const json = { "application/json": { schema: { type: "object", additionalProperties: true } } };
const bearer = [{ bearerAuth: [] }];

function op(summary: string, extra: Record<string, unknown> = {}) {
  return { summary, responses: { "200": { description: "JSON envelope { ok, data | error }" } }, ...extra };
}

export function openApiDocument() {
  return {
    openapi: "3.1.0",
    info: {
      title: "Conmart Storefront API",
      version: "1.0.0",
      description:
        "Versioned API for the Conmart shop, rider app, and partner sync. Customer and rider calls use Authorization: Bearer tokens. Orders stay closed until accept_orders is turned on.",
    },
    servers: [{ url: "/api/v1" }],
    components: {
      securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } },
      schemas: {
        Envelope: {
          type: "object",
          properties: {
            ok: { type: "boolean" },
            data: {},
            error: { type: "object", properties: { code: { type: "string" }, message: { type: "string" } } },
          },
          required: ["ok"],
        },
      },
    },
    paths: {
      "/openapi.json": { get: op("OpenAPI document") },
      "/config": { get: op("Store config including the public accept_orders flag") },
      "/cities": { get: op("Cities configured for delivery, including ones not open yet") },
      "/pincode/check": { post: op("Check a pincode", { requestBody: { content: json } }) },
      "/catalog": { get: op("Product cards for a city. Query: q, category, brand, sort=price_asc|price_desc|name|newest, limit, offset. data.total is the unpaged count. Product detail includes weightGrams.") },
      "/home": { get: op("Active app banners and home offers for a city. Cache-Control public, max-age=60. Banners: id, title, subtitle, imageUrl (absolute), ctaLabel, ctaLink, startsAt, endsAt. Offers: code, title, description, discountType (percent|flat), value (percent hundredths of a percent, flat paise), minOrder (paise), endsAt.") },
      "/categories": { get: op("Category tree roots") },
      "/categories/{slug}": { get: op("One category and its products", { parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }] }) },
      "/products/{slug}": { get: op("Product detail", { parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }] }) },
      "/search": { get: op("Search suggestions. tmt is a whole word and sariya maps to tmt/rebar.") },
      "/auth/otp": { post: op("Request a customer OTP. No SMS unless CUSTOMER_OTP_DISPATCH=true.", { requestBody: { content: json } }) },
      "/auth/verify": { post: op("Verify OTP and issue a bearer token plus cookie", { requestBody: { content: json } }) },
      "/auth/me": { get: op("Current customer", { security: bearer }) },
      "/auth/logout": { post: op("Revoke the customer session", { security: bearer }) },
      "/devices/push-token": {
        post: op("Upsert an Expo push token for the signed-in customer or rider. userId and riderId must match the session when sent.", { security: bearer, requestBody: { content: json } }),
        delete: op("Remove an Expo push token on logout. Body is { token }.", { security: bearer, requestBody: { content: json } }),
      },
      "/cart": { get: op("Read the cart", { security: bearer }) },
      "/cart/items": {
        post: op("Add a variant to the cart", { security: bearer, requestBody: { content: json } }),
        patch: op("Set a line quantity. 0 removes it.", { security: bearer, requestBody: { content: json } }),
      },
      "/cart/items/{id}": { delete: op("Remove a cart line", { security: bearer, parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }] }) },
      "/checkout/quote": { post: op("Price the cart. Includes acceptOrders.", { requestBody: { content: json } }) },
      "/orders": {
        get: op("Customer orders", { security: bearer }),
        post: op("Place an order. payment is cod, razorpay, upi, or khata. Optional dropLat and dropLon; otherwise the drop is the pincode centre and approximate.", { security: bearer, requestBody: { content: json } }),
      },
      "/orders/{id}/track": { get: op("Live tracking", { parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }, { name: "token", in: "query", schema: { type: "string" } }] }) },
      "/custom/quote": { post: op("Price a made-to-order product without placing it", { requestBody: { content: json } }) },
      "/custom/order": { post: op("Place or quote a made-to-order product. intent=quote is allowed while accept_orders is off. intent=order is blocked.", { security: bearer, requestBody: { content: json } }) },
      "/custom/request": { post: op("Free-text material request for a city. Not an order and not blocked by accept_orders.", { requestBody: { content: json } }) },
      "/rider/auth": { post: op("Rider phone + PIN. Returns a bearer token and sets a cookie. Dev mode can request an OTP with intent=otp.", { requestBody: { content: json } }) },
      "/rider/me": { get: op("Rider profile, including cityName", { security: bearer }) },
      "/rider/logout": { post: op("Revoke the rider session", { security: bearer }) },
      "/rider/orders": { get: op("Assigned jobs with offerExpiresAt, pickup and drop coordinates", { security: bearer }) },
      "/rider/orders/{id}": { get: op("One assigned job", { security: bearer, parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }] }) },
      "/rider/orders/{id}/reject": { post: op("Reject or time out an offer. Body { reason: rejected|timeout }. The next free rider is offered.", { security: bearer, requestBody: { content: json } }) },
      "/rider/orders/{id}/status": { post: op("ASSIGNED, ACCEPTED, AT_WAREHOUSE, PICKED_UP, OUT_FOR_DELIVERY, or FAILED. PICKED_UP accepts optional photoBase64 and contentType.", { security: bearer, requestBody: { content: json } }) },
      "/rider/orders/{id}/pod": { post: op("Proof of delivery photo, OTP, and recipient", { security: bearer }) },
      "/rider/location": { post: op("GPS ping", { security: bearer, requestBody: { content: json } }) },
      "/rider/availability": {
        get: op("Shift, vehicle, city", { security: bearer }),
        post: op("Go online or offline and update vehicle capacity", { security: bearer, requestBody: { content: json } }),
      },
      "/partner/sync/catalog": { post: op("HMAC catalog sync") },
      "/partner/sync/stock": { post: op("HMAC warehouse stock sync") },
      "/partner/sync/orders": { post: op("HMAC order note sync") },
    },
  };
}
