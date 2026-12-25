import type Database from "better-sqlite3";
import { seedPincodeCentres } from "./drop-point";

const COLUMNS: [string, string, string][] = [
  ["banners", "cta_label", "ALTER TABLE banners ADD COLUMN cta_label text NOT NULL DEFAULT ''"],
  ["banners", "platform", "ALTER TABLE banners ADD COLUMN platform text NOT NULL DEFAULT 'both'"],
  ["banners", "starts_at", "ALTER TABLE banners ADD COLUMN starts_at text"],
  ["banners", "ends_at", "ALTER TABLE banners ADD COLUMN ends_at text"],
  ["banners", "city_slugs", "ALTER TABLE banners ADD COLUMN city_slugs text NOT NULL DEFAULT ''"],
  ["coupons", "show_on_home", "ALTER TABLE coupons ADD COLUMN show_on_home integer NOT NULL DEFAULT 0"],
  ["coupons", "display_title", "ALTER TABLE coupons ADD COLUMN display_title text NOT NULL DEFAULT ''"],
  ["coupons", "description", "ALTER TABLE coupons ADD COLUMN description text NOT NULL DEFAULT ''"],
  ["coupons", "city_slugs", "ALTER TABLE coupons ADD COLUMN city_slugs text NOT NULL DEFAULT ''"],
  ["cities", "eta_config", "ALTER TABLE cities ADD COLUMN eta_config text NOT NULL DEFAULT ''"],
  ["pincodes", "lat", "ALTER TABLE pincodes ADD COLUMN lat real"],
  ["pincodes", "lon", "ALTER TABLE pincodes ADD COLUMN lon real"],
  ["orders", "drop_lat", "ALTER TABLE orders ADD COLUMN drop_lat real"],
  ["orders", "drop_lon", "ALTER TABLE orders ADD COLUMN drop_lon real"],
  ["orders", "drop_approximate", "ALTER TABLE orders ADD COLUMN drop_approximate integer NOT NULL DEFAULT 1"],
  ["orders", "offer_expires_at", "ALTER TABLE orders ADD COLUMN offer_expires_at text"],
  ["orders", "assignment_mode", "ALTER TABLE orders ADD COLUMN assignment_mode text NOT NULL DEFAULT ''"],
  ["orders", "assignment_attempt", "ALTER TABLE orders ADD COLUMN assignment_attempt integer NOT NULL DEFAULT 0"],
  ["orders", "assignment_distance_km", "ALTER TABLE orders ADD COLUMN assignment_distance_km real"],
  ["orders", "offered_at", "ALTER TABLE orders ADD COLUMN offered_at text"],
  ["orders", "accepted_at", "ALTER TABLE orders ADD COLUMN accepted_at text"],
  ["orders", "pickup_photo_url", "ALTER TABLE orders ADD COLUMN pickup_photo_url text NOT NULL DEFAULT ''"],
  ["orders", "delivered_at", "ALTER TABLE orders ADD COLUMN delivered_at text"],
  ["orders", "is_test", "ALTER TABLE orders ADD COLUMN is_test integer NOT NULL DEFAULT 0"],
  ["riders", "is_test", "ALTER TABLE riders ADD COLUMN is_test integer NOT NULL DEFAULT 0"],
  ["riders", "base_rate_paise", "ALTER TABLE riders ADD COLUMN base_rate_paise integer NOT NULL DEFAULT 0"],
  ["customers", "blocked", "ALTER TABLE customers ADD COLUMN blocked integer NOT NULL DEFAULT 0"],
  ["customers", "notes", "ALTER TABLE customers ADD COLUMN notes text NOT NULL DEFAULT ''"],
  ["customers", "city_id", "ALTER TABLE customers ADD COLUMN city_id integer"],
  ["coupons", "per_customer_limit", "ALTER TABLE coupons ADD COLUMN per_customer_limit integer"],
  ["cms_pages", "published", "ALTER TABLE cms_pages ADD COLUMN published integer NOT NULL DEFAULT 1"],
  ["products", "shade_picker", "ALTER TABLE products ADD COLUMN shade_picker TEXT NOT NULL DEFAULT ''"],
  ["products", "shade_required", "ALTER TABLE products ADD COLUMN shade_required INTEGER NOT NULL DEFAULT 0"],
  ["cart_items", "shade_id", "ALTER TABLE cart_items ADD COLUMN shade_id INTEGER"],
  ["cart_items", "shade_code", "ALTER TABLE cart_items ADD COLUMN shade_code TEXT NOT NULL DEFAULT ''"],
  ["cart_items", "shade_name", "ALTER TABLE cart_items ADD COLUMN shade_name TEXT NOT NULL DEFAULT ''"],
  ["cart_items", "shade_hex", "ALTER TABLE cart_items ADD COLUMN shade_hex TEXT NOT NULL DEFAULT ''"],
  ["order_items", "shade_code", "ALTER TABLE order_items ADD COLUMN shade_code TEXT NOT NULL DEFAULT ''"],
  ["order_items", "shade_name", "ALTER TABLE order_items ADD COLUMN shade_name TEXT NOT NULL DEFAULT ''"],
  ["order_items", "shade_hex", "ALTER TABLE order_items ADD COLUMN shade_hex TEXT NOT NULL DEFAULT ''"],
  ["ops_pick_lines", "shade_code", "ALTER TABLE ops_pick_lines ADD COLUMN shade_code TEXT NOT NULL DEFAULT ''"],
  ["ops_pick_lines", "shade_name", "ALTER TABLE ops_pick_lines ADD COLUMN shade_name TEXT NOT NULL DEFAULT ''"],
  ["ops_pick_lines", "shade_hex", "ALTER TABLE ops_pick_lines ADD COLUMN shade_hex TEXT NOT NULL DEFAULT ''"],
  ["customer_addresses", "name", "ALTER TABLE customer_addresses ADD COLUMN name text NOT NULL DEFAULT ''"],
  ["customer_addresses", "phone", "ALTER TABLE customer_addresses ADD COLUMN phone text NOT NULL DEFAULT ''"],
  ["customer_addresses", "city", "ALTER TABLE customer_addresses ADD COLUMN city text NOT NULL DEFAULT ''"],
  ["customer_addresses", "lat", "ALTER TABLE customer_addresses ADD COLUMN lat real"],
  ["customer_addresses", "lon", "ALTER TABLE customer_addresses ADD COLUMN lon real"],
  ["customer_addresses", "is_default", "ALTER TABLE customer_addresses ADD COLUMN is_default integer NOT NULL DEFAULT 0"],
  ["customer_addresses", "last_used_at", "ALTER TABLE customer_addresses ADD COLUMN last_used_at text"],
  ["customer_addresses", "updated_at", "ALTER TABLE customer_addresses ADD COLUMN updated_at text NOT NULL DEFAULT ''"],
  ["customer_addresses", "deleted_at", "ALTER TABLE customer_addresses ADD COLUMN deleted_at text"],
  ["orders", "cod_collected_paise", "ALTER TABLE orders ADD COLUMN cod_collected_paise integer"],
  ["orders", "cod_collected_at", "ALTER TABLE orders ADD COLUMN cod_collected_at text"],
  ["orders", "cod_collected_rider_id", "ALTER TABLE orders ADD COLUMN cod_collected_rider_id integer"],
  ["orders", "cod_mismatch", "ALTER TABLE orders ADD COLUMN cod_mismatch integer NOT NULL DEFAULT 0"],
  ["orders", "pod_otp_sealed", "ALTER TABLE orders ADD COLUMN pod_otp_sealed text NOT NULL DEFAULT ''"],
  ["orders", "pod_otp_attempts", "ALTER TABLE orders ADD COLUMN pod_otp_attempts integer NOT NULL DEFAULT 0"],
  ["orders", "pod_otp_locked_until", "ALTER TABLE orders ADD COLUMN pod_otp_locked_until text"],
  ["orders", "handed_over_at", "ALTER TABLE orders ADD COLUMN handed_over_at text"],
  ["orders", "handed_over_rider_id", "ALTER TABLE orders ADD COLUMN handed_over_rider_id integer"],
  ["orders", "stock_deducted", "ALTER TABLE orders ADD COLUMN stock_deducted integer NOT NULL DEFAULT 0"],
  ["orders", "idempotency_key", "ALTER TABLE orders ADD COLUMN idempotency_key text"],
  ["orders", "checkout_fingerprint", "ALTER TABLE orders ADD COLUMN checkout_fingerprint text NOT NULL DEFAULT ''"],
  ["orders", "handed_over_staff_id", "ALTER TABLE orders ADD COLUMN handed_over_staff_id integer"],
  ["orders", "handed_over_staff_name", "ALTER TABLE orders ADD COLUMN handed_over_staff_name text NOT NULL DEFAULT ''"],
  ["orders", "handed_over_staff_kind", "ALTER TABLE orders ADD COLUMN handed_over_staff_kind text NOT NULL DEFAULT ''"],
  ["orders", "public_token_expires_at", "ALTER TABLE orders ADD COLUMN public_token_expires_at text"],
  ["order_items", "hsn", "ALTER TABLE order_items ADD COLUMN hsn text NOT NULL DEFAULT ''"],
  ["order_items", "discount_paise", "ALTER TABLE order_items ADD COLUMN discount_paise integer NOT NULL DEFAULT 0"],
  ["orders", "purchase_event_at", "ALTER TABLE orders ADD COLUMN purchase_event_at text"],
  ["orders", "unloading_note", "ALTER TABLE orders ADD COLUMN unloading_note text NOT NULL DEFAULT ''"],
  ["partner_payouts", "idempotency_key", "ALTER TABLE partner_payouts ADD COLUMN idempotency_key text"],
  ["orders", "wallet_paid_paise", "ALTER TABLE orders ADD COLUMN wallet_paid_paise integer NOT NULL DEFAULT 0"],
  ["orders", "promised_eta_at", "ALTER TABLE orders ADD COLUMN promised_eta_at text"],
  ["orders", "delivery_fee_waived_paise", "ALTER TABLE orders ADD COLUMN delivery_fee_waived_paise integer NOT NULL DEFAULT 0"],
  ["orders", "delivery_fee_waiver_reason", "ALTER TABLE orders ADD COLUMN delivery_fee_waiver_reason text NOT NULL DEFAULT ''"],
  ["orders", "delivery_fee_waived_at", "ALTER TABLE orders ADD COLUMN delivery_fee_waived_at text"],
  ["orders", "delivery_fee_original_paise", "ALTER TABLE orders ADD COLUMN delivery_fee_original_paise integer"],
  ["orders", "delivery_fee_waiver_wallet_paise", "ALTER TABLE orders ADD COLUMN delivery_fee_waiver_wallet_paise integer NOT NULL DEFAULT 0"],
  ["orders", "delivery_fee_waiver_wallet_paid_reduced_paise", "ALTER TABLE orders ADD COLUMN delivery_fee_waiver_wallet_paid_reduced_paise integer NOT NULL DEFAULT 0"],
  ["orders", "delivery_fee_waiver_reversed_at", "ALTER TABLE orders ADD COLUMN delivery_fee_waiver_reversed_at text"],
  ["orders", "cancel_reason_code", "ALTER TABLE orders ADD COLUMN cancel_reason_code text NOT NULL DEFAULT ''"],
  ["orders", "cancel_reason_text", "ALTER TABLE orders ADD COLUMN cancel_reason_text text NOT NULL DEFAULT ''"],
  ["orders", "cancel_comment", "ALTER TABLE orders ADD COLUMN cancel_comment text NOT NULL DEFAULT ''"],
  ["orders", "return_to_warehouse", "ALTER TABLE orders ADD COLUMN return_to_warehouse integer NOT NULL DEFAULT 0"],
  ["orders", "return_to_warehouse_status", "ALTER TABLE orders ADD COLUMN return_to_warehouse_status text NOT NULL DEFAULT ''"],
  ["orders", "extra_rider_fee_paise", "ALTER TABLE orders ADD COLUMN extra_rider_fee_paise integer NOT NULL DEFAULT 0"],
  ["orders", "extra_rider_fee_kind", "ALTER TABLE orders ADD COLUMN extra_rider_fee_kind text NOT NULL DEFAULT ''"],
  ["orders", "exchange_of_order_id", "ALTER TABLE orders ADD COLUMN exchange_of_order_id integer"],
  ["orders", "exchange_of_item_id", "ALTER TABLE orders ADD COLUMN exchange_of_item_id integer"],
  ["kaarigar_ledger", "status", "ALTER TABLE kaarigar_ledger ADD COLUMN status text NOT NULL DEFAULT 'approved'"],
  ["carts", "kaarigar_code", "ALTER TABLE carts ADD COLUMN kaarigar_code text NOT NULL DEFAULT ''"],
  ["carts", "kaarigar_quote_token", "ALTER TABLE carts ADD COLUMN kaarigar_quote_token text NOT NULL DEFAULT ''"],
  ["orders", "kaarigar_partner_id", "ALTER TABLE orders ADD COLUMN kaarigar_partner_id integer"],
  ["orders", "kaarigar_code", "ALTER TABLE orders ADD COLUMN kaarigar_code text NOT NULL DEFAULT ''"],
  ["orders", "kaarigar_quote_id", "ALTER TABLE orders ADD COLUMN kaarigar_quote_id integer"],
  ["orders", "kaarigar_discount_paise", "ALTER TABLE orders ADD COLUMN kaarigar_discount_paise integer NOT NULL DEFAULT 0"],
  ["orders", "kaarigar_attribution", "ALTER TABLE orders ADD COLUMN kaarigar_attribution text NOT NULL DEFAULT ''"],
];

