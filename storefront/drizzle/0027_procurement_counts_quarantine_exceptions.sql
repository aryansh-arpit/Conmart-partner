-- Procurement, cycle counts, quarantine, OMS exceptions, returns, rider event idempotency.
-- Additive. Existing orders are not rewritten.
ALTER TABLE `inventory` ADD COLUMN `quarantine_qty` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `ops_locations` ADD COLUMN `quarantine` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `ops_purchase_orders` ADD COLUMN `created_by` integer;
--> statement-breakpoint
ALTER TABLE `ops_purchase_orders` ADD COLUMN `approved_by` integer;
--> statement-breakpoint
ALTER TABLE `ops_purchase_orders` ADD COLUMN `approved_at` text;
--> statement-breakpoint
ALTER TABLE `ops_purchase_orders` ADD COLUMN `closed_at` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `hold_reason` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `held_at` text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ops_cycle_counts` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `number` text NOT NULL UNIQUE,
  `warehouse_id` integer NOT NULL,
  `status` text NOT NULL DEFAULT 'open',
  `started_by` integer NOT NULL,
  `started_at` text NOT NULL,
  `submitted_at` text,
  `approved_by` integer,
  `approved_at` text,
  `rejected_by` integer,
  `rejected_at` text,
  `reject_reason` text NOT NULL DEFAULT '',
  `movement_watermark` integer NOT NULL DEFAULT 0,
  FOREIGN KEY (`warehouse_id`) REFERENCES `ops_warehouses`(`id`),
  FOREIGN KEY (`started_by`) REFERENCES `ops_staff`(`id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `ops_cycle_counts_wh_status` ON `ops_cycle_counts` (`warehouse_id`, `status`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ops_cycle_count_lines` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `count_id` integer NOT NULL,
  `location_id` integer NOT NULL,
  `variant_id` integer NOT NULL,
  `system_qty` integer NOT NULL,
  `counted_qty` integer,
  `variance` integer,
  FOREIGN KEY (`count_id`) REFERENCES `ops_cycle_counts`(`id`),
  FOREIGN KEY (`location_id`) REFERENCES `ops_locations`(`id`),
  FOREIGN KEY (`variant_id`) REFERENCES `variants`(`id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `ops_cycle_count_lines_once` ON `ops_cycle_count_lines` (`count_id`, `location_id`, `variant_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ops_exceptions` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `order_id` integer NOT NULL,
  `kind` text NOT NULL,
  `status` text NOT NULL DEFAULT 'open',
  `reason` text NOT NULL DEFAULT '',
  `owner_staff_id` integer,
  `due_at` text,
  `created_at` text NOT NULL,
  `assigned_at` text,
  `resolved_at` text,
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `ops_exceptions_status` ON `ops_exceptions` (`status`, `kind`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `ops_exceptions_open_once` ON `ops_exceptions` (`order_id`, `kind`) WHERE `status` = 'open';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ops_returns` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `order_id` integer NOT NULL UNIQUE,
  `warehouse_id` integer NOT NULL,
  `status` text NOT NULL DEFAULT 'pending',
  `received_by` integer,
  `received_at` text,
  `qc_by` integer,
  `qc_at` text,
  `qc_result` text NOT NULL DEFAULT '',
  `note` text NOT NULL DEFAULT '',
  `created_at` text NOT NULL,
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`),
  FOREIGN KEY (`warehouse_id`) REFERENCES `ops_warehouses`(`id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ops_return_lines` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `return_id` integer NOT NULL,
  `variant_id` integer NOT NULL,
  `qty` integer NOT NULL,
  `qc_sellable` integer NOT NULL DEFAULT 0,
  `qc_quarantine` integer NOT NULL DEFAULT 0,
  FOREIGN KEY (`return_id`) REFERENCES `ops_returns`(`id`),
  FOREIGN KEY (`variant_id`) REFERENCES `variants`(`id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `rider_status_events` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `order_id` integer NOT NULL,
  `rider_id` integer NOT NULL,
  `event_id` text NOT NULL,
  `status` text NOT NULL,
  `result_json` text NOT NULL,
  `created_at` text NOT NULL,
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `rider_status_events_event` ON `rider_status_events` (`event_id`);
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('grn_without_po', 'true');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('grn_approver_must_differ', 'false');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('customer_cancel_before_handover', 'true');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('exception_unassigned_minutes', '15');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('exception_due_minutes', '60');
