-- COD cash collection. Additive. Existing delivered COD stays payment_status=paid.
ALTER TABLE `orders` ADD COLUMN `cod_collected_paise` integer;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `cod_collected_at` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `cod_collected_rider_id` integer;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `cod_mismatch` integer NOT NULL DEFAULT 0;