const BACKFILL_MARKER = "saved_addresses_backfill_v1";

const TABLES = [
  `CREATE TABLE IF NOT EXISTS custom_requests (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    city_id integer NOT NULL,
    customer_id integer,
    name text NOT NULL DEFAULT '',
    phone text NOT NULL DEFAULT '',
    pincode text NOT NULL DEFAULT '',
    body text NOT NULL,
    status text NOT NULL DEFAULT 'open',
    created_at text NOT NULL,
    FOREIGN KEY (city_id) REFERENCES cities(id)
  )`,
  `CREATE INDEX IF NOT EXISTS custom_requests_city ON custom_requests (city_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS rider_offers (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    order_id integer NOT NULL,
    rider_id integer NOT NULL,
    attempt integer NOT NULL,
    distance_km real,
    mode text NOT NULL,
    offered_at text NOT NULL,
    expires_at text,
    outcome text NOT NULL DEFAULT 'pending',
    reason text NOT NULL DEFAULT '',
    resolved_at text,
    FOREIGN KEY (order_id) REFERENCES orders(id),
    FOREIGN KEY (rider_id) REFERENCES riders(id)
  )`,
  `CREATE INDEX IF NOT EXISTS rider_offers_order ON rider_offers (order_id, id)`,
  `CREATE TABLE IF NOT EXISTS product_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    brand TEXT NOT NULL DEFAULT '',
    axes TEXT NOT NULL DEFAULT '[]'
  )`,
  `CREATE TABLE IF NOT EXISTS product_group_members (
    group_id INTEGER NOT NULL REFERENCES product_groups(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL UNIQUE REFERENCES products(id) ON DELETE CASCADE,
    options TEXT NOT NULL DEFAULT '{}',
    swatch_hex TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (group_id, product_id)
  )`,
  `CREATE TABLE IF NOT EXISTS paint_shades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    brand TEXT NOT NULL DEFAULT 'Asian Paints',
    catalog TEXT NOT NULL DEFAULT 'asian_paints_tint',
    shade_code TEXT NOT NULL,
    shade_name TEXT NOT NULL,
    hex TEXT NOT NULL DEFAULT '',
    family TEXT NOT NULL DEFAULT '',
    popular INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    UNIQUE (brand, catalog, shade_code)
  )`,
  `CREATE TABLE IF NOT EXISTS paint_shade_prices (
    product_id INTEGER NOT NULL,
    shade_id INTEGER NOT NULL,
    price_paise INTEGER NOT NULL,
    compare_paise INTEGER,
    available INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (product_id, shade_id)
  )`,
  `CREATE TABLE IF NOT EXISTS customer_addresses (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    customer_id integer NOT NULL,
    label text NOT NULL DEFAULT '',
    name text NOT NULL DEFAULT '',
    phone text NOT NULL DEFAULT '',
    line text NOT NULL,
    area text NOT NULL DEFAULT '',
    pincode text NOT NULL DEFAULT '',
    landmark text NOT NULL DEFAULT '',
    city_id integer,
    city text NOT NULL DEFAULT '',
    lat real,
    lon real,
    is_default integer NOT NULL DEFAULT 0,
    last_used_at text,
    deleted_at text,
    created_at text NOT NULL,
    updated_at text NOT NULL DEFAULT '',
    FOREIGN KEY (customer_id) REFERENCES customers(id)
  )`,
  `CREATE INDEX IF NOT EXISTS customer_addresses_customer ON customer_addresses (customer_id)`,
  `CREATE TABLE IF NOT EXISTS fcm_push_tokens (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    token text NOT NULL UNIQUE,
    app text NOT NULL,
    platform text NOT NULL,
    transport text NOT NULL,
    device_id text NOT NULL,
    staff_id integer,
    rider_id integer,
    store_id integer NOT NULL DEFAULT 0,
    city_id integer NOT NULL DEFAULT 0,
    hooter_capable integer NOT NULL DEFAULT 1,
    channels text NOT NULL DEFAULT '[]',
    app_version text NOT NULL DEFAULT '',
    created_at text NOT NULL,
    updated_at text NOT NULL
  )`,
  `DROP INDEX IF EXISTS fcm_push_tokens_app_device`,
  `CREATE UNIQUE INDEX IF NOT EXISTS fcm_push_tokens_admin_account_device ON fcm_push_tokens (staff_id, device_id) WHERE app = 'admin' AND staff_id IS NOT NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS fcm_push_tokens_rider_account_device ON fcm_push_tokens (rider_id, device_id) WHERE app = 'rider' AND rider_id IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS fcm_push_tokens_staff ON fcm_push_tokens (staff_id)`,
  `CREATE INDEX IF NOT EXISTS fcm_push_tokens_rider ON fcm_push_tokens (rider_id)`,
  `CREATE TABLE IF NOT EXISTS order_refunds (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    order_id integer NOT NULL,
    amount_paise integer NOT NULL,
    reason text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT 'recorded',
    actor text NOT NULL DEFAULT '',
    staff_id integer,
    idempotency_key text NOT NULL,
    detail text NOT NULL DEFAULT '',
    created_at text NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(id)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS order_refunds_idempotency ON order_refunds (idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS order_refunds_order ON order_refunds (order_id, id)`,
  `CREATE TABLE IF NOT EXISTS pod_otp_attempt_log (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    order_id integer NOT NULL,
    actor text NOT NULL DEFAULT '',
    ok integer NOT NULL DEFAULT 0,
    result text NOT NULL DEFAULT '',
    created_at text NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS pod_otp_attempt_log_order ON pod_otp_attempt_log (order_id, id)`,
  `CREATE TABLE IF NOT EXISTS wallet_accounts (
    customer_id integer PRIMARY KEY NOT NULL,
    balance_paise integer NOT NULL DEFAULT 0,
    updated_at text NOT NULL,
    FOREIGN KEY (customer_id) REFERENCES customers(id)
  )`,
  `CREATE TABLE IF NOT EXISTS wallet_ledger (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    customer_id integer NOT NULL,
    type text NOT NULL,
    amount_paise integer NOT NULL,
    reason text NOT NULL,
    order_id integer,
    refund_id integer,
    return_id integer,
    note text NOT NULL DEFAULT '',
    created_by integer,
    idempotency_key text NOT NULL,
    created_at text NOT NULL,
    balance_after integer NOT NULL,
    FOREIGN KEY (customer_id) REFERENCES customers(id)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS wallet_ledger_idempotency ON wallet_ledger (idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS wallet_ledger_customer ON wallet_ledger (customer_id, id)`,
  `CREATE INDEX IF NOT EXISTS wallet_ledger_order ON wallet_ledger (order_id, id)`,
  `CREATE TABLE IF NOT EXISTS order_cancel_requests (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    order_id integer NOT NULL,
    reason_code text NOT NULL,
    reason_text text NOT NULL DEFAULT '',
    comment text NOT NULL DEFAULT '',
    outcome text NOT NULL,
    guidance text NOT NULL DEFAULT '',
    rider_fee_paise integer NOT NULL DEFAULT 0,
    created_at text NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(id)
  )`,
  `CREATE INDEX IF NOT EXISTS order_cancel_requests_order ON order_cancel_requests (order_id, id)`,
  `CREATE INDEX IF NOT EXISTS order_cancel_requests_reason ON order_cancel_requests (reason_code, created_at)`,
  `CREATE TABLE IF NOT EXISTS order_exchanges (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    order_id integer NOT NULL,
    return_id integer,
    rider_fee_paise integer NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'open',
    note text NOT NULL DEFAULT '',
    created_at text NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(id)
  )`,
  `CREATE INDEX IF NOT EXISTS order_exchanges_order ON order_exchanges (order_id, id)`,
  `CREATE TABLE IF NOT EXISTS order_address_changes (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    order_id integer NOT NULL,
    old_address_line text NOT NULL,
    old_area text NOT NULL DEFAULT '',
    old_landmark text NOT NULL DEFAULT '',
    old_pincode text NOT NULL,
    new_address_line text NOT NULL,
    new_area text NOT NULL DEFAULT '',
    new_landmark text NOT NULL DEFAULT '',
    new_pincode text NOT NULL,
    rider_fee_paise integer NOT NULL DEFAULT 0,
    created_at text NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(id)
  )`,
  `CREATE INDEX IF NOT EXISTS order_address_changes_order ON order_address_changes (order_id, id)`,
  `CREATE TABLE IF NOT EXISTS return_cases (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    order_id integer NOT NULL,
    order_item_id integer,
    customer_id integer,
    support_case_id integer,
    kind text NOT NULL,
    reason_code text NOT NULL,
    reason_text text NOT NULL DEFAULT '',
    qty integer NOT NULL DEFAULT 1,
    photo_url text NOT NULL DEFAULT '',
    delivered_at text,
    window_hours integer NOT NULL DEFAULT 0,
    within_window integer NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'open',
    qc_status text NOT NULL DEFAULT 'pending',
    exchange_order_id integer,
    rider_fee_paise integer NOT NULL DEFAULT 0,
    price_diff_paise integer NOT NULL DEFAULT 0,
    wallet_refund_paise integer NOT NULL DEFAULT 0,
    created_at text NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(id)
  )`,
  `CREATE INDEX IF NOT EXISTS return_cases_order ON return_cases (order_id, id)`,
  `CREATE TABLE IF NOT EXISTS return_attempts (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    order_id integer NOT NULL,
    order_item_id integer,
    customer_id integer,
    reason_code text NOT NULL,
    reason_text text NOT NULL DEFAULT '',
    delivered_at text,
    window_hours integer NOT NULL DEFAULT 0,
    note text NOT NULL DEFAULT '',
    created_at text NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(id)
  )`,
  `CREATE INDEX IF NOT EXISTS return_attempts_order ON return_attempts (order_id, id)`,
  `CREATE TABLE IF NOT EXISTS kaarigar_quotes (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    partner_id integer NOT NULL,
    token text NOT NULL,
    customer_name text NOT NULL DEFAULT '',
    customer_phone text NOT NULL DEFAULT '',
    site_note text NOT NULL DEFAULT '',
    city_id integer,
    status text NOT NULL DEFAULT 'sent',
    expires_at text NOT NULL,
    opened_at text,
    ordered_at text,
    order_id integer,
    created_at text NOT NULL,
    updated_at text NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS kaarigar_quotes_token ON kaarigar_quotes (token)`,
  `CREATE INDEX IF NOT EXISTS kaarigar_quotes_partner ON kaarigar_quotes (partner_id, id)`,
  `CREATE TABLE IF NOT EXISTS kaarigar_quote_items (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    quote_id integer NOT NULL,
    variant_id integer NOT NULL,
    product_id integer NOT NULL,
    qty integer NOT NULL,
    shade_id integer,
    shade_code text NOT NULL DEFAULT '',
    shade_name text NOT NULL DEFAULT '',
    shade_hex text NOT NULL DEFAULT '',
    name text NOT NULL DEFAULT '',
    unit_paise integer NOT NULL DEFAULT 0,
    mrp_paise integer
  )`,
  `CREATE INDEX IF NOT EXISTS kaarigar_quote_items_quote ON kaarigar_quote_items (quote_id, id)`,
];

