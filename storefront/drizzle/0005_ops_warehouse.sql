-- Warehouse ops phase 1. on_hand and reserved change only while ops_stock_guard.open = 1 (the stock ledger).
CREATE TABLE IF NOT EXISTS `ops_warehouses` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`city_id` integer NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`address` text DEFAULT '' NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`city_id`) REFERENCES `cities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `ops_warehouses_code` ON `ops_warehouses` (`code`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ops_locations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`warehouse_id` integer NOT NULL,
	`parent_id` integer,
	`kind` text NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`sort_key` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`warehouse_id`) REFERENCES `ops_warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`parent_id`) REFERENCES `ops_locations`(`id`) ON UPDATE no action ON DELETE no action,
	CHECK ((`kind` = 'rack' AND `parent_id` IS NULL) OR (`kind` = 'bin' AND `parent_id` IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `ops_locations_wh_code` ON `ops_locations` (`warehouse_id`, `code`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `ops_locations_sort` ON `ops_locations` (`warehouse_id`, `sort_key`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ops_staff` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`role` text NOT NULL,
	`pin_hash` text NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`failed_attempts` integer DEFAULT 0 NOT NULL,
	`locked_until` text,
	`created_at` text NOT NULL,
	CHECK (`role` IN ('receiver', 'picker', 'packer', 'dispatcher', 'supervisor', 'manager'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `ops_staff_code` ON `ops_staff` (`code`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ops_staff_warehouses` (
	`staff_id` integer NOT NULL,
	`warehouse_id` integer NOT NULL,
	PRIMARY KEY(`staff_id`, `warehouse_id`),
	FOREIGN KEY (`staff_id`) REFERENCES `ops_staff`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`warehouse_id`) REFERENCES `ops_warehouses`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ops_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`staff_id` integer NOT NULL,
	`warehouse_id` integer NOT NULL,
	`expires_at` text NOT NULL,
	`last_seen_at` text NOT NULL,
	FOREIGN KEY (`staff_id`) REFERENCES `ops_staff`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`warehouse_id`) REFERENCES `ops_warehouses`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ops_stock` (
	`variant_id` integer NOT NULL,
	`location_id` integer NOT NULL,
	`on_hand` integer DEFAULT 0 NOT NULL,
	`reserved` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`variant_id`, `location_id`),
	FOREIGN KEY (`variant_id`) REFERENCES `variants`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`location_id`) REFERENCES `ops_locations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ops_stock_movements` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`warehouse_id` integer NOT NULL,
	`location_id` integer NOT NULL,
	`variant_id` integer NOT NULL,
	`staff_id` integer,
	`reason` text NOT NULL,
	`reference_type` text DEFAULT '' NOT NULL,
	`reference_id` text DEFAULT '' NOT NULL,
	`qty_delta` integer NOT NULL,
	`before_qty` integer NOT NULL,
	`after_qty` integer NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`warehouse_id`) REFERENCES `ops_warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`location_id`) REFERENCES `ops_locations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`variant_id`) REFERENCES `variants`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`staff_id`) REFERENCES `ops_staff`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `ops_stock_movements_variant` ON `ops_stock_movements` (`variant_id`, `created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `ops_stock_movements_ref` ON `ops_stock_movements` (`reference_type`, `reference_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ops_stock_guard` (
	`id` integer PRIMARY KEY NOT NULL CHECK (`id` = 1),
	`open` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
INSERT OR IGNORE INTO `ops_stock_guard` (`id`, `open`) VALUES (1, 0);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `ops_stock_guard_insert`
BEFORE INSERT ON `ops_stock`
FOR EACH ROW
WHEN (SELECT `open` FROM `ops_stock_guard` WHERE `id` = 1) = 0
BEGIN
  SELECT RAISE(ABORT, 'stock must change through the ledger');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `ops_stock_guard_update`
BEFORE UPDATE OF `on_hand`, `reserved` ON `ops_stock`
FOR EACH ROW
WHEN (SELECT `open` FROM `ops_stock_guard` WHERE `id` = 1) = 0
BEGIN
  SELECT RAISE(ABORT, 'stock must change through the ledger');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `ops_stock_guard_delete`
BEFORE DELETE ON `ops_stock`
FOR EACH ROW
WHEN (SELECT `open` FROM `ops_stock_guard` WHERE `id` = 1) = 0
BEGIN
  SELECT RAISE(ABORT, 'stock must change through the ledger');
END;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ops_suppliers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`gstin` text DEFAULT '' NOT NULL,
	`city_id` integer,
	`active` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`city_id`) REFERENCES `cities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ops_purchase_orders` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`number` text NOT NULL,
	`warehouse_id` integer NOT NULL,
	`supplier_id` integer NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`warehouse_id`) REFERENCES `ops_warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`supplier_id`) REFERENCES `ops_suppliers`(`id`) ON UPDATE no action ON DELETE no action,
	CHECK (`status` IN ('draft', 'open', 'partial', 'received', 'cancelled'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `ops_purchase_orders_number` ON `ops_purchase_orders` (`number`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ops_purchase_order_lines` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`po_id` integer NOT NULL,
	`variant_id` integer NOT NULL,
	`qty_ordered` integer NOT NULL,
	`qty_received` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`po_id`) REFERENCES `ops_purchase_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`variant_id`) REFERENCES `variants`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ops_grns` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`number` text NOT NULL,
	`warehouse_id` integer NOT NULL,
	`supplier_id` integer NOT NULL,
	`po_id` integer,
	`status` text DEFAULT 'draft' NOT NULL,
	`created_by` integer NOT NULL,
	`submitted_at` text,
	`approved_by` integer,
	`approved_at` text,
	`rejected_by` integer,
	`rejected_at` text,
	`reject_reason` text DEFAULT '' NOT NULL,
	`putaway_location_id` integer,
	`created_at` text NOT NULL,
	FOREIGN KEY (`warehouse_id`) REFERENCES `ops_warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`supplier_id`) REFERENCES `ops_suppliers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`po_id`) REFERENCES `ops_purchase_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `ops_staff`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`approved_by`) REFERENCES `ops_staff`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`rejected_by`) REFERENCES `ops_staff`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`putaway_location_id`) REFERENCES `ops_locations`(`id`) ON UPDATE no action ON DELETE no action,
	CHECK (`status` IN ('draft', 'submitted', 'approved', 'rejected'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `ops_grns_number` ON `ops_grns` (`number`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `ops_grns_wh_status` ON `ops_grns` (`warehouse_id`, `status`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ops_grn_lines` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`grn_id` integer NOT NULL,
	`variant_id` integer NOT NULL,
	`po_line_id` integer,
	`qty_received` integer DEFAULT 0 NOT NULL,
	`qty_damaged` integer DEFAULT 0 NOT NULL,
	`qty_short` integer DEFAULT 0 NOT NULL,
	`photo_url` text DEFAULT '' NOT NULL,
	FOREIGN KEY (`grn_id`) REFERENCES `ops_grns`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`variant_id`) REFERENCES `variants`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`po_line_id`) REFERENCES `ops_purchase_order_lines`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ops_transfers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`number` text NOT NULL,
	`from_warehouse_id` integer NOT NULL,
	`to_warehouse_id` integer NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`from_warehouse_id`) REFERENCES `ops_warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`to_warehouse_id`) REFERENCES `ops_warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	CHECK (`status` IN ('draft', 'in_transit', 'received', 'cancelled'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `ops_transfers_number` ON `ops_transfers` (`number`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ops_transfer_lines` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`transfer_id` integer NOT NULL,
	`variant_id` integer NOT NULL,
	`qty` integer NOT NULL,
	`from_location_id` integer,
	`to_location_id` integer,
	FOREIGN KEY (`transfer_id`) REFERENCES `ops_transfers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`variant_id`) REFERENCES `variants`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`from_location_id`) REFERENCES `ops_locations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`to_location_id`) REFERENCES `ops_locations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ops_audit_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`staff_id` integer,
	`warehouse_id` integer,
	`action` text NOT NULL,
	`entity` text NOT NULL,
	`entity_id` text DEFAULT '' NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL
);
