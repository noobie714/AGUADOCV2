-- AguaDoc seed data (MySQL / MariaDB)
-- Mirrors apps/api/prisma/seed.ts
-- All seed users password: Default@123
--
-- Password hashes are stored via UNHEX(...) so phpMyAdmin / clients
-- cannot corrupt argon2 strings that contain $ and +.
--
-- Usage:
--   mysql -u USER -p DBNAME < apps/api/prisma/seed.sql
--   or Import in Hostinger phpMyAdmin
--
-- WARNING: clears transactional + catalog seed tables before insert.

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- Ensure argon2 hashes fit (Prisma default VARCHAR(191) is tight)
ALTER TABLE `User` MODIFY `passwordHash` VARCHAR(255) NOT NULL;

DELETE FROM `RefreshToken`;
DELETE FROM `RiderLocation`;
DELETE FROM `OrderLine`;
DELETE FROM `Payment`;
DELETE FROM `DebtSettlement`;
DELETE FROM `Notification`;
DELETE FROM `RestockLog`;
DELETE FROM `SmsLog`;
DELETE FROM `Order`;
DELETE FROM `DebtCustomer`;
DELETE FROM `User`;
DELETE FROM `Product`;
DELETE FROM `InventorySku`;
DELETE FROM `Tank`;
DELETE FROM `SmsTemplate`;
DELETE FROM `Setting`;

SET FOREIGN_KEY_CHECKS = 1;

SET @admin_id    = '11111111-1111-1111-1111-111111111111';
SET @customer_id = '22222222-2222-2222-2222-222222222222';
SET @rider_id    = '33333333-3333-3333-3333-333333333333';
SET @now = UTC_TIMESTAMP(3);

-- argon2id of Default@123 (UTF-8 hex — do not edit by hand)
SET @pw = CONVERT(UNHEX('246172676f6e32696424763d3139246d3d36353533362c743d332c703d3424672f4d755838775441744352334333357247484a48412478715a3948565842496a594a3764446974594e73444d67337a70496a6961742f4b69506e4d715135595173') USING utf8mb4);

INSERT INTO `User` (
  `id`, `username`, `email`, `passwordHash`, `phone`, `fullName`, `address`,
  `gender`, `role`, `termsVersion`, `termsAcceptedAt`, `active`, `createdAt`, `updatedAt`
) VALUES
(
  @admin_id, 'admin', 'admin@aguadoc.local', @pw, '09171234567', 'Station Admin',
  'Lapu-Lapu City, Cebu, Philippines', 'prefer_not_to_say', 'admin', '1.0.0', @now, 1, @now, @now
),
(
  @customer_id, 'customer', 'customer@aguadoc.local', @pw, '09181234567', 'Juan Dela Cruz',
  'Basak, Lapu-Lapu City, Cebu', 'male', 'customer', '1.0.0', @now, 1, @now, @now
),
(
  @rider_id, 'rider', 'rider@aguadoc.local', @pw, '09191234567', 'Pedro Santos',
  NULL, 'male', 'rider', '1.0.0', @now, 1, @now, @now
);

INSERT INTO `Product` (
  `id`, `sku`, `name`, `kind`, `shape`, `priceCentavos`, `active`, `createdAt`, `updatedAt`
) VALUES
(UUID(), 'refill_slim',   'Gallon Refill Only - Slim',              'refill', 'slim',   2500, 1, @now, @now),
(UUID(), 'refill_round',  'Gallon Refill Only - Round',             'refill', 'round',  2500, 1, @now, @now),
(UUID(), 'refill_square', 'Gallon Refill Only - Square',            'refill', 'square', 3000, 1, @now, @now),
(UUID(), 'new_slim',      'New Gallon Container w/ Water - Slim',   'new',    'slim',  20000, 1, @now, @now),
(UUID(), 'new_round',     'New Gallon Container w/ Water - Round',  'new',    'round', 20000, 1, @now, @now),
(UUID(), 'new_square',    'New Gallon Container w/ Water - Square', 'new',    'square',22000, 1, @now, @now);

INSERT INTO `Tank` (
  `id`, `capacityLiters`, `currentLiters`, `readyGallons`, `litersPerGallon`, `updatedAt`
) VALUES (
  UUID(), 5000, 4200, 80, 19, @now
);

INSERT INTO `InventorySku` (
  `id`, `sku`, `name`, `category`, `quantity`, `lowStockThreshold`, `unit`, `createdAt`, `updatedAt`
) VALUES
(UUID(), 'container_slim',   'Slim containers',      'Containers', 120, 20, 'pcs', @now, @now),
(UUID(), 'container_round',  'Round containers',     'Containers',  90, 20, 'pcs', @now, @now),
(UUID(), 'container_square', 'Square containers',    'Containers',  60, 15, 'pcs', @now, @now),
(UUID(), 'refill_slim',      'Slim refill units',    'Refill',     200, 40, 'pcs', @now, @now),
(UUID(), 'refill_square',    'Square refill units',  'Refill',     150, 30, 'pcs', @now, @now),
(UUID(), 'caps',             'Caps',                 'Accessories',300, 50, 'pcs', @now, @now),
(UUID(), 'seals',            'Seals',                'Accessories',280, 50, 'pcs', @now, @now);

INSERT INTO `Setting` (`key`, `value`, `isSecret`, `updatedAt`) VALUES
('store.name', 'AguaDoc Refilling Station', 0, @now),
('store.address', 'Lapu-Lapu City, Cebu, Philippines', 0, @now),
('store.lat', '10.3157', 0, @now),
('store.lng', '123.974', 0, @now),
('pricing.delivery_fee_centavos', '2000', 0, @now),
('urls.frontend', 'https://aguadocv2.codeinfra.online', 0, @now),
('urls.backend_public', 'https://aguadocv2.codeinfra.online', 0, @now),
('semaphore.sender_name', 'AguaDoc', 0, @now);

INSERT INTO `SmsTemplate` (`id`, `name`, `body`, `createdAt`, `updatedAt`) VALUES
(
  UUID(),
  'Order update',
  'Hi [Name], your AguaDoc order [Order] is now [Status]. Address: [Address]',
  @now, @now
),
(
  UUID(),
  'Debt reminder',
  'Hi [Name], gentle reminder from AguaDoc about your outstanding balance. Salamat!',
  @now, @now
);

INSERT INTO `DebtCustomer` (
  `id`, `name`, `phone`, `address`, `balanceCentavos`, `linkedUserId`, `notes`, `createdAt`, `updatedAt`
) VALUES (
  UUID(),
  'Maria Reyes',
  '09201234567',
  'Pajo, Lapu-Lapu City',
  45000,
  NULL,
  'Regular walk-in credit',
  @now, @now
);

-- Sanity check (optional): passwordHash should start with $argon2id$ and be ~97 chars
-- SELECT username, CHAR_LENGTH(passwordHash) AS len, LEFT(passwordHash, 20) AS prefix FROM User;
