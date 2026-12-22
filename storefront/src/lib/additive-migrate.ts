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
];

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
];

function columnNames(sqlite: Database.Database, table: string): Set<string> {
  const rows = sqlite.pragma(`table_info(${table})`) as { name: string }[];
  return new Set(rows.map((row) => row.name));
}

function tableExists(sqlite: Database.Database, table: string): boolean {
  const row = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) as { name: string } | undefined;
  return Boolean(row);
}

/** Idempotent columns and tables added after phase 2. Safe on every boot. */
export function ensureAdditive(sqlite: Database.Database): void {
  sqlite.exec("BEGIN");
  try {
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
      sqlite.exec(TABLES[8]);
      sqlite.exec(TABLES[9]);
      sqlite.exec(TABLES[10]);
      sqlite.exec(TABLES[11]);
      sqlite.exec(TABLES[12]);
      sqlite.exec(TABLES[13]);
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
    sqlite.exec("COMMIT");
  } catch (error) {
    sqlite.exec("ROLLBACK");
    throw error;
  }
}
