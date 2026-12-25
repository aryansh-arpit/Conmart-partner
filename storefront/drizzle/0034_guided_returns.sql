-- Guided returns and change-of-mind exchanges. Additive.

ALTER TABLE `orders` ADD COLUMN `exchange_of_order_id` integer;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `exchange_of_item_id` integer;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `return_cases` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `order_id` integer NOT NULL,
  `order_item_id` integer,
  `customer_id` integer,
  `support_case_id` integer,
  `kind` text NOT NULL,
  `reason_code` text NOT NULL,
  `reason_text` text NOT NULL DEFAULT '',
  `qty` integer NOT NULL DEFAULT 1,
  `photo_url` text NOT NULL DEFAULT '',
  `delivered_at` text,
  `window_hours` integer NOT NULL DEFAULT 0,
  `within_window` integer NOT NULL DEFAULT 0,
  `status` text NOT NULL DEFAULT 'open',
  `qc_status` text NOT NULL DEFAULT 'pending',
  `exchange_order_id` integer,
  `rider_fee_paise` integer NOT NULL DEFAULT 0,
  `price_diff_paise` integer NOT NULL DEFAULT 0,
  `wallet_refund_paise` integer NOT NULL DEFAULT 0,
  `created_at` text NOT NULL,
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `return_cases_order` ON `return_cases` (`order_id`, `id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `return_attempts` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `order_id` integer NOT NULL,
  `order_item_id` integer,
  `customer_id` integer,
  `reason_code` text NOT NULL,
  `reason_text` text NOT NULL DEFAULT '',
  `delivered_at` text,
  `window_hours` integer NOT NULL DEFAULT 0,
  `note` text NOT NULL DEFAULT '',
  `created_at` text NOT NULL,
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `return_attempts_order` ON `return_attempts` (`order_id`, `id`);
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('return_damage_window_hours', '12');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('return_change_of_mind_window_hours', '72');
