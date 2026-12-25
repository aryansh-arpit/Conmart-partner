-- Batch 5: customer location, finance snapshots, support, notifications. Additive.
-- Existing orders are left unchanged. Invoice numbers are not allocated by viewing.

ALTER TABLE `order_items` ADD COLUMN `hsn` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `order_items` ADD COLUMN `discount_paise` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `purchase_event_at` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `unloading_note` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `partner_payouts` ADD COLUMN `idempotency_key` text;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `partner_payouts_idempotency` ON `partner_payouts` (`idempotency_key`) WHERE `idempotency_key` IS NOT NULL AND `idempotency_key` != '';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `credit_notes` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `order_id` integer NOT NULL,
  `number` text,
  `amount_paise` integer NOT NULL DEFAULT 0,
  `reason` text NOT NULL DEFAULT '',
  `hidden` integer NOT NULL DEFAULT 1,
  `created_at` text NOT NULL,
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `support_cases` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `order_id` integer NOT NULL,
  `customer_id` integer,
  `status` text NOT NULL DEFAULT 'open',
  `subject` text NOT NULL DEFAULT '',
  `channel` text NOT NULL DEFAULT 'email',
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `support_cases_order` ON `support_cases` (`order_id`, `id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `support_cases_customer` ON `support_cases` (`customer_id`, `id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `support_case_messages` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `case_id` integer NOT NULL,
  `author_kind` text NOT NULL,
  `author_id` integer,
  `body` text NOT NULL,
  `created_at` text NOT NULL,
  FOREIGN KEY (`case_id`) REFERENCES `support_cases`(`id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `support_case_messages_case` ON `support_case_messages` (`case_id`, `id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `notification_outbox` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `event_key` text NOT NULL,
  `channel` text NOT NULL,
  `destination` text NOT NULL DEFAULT '',
  `template_key` text NOT NULL DEFAULT '',
  `body` text NOT NULL DEFAULT '',
  `status` text NOT NULL DEFAULT 'pending',
  `attempts` integer NOT NULL DEFAULT 0,
  `next_attempt_at` text,
  `last_error` text NOT NULL DEFAULT '',
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `notification_outbox_event` ON `notification_outbox` (`event_key`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notification_outbox_due` ON `notification_outbox` (`status`, `next_attempt_at`, `id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `in_app_notifications` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `customer_id` integer,
  `order_id` integer,
  `event_key` text NOT NULL,
  `title` text NOT NULL DEFAULT '',
  `body` text NOT NULL DEFAULT '',
  `read_at` text,
  `created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `in_app_notifications_event` ON `in_app_notifications` (`event_key`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `rider_incentive_snapshots` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `rider_id` integer NOT NULL,
  `order_id` integer NOT NULL,
  `base_rate_paise` integer NOT NULL DEFAULT 0,
  `rules_json` text NOT NULL DEFAULT '[]',
  `earned_paise` integer NOT NULL DEFAULT 0,
  `created_at` text NOT NULL,
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `rider_incentive_snapshots_order` ON `rider_incentive_snapshots` (`order_id`);
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('served_pin_enforcement', 'all_lucknow');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('hours_enforced', 'false');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('store_hours_open', '');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('store_hours_close', '');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('order_cutoff_text', '');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('capacity_orders_per_hour', '0');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('unloading_note_enabled', 'false');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('sms_notifications', 'false');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('in_app_notifications', 'true');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('vehicle_max_length_cm', '');
--> statement-breakpoint
UPDATE `product_images` SET `url` = '', `thumb_url` = NULL WHERE `id` = 860 AND `product_id` = 446;
