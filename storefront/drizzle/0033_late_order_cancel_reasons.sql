-- Late-order cancel, required cancel reasons, dispatched-order cancel requests,
-- wrong-material exchange, and address-change extra rider fee. Additive.

ALTER TABLE `orders` ADD COLUMN `cancel_reason_code` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `cancel_reason_text` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `cancel_comment` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `return_to_warehouse` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `return_to_warehouse_status` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `extra_rider_fee_paise` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `extra_rider_fee_kind` text NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `order_cancel_requests` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `order_id` integer NOT NULL,
  `reason_code` text NOT NULL,
  `reason_text` text NOT NULL DEFAULT '',
  `comment` text NOT NULL DEFAULT '',
  `outcome` text NOT NULL,
  `guidance` text NOT NULL DEFAULT '',
  `rider_fee_paise` integer NOT NULL DEFAULT 0,
  `created_at` text NOT NULL,
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `order_cancel_requests_order` ON `order_cancel_requests` (`order_id`, `id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `order_cancel_requests_reason` ON `order_cancel_requests` (`reason_code`, `created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `order_exchanges` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `order_id` integer NOT NULL,
  `return_id` integer,
  `rider_fee_paise` integer NOT NULL DEFAULT 0,
  `status` text NOT NULL DEFAULT 'open',
  `note` text NOT NULL DEFAULT '',
  `created_at` text NOT NULL,
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `order_exchanges_order` ON `order_exchanges` (`order_id`, `id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `order_address_changes` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `order_id` integer NOT NULL,
  `old_address_line` text NOT NULL,
  `old_area` text NOT NULL DEFAULT '',
  `old_landmark` text NOT NULL DEFAULT '',
  `old_pincode` text NOT NULL,
  `new_address_line` text NOT NULL,
  `new_area` text NOT NULL DEFAULT '',
  `new_landmark` text NOT NULL DEFAULT '',
  `new_pincode` text NOT NULL,
  `rider_fee_paise` integer NOT NULL DEFAULT 0,
  `created_at` text NOT NULL,
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `order_address_changes_order` ON `order_address_changes` (`order_id`, `id`);
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('exchange_rider_fee_paise', '4900');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('address_change_rider_fee_paise', '4900');
