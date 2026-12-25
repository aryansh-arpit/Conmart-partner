import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const cities = sqliteTable("cities", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
  minOrderPaise: integer("min_order_paise").notNull().default(49900),
  deliveryBasePaise: integer("delivery_base_paise").notNull().default(4900),
  freeDeliveryAbovePaise: integer("free_delivery_above_paise"),
  perKmPaise: integer("per_km_paise").notNull().default(0),
  includedKm: integer("included_km").notNull().default(5),
  perKgPaise: integer("per_kg_paise").notNull().default(0),
  surgePercent: integer("surge_percent").notNull().default(0),
  deliveryTimeText: text("delivery_time_text").notNull().default("60 minutes"),
  serviceRadiusKm: integer("service_radius_km").notNull().default(20),
  etaConfig: text("eta_config").notNull().default(""),
  stateCode: text("state_code"),
  legalName: text("legal_name").notNull().default(""),
  gstin: text("gstin").notNull().default(""),
  legalAddress: text("legal_address").notNull().default(""),
});

export const pincodes = sqliteTable(
  "pincodes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    cityId: integer("city_id")
      .notNull()
      .references(() => cities.id),
    code: text("code").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    distanceKm: integer("distance_km").notNull().default(6),
    etaMinutes: integer("eta_minutes"),
    lat: real("lat"),
    lon: real("lon"),
  },
  (table) => [uniqueIndex("pincodes_code").on(table.code)],
);

export const stores = sqliteTable("stores", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  cityId: integer("city_id")
    .notNull()
    .references(() => cities.id),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  address: text("address").notNull().default(""),
  phone: text("phone").notNull().default(""),
  opensAt: text("opens_at").notNull().default("07:00"),
  closesAt: text("closes_at").notNull().default("21:00"),
  radiusKm: integer("radius_km").notNull().default(20),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  isDarkStore: integer("is_dark_store", { mode: "boolean" }).notNull().default(true),
  legalName: text("legal_name").notNull().default(""),
  gstin: text("gstin").notNull().default(""),
  legalAddress: text("legal_address").notNull().default(""),
  stateCode: text("state_code").notNull().default(""),
});

export const categories = sqliteTable("categories", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  hyperzodId: text("hyperzod_id").unique(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  imageUrl: text("image_url"),
  sortOrder: integer("sort_order").notNull().default(0),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  parentId: integer("parent_id"),
  gstRateBps: integer("gst_rate_bps").notNull().default(1800),
});

export const products = sqliteTable(
  "products",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    hyperzodId: text("hyperzod_id").unique(),
    slug: text("slug").notNull().unique(),
    sku: text("sku").notNull().default(""),
    name: text("name").notNull(),
    summary: text("summary").notNull().default(""),
    detailsHtml: text("details_html").notNull().default(""),
    brand: text("brand").notNull().default(""),
    unit: text("unit").notNull().default(""),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    featured: integer("featured", { mode: "boolean" }).notNull().default(false),
    gstRateBps: integer("gst_rate_bps").notNull().default(1800),
    weightGrams: integer("weight_grams").notNull().default(0),
    searchText: text("search_text").notNull().default(""),
    hsn: text("hsn").notNull().default(""),
    listing: text("listing").notNull().default("priced"),
    customConfig: text("custom_config").notNull().default(""),
    locationFlag: text("location_flag").notNull().default(""),
    deletedAt: text("deleted_at"),
    minOrderQty: integer("min_order_qty"),
    maxOrderQty: integer("max_order_qty"),
    shadePicker: text("shade_picker").notNull().default(""),
    shadeRequired: integer("shade_required", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [index("products_name").on(table.name)],
);

export const productCategories = sqliteTable(
  "product_categories",
  {
    productId: integer("product_id")
      .notNull()
      .references(() => products.id),
    categoryId: integer("category_id")
      .notNull()
      .references(() => categories.id),
  },
  (table) => [primaryKey({ columns: [table.productId, table.categoryId] })],
);

export const productGroups = sqliteTable("product_groups", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  brand: text("brand").notNull().default(""),
  axes: text("axes").notNull().default("[]"),
});

export const productGroupMembers = sqliteTable(
  "product_group_members",
  {
    groupId: integer("group_id")
      .notNull()
      .references(() => productGroups.id, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .unique()
      .references(() => products.id, { onDelete: "cascade" }),
    options: text("options").notNull().default("{}"),
    swatchHex: text("swatch_hex"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.groupId, table.productId] })],
);

export const productImages = sqliteTable("product_images", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  productId: integer("product_id")
    .notNull()
    .references(() => products.id),
  url: text("url").notNull(),
  thumbUrl: text("thumb_url"),
  sortOrder: integer("sort_order").notNull().default(0),
  isCover: integer("is_cover", { mode: "boolean" }).notNull().default(false),
});

export const paintShades = sqliteTable(
  "paint_shades",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    brand: text("brand").notNull().default("Asian Paints"),
    catalog: text("catalog").notNull().default("asian_paints_tint"),
    shadeCode: text("shade_code").notNull(),
    shadeName: text("shade_name").notNull(),
    hex: text("hex").notNull().default(""),
    family: text("family").notNull().default(""),
    popular: integer("popular", { mode: "boolean" }).notNull().default(false),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  },
  (table) => [uniqueIndex("paint_shades_brand_catalog_code").on(table.brand, table.catalog, table.shadeCode)],
);

