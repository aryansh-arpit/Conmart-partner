-- Full refund audit history. Additive. Existing orders.refund_paise stays as the running total.
CREATE TABLE IF NOT EXISTS `order_refunds` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`order_id` integer NOT NULL,
	`amount_paise` integer NOT NULL,
	`reason` text NOT NULL DEFAULT '',
	`status` text NOT NULL DEFAULT 'recorded',
	`actor` text NOT NULL DEFAULT '',
	`staff_id` integer,
	`idempotency_key` text NOT NULL,
	`detail` text NOT NULL DEFAULT '',
	`created_at` text NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `order_refunds_idempotency` ON `order_refunds` (`idempotency_key`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `order_refunds_order` ON `order_refunds` (`order_id`, `id`);
