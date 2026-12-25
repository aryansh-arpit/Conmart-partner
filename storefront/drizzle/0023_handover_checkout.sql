-- Warehouse handover, single stock deduction, and checkout idempotency. Additive.
ALTER TABLE `orders` ADD COLUMN `handed_over_at` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `handed_over_rider_id` integer;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `stock_deducted` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `idempotency_key` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `checkout_fingerprint` text NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `orders_idempotency_key` ON `orders` (`idempotency_key`) WHERE `idempotency_key` IS NOT NULL AND `idempotency_key` != '';
