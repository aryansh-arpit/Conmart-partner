CREATE INDEX IF NOT EXISTS `orders_store_status_id` ON `orders` (`store_id`, `status`, `id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `orders_city_status_id` ON `orders` (`city_id`, `status`, `id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `orders_updated_at` ON `orders` (`updated_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `order_items_order_id` ON `order_items` (`order_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `rider_offers_rider_order` ON `rider_offers` (`rider_id`, `order_id`);