export const paintShadePrices = sqliteTable(
  "paint_shade_prices",
  {
    productId: integer("product_id")
      .notNull()
      .references(() => products.id),
    shadeId: integer("shade_id")
      .notNull()
      .references(() => paintShades.id),
    pricePaise: integer("price_paise").notNull(),
    comparePaise: integer("compare_paise"),
    available: integer("available", { mode: "boolean" }).notNull().default(true),
  },
  (table) => [primaryKey({ columns: [table.productId, table.shadeId] })],
);

export const variants = sqliteTable(
  "variants",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id),
    sku: text("sku").notNull().default(""),
    name: text("name").notNull().default("Standard"),
    brand: text("brand").notNull().default(""),
    size: text("size").notNull().default(""),
    grade: text("grade").notNull().default(""),
    pricePaise: integer("price_paise").notNull(),
    comparePaise: integer("compare_paise"),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  },
  (table) => [index("variants_product_id").on(table.productId)],
);

export const cityPrices = sqliteTable(
  "city_prices",
  {
    variantId: integer("variant_id")
      .notNull()
      .references(() => variants.id),
    cityId: integer("city_id")
      .notNull()
      .references(() => cities.id),
    pricePaise: integer("price_paise").notNull(),
  },
  (table) => [primaryKey({ columns: [table.variantId, table.cityId] })],
);

export const inventory = sqliteTable(
  "inventory",
  {
    variantId: integer("variant_id")
      .notNull()
      .references(() => variants.id),
    storeId: integer("store_id")
      .notNull()
      .references(() => stores.id),
    qty: integer("qty").notNull().default(0),
    inStock: integer("in_stock", { mode: "boolean" }).notNull().default(true),
    quarantineQty: integer("quarantine_qty").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.variantId, table.storeId] })],
);

export const productFacets = sqliteTable(
  "product_facets",
  {
    productId: integer("product_id")
      .notNull()
      .references(() => products.id),
    facetKey: text("facet_key").notNull(),
    facetValue: text("facet_value").notNull(),
  },
  (table) => [primaryKey({ columns: [table.productId, table.facetKey, table.facetValue] }), index("product_facets_key").on(table.facetKey, table.facetValue)],
);

export const facetDefs = sqliteTable(
  "facet_defs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    categoryId: integer("category_id")
      .notNull()
      .references(() => categories.id),
    facetKey: text("facet_key").notNull(),
    label: text("label").notNull(),
    kind: text("kind").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  },
  (table) => [uniqueIndex("facet_defs_cat_key").on(table.categoryId, table.facetKey)],
);

export const faqs = sqliteTable("faqs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  productId: integer("product_id")
    .notNull()
    .references(() => products.id),
  question: text("question").notNull(),
  answer: text("answer").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const customers = sqliteTable("customers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
    phone: text("phone").unique(),
    googleSub: text("google_sub").unique(),
    email: text("email").notNull().default(""),
  name: text("name").notNull().default(""),
  gstin: text("gstin").notNull().default(""),
  khataLimitPaise: integer("khata_limit_paise").notNull().default(0),
  khataBalancePaise: integer("khata_balance_paise").notNull().default(0),
  blocked: integer("blocked", { mode: "boolean" }).notNull().default(false),
  notes: text("notes").notNull().default(""),
  cityId: integer("city_id"),
  createdAt: text("created_at").notNull(),
});

export const customerAddresses = sqliteTable(
  "customer_addresses",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id),
    label: text("label").notNull().default(""),
    name: text("name").notNull().default(""),
    phone: text("phone").notNull().default(""),
    line: text("line").notNull(),
    area: text("area").notNull().default(""),
    pincode: text("pincode").notNull().default(""),
    landmark: text("landmark").notNull().default(""),
    cityId: integer("city_id"),
    city: text("city").notNull().default(""),
    lat: real("lat"),
    lon: real("lon"),
    isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
    lastUsedAt: text("last_used_at"),
    deletedAt: text("deleted_at"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull().default(""),
  },
  (table) => [index("customer_addresses_customer").on(table.customerId)],
);

export const customerSessions = sqliteTable("customer_sessions", {
  id: text("id").primaryKey(),
  customerId: integer("customer_id")
    .notNull()
    .references(() => customers.id),
  expiresAt: text("expires_at").notNull(),
});

export const pushTokens = sqliteTable(
  "push_tokens",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    token: text("token").notNull().unique(),
    app: text("app").notNull(),
    platform: text("platform").notNull(),
    citySlug: text("city_slug").notNull(),
    customerId: integer("customer_id").references(() => customers.id),
    riderId: integer("rider_id"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("push_tokens_customer").on(table.customerId), index("push_tokens_rider").on(table.riderId)],
);

export const fcmPushTokens = sqliteTable(
  "fcm_push_tokens",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    token: text("token").notNull().unique(),
    app: text("app").notNull(),
    platform: text("platform").notNull(),
    transport: text("transport").notNull(),
    deviceId: text("device_id").notNull(),
    staffId: integer("staff_id"),
    riderId: integer("rider_id"),
    storeId: integer("store_id").notNull().default(0),
    cityId: integer("city_id").notNull().default(0),
    hooterCapable: integer("hooter_capable", { mode: "boolean" }).notNull().default(true),
    channels: text("channels").notNull().default("[]"),
    appVersion: text("app_version").notNull().default(""),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("fcm_push_tokens_admin_account_device").on(table.staffId, table.deviceId),
    uniqueIndex("fcm_push_tokens_rider_account_device").on(table.riderId, table.deviceId),
    index("fcm_push_tokens_staff").on(table.staffId),
    index("fcm_push_tokens_rider").on(table.riderId),
  ],
);

