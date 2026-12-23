CREATE TABLE IF NOT EXISTS `fcm_push_tokens` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`token` text NOT NULL,
	`app` text NOT NULL,
	`platform` text NOT NULL,
	`transport` text NOT NULL,
	`device_id` text NOT NULL,
	`staff_id` integer,
	`rider_id` integer,
	`store_id` integer DEFAULT 0 NOT NULL,
	`city_id` integer DEFAULT 0 NOT NULL,
	`hooter_capable` integer DEFAULT 1 NOT NULL,
	`channels` text DEFAULT '[]' NOT NULL,
	`app_version` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `fcm_push_tokens_token` ON `fcm_push_tokens` (`token`);
--> statement-breakpoint
DROP INDEX IF EXISTS `fcm_push_tokens_app_device`;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `fcm_push_tokens_admin_account_device` ON `fcm_push_tokens` (`staff_id`, `device_id`) WHERE `app` = 'admin' AND `staff_id` IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `fcm_push_tokens_rider_account_device` ON `fcm_push_tokens` (`rider_id`, `device_id`) WHERE `app` = 'rider' AND `rider_id` IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `fcm_push_tokens_staff` ON `fcm_push_tokens` (`staff_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `fcm_push_tokens_rider` ON `fcm_push_tokens` (`rider_id`);
