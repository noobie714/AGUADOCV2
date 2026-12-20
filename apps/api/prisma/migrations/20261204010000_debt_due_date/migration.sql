-- AlterTable
ALTER TABLE `DebtCustomer` ADD COLUMN `dueDate` DATETIME(3) NULL;

-- CreateIndex
CREATE INDEX `DebtCustomer_dueDate_idx` ON `DebtCustomer`(`dueDate`);