export const staff = sqliteTable("staff", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  phone: text("phone").notNull().default(""),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull(),
  storeId: integer("store_id").references(() => stores.id),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  commissionPaise: integer("commission_paise").notNull().default(0),
  totpSecret: text("totp_secret"),
  totpEnabled: integer("totp_enabled", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
});

export const rateLimits = sqliteTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetAt: text("reset_at").notNull(),
});

export const staffSessions = sqliteTable("staff_sessions", {
  id: text("id").primaryKey(),
  staffId: integer("staff_id")
    .notNull()
    .references(() => staff.id),
  expiresAt: text("expires_at").notNull(),
});

export const otpChallenges = sqliteTable(
  "otp_challenges",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    channel: text("channel").notNull(),
    destination: text("destination").notNull(),
    codeHash: text("code_hash").notNull(),
    devCode: text("dev_code"),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: text("expires_at").notNull(),
    consumedAt: text("consumed_at"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("otp_challenges_destination_created").on(table.destination, table.createdAt)],
);

export const coupons = sqliteTable("coupons", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  code: text("code").notNull().unique(),
  type: text("type").notNull(),
  value: integer("value").notNull(),
  minOrderPaise: integer("min_order_paise").notNull().default(0),
  maxDiscountPaise: integer("max_discount_paise"),
  cityId: integer("city_id").references(() => cities.id),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  usageLimit: integer("usage_limit"),
  usedCount: integer("used_count").notNull().default(0),
  perCustomerLimit: integer("per_customer_limit"),
  startsAt: text("starts_at"),
  endsAt: text("ends_at"),
  showOnHome: integer("show_on_home", { mode: "boolean" }).notNull().default(false),
  displayTitle: text("display_title").notNull().default(""),
  description: text("description").notNull().default(""),
  citySlugs: text("city_slugs").notNull().default(""),
});

export const banners = sqliteTable("banners", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  subtitle: text("subtitle").notNull().default(""),
  imageUrl: text("image_url"),
  href: text("href").notNull().default("/"),
  sortOrder: integer("sort_order").notNull().default(0),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  cityId: integer("city_id").references(() => cities.id),
  ctaLabel: text("cta_label").notNull().default(""),
  platform: text("platform").notNull().default("both"),
  startsAt: text("starts_at"),
  endsAt: text("ends_at"),
  citySlugs: text("city_slugs").notNull().default(""),
});

export const carts = sqliteTable("carts", {
  id: text("id").primaryKey(),
  customerId: integer("customer_id").references(() => customers.id),
  updatedAt: text("updated_at").notNull(),
  kaarigarCode: text("kaarigar_code").notNull().default(""),
  kaarigarQuoteToken: text("kaarigar_quote_token").notNull().default(""),
});

export const cartItems = sqliteTable(
  "cart_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    cartId: text("cart_id")
      .notNull()
      .references(() => carts.id),
    variantId: integer("variant_id")
      .notNull()
      .references(() => variants.id),
    qty: integer("qty").notNull(),
    shadeId: integer("shade_id"),
    shadeCode: text("shade_code").notNull().default(""),
    shadeName: text("shade_name").notNull().default(""),
    shadeHex: text("shade_hex").notNull().default(""),
  },
  (table) => [uniqueIndex("cart_variant_shade").on(table.cartId, table.variantId, table.shadeCode)],
);

