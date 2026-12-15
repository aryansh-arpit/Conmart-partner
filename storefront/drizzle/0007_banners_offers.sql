-- Shared home banners, offer display fields, per-city travel speeds, and custom requests.
-- banners, coupons, cities, and pincodes already exist after 0000-0006. This file only
-- adds columns, so the production rows stay. New banner columns default to platform
-- both, every city (empty city_slugs), and a blank CTA. active is left untouched.
-- Column adds are also applied idempotently from ensureAdditive on boot.
ALTER TABLE `banners` ADD COLUMN `cta_label` text NOT NULL DEFAULT '';--> statement-breakpoint
ALTER TABLE `banners` ADD COLUMN `platform` text NOT NULL DEFAULT 'both';--> statement-breakpoint
ALTER TABLE `banners` ADD COLUMN `starts_at` text;--> statement-breakpoint
ALTER TABLE `banners` ADD COLUMN `ends_at` text;--> statement-breakpoint
ALTER TABLE `banners` ADD COLUMN `city_slugs` text NOT NULL DEFAULT '';--> statement-breakpoint
ALTER TABLE `coupons` ADD COLUMN `show_on_home` integer NOT NULL DEFAULT 0;--> statement-breakpoint
ALTER TABLE `coupons` ADD COLUMN `display_title` text NOT NULL DEFAULT '';--> statement-breakpoint
ALTER TABLE `coupons` ADD COLUMN `description` text NOT NULL DEFAULT '';--> statement-breakpoint
ALTER TABLE `coupons` ADD COLUMN `city_slugs` text NOT NULL DEFAULT '';--> statement-breakpoint
ALTER TABLE `cities` ADD COLUMN `eta_config` text NOT NULL DEFAULT '';--> statement-breakpoint
ALTER TABLE `pincodes` ADD COLUMN `lat` real;--> statement-breakpoint
ALTER TABLE `pincodes` ADD COLUMN `lon` real;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `custom_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`city_id` integer NOT NULL,
	`customer_id` integer,
	`name` text DEFAULT '' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`pincode` text DEFAULT '' NOT NULL,
	`body` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`city_id`) REFERENCES `cities`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `custom_requests_city` ON `custom_requests` (`city_id`, `created_at`);
