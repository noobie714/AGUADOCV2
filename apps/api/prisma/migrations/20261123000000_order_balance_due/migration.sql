-- Remaining balance when customer pays less than order total (posted to debt)
ALTER TABLE `Order` ADD COLUMN `balanceDueCentavos` INTEGER NOT NULL DEFAULT 0;