export const orders = sqliteTable(
  "orders",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    number: text("number").notNull().unique(),
    publicToken: text("public_token").notNull(),
    customerId: integer("customer_id").references(() => customers.id),
    guestName: text("guest_name").notNull().default(""),
    guestPhone: text("guest_phone").notNull().default(""),
    guestEmail: text("guest_email").notNull().default(""),
    gstin: text("gstin").notNull().default(""),
    cityId: integer("city_id")
      .notNull()
      .references(() => cities.id),
    storeId: integer("store_id").references(() => stores.id),
    riderId: integer("rider_id").references(() => staff.id),
    addressLine: text("address_line").notNull(),
    area: text("area").notNull().default(""),
    pincode: text("pincode").notNull(),
    landmark: text("landmark").notNull().default(""),
    status: text("status").notNull().default("placed"),
    paymentMethod: text("payment_method").notNull(),
    paymentStatus: text("payment_status").notNull().default("pending"),
    razorpayOrderId: text("razorpay_order_id"),
    razorpayPaymentId: text("razorpay_payment_id"),
    couponCode: text("coupon_code"),
    subtotalPaise: integer("subtotal_paise").notNull(),
    discountPaise: integer("discount_paise").notNull().default(0),
    deliveryPaise: integer("delivery_paise").notNull().default(0),
    taxPaise: integer("tax_paise").notNull().default(0),
    totalPaise: integer("total_paise").notNull(),
    note: text("note").notNull().default(""),
    isTest: integer("is_test", { mode: "boolean" }).notNull().default(false),
    cancelReason: text("cancel_reason").notNull().default(""),
    refundPaise: integer("refund_paise").notNull().default(0),
    walletPaidPaise: integer("wallet_paid_paise").notNull().default(0),
    codCollectedPaise: integer("cod_collected_paise"),
    codCollectedAt: text("cod_collected_at"),
    codCollectedRiderId: integer("cod_collected_rider_id"),
    codMismatch: integer("cod_mismatch").notNull().default(0),
    invoiceNumber: text("invoice_number"),
    invoiceIssuedAt: text("invoice_issued_at"),
    purchaseEventAt: text("purchase_event_at"),
    unloadingNote: text("unloading_note").notNull().default(""),
    deliverySlotId: integer("delivery_slot_id"),
    publicTokenExpiresAt: text("public_token_expires_at"),
    promisedEtaAt: text("promised_eta_at"),
    deliveryFeeWaivedPaise: integer("delivery_fee_waived_paise").notNull().default(0),
    deliveryFeeWaiverReason: text("delivery_fee_waiver_reason").notNull().default(""),
    deliveryFeeWaivedAt: text("delivery_fee_waived_at"),
    deliveryFeeOriginalPaise: integer("delivery_fee_original_paise"),
    deliveryFeeWaiverWalletPaise: integer("delivery_fee_waiver_wallet_paise").notNull().default(0),
    deliveryFeeWaiverWalletPaidReducedPaise: integer("delivery_fee_waiver_wallet_paid_reduced_paise").notNull().default(0),
    deliveryFeeWaiverReversedAt: text("delivery_fee_waiver_reversed_at"),
    cancelReasonCode: text("cancel_reason_code").notNull().default(""),
    cancelReasonText: text("cancel_reason_text").notNull().default(""),
    cancelComment: text("cancel_comment").notNull().default(""),
    returnToWarehouse: integer("return_to_warehouse").notNull().default(0),
    returnToWarehouseStatus: text("return_to_warehouse_status").notNull().default(""),
    extraRiderFeePaise: integer("extra_rider_fee_paise").notNull().default(0),
    extraRiderFeeKind: text("extra_rider_fee_kind").notNull().default(""),
    exchangeOfOrderId: integer("exchange_of_order_id"),
    exchangeOfItemId: integer("exchange_of_item_id"),
    kaarigarPartnerId: integer("kaarigar_partner_id"),
    kaarigarCode: text("kaarigar_code").notNull().default(""),
    kaarigarQuoteId: integer("kaarigar_quote_id"),
    kaarigarDiscountPaise: integer("kaarigar_discount_paise").notNull().default(0),
    kaarigarAttribution: text("kaarigar_attribution").notNull().default(""),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    index("orders_status").on(table.status),
    index("orders_created").on(table.createdAt),
    index("orders_store_status_id").on(table.storeId, table.status, table.id),
    index("orders_city_status_id").on(table.cityId, table.status, table.id),
    index("orders_updated_at").on(table.updatedAt),
  ],
);

export const orderItems = sqliteTable("order_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  orderId: integer("order_id")
    .notNull()
    .references(() => orders.id),
  variantId: integer("variant_id"),
  name: text("name").notNull(),
  sku: text("sku").notNull().default(""),
  qty: integer("qty").notNull(),
  unitPaise: integer("unit_paise").notNull(),
  gstRateBps: integer("gst_rate_bps").notNull().default(1800),
  weightGrams: integer("weight_grams").notNull().default(0),
  shadeCode: text("shade_code").notNull().default(""),
  shadeName: text("shade_name").notNull().default(""),
  shadeHex: text("shade_hex").notNull().default(""),
  hsn: text("hsn").notNull().default(""),
  discountPaise: integer("discount_paise").notNull().default(0),
});

