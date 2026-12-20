-- Debt history entries (product charges, payments, adjustments)
CREATE TABLE `DebtLedgerEntry` (
    `id` VARCHAR(191) NOT NULL,
    `debtCustomerId` VARCHAR(191) NOT NULL,
    `kind` ENUM('charge', 'payment', 'adjustment') NOT NULL,
    `productId` VARCHAR(191) NULL,
    `productName` VARCHAR(191) NULL,
    `quantity` INTEGER NULL,
    `unitPriceCentavos` INTEGER NULL,
    `amountCentavos` INTEGER NOT NULL,
    `note` TEXT NULL,
    `orderId` VARCHAR(191) NULL,
    `recordedById` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE INDEX `DebtLedgerEntry_debtCustomerId_createdAt_idx` ON `DebtLedgerEntry`(`debtCustomerId`, `createdAt`);
CREATE INDEX `DebtLedgerEntry_productId_idx` ON `DebtLedgerEntry`(`productId`);

ALTER TABLE `DebtLedgerEntry` ADD CONSTRAINT `DebtLedgerEntry_debtCustomerId_fkey` FOREIGN KEY (`debtCustomerId`) REFERENCES `DebtCustomer`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `DebtLedgerEntry` ADD CONSTRAINT `DebtLedgerEntry_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `Product`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
