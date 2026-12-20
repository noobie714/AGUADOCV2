-- Payment reference number (Xendit / GCash / Maya / online)
ALTER TABLE `Payment` ADD COLUMN `referenceNo` VARCHAR(191) NULL;
CREATE INDEX `Payment_referenceNo_idx` ON `Payment`(`referenceNo`);