export const orderEvents = sqliteTable("order_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  orderId: integer("order_id")
    .notNull()
    .references(() => orders.id),
  status: text("status").notNull(),
  note: text("note").notNull().default(""),
  actor: text("actor").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

export const khataEntries = sqliteTable("khata_entries", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  customerId: integer("customer_id")
    .notNull()
    .references(() => customers.id),
  orderId: integer("order_id").references(() => orders.id),
  amountPaise: integer("amount_paise").notNull(),
  note: text("note").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

export const riderPayouts = sqliteTable("rider_payouts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  riderId: integer("rider_id")
    .notNull()
    .references(() => staff.id),
  amountPaise: integer("amount_paise").notNull(),
  note: text("note").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

export const creditNotes = sqliteTable("credit_notes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  orderId: integer("order_id")
    .notNull()
    .references(() => orders.id),
  number: text("number"),
  amountPaise: integer("amount_paise").notNull().default(0),
  reason: text("reason").notNull().default(""),
  hidden: integer("hidden", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull(),
});

export const supportCases = sqliteTable("support_cases", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  orderId: integer("order_id")
    .notNull()
    .references(() => orders.id),
  customerId: integer("customer_id"),
  status: text("status").notNull().default("open"),
  subject: text("subject").notNull().default(""),
  channel: text("channel").notNull().default("email"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const supportCaseMessages = sqliteTable("support_case_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  caseId: integer("case_id")
    .notNull()
    .references(() => supportCases.id),
  authorKind: text("author_kind").notNull(),
  authorId: integer("author_id"),
  body: text("body").notNull(),
  createdAt: text("created_at").notNull(),
});

export const notificationOutbox = sqliteTable("notification_outbox", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  eventKey: text("event_key").notNull().unique(),
  channel: text("channel").notNull(),
  destination: text("destination").notNull().default(""),
  templateKey: text("template_key").notNull().default(""),
  body: text("body").notNull().default(""),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: text("next_attempt_at"),
  lastError: text("last_error").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const inAppNotifications = sqliteTable("in_app_notifications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  customerId: integer("customer_id"),
  orderId: integer("order_id"),
  eventKey: text("event_key").notNull().unique(),
  title: text("title").notNull().default(""),
  body: text("body").notNull().default(""),
  readAt: text("read_at"),
  createdAt: text("created_at").notNull(),
});

export const riderIncentiveSnapshots = sqliteTable("rider_incentive_snapshots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  riderId: integer("rider_id").notNull(),
  orderId: integer("order_id")
    .notNull()
    .references(() => orders.id),
  baseRatePaise: integer("base_rate_paise").notNull().default(0),
  rulesJson: text("rules_json").notNull().default("[]"),
  earnedPaise: integer("earned_paise").notNull().default(0),
  createdAt: text("created_at").notNull(),
});

export const auditLog = sqliteTable("audit_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  staffId: integer("staff_id"),
  action: text("action").notNull(),
  entity: text("entity").notNull(),
  entityId: text("entity_id").notNull().default(""),
  detail: text("detail").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const adminImportRuns = sqliteTable("admin_import_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  staffId: integer("staff_id"),
  storeId: integer("store_id"),
  cityId: integer("city_id"),
  filename: text("filename").notNull().default(""),
  status: text("status").notNull().default("preview"),
  createdCount: integer("created_count").notNull().default(0),
  updatedCount: integer("updated_count").notNull().default(0),
  errorCount: integer("error_count").notNull().default(0),
  summary: text("summary").notNull().default(""),
  payload: text("payload").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

export const notificationTemplates = sqliteTable("notification_templates", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  key: text("key").notNull().unique(),
  channel: text("channel").notNull(),
  name: text("name").notNull(),
  body: text("body").notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
});

export const outbox = sqliteTable("outbox", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  channel: text("channel").notNull(),
  destination: text("destination").notNull().default(""),
  templateKey: text("template_key").notNull().default(""),
  body: text("body").notNull(),
  status: text("status").notNull(),
  detail: text("detail").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

export const opsWarehouses = sqliteTable("ops_warehouses", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  cityId: integer("city_id")
    .notNull()
    .references(() => cities.id),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  address: text("address").notNull().default(""),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  storeId: integer("store_id").references(() => stores.id),
  stockSync: integer("stock_sync", { mode: "boolean" }).notNull().default(false),
});

export const opsLocations = sqliteTable(
  "ops_locations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    warehouseId: integer("warehouse_id")
      .notNull()
      .references(() => opsWarehouses.id),
    parentId: integer("parent_id"),
    kind: text("kind").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    sortKey: integer("sort_key").notNull().default(0),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    quarantine: integer("quarantine", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [uniqueIndex("ops_locations_wh_code").on(table.warehouseId, table.code), index("ops_locations_sort").on(table.warehouseId, table.sortKey)],
);

export const opsStaff = sqliteTable("ops_staff", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  role: text("role").notNull(),
  pinHash: text("pin_hash").notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  lockedUntil: text("locked_until"),
  createdAt: text("created_at").notNull(),
});

export const opsStaffWarehouses = sqliteTable(
  "ops_staff_warehouses",
  {
    staffId: integer("staff_id")
      .notNull()
      .references(() => opsStaff.id),
    warehouseId: integer("warehouse_id")
      .notNull()
      .references(() => opsWarehouses.id),
  },
  (table) => [primaryKey({ columns: [table.staffId, table.warehouseId] })],
);

export const opsSessions = sqliteTable("ops_sessions", {
  id: text("id").primaryKey(),
  staffId: integer("staff_id")
    .notNull()
    .references(() => opsStaff.id),
  warehouseId: integer("warehouse_id")
    .notNull()
    .references(() => opsWarehouses.id),
  expiresAt: text("expires_at").notNull(),
  lastSeenAt: text("last_seen_at").notNull(),
});

export const opsStock = sqliteTable(
  "ops_stock",
  {
    variantId: integer("variant_id")
      .notNull()
      .references(() => variants.id),
    locationId: integer("location_id")
      .notNull()
      .references(() => opsLocations.id),
    onHand: integer("on_hand").notNull().default(0),
    reserved: integer("reserved").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.variantId, table.locationId] })],
);

export const opsStockMovements = sqliteTable(
  "ops_stock_movements",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    warehouseId: integer("warehouse_id")
      .notNull()
      .references(() => opsWarehouses.id),
    locationId: integer("location_id")
      .notNull()
      .references(() => opsLocations.id),
    variantId: integer("variant_id")
      .notNull()
      .references(() => variants.id),
    staffId: integer("staff_id").references(() => opsStaff.id),
    reason: text("reason").notNull(),
    referenceType: text("reference_type").notNull().default(""),
    referenceId: text("reference_id").notNull().default(""),
    qtyDelta: integer("qty_delta").notNull(),
    beforeQty: integer("before_qty").notNull(),
    afterQty: integer("after_qty").notNull(),
    note: text("note").notNull().default(""),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("ops_stock_movements_variant").on(table.variantId, table.createdAt), index("ops_stock_movements_ref").on(table.referenceType, table.referenceId)],
);

export const opsStockGuard = sqliteTable("ops_stock_guard", {
  id: integer("id").primaryKey(),
  open: integer("open").notNull().default(0),
});

