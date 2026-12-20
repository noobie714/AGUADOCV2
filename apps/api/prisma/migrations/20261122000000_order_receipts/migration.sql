-- E-receipt fields on Order
ALTER TABLE `Order` ADD COLUMN `receiptNumber` VARCHAR(191) NULL;
ALTER TABLE `Order` ADD COLUMN `receiptToken` VARCHAR(191) NULL;
ALTER TABLE `Order` ADD COLUMN `receiptEmailedAt` DATETIME(3) NULL;

CREATE UNIQUE INDEX `Order_receiptNumber_key` ON `Order`(`receiptNumber`);
CREATE UNIQUE INDEX `Order_receiptToken_key` ON `Order`(`receiptToken`);
