-- Saved customer addresses. Additive and safe on the live DB.
-- customer_addresses already exists from 0012; this keeps that table and adds the checkout fields.
CREATE TABLE IF NOT EXISTS `customer_addresses` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`customer_id` integer NOT NULL,
	`label` text NOT NULL DEFAULT '',
	`line` text NOT NULL,
	`area` text NOT NULL DEFAULT '',
	`pincode` text NOT NULL DEFAULT '',
	`landmark` text NOT NULL DEFAULT '',
	`city_id` integer,
	`created_at` text NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `customer_addresses_customer` ON `customer_addresses` (`customer_id`);
