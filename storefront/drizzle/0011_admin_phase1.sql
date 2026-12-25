-- Admin phase 1. Additive only: new nullable columns and one log table.
-- Does not update existing product, category, inventory, or order rows.
ALTER TABLE `products` ADD `deleted_at` text;
--> statement-breakpoint
ALTER TABLE `products` ADD `min_order_qty` integer;
--> statement-breakpoint
ALTER TABLE `products` ADD `max_order_qty` integer;
--> statement-breakpoint
ALTER TABLE `orders` ADD `invoice_number` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD `invoice_issued_at` text;
--> statement-breakpoint
ALTER TABLE `cities` ADD `state_code` text;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `orders_invoice_number` ON `orders` (`invoice_number`) WHERE `invoice_number` IS NOT NULL AND `invoice_number` != '';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `admin_import_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`staff_id` integer,
	`store_id` integer,
	`city_id` integer,
	`filename` text NOT NULL DEFAULT '',
	`status` text NOT NULL DEFAULT 'preview',
	`created_count` integer NOT NULL DEFAULT 0,
	`updated_count` integer NOT NULL DEFAULT 0,
	`error_count` integer NOT NULL DEFAULT 0,
	`summary` text NOT NULL DEFAULT '',
	`payload` text NOT NULL DEFAULT '',
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `admin_import_runs_created` ON `admin_import_runs` (`created_at`);
