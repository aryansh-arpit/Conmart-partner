-- Distance-based delivery fee engine. Additive. Existing orders keep their charged fees.
-- Engine stays off. Godown coordinates stay empty until an admin sets them.
ALTER TABLE `orders` ADD COLUMN `delivery_fee_quoted_paise` integer;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `delivery_fee_final_paise` integer;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `delivery_fee_adjustment_paise` integer;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `delivery_distance_km` real;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `delivery_load_estimated` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `delivery_trip_id` integer;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `delivery_vehicle_rates` (
  `city_id` integer NOT NULL,
  `vehicle_class` text NOT NULL,
  `base_paise` integer NOT NULL,
  `included_km` real NOT NULL DEFAULT 0,
  `per_km_paise` integer NOT NULL,
  `enabled` integer NOT NULL DEFAULT 1,
  PRIMARY KEY (`city_id`, `vehicle_class`),
  FOREIGN KEY (`city_id`) REFERENCES `cities`(`id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `delivery_trips` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `city_id` integer NOT NULL,
  `status` text NOT NULL DEFAULT 'draft',
  `vehicle_class` text NOT NULL DEFAULT '',
  `godown_lat` real,
  `godown_lon` real,
  `trip_km` real NOT NULL DEFAULT 0,
  `trip_fare_paise` integer NOT NULL DEFAULT 0,
  `created_at` text NOT NULL,
  `finalized_at` text,
  `actor` text NOT NULL DEFAULT '',
  FOREIGN KEY (`city_id`) REFERENCES `cities`(`id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `delivery_trips_city_status` ON `delivery_trips` (`city_id`, `status`, `id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `delivery_trip_stops` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `trip_id` integer NOT NULL,
  `order_id` integer NOT NULL,
  `stop_order` integer NOT NULL,
  `lat` real,
  `lon` real,
  `leg_km` real NOT NULL DEFAULT 0,
  `quoted_paise` integer NOT NULL DEFAULT 0,
  `share_paise` integer NOT NULL DEFAULT 0,
  `final_paise` integer NOT NULL DEFAULT 0,
  `adjustment_paise` integer NOT NULL DEFAULT 0,
  FOREIGN KEY (`trip_id`) REFERENCES `delivery_trips`(`id`),
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `delivery_trip_stops_trip_order` ON `delivery_trip_stops` (`trip_id`, `order_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `delivery_trip_stops_order` ON `delivery_trip_stops` (`order_id`);
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('distance_fee_engine', 'false');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('delivery_fee_engine_enabled', 'false');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('delivery_margin_bps', '2000');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('delivery_road_factor', '1.3');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('delivery_rates_provisional', 'true');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('delivery_min_fee_paise', '0');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('delivery_round_to_rupee', 'false');
--> statement-breakpoint
INSERT OR IGNORE INTO `delivery_vehicle_rates` (`city_id`, `vehicle_class`, `base_paise`, `included_km`, `per_km_paise`, `enabled`)
SELECT `id`, 'bike', 4000, 2, 1000, 1 FROM `cities`;
--> statement-breakpoint
INSERT OR IGNORE INTO `delivery_vehicle_rates` (`city_id`, `vehicle_class`, `base_paise`, `included_km`, `per_km_paise`, `enabled`)
SELECT `id`, 'e_rickshaw', 7000, 1, 1200, 1 FROM `cities`;
--> statement-breakpoint
INSERT OR IGNORE INTO `delivery_vehicle_rates` (`city_id`, `vehicle_class`, `base_paise`, `included_km`, `per_km_paise`, `enabled`)
SELECT `id`, 'loader', 6500, 0, 1200, 1 FROM `cities`;
--> statement-breakpoint
INSERT OR IGNORE INTO `delivery_vehicle_rates` (`city_id`, `vehicle_class`, `base_paise`, `included_km`, `per_km_paise`, `enabled`)
SELECT `id`, 'tempo', 30000, 0, 1700, 1 FROM `cities`;
--> statement-breakpoint
INSERT OR IGNORE INTO `delivery_vehicle_rates` (`city_id`, `vehicle_class`, `base_paise`, `included_km`, `per_km_paise`, `enabled`)
SELECT `id`, 'tractor', 45000, 0, 2100, 1 FROM `cities`;
