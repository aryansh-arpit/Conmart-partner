-- Single stock: storefront inventory (variant_id, store_id) is the only quantity.
-- This table records manual reconciliation runs. It does not read or write inventory or ops_stock.
CREATE TABLE `ops_stock_reconcile_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`mode` text NOT NULL,
	`summary` text NOT NULL DEFAULT '',
	`created_at` text NOT NULL
);
