-- Kaarigar quote links, cart/order attribution, and commission status. Additive only.
-- Existing kaarigar_partners, kaarigar_ledger, coupons, and payouts stay in place.

ALTER TABLE `kaarigar_ledger` ADD `status` text NOT NULL DEFAULT 'approved';
--> statement-breakpoint
ALTER TABLE `carts` ADD `kaarigar_code` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `carts` ADD `kaarigar_quote_token` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `orders` ADD `kaarigar_partner_id` integer;
--> statement-breakpoint
ALTER TABLE `orders` ADD `kaarigar_code` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `orders` ADD `kaarigar_quote_id` integer;
--> statement-breakpoint
ALTER TABLE `orders` ADD `kaarigar_discount_paise` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `orders` ADD `kaarigar_attribution` text NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `kaarigar_quotes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`partner_id` integer NOT NULL,
	`token` text NOT NULL,
	`customer_name` text NOT NULL DEFAULT '',
	`customer_phone` text NOT NULL DEFAULT '',
	`site_note` text NOT NULL DEFAULT '',
	`city_id` integer,
	`status` text NOT NULL DEFAULT 'sent',
	`expires_at` text NOT NULL,
	`opened_at` text,
	`ordered_at` text,
	`order_id` integer,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`partner_id`) REFERENCES `kaarigar_partners`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `kaarigar_quotes_token` ON `kaarigar_quotes` (`token`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `kaarigar_quotes_partner` ON `kaarigar_quotes` (`partner_id`, `id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `kaarigar_quote_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`quote_id` integer NOT NULL,
	`variant_id` integer NOT NULL,
	`product_id` integer NOT NULL,
	`qty` integer NOT NULL,
	`shade_id` integer,
	`shade_code` text NOT NULL DEFAULT '',
	`shade_name` text NOT NULL DEFAULT '',
	`shade_hex` text NOT NULL DEFAULT '',
	`name` text NOT NULL DEFAULT '',
	`unit_paise` integer NOT NULL DEFAULT 0,
	`mrp_paise` integer,
	FOREIGN KEY (`quote_id`) REFERENCES `kaarigar_quotes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `kaarigar_quote_items_quote` ON `kaarigar_quote_items` (`quote_id`, `id`);
--> statement-breakpoint
UPDATE `kaarigar_ledger` SET `status` = 'paid' WHERE `kind` = 'payout';
--> statement-breakpoint
UPDATE `kaarigar_ledger` SET `status` = 'approved' WHERE `kind` = 'commission' AND (`status` IS NULL OR `status` = '' OR `status` = 'approved');
