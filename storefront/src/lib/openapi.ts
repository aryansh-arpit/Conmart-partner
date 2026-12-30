import { FEED_CACHE_CONTROL, FEED_IMAGE_RULES } from "./catalog-feeds";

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
        OrderItemCard: {
          type: "object",
          required: ["name", "imageUrl", "qty", "price"],
          description: "Customer order line. price is the unit price in paise, the same value as unitPaise. imageUrl is absolute, or null when the product has no photo. Existing line fields such as variantId, unitPaise, and shade stay on list and place-order responses.",
          properties: {
            name: { type: "string" },
            imageUrl: { type: "string", nullable: true },
            qty: { type: "integer" },
            price: { type: "integer", description: "Unit price in paise" },
          },
        },
        ChatAction: {
          type: "object",
          additionalProperties: false,
          required: ["type", "label"],
          description:
            "Ask Conmart AI quick chip. prompt sends query, or label when query is omitted, as the next chat message. select_order, confirm_cancel, decline_cancel, select_return_item, set_return_qty, select_return_reason, confirm_return, decline_return, select_cancel_reason, keep_late_order, cancel_late_order, and skip_cancel_comment also send query and orderId; the client should POST action { type, orderId, query, itemId?, qty?, reason? } with the next message. need_help opens href (the order page Need help flow). category and view_all open href, or /c/{categorySlug} when href is omitted. view_all keeps the existing shape: label, href, query, categorySlug, and total.",
          properties: {
            type: { type: "string", enum: ["prompt", "category", "view_all", "select_order", "confirm_cancel", "decline_cancel", "need_help", "select_return_item", "set_return_qty", "select_return_reason", "confirm_return", "decline_return", "select_cancel_reason", "keep_late_order", "cancel_late_order", "skip_cancel_comment"] },
            label: { type: "string" },
            query: { type: "string" },
            href: { type: "string" },
            categorySlug: { type: "string", nullable: true },
            total: { type: "integer" },
            orderId: { type: "integer" },
            itemId: { type: "integer" },
            qty: { type: "integer" },
            reason: { type: "string" },
          },
        },
      },
    },
    paths: {
      "/openapi.json": { get: op("OpenAPI document") },
      "/health": { get: op("Liveness. data.status, data.time, data.version, data.buildId, and data.db ('ok'). Same CORS as the other v1 routes. No auth.") },
      "/config": { get: op("Store config including the public accept_orders flag, tagline, deliveryTiming, chatWelcome { en, hi, hinglish }, refundMethod { en, hi, hinglish }, returnDamageWindowHours, returnChangeOfMindWindowHours, and returnWindowCopy { en, hi, hinglish } from live settings. Empty refundMethod values mean the default Conmart Wallet wording.") },
      "/cities": { get: op("Cities configured for delivery, including ones not open yet") },
      "/pincode/check": { post: op("Check a pincode", { requestBody: { content: json } }) },
      "/catalog": { get: op("Product cards for a city. Query: q, category (a parent slug includes products from every descendant subcategory), brand, sort=price_asc|price_desc|name|newest, limit, offset. data.total is the unpaged count. Product image and imageUrl are absolute. Cards add imagePlaceholder (true when the product has no photo) and imageRenditions {160,320,640,960}. Product detail includes weightGrams.") },
      "/home": { get: op("Active app banners and home offers for a city. Cache-Control public, max-age=60. Banners: id, title, subtitle, imageUrl (absolute), ctaLabel, ctaLink, startsAt, endsAt. Offers: code, title, description, discountType (percent|flat), value (percent hundredths of a percent, flat paise), minOrder (paise), endsAt.") },
      "/feeds/google.xml": {
        get: {
          summary: `Google Merchant Center RSS 2.0 product feed. xmlns:g is http://base.google.com/ns/1.0. Items use g:id, g:title, g:description, g:link, g:image_link, g:availability (in_stock or out_of_stock), g:price (for example 450.00 INR), g:brand, g:product_type, and g:condition (new). ${FEED_IMAGE_RULES} Active products only (enabled, not deleted). Stock and price are the live Lucknow catalog. Cache-Control: ${FEED_CACHE_CONTROL}. No auth.`,
          responses: {
            "200": {
              description: `application/xml; charset=utf-8. Cache-Control: ${FEED_CACHE_CONTROL}.`,
              headers: { "Cache-Control": { schema: { type: "string", example: FEED_CACHE_CONTROL } } },
              content: { "application/xml": { schema: { type: "string" } } },
            },
          },
        },
      },
      "/feeds/meta.csv": {
        get: {
          summary: `Meta Commerce Manager CSV product feed. Header is id,title,description,availability,condition,price,link,image_link,brand,product_type. Availability is "in stock" or "out of stock". Fields that contain commas, quotes, or line breaks are quoted per RFC 4180 and embedded quotes are doubled. ${FEED_IMAGE_RULES} Active products only. Cache-Control: ${FEED_CACHE_CONTROL}. No auth.`,
          responses: {
            "200": {
              description: `text/csv; charset=utf-8. Cache-Control: ${FEED_CACHE_CONTROL}.`,
              headers: { "Cache-Control": { schema: { type: "string", example: FEED_CACHE_CONTROL } } },
              content: { "text/csv": { schema: { type: "string" } } },
            },
          },
        },
      },
      "/categories": { get: op("Category tree roots") },
      "/categories/{slug}": { get: op("One category, its children, and products from that category plus every descendant subcategory. Query limit (default 48, max 100) and offset. data.total is the unpaged count. imageUrl is absolute or null.", { parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }] }) },
      "/products/{slug}": { get: op("Product detail. Includes shadePicker, shadeRequired, and shades ({ id, shadeCode, shadeName, hex, family, popular, pricePaise, comparePaise, available }). qty and sellable are sellable stock (on-hand minus active reservations). reserved is the held qty. Out-of-stock variants stay listed with qty 0. When shadePicker is set, shades are returned even if shadeRequired is false. variants[].comparePaise is null when MRP is a pack/unit mismatch (MRP at least 8x that variant price).", { parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }] }) },
      "/search": { get: op("Catalog search. Query q, page (default 1) and limit (default 20, max 50). data.total is the unpaged product count. Hindi, Hinglish, and Lucknow trade synonyms expand the query (commode/kamod -> WC/EWC/water closet, toti/nal -> bib cock/faucet, kabja -> hinge, sariya -> TMT, desi seat -> Orissa pan, and the rest of the search synonym list). Question filler such as hai/kya is stripped. data.cleanedQuery and data.expandedTerms describe that expansion. Short tokens such as wc, tmt, tap, int, ply, fan and sand match as whole words. Exact catalog matches rank above synonym matches. Typeahead is GET /search/suggest. Instant client search uses GET /search/index. Product imageUrl is absolute or null.") },
      "/chat": {
        get: op("Ask Conmart AI. Query q and optional city. Colour and shade questions match paint_shades and return tintable finish paints. Project questions in English, Hindi, or Hinglish (modular kitchen, wardrobe/almirah, bathroom, room painting without a shade, tiling, waterproofing, electrical wiring) return a numbered stage checklist from the live catalog, up to 10 product cards spread across those stages, and stage quick-chips. data.reply, data.products (up to 10), data.shades, data.actions. Each product has id, slug, title, brand, pricePaise, comparePaise, image, imageUrl, inStock, qty. comparePaise is null when MRP is a pack/unit mismatch (MRP at least 8x pricePaise). image and imageUrl are the same absolute HTTPS URL, or null when the product has no photo. Out-of-stock products (qty 0, inStock false) are included and ranked after in-stock matches. data.actions items use schema ChatAction: { type: prompt | category | view_all, label, query?, href?, categorySlug?, total? }. prompt sends query or label as the next message. category and view_all open href, or /c/{categorySlug}. view_all is { type: view_all, label: View all, href, query, categorySlug, total } when more matches exist."),
        post: op("Ask Conmart AI. Body { q } or { messages: [{ role, text }] }, optional city/citySlug, cityName, rain, history, lang, state, action. Reply language is detected from the current message (English, Hindi Devanagari, or Hinglish) and falls back to lang / site language. Order cancel, track, and return turns are deterministic. Mobile and other API clients must render data.blocks when that array is present and non-empty; otherwise render data.reply. data.reply is the plain-text fallback and may include order details. data.displayText is the short website sentence and does not repeat order_card details. data.blocks may include text, order_choices, order_card, confirm_cancel, need_help, return_items, return_reason, confirm_return, return_status, cancel_reason, late_options, and cancel_comment. Refund questions are a deterministic intent: the assistant asks which order with order_choices, then explains the live order state. data.welcome is { en, hi, hinglish }. data.state.intent may be refund. return_items lists order lines with id, name, qty, imageUrl (160) and imageUrl320. return_reason chips are Damaged/toota-phoota, Defective/kaam nahi kar raha, Pasand nahi aaya / kuch aur chahiye, and Other (likho). confirm_return requires an explicit yes/haan before a return or exchange case is opened. return_status shows the existing support case status for that order. order_card.imageUrl is the 160 rendition and imageUrl320 is the 320 rendition, or null when the product has no photo. data.state { intent, selectedOrderId, pendingCancelOrderId, lang, apologizedOrderIds, returnStep, returnItems, returnReason, pendingReturnItemId, pendingReturnOrderId, cancelStep, cancelReasonCode, cancelReasonText, cancelComment } should be sent back on the next turn. cancelStep may be reason, late_choice, comment, confirm, or address. On a late order, tapping It got late returns late_options with Keep order — waive delivery charge and Cancel — full refund before the comment step. The comment step includes a cancel_comment block with a Skip chip. Cancel never runs until confirm_cancel or yes/haan. A return request is created only after confirm_return. Damage or defect uses return_damage_window_hours (default 12) and is strict: a complaint after that window gets no return or refund and is logged. Change of mind uses return_change_of_mind_window_hours (default 72) and needs original packing intact. Customer copy: 3 din ke andar exchange; damage 12 ghante ke andar report karein. Change-of-mind limits still apply for cement, paint, adhesives, cut-to-size, and custom-made items. Refund copy says Conmart Wallet only when the wallet_enabled setting exists and is true; otherwise it uses the existing refund policy wording. The assistant never shares a support phone number. Colour queries such as yellow paint / peela paint / blue wall paint match Shade Card families and tintable finish paints (shade_picker). Primers are returned only when the customer asks for primer. yellow paint, yellow metal primer, and finish-paint follow-ups such as 'I dont need primer i need paint' stay Shade Card searches. modular kitchen / kitchen hardware / kitchen accessories, including kitchen banana hai, kitchen me kya lagta hai, and किचन, return a 6-stage modular kitchen checklist and diverse cards (plywood/HDHMR, hinges/channels, baskets/pullouts, sink/faucet, chimney) with prompt chips Plywood & HDHMR, Hinges & Channels, Kitchen Baskets & Pullouts, Sinks & Faucets, Kitchen Chimneys, plus view_all. The same stage checklist is used for wardrobe, bathroom, room painting, tiling, waterproofing, and electrical wiring in English, Hinglish, and Hindi. Replies follow the customer language. Cards are real live-catalog products, in-stock first, out-of-stock kept with inStock false and qty. modular kitchen does not expand to electrical switches, sockets, or MCBs. Bare modular / modular switch still match switches. Product image and imageUrl are absolute HTTPS URLs. Up to 10 product cards. comparePaise is null when MRP is a pack/unit mismatch (MRP at least 8x pricePaise). actions[] schema is components.schemas.ChatAction. When GEMINI_API_KEY is set, Gemini may rewrite the reply but must keep the numbered stages; otherwise the deterministic checklist is used. Same { ok, data } envelope. No auth.", { requestBody: { content: json } }),
      },
      "/search/index": {
        get: op(
          "Compact per-city search index for instant client-side catalog search. Query city (optional city slug, default first open city). data.products[]: id, slug, name, brand, sku, categorySlugs, categoryName, pricePaise, mrpPaise, imageUrl, inStock, groupId, haystack, plus storefront fields image, variantId, listing, qty, shadeRequired, optionCount. mrpPaise is null when MRP is a pack/unit mismatch (MRP at least 8x pricePaise). data.categories[]: id, slug, name, parentId, descendantSlugs so clients can filter a parent category and every subcategory locally. data.synonyms[]: id, terms for Hinglish expansion (toti, commode, kabja, and the rest of the dictionary, including custom admin groups). Unknown city returns 404. Responses include ETag and Cache-Control: public, max-age=60, stale-while-revalidate=300. Send If-None-Match to receive 304 Not Modified. Same { ok, data } envelope and CORS as the other v1 routes. No auth.",
          {
            parameters: [
              { name: "city", in: "query", required: false, schema: { type: "string", example: "lucknow" }, description: "City slug. Defaults to the first open city." },
            ],
            responses: {
              "200": {
                description: "JSON envelope { ok, data }",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      required: ["ok", "data"],
                      properties: {
                        ok: { type: "boolean", example: true },
                        data: {
                          type: "object",
                          required: ["city", "generatedAt", "products", "categories", "synonyms"],
                          properties: {
                            city: {
                              type: "object",
                              properties: { id: { type: "integer" }, slug: { type: "string" }, name: { type: "string" } },
                            },
                            generatedAt: { type: "string" },
                            products: {
                              type: "array",
                              items: {
                                type: "object",
                                properties: {
                                  id: { type: "integer" },
                                  slug: { type: "string" },
                                  name: { type: "string" },
                                  brand: { type: "string" },
                                  sku: { type: "string" },
                                  categorySlugs: { type: "array", items: { type: "string" } },
                                  categoryName: { type: "string" },
                                  pricePaise: { type: "integer" },
                                  mrpPaise: { type: "integer", nullable: true },
                                  imageUrl: { type: "string", nullable: true },
                                  inStock: { type: "boolean" },
                                  groupId: { type: "integer", nullable: true },
                                  haystack: { type: "string" },
                                },
                              },
                            },
                            categories: {
                              type: "array",
                              items: {
                                type: "object",
                                properties: {
                                  id: { type: "integer" },
                                  slug: { type: "string" },
                                  name: { type: "string" },
                                  parentId: { type: "integer", nullable: true },
                                  descendantSlugs: { type: "array", items: { type: "string" } },
                                },
                              },
                            },
                            synonyms: {
                              type: "array",
                              items: {
                                type: "object",
                                properties: {
                                  id: { type: "string" },
                                  terms: { type: "array", items: { type: "string" } },
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
              "304": { description: "Not Modified. If-None-Match matched the current ETag." },
              "404": { description: "Unknown city." },
            },
          },
        ),
      },
      "/search/suggest": {
        get: op(
          "Realtime typeahead suggestions. Query q (partial prefixes such as \"Action te\" match \"Action Tesa\"; Hinglish synonyms such as comm/toti expand), city (optional city slug, default first open city), category (optional category slug; a parent slug includes every descendant subcategory), and limit (default 8, max 20). Empty or whitespace q returns empty categories/products with total 0. data.products[]: id, slug, title, brand, image, imageUrl, pricePaise, comparePaise, categoryName, variantId, shadeRequired, optionCount, listing. comparePaise is null when MRP is a pack/unit mismatch (MRP at least 8x the selling price). data.categories[]: id, slug, name. Also returns city, query, category, total, limit, cleanedQuery, expandedTerms. Same { ok, data } envelope and CORS as the other v1 routes. No auth.",
          {
            parameters: [
              { name: "q", in: "query", required: false, schema: { type: "string" }, description: "Search text. Partial prefixes and Hinglish synonyms are expanded." },
              { name: "city", in: "query", required: false, schema: { type: "string", example: "lucknow" }, description: "City slug. Defaults to the first open city." },
              { name: "category", in: "query", required: false, schema: { type: "string", example: "plywood-and-boards" }, description: "Category slug. Parent categories include descendant subcategories." },
              { name: "limit", in: "query", required: false, schema: { type: "integer", default: 8, minimum: 1, maximum: 20 } },
            ],
            responses: {
              "200": {
                description: "JSON envelope { ok, data }",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      required: ["ok", "data"],
                      properties: {
                        ok: { type: "boolean", example: true },
                        data: {
                          type: "object",
                          required: ["city", "query", "category", "categories", "products", "total", "limit", "cleanedQuery", "expandedTerms"],
                          properties: {
                            city: {
                              type: "object",
                              properties: {
                                id: { type: "integer" },
                                slug: { type: "string" },
                                name: { type: "string" },
                                enabled: { type: "integer" },
                              },
                            },
                            query: { type: "string" },
                            category: { type: "string", nullable: true },
                            categories: {
                              type: "array",
                              items: {
                                type: "object",
                                properties: { id: { type: "integer" }, slug: { type: "string" }, name: { type: "string" } },
                              },
                            },
                            products: {
                              type: "array",
                              items: {
                                type: "object",
                                properties: {
                                  id: { type: "integer" },
                                  slug: { type: "string" },
                                  title: { type: "string" },
                                  brand: { type: "string" },
                                  image: { type: "string", nullable: true },
                                  imageUrl: { type: "string", nullable: true },
                                  pricePaise: { type: "integer" },
                                  comparePaise: { type: "integer", nullable: true },
                                  categoryName: { type: "string" },
                                },
                              },
                            },
                            total: { type: "integer" },
                            limit: { type: "integer" },
                            cleanedQuery: { type: "string" },
                            expandedTerms: { type: "array", items: { type: "string" } },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        ),
      },
      "/list-order/scan": {
        post: op(
          "Scan a handwritten Parcha / paper material list into catalog matches. Accepts multipart/form-data with image (or file) plus optional city, or JSON { imageBase64, mimeType?, city? }. imageBase64 may be raw base64 or a data:image/...;base64,... URL. Allowed MIME types: image/jpeg, image/png, image/webp, image/heic, image/heif. Max image size 8 MB. Invalid MIME, missing image, or oversized image returns 400. city is a city slug and defaults to the first open city. Gemini Vision transcribes Hindi (Devanagari), Hinglish, and English lists with GEMINI_API_KEY. Primary model GEMINI_VISION_MODEL or gemini-flash-latest; falls back to gemini-3.5-flash-lite on 404/429/5xx. If the key is missing or Gemini fails, the route still returns 200 with ocrStatus missing_key|quota_exceeded|error, ocrModel null, a user-facing ocrError, extractedText \"\", items [], and zero summary counts — OCR text is never fabricated. On success, extractedText is the line-by-line transcription and items/summary match POST /voice-order/parse. Edit extractedText and re-match with POST /voice-order/parse. Per-IP rate limit: 10 requests / 10 minutes; over the limit returns 429 with Retry-After. Same { ok, data } envelope. No auth.",
          {
            requestBody: {
              required: true,
              content: {
                "multipart/form-data": {
                  schema: {
                    type: "object",
                    properties: {
                      image: { type: "string", format: "binary", description: "Paper-list photo. Field name file is also accepted." },
                      file: { type: "string", format: "binary" },
                      city: { type: "string", example: "lucknow" },
                    },
                  },
                },
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["imageBase64"],
                    properties: {
                      imageBase64: { type: "string", description: "Raw base64 or a data:image/jpeg;base64,... data URL." },
                      mimeType: { type: "string", example: "image/jpeg" },
                      city: { type: "string", example: "lucknow" },
                    },
                  },
                },
              },
            },
          },
        ),
      },
      "/voice-order/parse": {
        post: op(
          "Parse a spoken or typed Tap-to-Order note into catalog matches. Deterministic: no paid speech or LLM API. Body { text, city? }. text is required, trimmed, max 2000 characters. city is a city slug and defaults to the first open city. Devanagari and Hinglish construction terms, brands, units, and number words are normalized before matching. Items split on commas, aur/and/plus/phir. Quantity clamps to 1..999. data.items[]: rawPhrase, cleanedQuery, quantity, unitHint, status (matched|needs_shade|out_of_stock|not_found), bestMatch, alternatives (up to 3). bestMatch: productId, variantId, slug, name, sku, pricePaise, mrpPaise, imageUrl, stock, shadePicker, shadeRequired. In-stock products rank first. shadeRequired paints return needs_shade; optional Base White (shadePicker true, shadeRequired false) stays matched. data.summary: totalItems, matchedCount, needsShadeCount, outOfStockCount, notFoundCount. Per-IP rate limit: 30 requests / 10 minutes; over the limit returns 429 with Retry-After. Same { ok, data } envelope as the other v1 routes. No auth.",
          {
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["text"],
                    properties: {
                      text: { type: "string", minLength: 1, maxLength: 2000, example: "50 bori UltraTech PPC cement, 2 bucket Asian Paints Tractor Emulsion white, aur 2 commode" },
                      city: { type: "string", example: "lucknow" },
                    },
                  },
                },
              },
            },
          },
        ),
      },
      "/auth/otp": { post: op("Request a customer OTP. No SMS unless CUSTOMER_OTP_DISPATCH=true. Phones in TEST_PHONE_NUMBERS use TEST_OTP_CODE, never send SMS, and work while dispatch is on. Off unless those env vars are set.", { requestBody: { content: json } }) },
      "/auth/verify": { post: op("Verify OTP and issue a bearer token plus cookie", { requestBody: { content: json } }) },
      "/auth/me": { get: op("Current customer. data.customer is unchanged. Also returns data.profile { name, email, gstin } and data.addresses (default first, then lastUsedAt desc). Auth required.", { security: bearer }) },
      "/me/profile": { patch: op("Update signed-in profile. Body { name?, email?, gstin? }. Returns { profile }. Auth required. Validation errors: HTTP 400 { error, code: VALIDATION, fieldErrors }.", { security: bearer, requestBody: { content: json } }) },
      "/me/addresses": {
        get: op("List saved addresses. Returns { addresses, max: 10 }. Auth required.", { security: bearer }),
        post: op("Create a saved address. Body { label?, name, phone, address, area?, landmark?, pincode, lat?, lon?, isDefault? }. label is stored in English: Home, Work, Site, or Other. 201 { address }. First address becomes default. 11th returns 409 { error, code: ADDRESS_LIMIT }. Non-serviceable pincode may be saved with serviceable false. Saving it does not make it the default, and checkout keeps the current serviceable address selected. Auth required.", { security: bearer, requestBody: { content: json } }),
      },
      "/me/addresses/{id}": {
        patch: op("Partial update of one saved address. Returns { address }. Another customer's id returns 404. Auth required.", { security: bearer, requestBody: { content: json } }),
        delete: op("Delete a saved address. Returns { ok: true }. Deleting the default promotes the most recently used remaining address. Another customer's id returns 404. Auth required.", { security: bearer }),
      },
      "/me/addresses/{id}/default": { post: op("Make this saved address the default. Returns { address }. Another customer's id returns 404. Auth required.", { security: bearer }) },
      "/auth/logout": { post: op("Revoke the customer session", { security: bearer }) },
      "/devices/push-token": {
        post: op("Upsert an Expo push token for the signed-in customer or rider. userId and riderId must match the session when sent.", { security: bearer, requestBody: { content: json } }),
        delete: op("Remove an Expo push token on logout. Body is { token }.", { security: bearer, requestBody: { content: json } }),
      },
      "/cart": { get: op("Read the cart", { security: bearer }) },
      "/cart/items": {
        post: op("Add a variant to the cart. Optional shadeId, shadeCode, shadeName, shadeHex. shadeRequired=0 paints can be added with or without a shade. shadeRequired=1 paints without a shade return HTTP 400 Select a shade first. Same paint in two shades, or White plus a tint, is stored as two lines.", { security: bearer, requestBody: { content: json } }),
        patch: op("Set a line quantity. 0 removes it.", { security: bearer, requestBody: { content: json } }),
      },
      "/cart/items/{id}": { delete: op("Remove a cart line", { security: bearer, parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }] }) },
      "/checkout/quote": { post: op("Price the cart. Includes acceptOrders. Optional kaarigarCode and quoteToken attach Kaarigar attribution. Discount is the partner percent on item subtotal, not delivery. Does not stack with another coupon; the better discount wins. Wallet is applied after that discounted total. Response adds kaarigarDiscountPaise, kaarigar {name, code}, discountApplied, and wallet { enabled, balancePaise }. Invalid pincode: HTTP 400 { error, code: VALIDATION, fieldErrors: { pincode } }. Non-serviceable pincode: HTTP 422 { error, code: PIN_NOT_SERVICEABLE, fieldErrors: { pincode } }. Signed-in customers also receive profile and saved addresses. A guest phone never returns another customer's details. Message language: X-Conmart-Lang en|hi|hinglish, else cm_lang cookie, else English.", { requestBody: { content: json } }) },
      "/orders": {
        get: op("Customer orders. Each order keeps the existing fields and adds itemsSummary (first product name, then + N more), statusLabel, etaText, etaState, isLate, firstItemName, firstItemImage (absolute URL or null), moreCount (extra line items after the first), walletPaidPaise, deliveryFeeWaivedPaise, deliveryFeeWaiverReason, deliveryFeeWaivedAt, and items[] with name, imageUrl, qty, and price. price is the unit price in paise, the same value as unitPaise. imageUrl is null when the product has no photo. statusLabel is the localized step label (Placed, Confirmed, Packed, Out for delivery, Delivered, Cancelled). etaText is Arriving in N min while on time. Late copy appears only when status is out_for_delivery and now is past ETA; isLate is true only in that case. Placed/confirmed/packed orders past ETA keep statusLabel and use empty etaText. Totals are recomputed after a waiver.", { security: bearer }),
        post: op("Place an order. Guest checkout is on by default (api_guest_checkout=true). Set api_guest_checkout=false to require customer login; without login that returns HTTP 401 LOGIN_REQUIRED. A cart owned by another customer returns 404 CART_NOT_FOUND. razorpay and upi return PAYMENT_METHOD_UNAVAILABLE while online payment is off. An invalid slot returns SLOT_INVALID. Coupons apply the same way as web checkout. Reserves sellable stock in the same transaction as order creation. The same idempotencyKey does not reserve twice. Unpaid Razorpay orders expire after 30 minutes and release the reservation. Optional idempotencyKey or Idempotency-Key header. The same key returns the original order. The same phone, cart fingerprint, and payment within 90 seconds also returns the original order, for COD and Razorpay. payment is cod, razorpay, upi, or khata. Optional useWallet true applies the signed-in customer's wallet balance up to the order total; optional walletAmountPaise applies a partial amount. Wallet debit is atomic with order creation. Remaining amount stays payable by the chosen method (COD while Razorpay is off). Delivery fee is still charged. Success includes walletPaidPaise and duePaise. Optional kaarigarCode and quoteToken attach Kaarigar attribution; Kaarigar discount applies to the item subtotal first, then wallet can pay the remaining due. Success also includes kaarigarDiscountPaise and kaarigar { name, code }. Optional dropLat and dropLon; otherwise the drop is the pincode centre and approximate. Optional addressId uses that saved address; body address fields override it for this order. saveAddress defaults true for a signed-in customer and saves or updates the address, deduped on normalised address + pincode, sets lastUsedAt, and adds savedAddressId to the response. Empty profile name/email/gstin are filled. The success body keeps existing fields and adds itemsSummary, etaText, and items[] with name, imageUrl, qty, and price (unit paise, same as unitPaise). Validation errors: HTTP 400 { error, code: VALIDATION, fieldErrors }. Non-serviceable pincode: HTTP 422 { error, code: PIN_NOT_SERVICEABLE, fieldErrors: { pincode } }. Blocked while accept_orders is off, except a TEST_PHONE_NUMBERS customer when SANDBOX_ORDERS=true. Those orders are stored as is_test.", { security: bearer, requestBody: { content: json } }),
      },
      "/orders/{id}/track": { get: op("Live tracking. Keeps existing fields and adds itemsSummary, statusLabel, etaText, etaState, isLate, items[] with name, imageUrl, qty, and price (unit paise), locationVisible, pollSeconds, walletPaidPaise, deliveryFeeWaivedPaise, deliveryFeeWaiverReason, and deliveryFeeWaivedAt. statusLabel is the localized step label. etaState is on_time, overdue, or none. isLate and late etaText appear only when the order is out_for_delivery and now is past ETA; placed, confirmed, and packed orders past ETA keep their normal statusLabel with etaState none, empty etaText, and isLate false. After delivered, cancelled, or failed, location and riderLocation are null, rider.phone is null, and locationVisible is false. A guest public token expires tracking_token_days_after_close days after close (default 7). Also adds steps[] (placed, confirmed, packed, out_for_delivery, delivered, or cancelled) and riderCall { name, phone, call } only when a rider is assigned and the order is out for delivery.", { parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }, { name: "token", in: "query", schema: { type: "string" } }] }) },
      "/me/orders": { get: op("Signed-in customer orders. Same list as GET /orders, including firstItemName, firstItemImage, moreCount, statusLabel, etaText, etaState, isLate, walletPaidPaise, deliveryFeeWaivedPaise, deliveryFeeWaiverReason, and deliveryFeeWaivedAt. Totals are recomputed after a waiver. Auth required.", { security: bearer }) },
      "/me/wallet": { get: op("Conmart Wallet for the signed-in customer. Auth required. Query page (default 1) and pageSize (default 20, max 100). Returns balancePaise, enabled, page, pageSize, total, and ledger[] with id, type (credit|debit), amountPaise, reason (refund|order_payment|admin_adjust|reversal|late_delivery_fee_refund), orderId, refundId, returnId, note, createdAt, balanceAfter. Newest first. Cache-Control no-store. There is no customer withdrawal endpoint.", { security: bearer }) },
      "/orders/{id}/support": { post: op("Open a support case for this order. Body { message, token?, subject?, type? }. type=return stores subject return so Ask Conmart AI and GET /me/support can show the return request. Channel is email. No phone number is stored on the case. The Need help form is text-only; photos are not uploaded on this path. Errors include messages {en,hi,hinglish}.", { requestBody: { content: json } }) },
      "/me/support": { get: op("Support cases for the signed-in customer.", { security: bearer }) },
      "/me/orders/active": { get: op("Live orders for the signed-in customer. Excludes delivered and cancelled even if delivery_status is stale. Each order: id, number, status, deliveryStatus, step, statusLabel, etaMinutes, etaState, etaText, isLate, itemCount, totalPaise, itemsSummary, firstItemName, firstItemImage, moreCount, rider, placedAt, trackPath. firstItemImage is an absolute URL or null. moreCount is the number of extra line items after the first. rider is { name, phone, call } only when a rider is assigned and the order is out for delivery; otherwise null. etaState is on_time, overdue, or none. Remaining minutes are counted from confirmed_at (else placed_at) plus the pincode ETA. isLate and the late etaText (Running late — arriving soon / localized) are set only when the order is out_for_delivery and now is past that ETA. Placed, confirmed, packed, and other pre-handover statuses keep their normal statusLabel and do not use late copy; if they are past the aim, etaState is none and etaText is empty. Delivered and cancelled orders use etaState none and isLate false. recentDelivered is the last 3 delivered orders in the same card shape. liveCount is orders.length. mostUrgent is { id, number, step, statusLabel, etaState, trackPath } for the bar and pill: out_for_delivery first, then overdue, then the furthest step, then the newest placedAt. pollSeconds is 25. Auth required. Cache-Control no-store.", { security: bearer }) },
      "/me/orders/{id}": { get: op("Customer tracking detail for one owned order. Includes steps[] with key, label, at, done, current. Step times follow the timeline clock rule: each step shows the earliest matching event at or after the previous step; if every matching event is earlier, the time clamps to the previous step, so a later step never shows an earlier time. rider { name, phone, call } only when a rider is assigned and the order is out for delivery; address, items, paymentMethod, paymentLabel, statusLabel, etaMinutes, etaState (on_time|overdue|none), etaText, isLate. isLate and late etaText appear only when the order is out_for_delivery and now is past ETA. Another customer's id returns 404. Auth required. Cache-Control no-store.", { security: bearer, parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }] }) },
      "/orders/{id}/status": { get: op("Customer-facing tracking detail. Auth: Bearer, customer cookie, or token/t query matching the order public token. Same shape as GET /me/orders/{id}, including statusLabel, etaState, etaText, and isLate. Token-only callers get a masked address. Cache-Control no-store.", { parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }, { name: "token", in: "query", schema: { type: "string" } }] }) },
      "/track": { post: op("Guest track lookup. Body { number, phone }. Phone is the 10-digit mobile used on the order. Returns the same tracking detail as GET /me/orders/{id} with a masked address (area, city, pincode), including statusLabel, etaState, etaText, and isLate. Wrong number or phone returns 404 with the same message. Rate limited per IP. No OTP and no SMS. Cache-Control no-store.", { requestBody: { content: json } }) },
      "/custom/quote": { post: op("Price a made-to-order product without placing it", { requestBody: { content: json } }) },
      "/custom/order": { post: op("Place or quote a made-to-order product. intent=quote is allowed while accept_orders is off. intent=order is blocked.", { security: bearer, requestBody: { content: json } }) },
      "/custom/request": { post: op("Free-text material request for a city. Not an order and not blocked by accept_orders.", { requestBody: { content: json } }) },
      "/rider/auth": { post: op("Rider phone + PIN. Returns a bearer token and sets a cookie. Dev mode can request an OTP with intent=otp.", { requestBody: { content: json } }) },
      "/rider/me": { get: op("Rider profile, including cityName and test (true when the rider is flagged for sandbox orders).", { security: bearer }) },
      "/rider/logout": { post: op("Revoke the rider session", { security: bearer }) },
      "/admin/orders/{id}/status": {
        patch: op("Change order status. Auth: admin Bearer. Moving to out_for_delivery, dispatched, picked_up, or delivered requires an assigned rider and otherwise returns HTTP 409 { ok:false, error:{ code: RIDER_REQUIRED, message, messages:{en,hi,hinglish}, details:{} } }. message follows X-Conmart-Lang. Warehouse ops dispatch with a named driver is own-vehicle fulfilment and is not this endpoint.", { security: bearer, requestBody: { content: json } }),
      },
      "/admin/push-tokens": {
        post: op(
          "Register an Admin Android FCM hooter device. Auth: admin Bearer. Body: token, optional previousToken, transport=fcm, platform=android, app=admin, deviceId (UUID), hooterCapable=true, channels including staff_hooter, appVersion. The FCM token is the proof of the phone; deviceId is not secret. Token is unique. Unique key is (app, account, deviceId). POST of an existing token moves that one row to the caller. A deviceId already used by another account with a different token is left untouched. Same account and deviceId with a new token replaces the token. previousToken is removed only when it belongs to the same account and app. Each account and app keeps the 10 most recently seen rows. Tokens are never returned or logged. Store and city scope are taken from the staff login, the same scope as GET /admin/alerts, never from the phone. Rate limits are per admin IP and per staff account, separate from the rider endpoints. Malformed JSON returns 400. Logout, session expiry, and deactivation keep the row; sending skips inactive staff and accounts with no unexpired staff session. Hooter sending uses HOOTER_PUSH_ENABLED and FIREBASE_SERVICE_ACCOUNT_FILE, not PUSH_ENABLED. PUSH_ALLOWLIST does not limit hooters. Apps should DELETE on logout.",
          { security: bearer, requestBody: { content: json } },
        ),
        delete: op("Remove an Admin FCM token. Body is { token, deviceId }. Matches token plus the signed-in staff account and app, even if deviceId differs. No effect on another account's row. Tokens are never returned.", { security: bearer, requestBody: { content: json } }),
      },
      "/rider/push-tokens": {
        post: op(
          "Register a Rider Android FCM hooter device. Auth: rider Bearer. Body: token, optional previousToken, transport=fcm, platform=android, app=rider, deviceId (UUID), hooterCapable=true, channels including rider_hooter, appVersion. The FCM token is the proof of the phone; deviceId is not secret. Token is unique. Unique key is (app, account, deviceId). POST of an existing token moves that one row to the caller, including after cleared app storage, a new deviceId, or another person logging in on the same phone. A deviceId already used by another account with a different token is left untouched. Same account and deviceId with a new token replaces the token. previousToken is removed only when it belongs to the same account and app. Each account and app keeps the 10 most recently seen rows. Tokens are never returned or logged. Rate limits are per rider IP and per rider account, separate from the admin endpoints, so many riders behind one mobile-network IP are not blocked by each other. Malformed JSON returns 400. Logout, 14-day session expiry, and deactivation keep the row; sending skips inactive riders and accounts with no unexpired rider session. When HOOTER_PUSH_ENABLED is on and the service-account file is readable, a rider with an FCM hooter registration does not also receive the Expo rider_assignment push. PUSH_ENABLED does not control FCM. PUSH_ALLOWLIST does not limit hooters. Apps should DELETE on logout.",
          { security: bearer, requestBody: { content: json } },
        ),
        delete: op("Remove a Rider FCM token. Body is { token, deviceId }. Matches token plus the signed-in rider and app, even if deviceId differs. No effect on another account's row. Tokens are never returned.", { security: bearer, requestBody: { content: json } }),
      },
      "/admin/alerts": {
        get: op(
          "Staff alerts for the mobile app. Auth: existing admin Bearer login. Query sinceId and since (cursor). First call omits the cursor and returns currently waiting orders with bootstrap true so the client does not hoot. Each alert keeps id, orderId, orderNumber, city, citySlug, createdAt, isTest, active, itemCount, status, and adds kind (new_order|unassigned), reason (no_fitting_vehicle|no_rider_online|all_riders_busy or empty), ringAt, and ringEveryMinutes. Desk/admin scope counts status=placed orders and confirmed or packing orders with no rider assigned. Unassigned confirmed orders stay active until a rider is assigned or the order is cancelled or delivered. Also serverTime and cursor { sinceId, since }. Cheap to poll every 5 s. Cache-Control no-store. Scope follows the staff store/city; a store-scoped account never sees another city. Pressing stop on a device silences only that device. No customer phone or address.",
          { security: bearer },
        ),
      },
      "/rider/alerts": { get: op("Rider hooter alerts. Same Bearer login as GET /rider/orders. Same JSON as GET /api/rider/alerts: serverTime, cursor, bootstrap, alerts with id, orderNumber, city, createdAt, isTest, active, itemCount, offerExpiresAt. A cancelled order is never active. The updated_at cursor path returns that order with active false so a ringing device stops on the next poll. No customer phone or address. Cache-Control no-store.", { security: bearer }) },
      "/rider/orders": { get: op("Assigned jobs with offerExpiresAt, pickup and drop coordinates, and cancelled (additive). Also paymentMethod, paymentStatus, totalPaise, collectDuePaise (order total for COD after any delivery-fee waiver and wallet payment, else 0), deliveryFeeWaivedPaise, deliveryFeeWaiverReason, deliveryFeeWaivedAt, and deliveryFeeNote (\"Delivery fee waived (late)\" when the late waiver applies). A cancelled order that is still ASSIGNED is hidden. If the rider already accepted or picked it up, it stays visible with cancelled true and no further rider step is allowed. Rider apps may poll this to detect a new ASSIGNED job. Stop on a device silences only that device; the offer ends for everyone on accept, reject, expiry, reassignment, or cancel.", { security: bearer }) },
      "/rider/orders/{id}": { get: op("One assigned job. cancelled is additive. A cancelled ASSIGNED job returns not found.", { security: bearer, parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }] }) },
      "/rider/orders/{id}/reject": { post: op("Reject or time out an offer. Body { reason: rejected|timeout }. The next free rider is offered.", { security: bearer, requestBody: { content: json } }) },
      "/rider/orders/{id}/status": { post: op("ASSIGNED, ACCEPTED, AT_WAREHOUSE, PICKED_UP, OUT_FOR_DELIVERY, or FAILED. Optional eventId makes retries idempotent: a replay returns the original result. PICKED_UP accepts optional photoBase64 and contentType. PICKED_UP is refused until warehouse or admin marks the order handed_over to this rider: HTTP 409 HANDOVER_REQUIRED or HANDOVER_WRONG_RIDER with messages in en, hi, hinglish. A cancelled order is refused with \"This order was cancelled.\" Rider jobs include onHold and holdReason.", { security: bearer, requestBody: { content: json } }) },
      "/rider/orders/{id}/failed": { post: op("Mark a delivery FAILED. Body { reason, eventId? }. Same idempotent eventId replay as POST /rider/orders/{id}/status.", { security: bearer, requestBody: { content: json } }) },
      "/orders/{id}/cancel": { post: op("Customer cancel. Auth: customer Bearer or order public token. Body requires reasonCode (late|wrong_item|plan_change|cheaper|wrong_address|other|wrong_material|wrong_location). other requires reasonText. Optional comment. Missing reason: HTTP 400 CANCEL_REASON_REQUIRED. A late active order, including Confirmed and Packed past the promised ETA or pincode clock, can cancel even after handover; COD collect becomes 0 and prepaid refunds go to the Conmart Wallet. On-time handed-over or out_for_delivery orders are not cancelled: wrong_material returns exchange_preview then confirmExchange creates an exchange; wrong_location returns address_preview then confirmAddress with addressLine and pincode; any other reason stores a cancel_request and returns guidance plus Need help. An already cancelled order is HTTP 409 CANCEL_NOT_ALLOWED and stays cancelled.", { requestBody: { content: json } }) },
      "/orders/{id}/cancel-preview": { get: op("Cancel sheet preview. Auth: customer Bearer or token. Returns late, canCancel, canOpenCancelSheet, dispatchedOnTime, reasons[], walletCreditPaise, confirmNote, apology, exchangeFeePaise, addressChangeFeePaise. late is true for every late active order, including Confirmed and Packed past the promised ETA or pincode clock. apology is a short delay apology in the request language.", { parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }, { name: "token", in: "query", schema: { type: "string" } }] }) },
      "/orders/{id}/late-keep": { post: op("Keep a late order and waive the delivery fee. Auth: customer Bearer or token. Works for every late active order, including late Confirmed and Packed, even when promised_eta_at is null and the pincode clock is past due. Idempotent when the fee is already waived. HTTP 409 NOT_LATE when the order is not late. HTTP 409 CANCEL_NOT_ALLOWED when the order is already cancelled.", { requestBody: { content: json } }) },
      "/me/returns/items": { get: op("Delivered order lines the signed-in customer can return or exchange. Auth required. data.items[]: itemId, orderId, orderNumber, name, qty, unitPaise, variantId, deliveredAt, imageUrl.", { security: bearer }) },
      "/orders/{id}/returns": { post: op("Open a guided return or exchange. Auth: customer Bearer. Body { itemId, qty?, reasonCode, reasonText?, photoUrl?, photoBase64?, contentType? }. reasonCode damaged|defective|change_of_mind|other. Damage/defect should include a photo. Damage/defect outside return_damage_window_hours (default 12) returns HTTP 409 RETURN_WINDOW_CLOSED and logs the attempt. Change of mind outside return_change_of_mind_window_hours (default 72) does the same. Success 201 with caseId, returnCaseId, kind refund|exchange, riderFeePaise, guidance. After warehouse QC, a refund case credits the Conmart Wallet and an exchange settles the price difference.", { security: bearer, requestBody: { content: json } }) },
      "/orders/{id}/returns/photo": { post: op("Upload a return photo. Auth: customer Bearer. Body { photoBase64, contentType } for JPEG, PNG, or WebP up to 4 MB. Returns { photoUrl } to send on POST /orders/{id}/returns.", { security: bearer, requestBody: { content: json } }) },
      "/returns/{id}/exchange-order": { post: op("Place the replacement order for an open change-of-mind exchange. Auth: customer Bearer. Body { replacementVariantId, qty? }. Creates a new order linked by exchange_of_order_id and exchange_of_item_id. Price difference is settled after QC.", { security: bearer, requestBody: { content: json } }) },
      "/admin/exceptions": { get: op("OMS exception queue: unassigned too long, short pick, failed delivery, COD mismatch, OTP locked, late. Auth: admin Bearer with orders.read. Each row has owner and due time.", { security: bearer }) },
      "/admin/sla-alerts": { get: op("Open SLA alerts for stuck live orders. Auth: admin Bearer with orders.read. Each alert: id, orderId, orderNumber, rule, openedAt, lastNotifiedAt, notifyCount, minutesStuck, stage, city, warehouse, responsible, acknowledgedUntil, escalated. Also openCount and email (email on | email not configured). is_test orders never appear. Customer payloads never include slaAlerts.", { security: bearer }) },
      "/admin/sla-alerts/{id}/ack": { post: op("Acknowledge an SLA alert and pause repeats. Auth: admin Bearer with orders.update. Body { minutes? }. Default pause is sla_ack_pause_minutes (15). Audited with staff id. Success { id, acknowledgedUntil }.", { security: bearer, requestBody: { content: json } }) },
      "/admin/sla-alerts/{id}/resolve": { post: op("Manually resolve an SLA alert. Auth: admin Bearer with orders.update. If the order is still stuck the next scheduler tick reopens it. Success { id, resolved: true }.", { security: bearer }) },
      "/rider/sla-alerts": { get: op("SLA alerts for the signed-in rider's assigned live orders. Auth: rider Bearer. { alerts, openCount }. No customer phone.", { security: bearer }) },
      "/ops/sla-alerts": { get: op("SLA alerts for the signed-in warehouse. Auth: ops session cookie cm_ops or Bearer. { alerts, openCount, warehouseId }.", { security: bearer }) },
      "/ops/alerts": { get: op("Same as GET /ops/sla-alerts. Warehouse SLA alerts.", { security: bearer }) },
      "/admin/exceptions/{id}/assign": { post: op("Assign an exception owner. Body { ownerStaffId, dueAt? }.", { security: bearer, requestBody: { content: json } }) },
      "/admin/orders/{id}/returns/receive": { post: op("Receive a failed-delivery return at the warehouse. Optional QC lines [{ variantId, sellable, quarantine }] send units to sellable stock or quarantine.", { security: bearer, requestBody: { content: json } }) },
      "/admin/orders/{id}/handover": { post: op("Admin handover to a rider. Auth: admin Bearer with orders.update. Body { riderId }. Converts the order reservation into a physical stock deduction once. Success includes staffId and staffName. A second call for the same rider is idempotent and does not deduct again. Rider pickup stays blocked until this succeeds.", { security: bearer, requestBody: { content: json } }) },
      "/admin/orders/{id}/pod-otp/unlock": { post: op("Unlock a delivery OTP after the 5-try / 15-minute lock. Auth: admin or owner Bearer with orders.update. Clears attempts and lockedUntil. Writes an audit entry with who and when. Success { id, unlocked, attempts, lockedUntil }.", { security: bearer }) },
      "/ops/orders/{id}/handover": { post: op("Warehouse handover to a rider. Auth: ops session cookie cm_ops or Bearer ops session, role with dispatch permission, same warehouse as the order store. Body { riderId }. Logs staffId and staffName. Converts the reservation into a physical deduction once.", { requestBody: { content: json } }) },
      "/rider/orders/{id}/pod": { post: op("Proof of delivery. Auth: rider Bearer. JSON { otp, recipient, note?, photoBase64, contentType?, collectedPaise?, collectedAmount? } or multipart/form-data with photo, otp, recipient, note, collectedPaise or collectedAmount. Delivery OTP is stored hashed. 5 wrong attempts lock POD for 15 minutes with POD_OTP_LOCKED. For COD, collectedPaise is integer paise and collectedAmount is rupees. If both are omitted, the order total is recorded so older rider apps keep working. Payment status becomes collected, not paid. Amounts below or above the order total are accepted, flagged as mismatch, and audited. Success: HTTP 200 { ok:true, data:{ status:\"DELIVERED\", paymentStatus, collectedPaise, mismatch } }. Body max 15 MB. Decoded photo max 10 MB. JPEG, PNG, WebP, or HEIC. Photos are stored privately and served only from GET /pod/{id}. Over the size cap: HTTP 413 POD_PHOTO_TOO_LARGE. Invalid image: HTTP 400 POD_PHOTO_INVALID. Wrong OTP: HTTP 400 POD_OTP_MISMATCH. Lockout: HTTP 429 POD_OTP_LOCKED. All of those include messages in en, hi, hinglish. message follows X-Conmart-Lang, else cm_lang, else Accept-Language. A cancelled order is refused with \"This order was cancelled.\"", { security: bearer, requestBody: { content: { ...json, "multipart/form-data": { schema: { type: "object", additionalProperties: true } } } } }) },
      "/pod/{id}": { get: op("Proof-of-delivery photo. Auth: admin/staff session or Bearer, the assigned rider, the order customer, or the order public token. Public /uploads/pod URLs are refused. Cache-Control private, no-store.", { security: bearer, parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }, { name: "token", in: "query", schema: { type: "string" } }] }) },
      "/admin/orders/{id}/delivery-fee/waive": { post: op("Waive the delivery fee on an order. Auth: admin Bearer with orders.update. Body { reason } required. Records deliveryFeeWaivedPaise, keeps the original fee, recomputes total and COD due, and credits any already-paid fee to the Conmart Wallet with reason late_delivery_fee_refund. A second waive is a replay and does not waive twice. Test orders are skipped.", { security: bearer, requestBody: { content: json } }) },
      "/admin/orders/{id}/delivery-fee/reverse": { post: op("Reverse a delivery fee waiver. Auth: admin Bearer with orders.update. Body { reason } required. Restores the bill, COD due, and wallet credit. Audited. Fails if the customer already spent the wallet credit.", { security: bearer, requestBody: { content: json } }) },
      "/admin/orders/{id}/refund": { post: op("Record a refund. Auth: admin Bearer with orders.refund. Body { amountPaise } or { amount } in rupees, reason, and idempotencyKey (or Idempotency-Key header). Refunds cannot exceed paid amount minus earlier refunds. The refund is credited to the customer's Conmart Wallet and is not sent to Razorpay, bank, card, or UPI. COD orders with nothing paid credit nothing. Test orders (is_test) do not change a real wallet. The same idempotency key returns the original refund and does not credit twice. Success includes refundPaise, paymentStatus, refundId, replayed, walletCreditedPaise, and messages {en,hi,hinglish} such as \"₹X added to your Conmart Wallet\". Over-cap: HTTP 409 REFUND_OVER_PAID with messages in en, hi, hinglish.", { security: bearer, requestBody: { content: json } }) },
      "/admin/customers/{id}/wallet": { get: op("Customer Conmart Wallet and ledger. Auth: admin Bearer with customers.read. Query page and pageSize. Returns customerId, balancePaise, enabled, page, pageSize, total, ledger[].", { security: bearer }) },
      "/admin/customers/{id}/wallet/adjust": { post: op("Manual wallet credit or debit. Auth: admin Bearer with customers.write. Body { type: credit|debit, amountPaise or amount in rupees, reason (required), idempotencyKey or Idempotency-Key header }. Audited with staff id. Debit cannot take the balance below zero. Success { customerId, balancePaise, ledgerId, replayed }.", { security: bearer, requestBody: { content: json } }) },
      "/admin/orders/{id}/refunds": { get: op("Refund audit history for one order: who, when, amount, reason, status. Auth: admin Bearer with orders.read.", { security: bearer }) },
      "/admin/riders/settlements": { get: op("Rider cash settlement. Auth: admin Bearer with riders.manage. Returns riders[] with collectedPaise, settledPaise, pendingCashPaise, mismatches[], and history[]. Each mismatch has id, number, expectedPaise, collectedPaise, differencePaise, riderId, riderName, collectedAt.", { security: bearer }) },
      "/admin/riders/{id}/settle": { post: op("Mark rider cash as deposited. Auth: admin Bearer with riders.manage. Body { amountPaise } or { amount } in rupees, optional note. Amount cannot exceed pending cash. When pending cash reaches 0, that rider's collected COD orders become paid. HTTP 400 COD_SETTLE_OVER if the amount is too high.", { security: bearer, requestBody: { content: json } }) },
      "/admin/riders/{id}/cod-ledger": { get: op("One rider's COD cash history, pending cash, and mismatch flags. Auth: admin Bearer with riders.manage.", { security: bearer }) },
      "/rider/ledger": { get: op("Rider ledger: own collections, deposits, payouts, and earnings. Auth: rider Bearer.", { security: bearer }) },
      "/admin/support": { get: op("Support inbox. Auth: admin Bearer.", { security: bearer }) },
      "/admin/support/{id}": { post: op("Update a support case. Body { status?, reply? }. Auth: admin Bearer.", { security: bearer, requestBody: { content: json } }) },
      "/rider/location": { post: op("GPS ping", { security: bearer, requestBody: { content: json } }) },
      "/rider/availability": {
        get: op("Shift, vehicle, city", { security: bearer }),
        post: op("Go online or offline. Body { online }. vehicleType, maxLoadKg, and cityId are ignored. Admin edits those fields.", { security: bearer, requestBody: { content: json } }),
      },
      "/kaarigar/me": { get: op("Active Kaarigar partner for the signed-in customer phone. Auth required.", { security: bearer }) },
      "/kaarigar/quotes": {
        get: op("List the signed-in Kaarigar's quotes. Auth required.", { security: bearer }),
        post: op("Create a quote. Body { items: [{ variantId, qty, shadeId?, shadeCode?, shadeName?, shadeHex? }], customerName?, customerPhone?, siteNote?, city?, pincode? }. Returns quote with unguessable token, shareUrl, WhatsApp URL, live prices, and  the partner discount. Auth required.", { security: bearer, requestBody: { content: json } }),
      },
      "/kaarigar/quotes/{id}": {
        get: op("One quote owned by the signed-in Kaarigar. Auth required.", { security: bearer }),
        patch: op("Update items or customer note on an open quote. Auth required.", { security: bearer, requestBody: { content: json } }),
      },
      "/kaarigar/quotes/{id}/share": { post: op("Share payload: shareUrl, sharePath, whatsappUrl, token. Auth required.", { security: bearer }) },
      "/kaarigar/ledger": { get: op("Commission ledger with pending, approved, paid totals. Auth required.", { security: bearer }) },
      "/kaarigar/search": { get: op("Product search for the quote builder. Query q and city. Auth required.", { security: bearer }) },
      "/quotes/{token}": { get: op("Public customer quote. Live prices, Kaarigar discount, expiry. Marks the quote opened.") },
      "/quotes/{token}/cart": { post: op("Load quote items into the cart and attach kaarigar attribution. Body { cartId?, city?, pincode? }.") },
      "/k/{code}": { get: op("Apply a Kaarigar referral code to the cart. Query cartId, city, pincode."), post: op("Apply a Kaarigar referral code to the cart. Body { cartId?, city?, pincode? }.") },
      "/partner/sync/catalog": { post: op("HMAC catalog sync") },
      "/partner/sync/stock": { post: op("HMAC warehouse stock sync") },
      "/partner/sync/orders": { post: op("HMAC order note sync") },
    },
  };
}
