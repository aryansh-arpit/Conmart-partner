-- Admin phase 2, phase 3, and auto-dispatch. Additive only.
-- Does not update existing products, categories, inventory, banners, or orders.
ALTER TABLE `customers` ADD `blocked` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `customers` ADD `notes` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `customers` ADD `city_id` integer;
--> statement-breakpoint
ALTER TABLE `coupons` ADD `per_customer_limit` integer;
--> statement-breakpoint
ALTER TABLE `cities` ADD `legal_name` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `cities` ADD `gstin` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `cities` ADD `legal_address` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `stores` ADD `legal_name` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `stores` ADD `gstin` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `stores` ADD `legal_address` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `stores` ADD `state_code` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `orders` ADD `delivery_slot_id` integer;
--> statement-breakpoint
ALTER TABLE `riders` ADD `base_rate_paise` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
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
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `delivery_fee_slabs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`city_id` integer NOT NULL,
	`basis` text NOT NULL,
	`min_value` real NOT NULL DEFAULT 0,
	`max_value` real,
	`fee_paise` integer NOT NULL DEFAULT 0,
	`enabled` integer NOT NULL DEFAULT 1,
	`sort_order` integer NOT NULL DEFAULT 0,
	FOREIGN KEY (`city_id`) REFERENCES `cities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `delivery_fee_slabs_city` ON `delivery_fee_slabs` (`city_id`, `enabled`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `delivery_slots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`city_id` integer NOT NULL,
	`name` text NOT NULL,
	`start_time` text NOT NULL,
	`end_time` text NOT NULL,
	`fee_paise` integer NOT NULL DEFAULT 0,
	`enabled` integer NOT NULL DEFAULT 1,
	`sort_order` integer NOT NULL DEFAULT 0,
	FOREIGN KEY (`city_id`) REFERENCES `cities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `delivery_slots_city` ON `delivery_slots` (`city_id`, `enabled`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `rider_cod_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`rider_id` integer NOT NULL,
	`order_id` integer,
	`task_id` integer,
	`kind` text NOT NULL,
	`amount_paise` integer NOT NULL,
	`note` text NOT NULL DEFAULT '',
	`actor` text NOT NULL DEFAULT '',
	`created_at` text NOT NULL,
	FOREIGN KEY (`rider_id`) REFERENCES `riders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `rider_cod_entries_rider` ON `rider_cod_entries` (`rider_id`, `id`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `rider_cod_order_kind` ON `rider_cod_entries` (`order_id`, `kind`) WHERE `order_id` IS NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `partner_payouts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`rider_id` integer NOT NULL,
	`amount_paise` integer NOT NULL,
	`note` text NOT NULL DEFAULT '',
	`actor` text NOT NULL DEFAULT '',
	`created_at` text NOT NULL,
	FOREIGN KEY (`rider_id`) REFERENCES `riders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `partner_payouts_rider` ON `partner_payouts` (`rider_id`, `id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `auto_dispatch_rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`city_id` integer NOT NULL,
	`store_id` integer NOT NULL DEFAULT 0,
	`enabled` integer NOT NULL DEFAULT 0,
	`trigger_status` text NOT NULL DEFAULT 'confirmed',
	`max_radius_km` real NOT NULL DEFAULT 15,
	`max_active_orders` integer NOT NULL DEFAULT 3,
	`match_vehicle` integer NOT NULL DEFAULT 1,
	`assignment_mode` text NOT NULL DEFAULT 'direct_assign',
	`proof_pickup` integer NOT NULL DEFAULT 0,
	`proof_delivery` integer NOT NULL DEFAULT 0,
	`restrict_pickup_before_ready` integer NOT NULL DEFAULT 0,
	`request_timeout_sec` integer NOT NULL DEFAULT 45,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`city_id`) REFERENCES `cities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `auto_dispatch_rules_scope` ON `auto_dispatch_rules` (`city_id`, `store_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `delivery_tasks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`city_id` integer NOT NULL,
	`store_id` integer,
	`warehouse_id` integer,
	`rider_id` integer,
	`status` text NOT NULL DEFAULT 'created',
	`pickup_address` text NOT NULL,
	`pickup_contact` text NOT NULL DEFAULT '',
	`pickup_phone` text NOT NULL DEFAULT '',
	`drop_address` text NOT NULL,
	`drop_contact` text NOT NULL DEFAULT '',
	`drop_phone` text NOT NULL DEFAULT '',
	`items` text NOT NULL DEFAULT '',
	`qty` integer NOT NULL DEFAULT 1,
	`value_paise` integer NOT NULL DEFAULT 0,
	`instructions` text NOT NULL DEFAULT '',
	`load_kg` real NOT NULL DEFAULT 0,
	`pickup_proof` text NOT NULL DEFAULT '',
	`delivery_proof` text NOT NULL DEFAULT '',
	`assignment_mode` text NOT NULL DEFAULT '',
	`offer_expires_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`city_id`) REFERENCES `cities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `delivery_tasks_city` ON `delivery_tasks` (`city_id`, `status`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `rider_incentive_rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`city_id` integer NOT NULL,
	`kind` text NOT NULL,
	`label` text NOT NULL DEFAULT '',
	`enabled` integer NOT NULL DEFAULT 1,
	`threshold` real NOT NULL DEFAULT 0,
	`amount_paise` integer NOT NULL DEFAULT 0,
	`per_unit` integer NOT NULL DEFAULT 0,
	`peak_start` text NOT NULL DEFAULT '',
	`peak_end` text NOT NULL DEFAULT '',
	`created_at` text NOT NULL,
	FOREIGN KEY (`city_id`) REFERENCES `cities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `rider_incentive_rules_city` ON `rider_incentive_rules` (`city_id`, `enabled`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `push_campaigns` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`city_slug` text NOT NULL DEFAULT '',
	`deep_link` text NOT NULL DEFAULT '',
	`target_kind` text NOT NULL DEFAULT 'url',
	`target_value` text NOT NULL DEFAULT '',
	`device_count` integer NOT NULL DEFAULT 0,
	`sent_count` integer NOT NULL DEFAULT 0,
	`status` text NOT NULL DEFAULT 'draft',
	`dry_run` integer NOT NULL DEFAULT 0,
	`note` text NOT NULL DEFAULT '',
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `push_campaigns_created` ON `push_campaigns` (`created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `kaarigar_partners` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`phone` text NOT NULL DEFAULT '',
	`city_id` integer,
	`code` text NOT NULL,
	`discount_bps` integer NOT NULL DEFAULT 150,
	`commission_bps` integer NOT NULL DEFAULT 100,
	`active` integer NOT NULL DEFAULT 1,
	`created_at` text NOT NULL,
	FOREIGN KEY (`city_id`) REFERENCES `cities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `kaarigar_partners_code` ON `kaarigar_partners` (`code`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `kaarigar_ledger` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`partner_id` integer NOT NULL,
	`order_id` integer,
	`kind` text NOT NULL,
	`amount_paise` integer NOT NULL,
	`note` text NOT NULL DEFAULT '',
	`actor` text NOT NULL DEFAULT '',
	`created_at` text NOT NULL,
	FOREIGN KEY (`partner_id`) REFERENCES `kaarigar_partners`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `kaarigar_ledger_partner` ON `kaarigar_ledger` (`partner_id`, `id`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `kaarigar_commission_order` ON `kaarigar_ledger` (`partner_id`, `order_id`, `kind`) WHERE `order_id` IS NOT NULL AND `kind` = 'commission';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `staff_permissions` (
	`staff_id` integer NOT NULL,
	`perm` text NOT NULL,
	PRIMARY KEY (`staff_id`, `perm`),
	FOREIGN KEY (`staff_id`) REFERENCES `staff`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `role_permissions` (
	`role` text NOT NULL,
	`perm` text NOT NULL,
	PRIMARY KEY (`role`, `perm`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `cms_pages` (
	`slug` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL DEFAULT '',
	`body` text NOT NULL DEFAULT '',
	`seo_title` text NOT NULL DEFAULT '',
	`meta_description` text NOT NULL DEFAULT '',
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `payment_toggles` (
	`city_id` integer PRIMARY KEY NOT NULL,
	`cod_enabled` integer NOT NULL DEFAULT 1,
	`online_enabled` integer NOT NULL DEFAULT 1
);
