-- Live-order SLA alerts. Additive. Reuses ops_exceptions for the alert record.
-- Wallet PR #83 uses 0030. Concurrent Kaarigar share-link or late-fee-waiver
-- branches may also take 0031; renumber this file on rebase if needed.

ALTER TABLE `ops_exceptions` ADD COLUMN `last_notified_at` text;
--> statement-breakpoint
ALTER TABLE `ops_exceptions` ADD COLUMN `notify_count` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `ops_exceptions` ADD COLUMN `acknowledged_until` text;
--> statement-breakpoint
ALTER TABLE `ops_exceptions` ADD COLUMN `acknowledged_by` integer;
--> statement-breakpoint
ALTER TABLE `ops_exceptions` ADD COLUMN `escalated` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `ops_exceptions` ADD COLUMN `city_id` integer;
--> statement-breakpoint
ALTER TABLE `ops_exceptions` ADD COLUMN `warehouse_id` integer;
--> statement-breakpoint
ALTER TABLE `ops_exceptions` ADD COLUMN `stage` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `ops_exceptions` ADD COLUMN `stuck_since` text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `sla_rules` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `rule_key` text NOT NULL,
  `city_id` integer NOT NULL DEFAULT 0,
  `warehouse_id` integer NOT NULL DEFAULT 0,
  `enabled` integer NOT NULL DEFAULT 1,
  `threshold_minutes` integer NOT NULL,
  `responsible_roles` text NOT NULL DEFAULT '',
  `repeat_interval_minutes` integer NOT NULL DEFAULT 5,
  `escalate_after_repeats` integer NOT NULL DEFAULT 3,
  `updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `sla_rules_scope` ON `sla_rules` (`rule_key`, `city_id`, `warehouse_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `sla_scheduler_lock` (
  `id` integer PRIMARY KEY NOT NULL,
  `holder` text NOT NULL DEFAULT '',
  `locked_until` text NOT NULL DEFAULT ''
);
--> statement-breakpoint
INSERT OR IGNORE INTO `sla_scheduler_lock` (`id`, `holder`, `locked_until`) VALUES (1, '', '');
--> statement-breakpoint
INSERT OR IGNORE INTO `sla_rules` (`rule_key`, `city_id`, `warehouse_id`, `enabled`, `threshold_minutes`, `responsible_roles`, `repeat_interval_minutes`, `escalate_after_repeats`, `updated_at`) VALUES
  ('not_accepted', 0, 0, 1, 5, 'store_manager', 5, 3, datetime('now')),
  ('pack_not_started', 0, 0, 1, 10, 'warehouse', 5, 3, datetime('now')),
  ('packing_slow', 0, 0, 1, 15, 'warehouse', 5, 3, datetime('now')),
  ('rider_not_assigned', 0, 0, 1, 5, 'dispatcher', 5, 3, datetime('now')),
  ('pickup_slow', 0, 0, 1, 10, 'rider', 5, 3, datetime('now')),
  ('not_dispatched', 0, 0, 1, 0, 'dispatcher,warehouse', 5, 3, datetime('now')),
  ('late', 0, 0, 1, 0, 'rider', 5, 3, datetime('now'));
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('sla_alert_emails_enabled', 'false');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('sla_ack_pause_minutes', '15');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('sla_digest_cap', '5');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('sla_travel_buffer_minutes', '15');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('alert_cc_support', '');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('alert_cc_sales', '');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('alert_cc_ho', '');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('alert_email_store_manager', '');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('alert_email_warehouse', '');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('alert_email_dispatcher', '');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('alert_email_rider', '');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('alert_email_support', '');
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('alert_email_ho', '');
