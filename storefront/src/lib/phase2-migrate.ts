import type Database from "better-sqlite3";

const TABLES = [
  `CREATE TABLE IF NOT EXISTS warehouses (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    city_id integer NOT NULL,
    name text NOT NULL,
    code text NOT NULL,
    address text NOT NULL DEFAULT '',
    lat real,
    lon real,
    pincodes text NOT NULL DEFAULT '',
    zones text NOT NULL DEFAULT '',
    active integer NOT NULL DEFAULT 1,
    created_at text NOT NULL,
    FOREIGN KEY (city_id) REFERENCES cities(id)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS warehouses_code ON warehouses (code)`,
  `CREATE INDEX IF NOT EXISTS warehouses_city ON warehouses (city_id)`,
  `CREATE TABLE IF NOT EXISTS warehouse_inventory (
    warehouse_id integer NOT NULL,
    product_id integer NOT NULL,
    stock_qty integer NOT NULL DEFAULT 0,
    low_stock_threshold integer NOT NULL DEFAULT 5,
    updated_at text NOT NULL,
    PRIMARY KEY (warehouse_id, product_id),
    FOREIGN KEY (warehouse_id) REFERENCES warehouses(id),
    FOREIGN KEY (product_id) REFERENCES products(id)
  )`,
  `CREATE TABLE IF NOT EXISTS riders (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    name text NOT NULL,
    phone text NOT NULL,
    pin_hash text NOT NULL,
    city_id integer,
    warehouse_id integer,
    vehicle_type text NOT NULL DEFAULT 'bike',
    max_load_kg integer NOT NULL DEFAULT 30,
    online integer NOT NULL DEFAULT 0,
    active integer NOT NULL DEFAULT 1,
    demo integer NOT NULL DEFAULT 0,
    last_lat real,
    last_lon real,
    last_ping_at text,
    created_at text NOT NULL,
    FOREIGN KEY (city_id) REFERENCES cities(id),
    FOREIGN KEY (warehouse_id) REFERENCES warehouses(id)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS riders_phone ON riders (phone)`,
  `CREATE INDEX IF NOT EXISTS riders_city ON riders (city_id)`,
  `CREATE TABLE IF NOT EXISTS rider_sessions (
    id text PRIMARY KEY NOT NULL,
    rider_id integer NOT NULL,
    expires_at text NOT NULL,
    created_at text NOT NULL,
    FOREIGN KEY (rider_id) REFERENCES riders(id)
  )`,
  `CREATE INDEX IF NOT EXISTS rider_sessions_rider ON rider_sessions (rider_id)`,
  `CREATE TABLE IF NOT EXISTS rider_locations (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    rider_id integer NOT NULL,
    lat real NOT NULL,
    lon real NOT NULL,
    accuracy_m real,
    source text NOT NULL DEFAULT 'gps',
    recorded_at text NOT NULL,
    FOREIGN KEY (rider_id) REFERENCES riders(id)
  )`,
  `CREATE INDEX IF NOT EXISTS rider_locations_rider ON rider_locations (rider_id, recorded_at)`,
  `CREATE TABLE IF NOT EXISTS delivery_events (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    order_id integer NOT NULL,
    rider_id integer,
    status text NOT NULL,
    note text NOT NULL DEFAULT '',
    actor text NOT NULL DEFAULT '',
    created_at text NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(id),
    FOREIGN KEY (rider_id) REFERENCES riders(id)
  )`,
  `CREATE INDEX IF NOT EXISTS delivery_events_order ON delivery_events (order_id, id)`,
  `CREATE TABLE IF NOT EXISTS partner_sync_log (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    kind text NOT NULL,
    direction text NOT NULL,
    ok integer NOT NULL,
    detail text NOT NULL DEFAULT '',
    payload_bytes integer NOT NULL DEFAULT 0,
    created_at text NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS partner_sync_log_created ON partner_sync_log (created_at)`,
  `CREATE TABLE IF NOT EXISTS push_tokens (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    token text NOT NULL,
    app text NOT NULL,
    platform text NOT NULL,
    city_slug text NOT NULL,
    customer_id integer,
    rider_id integer,
    created_at text NOT NULL,
    updated_at text NOT NULL,
    FOREIGN KEY (customer_id) REFERENCES customers(id),
    FOREIGN KEY (rider_id) REFERENCES riders(id)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS push_tokens_token ON push_tokens (token)`,
  `CREATE INDEX IF NOT EXISTS push_tokens_customer ON push_tokens (customer_id)`,
  `CREATE INDEX IF NOT EXISTS push_tokens_rider ON push_tokens (rider_id)`,
];

const ORDER_COLUMNS: [string, string][] = [
  ["warehouse_id", "ALTER TABLE orders ADD COLUMN warehouse_id integer"],
  ["delivery_rider_id", "ALTER TABLE orders ADD COLUMN delivery_rider_id integer"],
  ["delivery_status", "ALTER TABLE orders ADD COLUMN delivery_status text NOT NULL DEFAULT ''"],
  ["load_grams", "ALTER TABLE orders ADD COLUMN load_grams integer NOT NULL DEFAULT 0"],
  ["vehicle_class", "ALTER TABLE orders ADD COLUMN vehicle_class text NOT NULL DEFAULT ''"],
  ["failure_reason", "ALTER TABLE orders ADD COLUMN failure_reason text NOT NULL DEFAULT ''"],
  ["pod_photo_url", "ALTER TABLE orders ADD COLUMN pod_photo_url text NOT NULL DEFAULT ''"],
  ["pod_recipient", "ALTER TABLE orders ADD COLUMN pod_recipient text NOT NULL DEFAULT ''"],
  ["pod_note", "ALTER TABLE orders ADD COLUMN pod_note text NOT NULL DEFAULT ''"],
  ["pod_otp", "ALTER TABLE orders ADD COLUMN pod_otp text NOT NULL DEFAULT ''"],
  ["pod_verified_at", "ALTER TABLE orders ADD COLUMN pod_verified_at text"],
  ["eta_minutes", "ALTER TABLE orders ADD COLUMN eta_minutes integer"],
  ["delivered_at", "ALTER TABLE orders ADD COLUMN delivered_at text"],
];

function columnNames(sqlite: Database.Database, table: string): Set<string> {
  const rows = sqlite.pragma(`table_info(${table})`) as { name: string }[];
  return new Set(rows.map((row) => row.name));
}

function tableExists(sqlite: Database.Database, table: string): boolean {
  const row = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) as { name: string } | undefined;
  return Boolean(row);
}

/** Idempotent Phase 2 schema. Safe to run on every boot and on a populated Phase 1 database. */
export function ensurePhase2(sqlite: Database.Database): void {
  sqlite.exec("BEGIN");
  try {
    for (const statement of TABLES) sqlite.exec(statement);
    if (tableExists(sqlite, "orders")) {
      const have = columnNames(sqlite, "orders");
      for (const [name, statement] of ORDER_COLUMNS) {
        if (!have.has(name)) sqlite.exec(statement);
      }
    }
    sqlite.exec("COMMIT");
  } catch (error) {
    sqlite.exec("ROLLBACK");
    throw error;
  }
}
