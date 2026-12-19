CREATE TABLE IF NOT EXISTS paint_shades (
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
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS paint_shade_prices (
  product_id INTEGER NOT NULL,
  shade_id INTEGER NOT NULL,
  price_paise INTEGER NOT NULL,
  compare_paise INTEGER,
  available INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (product_id, shade_id)
);
--> statement-breakpoint
ALTER TABLE products ADD COLUMN shade_picker TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE products ADD COLUMN shade_required INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE cart_items ADD COLUMN shade_id INTEGER;
--> statement-breakpoint
ALTER TABLE cart_items ADD COLUMN shade_code TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE cart_items ADD COLUMN shade_name TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE cart_items ADD COLUMN shade_hex TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
DROP INDEX IF EXISTS cart_variant;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS cart_variant_shade ON cart_items (cart_id, variant_id, shade_code);
--> statement-breakpoint
ALTER TABLE order_items ADD COLUMN shade_code TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE order_items ADD COLUMN shade_name TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE order_items ADD COLUMN shade_hex TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE ops_pick_lines ADD COLUMN shade_code TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE ops_pick_lines ADD COLUMN shade_name TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE ops_pick_lines ADD COLUMN shade_hex TEXT NOT NULL DEFAULT '';
