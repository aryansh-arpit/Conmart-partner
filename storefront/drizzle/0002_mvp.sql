ALTER TABLE `products` ADD `listing` text DEFAULT 'priced' NOT NULL;--> statement-breakpoint
ALTER TABLE `products` ADD `custom_config` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `products` ADD `location_flag` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `pincodes` ADD `eta_minutes` integer;--> statement-breakpoint
ALTER TABLE `customers` ADD `google_sub` text;--> statement-breakpoint
CREATE UNIQUE INDEX `customers_google_sub` ON `customers` (`google_sub`);--> statement-breakpoint
CREATE TABLE `product_facets` (
	`product_id` integer NOT NULL,
	`facet_key` text NOT NULL,
	`facet_value` text NOT NULL,
	PRIMARY KEY(`product_id`, `facet_key`, `facet_value`),
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
CREATE INDEX `product_facets_key` ON `product_facets` (`facet_key`,`facet_value`);--> statement-breakpoint
CREATE TABLE `facet_defs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`category_id` integer NOT NULL,
	`facet_key` text NOT NULL,
	`label` text NOT NULL,
	`kind` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`enabled` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
CREATE UNIQUE INDEX `facet_defs_cat_key` ON `facet_defs` (`category_id`,`facet_key`);
