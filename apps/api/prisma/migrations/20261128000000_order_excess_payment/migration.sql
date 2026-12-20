-- Excess / overpayment tracking on orders (store credit until refunded)
ALTER TABLE `Order` ADD COLUMN `excessCentavos` INTEGER NOT NULL DEFAULT 0;
ALTER TABLE `Order` ADD COLUMN `excessRefundedAt` DATETIME(3) NULL;