export const opsSuppliers = sqliteTable("ops_suppliers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  phone: text("phone").notNull().default(""),
  gstin: text("gstin").notNull().default(""),
  cityId: integer("city_id").references(() => cities.id),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
});

export const opsPurchaseOrders = sqliteTable("ops_purchase_orders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  number: text("number").notNull().unique(),
  warehouseId: integer("warehouse_id")
    .notNull()
    .references(() => opsWarehouses.id),
  supplierId: integer("supplier_id")
    .notNull()
    .references(() => opsSuppliers.id),
  status: text("status").notNull().default("open"),
  note: text("note").notNull().default(""),
  createdAt: text("created_at").notNull(),
  createdBy: integer("created_by"),
  approvedBy: integer("approved_by"),
  approvedAt: text("approved_at"),
  closedAt: text("closed_at"),
});

export const opsPurchaseOrderLines = sqliteTable("ops_purchase_order_lines", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  poId: integer("po_id")
    .notNull()
    .references(() => opsPurchaseOrders.id),
  variantId: integer("variant_id")
    .notNull()
    .references(() => variants.id),
  qtyOrdered: integer("qty_ordered").notNull(),
  qtyReceived: integer("qty_received").notNull().default(0),
});

export const opsGrns = sqliteTable(
  "ops_grns",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    number: text("number").notNull().unique(),
    warehouseId: integer("warehouse_id")
      .notNull()
      .references(() => opsWarehouses.id),
    supplierId: integer("supplier_id")
      .notNull()
      .references(() => opsSuppliers.id),
    poId: integer("po_id").references(() => opsPurchaseOrders.id),
    status: text("status").notNull().default("draft"),
    createdBy: integer("created_by")
      .notNull()
      .references(() => opsStaff.id),
    submittedAt: text("submitted_at"),
    approvedBy: integer("approved_by").references(() => opsStaff.id),
    approvedAt: text("approved_at"),
    rejectedBy: integer("rejected_by").references(() => opsStaff.id),
    rejectedAt: text("rejected_at"),
    rejectReason: text("reject_reason").notNull().default(""),
    putawayLocationId: integer("putaway_location_id").references(() => opsLocations.id),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("ops_grns_wh_status").on(table.warehouseId, table.status)],
);

export const opsGrnLines = sqliteTable("ops_grn_lines", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  grnId: integer("grn_id")
    .notNull()
    .references(() => opsGrns.id),
  variantId: integer("variant_id")
    .notNull()
    .references(() => variants.id),
  poLineId: integer("po_line_id").references(() => opsPurchaseOrderLines.id),
  qtyReceived: integer("qty_received").notNull().default(0),
  qtyDamaged: integer("qty_damaged").notNull().default(0),
  qtyShort: integer("qty_short").notNull().default(0),
  photoUrl: text("photo_url").notNull().default(""),
});

export const opsTransfers = sqliteTable("ops_transfers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  number: text("number").notNull().unique(),
  fromWarehouseId: integer("from_warehouse_id")
    .notNull()
    .references(() => opsWarehouses.id),
  toWarehouseId: integer("to_warehouse_id")
    .notNull()
    .references(() => opsWarehouses.id),
  status: text("status").notNull().default("draft"),
  createdAt: text("created_at").notNull(),
  createdBy: integer("created_by").references(() => opsStaff.id),
  note: text("note").notNull().default(""),
  vehicleNo: text("vehicle_no").notNull().default(""),
  driverName: text("driver_name").notNull().default(""),
  dispatchedBy: integer("dispatched_by").references(() => opsStaff.id),
  dispatchedAt: text("dispatched_at"),
  receivedBy: integer("received_by").references(() => opsStaff.id),
  receivedAt: text("received_at"),
});

export const opsTransferLines = sqliteTable("ops_transfer_lines", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  transferId: integer("transfer_id")
    .notNull()
    .references(() => opsTransfers.id),
  variantId: integer("variant_id")
    .notNull()
    .references(() => variants.id),
  qty: integer("qty").notNull(),
  fromLocationId: integer("from_location_id").references(() => opsLocations.id),
  toLocationId: integer("to_location_id").references(() => opsLocations.id),
  qtyReceived: integer("qty_received"),
  varianceReason: text("variance_reason").notNull().default(""),
});

export const opsAuditLog = sqliteTable("ops_audit_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  staffId: integer("staff_id"),
  warehouseId: integer("warehouse_id"),
  action: text("action").notNull(),
  entity: text("entity").notNull(),
  entityId: text("entity_id").notNull().default(""),
  detail: text("detail").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

export const opsReservations = sqliteTable(
  "ops_reservations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    warehouseId: integer("warehouse_id")
      .notNull()
      .references(() => opsWarehouses.id),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id),
    variantId: integer("variant_id")
      .notNull()
      .references(() => variants.id),
    kind: text("kind").notNull(),
    qtyDelta: integer("qty_delta").notNull(),
    staffId: integer("staff_id").references(() => opsStaff.id),
    note: text("note").notNull().default(""),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("ops_reservations_once").on(table.orderId, table.variantId, table.kind),
    index("ops_reservations_wh_variant").on(table.warehouseId, table.variantId),
  ],
);

