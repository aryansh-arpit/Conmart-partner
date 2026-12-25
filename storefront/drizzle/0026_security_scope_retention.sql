-- Security scope, tracking retention, guest checkout, and GPS settings. Additive.
ALTER TABLE `orders` ADD COLUMN `public_token_expires_at` text;
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('api_guest_checkout', 'false');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('tracking_token_days_after_close', '7');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('gps_retention_days', '30');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('gps_stale_minutes', '15');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('distance_fee_engine', 'false');
--> statement-breakpoint
UPDATE `cities` SET `free_delivery_above_paise` = NULL;
