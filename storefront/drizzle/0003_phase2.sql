CREATE TABLE IF NOT EXISTS `warehouses` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`city_id` integer NOT NULL,
	`name` text NOT NULL,
	`code` text NOT NULL,
	`address` text DEFAULT '' NOT NULL,
	`lat` real,
	`lon` real,
	`pincodes` text DEFAULT '' NOT NULL,
	`zones` text DEFAULT '' NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`city_id`) REFERENCES `cities`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `warehouses_code` ON `warehouses` (`code`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `warehouses_city` ON `warehouses` (`city_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `warehouse_inventory` (
	`warehouse_id` integer NOT NULL,
	`product_id` integer NOT NULL,
	`stock_qty` integer DEFAULT 0 NOT NULL,
	`low_stock_threshold` integer DEFAULT 5 NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`warehouse_id`, `product_id`),
	FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `riders` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`phone` text NOT NULL,
	`pin_hash` text NOT NULL,
	`city_id` integer,
	`warehouse_id` integer,
	`vehicle_type` text DEFAULT 'bike' NOT NULL,
	`max_load_kg` integer DEFAULT 30 NOT NULL,
	`online` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`demo` integer DEFAULT 0 NOT NULL,
	`last_lat` real,
	`last_lon` real,
	`last_ping_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`city_id`) REFERENCES `cities`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `riders_phone` ON `riders` (`phone`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `riders_city` ON `riders` (`city_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `rider_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`rider_id` integer NOT NULL,
	`expires_at` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`rider_id`) REFERENCES `riders`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `rider_sessions_rider` ON `rider_sessions` (`rider_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `rider_locations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`rider_id` integer NOT NULL,
	`lat` real NOT NULL,
	`lon` real NOT NULL,
	`accuracy_m` real,
	`source` text DEFAULT 'gps' NOT NULL,
	`recorded_at` text NOT NULL,
	FOREIGN KEY (`rider_id`) REFERENCES `riders`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `rider_locations_rider` ON `rider_locations` (`rider_id`,`recorded_at`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `delivery_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`order_id` integer NOT NULL,
	`rider_id` integer,
	`status` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`actor` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`rider_id`) REFERENCES `riders`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `delivery_events_order` ON `delivery_events` (`order_id`,`id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `partner_sync_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`direction` text NOT NULL,
	`ok` integer NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`payload_bytes` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `partner_sync_log_created` ON `partner_sync_log` (`created_at`);