export const opsPickLists = sqliteTable(
  "ops_pick_lists",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    number: text("number").notNull().unique(),
    warehouseId: integer("warehouse_id")
      .notNull()
      .references(() => opsWarehouses.id),
    status: text("status").notNull().default("open"),
    createdBy: integer("created_by")
      .notNull()
      .references(() => opsStaff.id),
    assignedTo: integer("assigned_to").references(() => opsStaff.id),
    createdAt: text("created_at").notNull(),
    completedAt: text("completed_at"),
  },
  (table) => [index("ops_pick_lists_wh_status").on(table.warehouseId, table.status)],
);

export const opsDispatches = sqliteTable("ops_dispatches", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  number: text("number").notNull().unique(),
  warehouseId: integer("warehouse_id")
    .notNull()
    .references(() => opsWarehouses.id),
  driverName: text("driver_name").notNull(),
  driverPhone: text("driver_phone").notNull().default(""),
  vehicleNo: text("vehicle_no").notNull().default(""),
  createdBy: integer("created_by")
    .notNull()
    .references(() => opsStaff.id),
  createdAt: text("created_at").notNull(),
});

export const opsFulfilments = sqliteTable(
  "ops_fulfilments",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id),
    warehouseId: integer("warehouse_id")
      .notNull()
      .references(() => opsWarehouses.id),
    status: text("status").notNull().default("picking"),
    pickListId: integer("pick_list_id").references(() => opsPickLists.id),
    packedBy: integer("packed_by").references(() => opsStaff.id),
    packedAt: text("packed_at"),
    weightGrams: integer("weight_grams"),
    photoUrl: text("photo_url").notNull().default(""),
    packages: integer("packages").notNull().default(1),
    dispatchId: integer("dispatch_id").references(() => opsDispatches.id),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [uniqueIndex("ops_fulfilments_order").on(table.orderId), index("ops_fulfilments_wh_status").on(table.warehouseId, table.status)],
);

export const opsPickLines = sqliteTable(
  "ops_pick_lines",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    pickListId: integer("pick_list_id")
      .notNull()
      .references(() => opsPickLists.id),
    fulfilmentId: integer("fulfilment_id")
      .notNull()
      .references(() => opsFulfilments.id),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id),
    variantId: integer("variant_id")
      .notNull()
      .references(() => variants.id),
    locationId: integer("location_id").references(() => opsLocations.id),
    qtyRequired: integer("qty_required").notNull(),
    qtyPicked: integer("qty_picked").notNull().default(0),
    status: text("status").notNull().default("open"),
    shortReason: text("short_reason").notNull().default(""),
    manual: integer("manual", { mode: "boolean" }).notNull().default(false),
    pickedBy: integer("picked_by").references(() => opsStaff.id),
    pickedAt: text("picked_at"),
    shadeCode: text("shade_code").notNull().default(""),
    shadeName: text("shade_name").notNull().default(""),
    shadeHex: text("shade_hex").notNull().default(""),
  },
  (table) => [index("ops_pick_lines_list").on(table.pickListId), index("ops_pick_lines_fulfilment").on(table.fulfilmentId)],
);

export const opsCycleCounts = sqliteTable(
  "ops_cycle_counts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    number: text("number").notNull().unique(),
    warehouseId: integer("warehouse_id")
      .notNull()
      .references(() => opsWarehouses.id),
    status: text("status").notNull().default("open"),
    startedBy: integer("started_by")
      .notNull()
      .references(() => opsStaff.id),
    startedAt: text("started_at").notNull(),
    submittedAt: text("submitted_at"),
    approvedBy: integer("approved_by").references(() => opsStaff.id),
    approvedAt: text("approved_at"),
    rejectedBy: integer("rejected_by").references(() => opsStaff.id),
    rejectedAt: text("rejected_at"),
    rejectReason: text("reject_reason").notNull().default(""),
    movementWatermark: integer("movement_watermark").notNull().default(0),
  },
  (table) => [index("ops_cycle_counts_wh_status").on(table.warehouseId, table.status)],
);

export const opsCycleCountLines = sqliteTable(
  "ops_cycle_count_lines",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    countId: integer("count_id")
      .notNull()
      .references(() => opsCycleCounts.id),
    locationId: integer("location_id")
      .notNull()
      .references(() => opsLocations.id),
    variantId: integer("variant_id")
      .notNull()
      .references(() => variants.id),
    systemQty: integer("system_qty").notNull(),
    countedQty: integer("counted_qty"),
    variance: integer("variance"),
  },
  (table) => [uniqueIndex("ops_cycle_count_lines_once").on(table.countId, table.locationId, table.variantId)],
);

export const opsExceptions = sqliteTable(
  "ops_exceptions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id),
    kind: text("kind").notNull(),
    status: text("status").notNull().default("open"),
    reason: text("reason").notNull().default(""),
    ownerStaffId: integer("owner_staff_id"),
    dueAt: text("due_at"),
    createdAt: text("created_at").notNull(),
    assignedAt: text("assigned_at"),
    resolvedAt: text("resolved_at"),
    lastNotifiedAt: text("last_notified_at"),
    notifyCount: integer("notify_count").notNull().default(0),
    acknowledgedUntil: text("acknowledged_until"),
    acknowledgedBy: integer("acknowledged_by"),
    escalated: integer("escalated").notNull().default(0),
    cityId: integer("city_id"),
    warehouseId: integer("warehouse_id"),
    stage: text("stage").notNull().default(""),
    stuckSince: text("stuck_since"),
  },
  (table) => [index("ops_exceptions_status").on(table.status, table.kind)],
);

