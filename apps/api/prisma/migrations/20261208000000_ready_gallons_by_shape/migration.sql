-- AlterTable
ALTER TABLE `Tank`
  ADD COLUMN `readyGallonsSlim` INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN `readyGallonsSquare` INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN `readyGallonsRound` INTEGER NOT NULL DEFAULT 0;

-- Preserve existing ready stock under Slim containers
UPDATE `Tank` SET `readyGallonsSlim` = `readyGallons`;
