-- AlterTable
ALTER TABLE `Order` ADD COLUMN `inventoryReadyGallonsUsed` INTEGER NULL,
    ADD COLUMN `inventoryTankLitersUsed` DOUBLE NULL;