function columnNames(sqlite: Database.Database, table: string): Set<string> {
  const rows = sqlite.pragma(`table_info(${table})`) as { name: string }[];
  return new Set(rows.map((row) => row.name));
}

function tableExists(sqlite: Database.Database, table: string): boolean {
  const row = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) as { name: string } | undefined;
  return Boolean(row);
}

function markerDone(sqlite: Database.Database, key: string): boolean {
  if (!tableExists(sqlite, "settings")) return false;
  const row = sqlite.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  return row?.value === "done";
}

function setMarker(sqlite: Database.Database, key: string): void {
  if (!tableExists(sqlite, "settings")) return;
  sqlite.prepare("INSERT INTO settings (key, value) VALUES (?, 'done') ON CONFLICT(key) DO UPDATE SET value = 'done'").run(key);
}

/** Idempotent: customers with no saved address get one from their latest order. */
export function backfillSavedAddresses(sqlite: Database.Database): void {
  if (!tableExists(sqlite, "customer_addresses") || !tableExists(sqlite, "orders")) return;
  const cols = columnNames(sqlite, "customer_addresses");
  if (!cols.has("is_default") || !cols.has("updated_at") || !cols.has("name") || !cols.has("lon")) return;
  const orderCols = columnNames(sqlite, "orders");
  const customers = sqlite
    .prepare(
      `SELECT o.customer_id as customerId
       FROM orders o
       WHERE o.customer_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM customer_addresses a WHERE a.customer_id = o.customer_id)
       GROUP BY o.customer_id`,
    )
    .all() as { customerId: number }[];
  const latest = sqlite.prepare(
    `SELECT guest_name as name, guest_phone as phone, address_line as line, area, landmark, pincode, city_id as cityId,
            ${orderCols.has("drop_lat") ? "drop_lat" : "NULL"} as lat, ${orderCols.has("drop_lon") ? "drop_lon" : "NULL"} as lon, created_at as createdAt
     FROM orders WHERE customer_id = ? AND address_line != '' ORDER BY id DESC LIMIT 1`,
  );
  const customer = sqlite.prepare("SELECT name, phone FROM customers WHERE id = ?");
  const cityName = tableExists(sqlite, "cities") ? sqlite.prepare("SELECT name FROM cities WHERE id = ?") : null;
  const insert = sqlite.prepare(
    `INSERT INTO customer_addresses
      (customer_id, label, name, phone, line, area, pincode, landmark, city_id, city, lat, lon, is_default, last_used_at, created_at, updated_at)
     VALUES (?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
  );
  for (const row of customers) {
    const order = latest.get(row.customerId) as
      | { name: string; phone: string; line: string; area: string; landmark: string; pincode: string; cityId: number; lat: number | null; lon: number | null; createdAt: string }
      | undefined;
    if (!order || order.line.trim().length < 4) continue;
    const profile = customer.get(row.customerId) as { name: string; phone: string } | undefined;
    const city = cityName ? ((cityName.get(order.cityId) as { name: string } | undefined)?.name || "") : "";
    const stamp = order.createdAt || new Date().toISOString();
    insert.run(
      row.customerId,
      order.name || profile?.name || "",
      order.phone || profile?.phone || "",
      order.line,
      order.area || "",
      order.pincode || "",
      order.landmark || "",
      order.cityId,
      city,
      order.lat,
      order.lon,
      stamp,
      stamp,
      stamp,
    );
  }
  sqlite.exec(`UPDATE customer_addresses SET name = COALESCE(NULLIF(name, ''), (SELECT name FROM customers WHERE customers.id = customer_addresses.customer_id), '')
    WHERE name IS NULL OR name = ''`);
  sqlite.exec(`UPDATE customer_addresses SET phone = COALESCE(NULLIF(phone, ''), (SELECT phone FROM customers WHERE customers.id = customer_addresses.customer_id), '')
    WHERE phone IS NULL OR phone = ''`);
  sqlite.exec(`UPDATE customer_addresses SET is_default = 1 WHERE id IN (
    SELECT MIN(id) FROM customer_addresses a
    WHERE ${cols.has("deleted_at") ? "(a.deleted_at IS NULL OR a.deleted_at = '') AND" : ""} NOT EXISTS (
      SELECT 1 FROM customer_addresses b
      WHERE b.customer_id = a.customer_id AND b.is_default = 1
        ${cols.has("deleted_at") ? "AND (b.deleted_at IS NULL OR b.deleted_at = '')" : ""}
    )
    GROUP BY customer_id
  )`);
  mergeDuplicateAddresses(sqlite);
}

function addressKey(line: string, pincode: string): string {
  const normalized = line.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
  return `${normalized}|${String(pincode || "").replace(/\D/g, "").slice(0, 6)}`;
}

/** Keep one row per customer + normalised address line + pincode. Safe to run twice. */
export function mergeDuplicateAddresses(sqlite: Database.Database): void {
  if (!tableExists(sqlite, "customer_addresses")) return;
  const cols = columnNames(sqlite, "customer_addresses");
  const rows = sqlite.prepare(`SELECT id, customer_id as customerId, line, pincode, is_default as isDefault, last_used_at as lastUsedAt FROM customer_addresses ${cols.has("deleted_at") ? "WHERE deleted_at IS NULL OR deleted_at = ''" : ""} ORDER BY id`).all() as {
    id: number;
    customerId: number;
    line: string;
    pincode: string;
    isDefault: number;
    lastUsedAt: string | null;
  }[];
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = `${row.customerId}|${addressKey(row.line, row.pincode)}`;
    const list = groups.get(key) || [];
    list.push(row);
    groups.set(key, list);
  }
  const remove = sqlite.prepare("DELETE FROM customer_addresses WHERE id = ?");
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const keep = [...list].sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || String(b.lastUsedAt || "").localeCompare(String(a.lastUsedAt || "")) || a.id - b.id)[0];
    for (const row of list) {
      if (row.id !== keep.id) remove.run(row.id);
    }
    if (list.some((row) => row.isDefault)) sqlite.prepare("UPDATE customer_addresses SET is_default = 1 WHERE id = ?").run(keep.id);
  }
}

/** Idempotent columns and tables added after phase 2. Safe on every boot. */
export function ensureAdditive(sqlite: Database.Database): void {
  sqlite.exec("BEGIN");
  try {
    const addressFeatureReady =
      tableExists(sqlite, "customer_addresses") &&
      columnNames(sqlite, "customer_addresses").has("is_default") &&
      columnNames(sqlite, "customer_addresses").has("updated_at");
    for (const [table, name, statement] of COLUMNS) {
      if (!tableExists(sqlite, table)) continue;
      if (!columnNames(sqlite, table).has(name)) sqlite.exec(statement);
    }
    if (tableExists(sqlite, "riders") && tableExists(sqlite, "orders")) {
      for (const statement of TABLES) sqlite.exec(statement);
    } else if (tableExists(sqlite, "cities")) {
      sqlite.exec(TABLES[0]);
      sqlite.exec(TABLES[1]);
    }
    if (tableExists(sqlite, "staff") && tableExists(sqlite, "riders")) {
      sqlite.exec(TABLES[10]);
      sqlite.exec(TABLES[11]);
      sqlite.exec(TABLES[12]);
      sqlite.exec(TABLES[13]);
      sqlite.exec(TABLES[14]);
      sqlite.exec(TABLES[15]);
    }
    if (tableExists(sqlite, "products")) {
      sqlite.exec(TABLES[4]);
      sqlite.exec(TABLES[5]);
      sqlite.exec(TABLES[6]);
      sqlite.exec(TABLES[7]);
    }
    if (tableExists(sqlite, "cart_items") && columnNames(sqlite, "cart_items").has("shade_code")) {
      sqlite.exec("DROP INDEX IF EXISTS cart_variant");
      sqlite.exec("CREATE UNIQUE INDEX IF NOT EXISTS cart_variant_shade ON cart_items (cart_id, variant_id, shade_code)");
    }
    if (tableExists(sqlite, "variants")) {
      sqlite.exec("CREATE INDEX IF NOT EXISTS variants_product_id ON variants (product_id)");
    }
    if (tableExists(sqlite, "orders")) {
      sqlite.exec(TABLES[16]);
      sqlite.exec(TABLES[17]);
      sqlite.exec(TABLES[18]);
      sqlite.exec(TABLES[19]);
      sqlite.exec(TABLES[20]);
      sqlite.exec("CREATE INDEX IF NOT EXISTS orders_store_status_id ON orders (store_id, status, id)");
      sqlite.exec("CREATE INDEX IF NOT EXISTS orders_city_status_id ON orders (city_id, status, id)");
      sqlite.exec("CREATE INDEX IF NOT EXISTS orders_updated_at ON orders (updated_at)");
      if (columnNames(sqlite, "orders").has("delivery_rider_id")) {
        sqlite.exec("CREATE INDEX IF NOT EXISTS orders_rider_delivery ON orders (delivery_rider_id, delivery_status)");
      }
    }
    if (tableExists(sqlite, "order_items")) {
      sqlite.exec("CREATE INDEX IF NOT EXISTS order_items_order_id ON order_items (order_id)");
    }
    if (tableExists(sqlite, "rider_offers")) {
      sqlite.exec("CREATE INDEX IF NOT EXISTS rider_offers_rider_order ON rider_offers (rider_id, order_id)");
    }
    if (tableExists(sqlite, "pincodes") && columnNames(sqlite, "pincodes").has("lat")) seedPincodeCentres(sqlite);
    if (tableExists(sqlite, "customers")) {
      sqlite.exec(TABLES[8]);
      sqlite.exec(TABLES[9]);
      sqlite.exec(TABLES[21]);
      sqlite.exec(TABLES[22]);
      sqlite.exec(TABLES[23]);
      sqlite.exec(TABLES[24]);
      sqlite.exec(TABLES[25]);
    }
    if (tableExists(sqlite, "settings")) {
      sqlite.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('wallet_enabled', 'true')").run();
      sqlite.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('late_fee_waiver_enabled', 'true')").run();
      sqlite.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('late_fee_waiver_grace_min', '0')").run();
      sqlite.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('return_damage_window_hours', '12')").run();
      sqlite.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('return_change_of_mind_window_hours', '72')").run();
      sqlite.prepare("UPDATE settings SET value = '72' WHERE key = 'return_change_of_mind_window_hours' AND value = '24'").run();
    }
    if (tableExists(sqlite, "orders")) {
      sqlite.exec(`CREATE TABLE IF NOT EXISTS delivery_fee_adjustments (
        id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
        order_id integer NOT NULL,
        kind text NOT NULL,
        amount_paise integer NOT NULL,
        reason text NOT NULL,
        note text NOT NULL DEFAULT '',
        staff_id integer,
        wallet_credited_paise integer NOT NULL DEFAULT 0,
        wallet_paid_reduced_paise integer NOT NULL DEFAULT 0,
        previous_total_paise integer NOT NULL DEFAULT 0,
        next_total_paise integer NOT NULL DEFAULT 0,
        created_at text NOT NULL
      )`);
      sqlite.exec("CREATE INDEX IF NOT EXISTS delivery_fee_adjustments_order ON delivery_fee_adjustments (order_id, id)");
    }
    if (tableExists(sqlite, "customer_addresses") && columnNames(sqlite, "customer_addresses").has("updated_at")) {
      sqlite.exec("UPDATE customer_addresses SET updated_at = created_at WHERE updated_at IS NULL OR updated_at = ''");
      // Historical backfill runs once, and only when this feature is first added.
      // A later boot must not restore addresses the customer deleted.
      if (!markerDone(sqlite, BACKFILL_MARKER)) {
        if (!addressFeatureReady) backfillSavedAddresses(sqlite);
        setMarker(sqlite, BACKFILL_MARKER);
      }
      mergeDuplicateAddresses(sqlite);
    }
    sqlite.exec("COMMIT");
  } catch (error) {
    sqlite.exec("ROLLBACK");
    throw error;
  }
}
