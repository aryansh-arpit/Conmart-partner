-- Hashed delivery OTP, attempt lockout, and private POD photo pointers. Additive.
ALTER TABLE `orders` ADD COLUMN `pod_otp_sealed` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `pod_otp_attempts` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `pod_otp_locked_until` text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `pod_otp_attempt_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`order_id` integer NOT NULL,
	`actor` text NOT NULL DEFAULT '',
	`ok` integer NOT NULL DEFAULT 0,
	`result` text NOT NULL DEFAULT '',
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `pod_otp_attempt_log_order` ON `pod_otp_attempt_log` (`order_id`, `id`);
