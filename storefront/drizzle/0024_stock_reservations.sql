-- Stock reservations, handover staff, and sellable accounting. Additive.
ALTER TABLE `orders` ADD COLUMN `handed_over_staff_id` integer;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `handed_over_staff_name` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `handed_over_staff_kind` text NOT NULL DEFAULT '';
