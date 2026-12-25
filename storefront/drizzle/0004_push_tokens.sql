CREATE TABLE IF NOT EXISTS `push_tokens` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`token` text NOT NULL,
	`app` text NOT NULL,
	`platform` text NOT NULL,
	`city_slug` text NOT NULL,
	`customer_id` integer,
	`rider_id` integer,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`rider_id`) REFERENCES `riders`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `push_tokens_token` ON `push_tokens` (`token`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `push_tokens_customer` ON `push_tokens` (`customer_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `push_tokens_rider` ON `push_tokens` (`rider_id`);