export const slaRules = sqliteTable(
  "sla_rules",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ruleKey: text("rule_key").notNull(),
    cityId: integer("city_id").notNull().default(0),
    warehouseId: integer("warehouse_id").notNull().default(0),
    enabled: integer("enabled").notNull().default(1),
    thresholdMinutes: integer("threshold_minutes").notNull(),
    responsibleRoles: text("responsible_roles").notNull().default(""),
    repeatIntervalMinutes: integer("repeat_interval_minutes").notNull().default(5),
    escalateAfterRepeats: integer("escalate_after_repeats").notNull().default(3),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [uniqueIndex("sla_rules_scope").on(table.ruleKey, table.cityId, table.warehouseId)],
);

export const slaSchedulerLock = sqliteTable("sla_scheduler_lock", {
  id: integer("id").primaryKey(),
  holder: text("holder").notNull().default(""),
  lockedUntil: text("locked_until").notNull().default(""),
});

export const opsReturns = sqliteTable("ops_returns", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  orderId: integer("order_id")
    .notNull()
    .unique()
    .references(() => orders.id),
  warehouseId: integer("warehouse_id")
    .notNull()
    .references(() => opsWarehouses.id),
  status: text("status").notNull().default("pending"),
  receivedBy: integer("received_by"),
  receivedAt: text("received_at"),
  qcBy: integer("qc_by"),
  qcAt: text("qc_at"),
  qcResult: text("qc_result").notNull().default(""),
  note: text("note").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

export const opsReturnLines = sqliteTable("ops_return_lines", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  returnId: integer("return_id")
    .notNull()
    .references(() => opsReturns.id),
  variantId: integer("variant_id")
    .notNull()
    .references(() => variants.id),
  qty: integer("qty").notNull(),
  qcSellable: integer("qc_sellable").notNull().default(0),
  qcQuarantine: integer("qc_quarantine").notNull().default(0),
});

export const riderStatusEvents = sqliteTable(
  "rider_status_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id),
    riderId: integer("rider_id").notNull(),
    eventId: text("event_id").notNull(),
    status: text("status").notNull(),
    resultJson: text("result_json").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [uniqueIndex("rider_status_events_event").on(table.eventId)],
);

export const walletAccounts = sqliteTable("wallet_accounts", {
  customerId: integer("customer_id")
    .primaryKey()
    .references(() => customers.id),
  balancePaise: integer("balance_paise").notNull().default(0),
  updatedAt: text("updated_at").notNull(),
});

export const walletLedger = sqliteTable(
  "wallet_ledger",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id),
    type: text("type").notNull(),
    amountPaise: integer("amount_paise").notNull(),
    reason: text("reason").notNull(),
    orderId: integer("order_id").references(() => orders.id),
    refundId: integer("refund_id"),
    returnId: integer("return_id"),
    note: text("note").notNull().default(""),
    createdBy: integer("created_by"),
    idempotencyKey: text("idempotency_key").notNull(),
    createdAt: text("created_at").notNull(),
    balanceAfter: integer("balance_after").notNull(),
  },
  (table) => [
    uniqueIndex("wallet_ledger_idempotency").on(table.idempotencyKey),
    index("wallet_ledger_customer").on(table.customerId, table.id),
    index("wallet_ledger_order").on(table.orderId, table.id),
  ],
);

export const kaarigarPartners = sqliteTable("kaarigar_partners", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  phone: text("phone").notNull().default(""),
  cityId: integer("city_id").references(() => cities.id),
  code: text("code").notNull().unique(),
  discountBps: integer("discount_bps").notNull().default(150),
  commissionBps: integer("commission_bps").notNull().default(100),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull(),
});

export const kaarigarLedger = sqliteTable("kaarigar_ledger", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  partnerId: integer("partner_id")
    .notNull()
    .references(() => kaarigarPartners.id),
  orderId: integer("order_id"),
  kind: text("kind").notNull(),
  amountPaise: integer("amount_paise").notNull(),
  note: text("note").notNull().default(""),
  actor: text("actor").notNull().default(""),
  createdAt: text("created_at").notNull(),
  status: text("status").notNull().default("approved"),
});

export const kaarigarQuotes = sqliteTable("kaarigar_quotes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  partnerId: integer("partner_id")
    .notNull()
    .references(() => kaarigarPartners.id),
  token: text("token").notNull().unique(),
  customerName: text("customer_name").notNull().default(""),
  customerPhone: text("customer_phone").notNull().default(""),
  siteNote: text("site_note").notNull().default(""),
  cityId: integer("city_id"),
  status: text("status").notNull().default("sent"),
  expiresAt: text("expires_at").notNull(),
  openedAt: text("opened_at"),
  orderedAt: text("ordered_at"),
  orderId: integer("order_id"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const kaarigarQuoteItems = sqliteTable("kaarigar_quote_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  quoteId: integer("quote_id")
    .notNull()
    .references(() => kaarigarQuotes.id),
  variantId: integer("variant_id").notNull(),
  productId: integer("product_id").notNull(),
  qty: integer("qty").notNull(),
  shadeId: integer("shade_id"),
  shadeCode: text("shade_code").notNull().default(""),
  shadeName: text("shade_name").notNull().default(""),
  shadeHex: text("shade_hex").notNull().default(""),
  name: text("name").notNull().default(""),
  unitPaise: integer("unit_paise").notNull().default(0),
  mrpPaise: integer("mrp_paise"),
});

