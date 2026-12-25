CREATE TABLE IF NOT EXISTS product_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT '',
  axes TEXT NOT NULL DEFAULT '[]'
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS product_group_members (
  group_id INTEGER NOT NULL REFERENCES product_groups(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL UNIQUE REFERENCES products(id) ON DELETE CASCADE,
  options TEXT NOT NULL DEFAULT '{}',
  swatch_hex TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (group_id, product_id)
);
