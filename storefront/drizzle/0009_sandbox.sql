-- Sandbox orders and test riders. when is after 0008_rider_tracking.
ALTER TABLE `orders` ADD COLUMN `is_test` integer NOT NULL DEFAULT 0;--> statement-breakpoint
ALTER TABLE `riders` ADD COLUMN `is_test` integer NOT NULL DEFAULT 0;
