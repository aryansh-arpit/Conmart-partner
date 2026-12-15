-- Rider offer windows, drop coordinates, and pickup photos. when is after the reserved 0006_ops_phase2 slot.
ALTER TABLE `orders` ADD COLUMN `drop_lat` real;--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `drop_lon` real;--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `drop_approximate` integer NOT NULL DEFAULT 1;--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `offer_expires_at` text;--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `assignment_mode` text NOT NULL DEFAULT '';--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `assignment_attempt` integer NOT NULL DEFAULT 0;--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `assignment_distance_km` real;--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `offered_at` text;--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `accepted_at` text;--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `pickup_photo_url` text NOT NULL DEFAULT '';--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `rider_offers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`order_id` integer NOT NULL,
	`rider_id` integer NOT NULL,
	`attempt` integer NOT NULL,
	`distance_km` real,
	`mode` text NOT NULL,
	`offered_at` text NOT NULL,
	`expires_at` text,
	`outcome` text DEFAULT 'pending' NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	`resolved_at` text,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`rider_id`) REFERENCES `riders`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `rider_offers_order` ON `rider_offers` (`order_id`, `id`);
