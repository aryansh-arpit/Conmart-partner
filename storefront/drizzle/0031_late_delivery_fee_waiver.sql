-- Late delivery fee waiver. Additive.
-- Old orders keep promised_eta_at NULL and are never auto-waived. Manual admin waive still works.
-- Concurrent branches (Ask AI #82, Kaarigar link, SLA alerts) may also take 0030/0031; renumber on rebase if needed.

ALTER TABLE `orders` ADD COLUMN `promised_eta_at` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `delivery_fee_waived_paise` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `delivery_fee_waiver_reason` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `delivery_fee_waived_at` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `delivery_fee_original_paise` integer;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `delivery_fee_waiver_wallet_paise` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `delivery_fee_waiver_wallet_paid_reduced_paise` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `delivery_fee_waiver_reversed_at` text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `delivery_fee_adjustments` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `order_id` integer NOT NULL,
  `kind` text NOT NULL,
  `amount_paise` integer NOT NULL,
  `reason` text NOT NULL,
  `note` text NOT NULL DEFAULT '',
  `staff_id` integer,
  `wallet_credited_paise` integer NOT NULL DEFAULT 0,
  `wallet_paid_reduced_paise` integer NOT NULL DEFAULT 0,
  `previous_total_paise` integer NOT NULL DEFAULT 0,
  `next_total_paise` integer NOT NULL DEFAULT 0,
  `created_at` text NOT NULL,
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `delivery_fee_adjustments_order` ON `delivery_fee_adjustments` (`order_id`, `id`);
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('late_fee_waiver_enabled', 'true');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('late_fee_waiver_grace_min', '0');
