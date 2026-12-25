-- Conmart Wallet: refunds credit a store wallet instead of the bank/card/UPI.
-- Additive. Existing orders keep wallet_paid_paise = 0.
-- A concurrent branch may also add 0030; renumber on rebase if needed.

CREATE TABLE IF NOT EXISTS `wallet_accounts` (
  `customer_id` integer PRIMARY KEY NOT NULL,
  `balance_paise` integer NOT NULL DEFAULT 0,
  `updated_at` text NOT NULL,
  FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `wallet_ledger` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `customer_id` integer NOT NULL,
  `type` text NOT NULL,
  `amount_paise` integer NOT NULL,
  `reason` text NOT NULL,
  `order_id` integer,
  `refund_id` integer,
  `return_id` integer,
  `note` text NOT NULL DEFAULT '',
  `created_by` integer,
  `idempotency_key` text NOT NULL,
  `created_at` text NOT NULL,
  `balance_after` integer NOT NULL,
  FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`),
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `wallet_ledger_idempotency` ON `wallet_ledger` (`idempotency_key`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `wallet_ledger_customer` ON `wallet_ledger` (`customer_id`, `id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `wallet_ledger_order` ON `wallet_ledger` (`order_id`, `id`);
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `wallet_paid_paise` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) VALUES ('wallet_enabled', 'true');
