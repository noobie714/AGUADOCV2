import { PrismaClient } from '@prisma/client';
import argon2 from 'argon2';
import { CURRENT_TERMS_VERSION, DEFAULT_STORE, SEED_PRICES } from '@aguadoc/shared';

const prisma = new PrismaClient();

async function hash(pw: string) {
  return argon2.hash(pw, { type: argon2.argon2id });
}

async function main() {
  console.log('Seeding AguaDoc…');

  await prisma.refreshToken.deleteMany();
  await prisma.riderLocation.deleteMany();
  await prisma.orderLine.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.debtSettlement.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.restockLog.deleteMany();
  await prisma.smsLog.deleteMany();
  await prisma.order.deleteMany();
  await prisma.debtCustomer.deleteMany();
  await prisma.user.deleteMany();
  await prisma.product.deleteMany();
  await prisma.inventorySku.deleteMany();
  await prisma.tank.deleteMany();
  await prisma.smsTemplate.deleteMany();
  await prisma.setting.deleteMany();

  const [admin, customer, rider] = await Promise.all([
    prisma.user.create({
      data: {
        username: 'admin',
        email: 'admin@aguadoc.local',
        passwordHash: await hash('Default@123'),
        fullName: 'Station Admin',
        phone: '09171234567',
        address: DEFAULT_STORE.address,
        role: 'admin',
        gender: 'prefer_not_to_say',
        termsVersion: CURRENT_TERMS_VERSION,
        termsAcceptedAt: new Date(),
      },
    }),
    prisma.user.create({
      data: {
        username: 'customer',
        email: 'customer@aguadoc.local',
        passwordHash: await hash('Default@123'),
        fullName: 'Juan Dela Cruz',
        phone: '09181234567',
        address: 'Basak, Lapu-Lapu City, Cebu',
        role: 'customer',
        gender: 'male',
        termsVersion: CURRENT_TERMS_VERSION,
        termsAcceptedAt: new Date(),
      },
    }),
    prisma.user.create({
      data: {
        username: 'rider',
        email: 'rider@aguadoc.local',
        passwordHash: await hash('Default@123'),
        fullName: 'Pedro Santos',
        phone: '09191234567',
        role: 'rider',
        gender: 'male',
        termsVersion: CURRENT_TERMS_VERSION,
        termsAcceptedAt: new Date(),
      },
    }),
  ]);

  const products = [
    {
      sku: 'refill_slim',
      name: 'Gallon Refill Only — Slim',
      kind: 'refill' as const,
      shape: 'slim' as const,
      priceCentavos: SEED_PRICES.refill_slim,
    },
    {
      sku: 'refill_round',
      name: 'Gallon Refill Only — Round',
      kind: 'refill' as const,
      shape: 'round' as const,
      priceCentavos: SEED_PRICES.refill_round,
    },
    {
      sku: 'refill_square',
      name: 'Gallon Refill Only — Square',
      kind: 'refill' as const,
      shape: 'square' as const,
      priceCentavos: SEED_PRICES.refill_square,
    },
    {
      sku: 'new_slim',
      name: 'New Gallon Container w/ Water — Slim',
      kind: 'new' as const,
      shape: 'slim' as const,
      priceCentavos: SEED_PRICES.new_slim,
    },
    {
      sku: 'new_round',
      name: 'New Gallon Container w/ Water — Round',
      kind: 'new' as const,
      shape: 'round' as const,
      priceCentavos: SEED_PRICES.new_round,
    },
    {
      sku: 'new_square',
      name: 'New Gallon Container w/ Water — Square',
      kind: 'new' as const,
      shape: 'square' as const,
      priceCentavos: SEED_PRICES.new_square,
    },
  ];

  for (const p of products) {
    await prisma.product.create({ data: p });
  }

  await prisma.tank.create({
    data: {
      capacityLiters: 5000,
      currentLiters: 4200,
      readyGallons: 80,
      readyGallonsSlim: 40,
      readyGallonsSquare: 20,
      readyGallonsRound: 20,
      litersPerGallon: 19,
    },
  });

  const skus = [
    { sku: 'container_slim', name: 'Slim containers', category: 'Containers', quantity: 120, lowStockThreshold: 20 },
    { sku: 'container_round', name: 'Round containers', category: 'Containers', quantity: 90, lowStockThreshold: 20 },
    { sku: 'container_square', name: 'Square containers', category: 'Containers', quantity: 60, lowStockThreshold: 15 },
    { sku: 'caps', name: 'Caps', category: 'Accessories', quantity: 300, lowStockThreshold: 50 },
    { sku: 'seals', name: 'Seals', category: 'Accessories', quantity: 280, lowStockThreshold: 50 },
  ];
  for (const s of skus) {
    await prisma.inventorySku.create({ data: s });
  }

  await prisma.setting.createMany({
    data: [
      { key: 'store.name', value: DEFAULT_STORE.name },
      { key: 'store.address', value: DEFAULT_STORE.address },
      { key: 'store.lat', value: String(DEFAULT_STORE.lat) },
      { key: 'store.lng', value: String(DEFAULT_STORE.lng) },
      { key: 'pricing.delivery_fee_centavos', value: String(SEED_PRICES.delivery_fee) },
      { key: 'urls.frontend', value: process.env.FRONTEND_URL ?? 'http://localhost:5173' },
      { key: 'urls.backend_public', value: process.env.BACKEND_PUBLIC_URL ?? 'http://localhost:3001' },
      { key: 'semaphore.sender_name', value: 'AguaDoc' },
    ],
  });

  await prisma.smsTemplate.createMany({
    data: [
      {
        name: 'Order update',
        body: 'Hi [Name], your AguaDoc order [Order] is now [Status]. Address: [Address]',
      },
      {
        name: 'Debt reminder',
        body: 'Hi [Name], gentle reminder from AguaDoc about your outstanding balance of [Balance], due on [DUE]. Salamat!',
      },
      {
        name: 'Debt due reminder',
        body: 'Hi [Name], reminder from AguaDoc: amount to be paid is [Balance], due on [DUE]. Please settle at the station. Salamat!',
      },
    ],
  });

  await prisma.debtCustomer.create({
    data: {
      name: 'Maria Reyes',
      phone: '09201234567',
      address: 'Pajo, Lapu-Lapu City',
      balanceCentavos: 45000,
      notes: 'Regular walk-in credit',
      linkedUserId: null,
    },
  });

  console.log('Seeded users:', {
    admin: admin.username,
    customer: customer.username,
    rider: rider.username,
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
