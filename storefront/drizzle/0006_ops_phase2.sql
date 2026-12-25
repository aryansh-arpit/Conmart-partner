-- Warehouse ops phase 2: storefront stock sync, order reservations, pick/pack/dispatch, transfers.
-- Additive only. Existing rows keep working: store_id is NULL and stock_sync is 0 for every warehouse.
ALTER TABLE `ops_warehouses` ADD `store_id` integer REFERENCES `stores`(`id`);
--> statement-breakpoint
ALTER TABLE `ops_warehouses` ADD `stock_sync` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX `ops_warehouses_store` ON `ops_warehouses` (`store_id`) WHERE `store_id` IS NOT NULL;
--> statement-breakpoint
CREATE TABLE `ops_reservations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`warehouse_id` integer NOT NULL,
	`order_id` integer NOT NULL,
	`variant_id` integer NOT NULL,
	`kind` text NOT NULL,
	`qty_delta` integer NOT NULL,
	`staff_id` integer,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`warehouse_id`) REFERENCES `ops_warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`variant_id`) REFERENCES `variants`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`staff_id`) REFERENCES `ops_staff`(`id`) ON UPDATE no action ON DELETE no action,
	CHECK (`kind` IN ('reserve', 'release', 'consume')),
	CHECK ((`kind` = 'reserve' AND `qty_delta` > 0) OR (`kind` <> 'reserve' AND `qty_delta` < 0))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ops_reservations_once` ON `ops_reservations` (`order_id`, `variant_id`, `kind`);
--> statement-breakpoint
CREATE INDEX `ops_reservations_wh_variant` ON `ops_reservations` (`warehouse_id`, `variant_id`);
--> statement-breakpoint
CREATE TRIGGER `ops_reservations_no_update`
BEFORE UPDATE ON `ops_reservations`
BEGIN
  SELECT RAISE(ABORT, 'reservation ledger is append-only');
END;
--> statement-breakpoint
CREATE TRIGGER `ops_reservations_no_delete`
BEFORE DELETE ON `ops_reservations`
BEGIN
  SELECT RAISE(ABORT, 'reservation ledger is append-only');
END;
--> statement-breakpoint
CREATE TABLE `ops_pick_lists` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`number` text NOT NULL,
	`warehouse_id` integer NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`created_by` integer NOT NULL,
	`assigned_to` integer,
	`created_at` text NOT NULL,
	`completed_at` text,
	FOREIGN KEY (`warehouse_id`) REFERENCES `ops_warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `ops_staff`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`assigned_to`) REFERENCES `ops_staff`(`id`) ON UPDATE no action ON DELETE no action,
	CHECK (`status` IN ('open', 'done', 'cancelled'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ops_pick_lists_number` ON `ops_pick_lists` (`number`);
--> statement-breakpoint
CREATE INDEX `ops_pick_lists_wh_status` ON `ops_pick_lists` (`warehouse_id`, `status`);
--> statement-breakpoint
CREATE TABLE `ops_dispatches` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`number` text NOT NULL,
	`warehouse_id` integer NOT NULL,
	`driver_name` text NOT NULL,
	`driver_phone` text DEFAULT '' NOT NULL,
	`vehicle_no` text DEFAULT '' NOT NULL,
	`created_by` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`warehouse_id`) REFERENCES `ops_warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `ops_staff`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ops_dispatches_number` ON `ops_dispatches` (`number`);
--> statement-breakpoint
CREATE TABLE `ops_fulfilments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`order_id` integer NOT NULL,
	`warehouse_id` integer NOT NULL,
	`status` text DEFAULT 'picking' NOT NULL,
	`pick_list_id` integer,
	`packed_by` integer,
	`packed_at` text,
	`weight_grams` integer,
	`photo_url` text DEFAULT '' NOT NULL,
	`packages` integer DEFAULT 1 NOT NULL,
	`dispatch_id` integer,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`warehouse_id`) REFERENCES `ops_warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`pick_list_id`) REFERENCES `ops_pick_lists`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`packed_by`) REFERENCES `ops_staff`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`dispatch_id`) REFERENCES `ops_dispatches`(`id`) ON UPDATE no action ON DELETE no action,
	CHECK (`status` IN ('picking', 'picked', 'packed', 'dispatched', 'cancelled'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ops_fulfilments_order` ON `ops_fulfilments` (`order_id`);
--> statement-breakpoint
CREATE INDEX `ops_fulfilments_wh_status` ON `ops_fulfilments` (`warehouse_id`, `status`);
--> statement-breakpoint
CREATE TABLE `ops_pick_lines` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`pick_list_id` integer NOT NULL,
	`fulfilment_id` integer NOT NULL,
	`order_id` integer NOT NULL,
	`variant_id` integer NOT NULL,
	`location_id` integer,
	`qty_required` integer NOT NULL,
	`qty_picked` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`short_reason` text DEFAULT '' NOT NULL,
	`manual` integer DEFAULT 0 NOT NULL,
	`picked_by` integer,
	`picked_at` text,
	FOREIGN KEY (`pick_list_id`) REFERENCES `ops_pick_lists`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`fulfilment_id`) REFERENCES `ops_fulfilments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`variant_id`) REFERENCES `variants`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`location_id`) REFERENCES `ops_locations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`picked_by`) REFERENCES `ops_staff`(`id`) ON UPDATE no action ON DELETE no action,
	CHECK (`status` IN ('open', 'picked', 'short', 'cancelled')),
	CHECK (`qty_picked` >= 0 AND `qty_picked` <= `qty_required`)
);
--> statement-breakpoint
CREATE INDEX `ops_pick_lines_list` ON `ops_pick_lines` (`pick_list_id`);
--> statement-breakpoint
CREATE INDEX `ops_pick_lines_fulfilment` ON `ops_pick_lines` (`fulfilment_id`);
--> statement-breakpoint
ALTER TABLE `ops_transfers` ADD `created_by` integer REFERENCES `ops_staff`(`id`);
--> statement-breakpoint
ALTER TABLE `ops_transfers` ADD `note` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `ops_transfers` ADD `vehicle_no` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `ops_transfers` ADD `driver_name` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `ops_transfers` ADD `dispatched_by` integer REFERENCES `ops_staff`(`id`);
--> statement-breakpoint
ALTER TABLE `ops_transfers` ADD `dispatched_at` text;
--> statement-breakpoint
ALTER TABLE `ops_transfers` ADD `received_by` integer REFERENCES `ops_staff`(`id`);
--> statement-breakpoint
ALTER TABLE `ops_transfers` ADD `received_at` text;
--> statement-breakpoint
ALTER TABLE `ops_transfer_lines` ADD `qty_received` integer;
--> statement-breakpoint
ALTER TABLE `ops_transfer_lines` ADD `variance_reason` text DEFAULT '' NOT NULL;
