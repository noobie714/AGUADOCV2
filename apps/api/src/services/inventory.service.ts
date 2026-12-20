import { prisma } from '../lib/prisma.js';
import { badRequest, notFound } from '../lib/errors.js';
import { createNotification } from './notifications.service.js';
import { mapSku } from '../lib/mappers.js';

export type ReadyShape = 'slim' | 'square' | 'round';

export function lineShapeKey(shape: string | null | undefined): ReadyShape {
  if (shape === 'square') return 'square';
  if (shape === 'round') return 'round';
  return 'slim';
}

function readyTotal(t: {
  readyGallonsSlim: number;
  readyGallonsSquare: number;
  readyGallonsRound: number;
}) {
  return t.readyGallonsSlim + t.readyGallonsSquare + t.readyGallonsRound;
}

function mapTankView(tank: {
  capacityLiters: number;
  currentLiters: number;
  readyGallonsSlim: number;
  readyGallonsSquare: number;
  readyGallonsRound: number;
  litersPerGallon: number;
}) {
  return {
    capacityLiters: tank.capacityLiters,
    currentLiters: tank.currentLiters,
    readyGallonsSlim: tank.readyGallonsSlim,
    readyGallonsSquare: tank.readyGallonsSquare,
    readyGallonsRound: tank.readyGallonsRound,
    readyGallons: readyTotal(tank),
    litersPerGallon: tank.litersPerGallon,
  };
}

export async function getTank() {
  let tank = await prisma.tank.findFirst();
  if (!tank) throw notFound('Tank not configured');
  // Heal any bad rows where current was saved above capacity
  if (tank.currentLiters > tank.capacityLiters) {
    tank = await prisma.tank.update({
      where: { id: tank.id },
      data: { currentLiters: tank.capacityLiters },
    });
  }
  // Keep legacy readyGallons column in sync with per-shape totals
  const total = readyTotal(tank);
  if (tank.readyGallons !== total) {
    tank = await prisma.tank.update({
      where: { id: tank.id },
      data: { readyGallons: total },
    });
  }
  return mapTankView(tank);
}

/** True when the station has tank water or pre-filled ready gallons to prepare an order. */
export async function hasWaterToPrepare() {
  const tank = await getTank();
  return tank.currentLiters > 0 || tank.readyGallons > 0;
}

export async function assertCanPrepareOrders() {
  if (!(await hasWaterToPrepare())) {
    throw badRequest(
      'Cannot prepare orders: tank current is 0 L and there are no ready gallons. Restock inventory first.',
    );
  }
}

export async function updateTank(input: {
  capacityLiters?: number;
  currentLiters?: number;
  readyGallons?: number;
  readyGallonsSlim?: number;
  readyGallonsSquare?: number;
  readyGallonsRound?: number;
  litersPerGallon?: number;
}) {
  const existing = await prisma.tank.findFirst();
  if (!existing) throw notFound('Tank not configured');

  const capacityLiters = input.capacityLiters ?? existing.capacityLiters;
  if (capacityLiters <= 0) throw badRequest('Capacity must be greater than 0');

  const litersPerGallon = input.litersPerGallon ?? existing.litersPerGallon;
  if (litersPerGallon <= 0) throw badRequest('Liters per gallon must be greater than 0');

  let currentLiters = input.currentLiters ?? existing.currentLiters;

  let readyGallonsSlim = existing.readyGallonsSlim;
  let readyGallonsSquare = existing.readyGallonsSquare;
  let readyGallonsRound = existing.readyGallonsRound;

  // Legacy single-field update maps onto Slim containers
  if (input.readyGallons !== undefined && input.readyGallonsSlim === undefined) {
    if (input.readyGallons < 0) throw badRequest('Ready gallons cannot be negative');
    readyGallonsSlim = input.readyGallons;
  }
  if (input.readyGallonsSlim !== undefined) {
    if (input.readyGallonsSlim < 0) throw badRequest('Slim ready gallons cannot be negative');
    readyGallonsSlim = input.readyGallonsSlim;
  }
  if (input.readyGallonsSquare !== undefined) {
    if (input.readyGallonsSquare < 0) throw badRequest('Square ready gallons cannot be negative');
    readyGallonsSquare = input.readyGallonsSquare;
  }
  if (input.readyGallonsRound !== undefined) {
    if (input.readyGallonsRound < 0) throw badRequest('Round ready gallons cannot be negative');
    readyGallonsRound = input.readyGallonsRound;
  }

  const nextTotal = readyGallonsSlim + readyGallonsSquare + readyGallonsRound;
  // Sum only positive per-shape increases so lowering one shape never offsets filling another.
  const addedGallons =
    Math.max(0, readyGallonsSlim - existing.readyGallonsSlim) +
    Math.max(0, readyGallonsSquare - existing.readyGallonsSquare) +
    Math.max(0, readyGallonsRound - existing.readyGallonsRound);

  // Filling more ready gallons draws water from the tank (unless current is set explicitly).
  if (addedGallons > 0 && input.currentLiters === undefined) {
    const litersNeeded = addedGallons * litersPerGallon;
    if (existing.currentLiters + 1e-9 < litersNeeded) {
      throw badRequest(
        `Not enough tank water to fill ${addedGallons} ready gallon(s). Need ${litersNeeded} L, have ${existing.currentLiters} L.`,
      );
    }
    currentLiters = Math.max(0, existing.currentLiters - litersNeeded);
  }

  if (currentLiters < 0) throw badRequest('Current liters cannot be negative');
  if (currentLiters > capacityLiters) {
    throw badRequest(
      `Current liters (${currentLiters}) cannot exceed capacity (${capacityLiters} L)`,
    );
  }

  const touchingReady =
    input.readyGallons !== undefined ||
    input.readyGallonsSlim !== undefined ||
    input.readyGallonsSquare !== undefined ||
    input.readyGallonsRound !== undefined;

  // If capacity was lowered below previous current and current wasn't sent, clamp it
  if (input.capacityLiters !== undefined && input.currentLiters === undefined && !touchingReady) {
    currentLiters = Math.min(existing.currentLiters, capacityLiters);
  }

  const tank = await prisma.tank.update({
    where: { id: existing.id },
    data: {
      capacityLiters,
      currentLiters,
      readyGallonsSlim,
      readyGallonsSquare,
      readyGallonsRound,
      readyGallons: nextTotal,
      ...(input.litersPerGallon !== undefined ? { litersPerGallon } : {}),
    },
  });
  return mapTankView(tank);
}

export async function listSkus() {
  const rows = await prisma.inventorySku.findMany({
    where: { sku: { notIn: ['refill_slim', 'refill_square'] } },
    orderBy: [{ category: 'asc' }, { name: 'asc' }],
  });
  return rows.map(mapSku);
}

/** Find fulfilled orders missing caps/seals restock logs and deduct now. */
export async function repairMissingAccessoryConsumes() {
  const candidates = await prisma.order.findMany({
    where: {
      inventoryConsumedAt: { not: null },
      status: { in: ['Delivered', 'Out_for_Delivery', 'Ready_to_Go'] },
    },
    select: { id: true },
    take: 50,
    orderBy: { inventoryConsumedAt: 'desc' },
  });
  let repaired = 0;
  for (const row of candidates) {
    const result = await consumeInventoryForOrder(row.id);
    if (result.repaired) repaired += 1;
  }
  return { checked: candidates.length, repaired };
}

export async function restock(input: {
  skuId: string;
  quantityDelta: number;
  notes?: string | null;
  actorId?: string;
}) {
  return prisma.$transaction(async (tx) => {
    const sku = await tx.inventorySku.findUnique({ where: { id: input.skuId } });
    if (!sku) throw notFound('SKU not found');
    const quantityAfter = sku.quantity + input.quantityDelta;
    if (quantityAfter < 0) throw badRequest('Insufficient stock');

    const updated = await tx.inventorySku.update({
      where: { id: sku.id },
      data: { quantity: quantityAfter },
    });

    await tx.restockLog.create({
      data: {
        skuId: sku.id,
        actorId: input.actorId,
        quantityDelta: input.quantityDelta,
        quantityAfter,
        notes: input.notes ?? null,
      },
    });

    if (updated.quantity <= updated.lowStockThreshold) {
      await createNotification({
        audience: 'admin',
        type: 'Inventory',
        title: 'Low stock alert',
        body: `${updated.name} is low (${updated.quantity} ${updated.unit}).`,
        meta: { skuId: updated.id },
      });
    }

    return mapSku(updated);
  });
}

export async function listRestockLogs(opts: { page?: number; pageSize?: number } = {}) {
  const page = Math.max(1, opts.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, opts.pageSize ?? 15));
  const where = {};
  const [total, rows] = await Promise.all([
    prisma.restockLog.count({ where }),
    prisma.restockLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { sku: true, actor: { select: { username: true, fullName: true } } },
    }),
  ]);
  return {
    items: rows,
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

const ACCESSORY_ALIASES: Record<string, string[]> = {
  caps: ['caps', 'cap'],
  seals: ['seals', 'seal'],
};

async function findSkuFlexible(tx: Tx, code: string) {
  const aliases = ACCESSORY_ALIASES[code] ?? [code];
  const exact = await tx.inventorySku.findFirst({
    where: { OR: aliases.map((sku) => ({ sku })) },
  });
  if (exact) return exact;

  // Fallback: match by name (production rows may use display names as sku)
  const nameNeedle = code === 'caps' ? 'cap' : code === 'seals' ? 'seal' : code.replace(/^container_/, '');
  const all = await tx.inventorySku.findMany();
  return (
    all.find((s) => aliases.some((a) => s.sku.toLowerCase() === a)) ||
    all.find((s) => s.name.toLowerCase().includes(nameNeedle)) ||
    null
  );
}

/** Ensure caps/seals exist so consume never silently no-ops. */
async function ensureAccessorySku(tx: Tx, code: 'caps' | 'seals') {
  const existing = await findSkuFlexible(tx, code);
  if (existing) return existing;
  return tx.inventorySku.create({
    data: {
      sku: code,
      name: code === 'caps' ? 'Caps' : 'Seals',
      category: 'Accessories',
      quantity: 0,
      lowStockThreshold: 50,
      unit: 'pcs',
    },
  });
}

async function deductSku(
  tx: Tx,
  sku: { id: string; quantity: number },
  quantity: number,
  notes: string,
) {
  if (quantity <= 0) return;
  const next = Math.max(0, sku.quantity - quantity);
  await tx.inventorySku.update({ where: { id: sku.id }, data: { quantity: next } });
  await tx.restockLog.create({
    data: {
      skuId: sku.id,
      quantityDelta: -quantity,
      quantityAfter: next,
      notes,
    },
  });
  // keep in-memory qty correct when same SKU deducted multiple times in one consume
  sku.quantity = next;
}

async function restockSku(
  tx: Tx,
  sku: { id: string; quantity: number },
  quantity: number,
  notes: string,
) {
  if (quantity <= 0) return;
  const next = sku.quantity + quantity;
  await tx.inventorySku.update({ where: { id: sku.id }, data: { quantity: next } });
  await tx.restockLog.create({
    data: {
      skuId: sku.id,
      quantityDelta: quantity,
      quantityAfter: next,
      notes,
    },
  });
  sku.quantity = next;
}

/**
 * Idempotent inventory + tank consume when the station prepares an order.
 *
 * - Refill only: deduct caps + seals (customer already owns the container)
 * - New gallon: deduct that shape's container + caps + seals
 * - Water: use ready gallons first; draw tank liters only for any shortfall
 *
 * Called on admin prepare — not on rider assign/accept/out-for-delivery.
 * Also repairs older fulfills that marked inventoryConsumedAt without logging caps/seals.
 */
export async function consumeInventoryForOrder(orderId: string) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: { lines: true },
    });
    if (!order) throw notFound('Order not found');

    const note = `Consumed by order ${order.orderNumber}`;
    const accessoryLog = await tx.restockLog.findFirst({
      where: {
        notes: { contains: order.orderNumber },
        sku: { OR: [{ sku: 'caps' }, { sku: 'seals' }, { name: { contains: 'Cap' } }, { name: { contains: 'Seal' } }] },
        quantityDelta: { lt: 0 },
      },
    });

    // Already consumed: either accessories were logged, or 100% came from ready gallons (0 tank liters).
    if (order.inventoryConsumedAt && (accessoryLog || order.inventoryTankLitersUsed === 0)) {
      return { alreadyConsumed: true, repaired: false, gallons: 0, liters: 0 };
    }

    const gallons = order.lines.reduce((sum, line) => sum + line.quantity, 0);
    if (gallons <= 0) {
      if (!order.inventoryConsumedAt) {
        await tx.order.update({
          where: { id: orderId },
          data: { inventoryConsumedAt: new Date() },
        });
      }
      return { alreadyConsumed: false, repaired: false, gallons: 0, liters: 0 };
    }

    const capsSku = await ensureAccessorySku(tx, 'caps');
    const sealsSku = await ensureAccessorySku(tx, 'seals');

    const tank = await tx.tank.findFirst();
    if (!tank) throw notFound('Tank not configured');

    // Repair path: legacy order was marked consumed with tank water used but caps/seals never deducted.
    if (order.inventoryConsumedAt && !accessoryLog) {
      const repairGallons =
        order.inventoryTankLitersUsed != null && tank.litersPerGallon > 0
          ? Math.max(0, Math.round(order.inventoryTankLitersUsed / tank.litersPerGallon))
          : gallons;
      if (repairGallons > 0) {
        await deductSku(tx, capsSku, repairGallons, `${note} (repair caps)`);
        await deductSku(tx, sealsSku, repairGallons, `${note} (repair seals)`);
      }
      for (const line of order.lines) {
        if (line.kind !== 'new') continue;
        const shapeKey =
          line.shape === 'square' ? 'square' : line.shape === 'round' ? 'round' : 'slim';
        const container = await findSkuFlexible(tx, `container_${shapeKey}`);
        if (container) {
          await deductSku(tx, container, line.quantity, `${note} (repair container)`);
        }
      }
      return { alreadyConsumed: false, repaired: repairGallons > 0, gallons: repairGallons, liters: 0 };
    }

    // Use ready gallons per container shape ONLY for "new" gallons.
    // Refill orders never decrease ready gallons — they always draw from the tank (plus caps & seals).
    const needNewByShape: Record<ReadyShape, number> = { slim: 0, square: 0, round: 0 };
    let refillGallons = 0;
    for (const line of order.lines) {
      if (line.kind === 'new') {
        needNewByShape[lineShapeKey(line.shape)] += line.quantity;
      } else {
        refillGallons += line.quantity;
      }
    }

    const fromReadyByShape: Record<ReadyShape, number> = {
      slim: Math.min(Math.max(0, tank.readyGallonsSlim), needNewByShape.slim),
      square: Math.min(Math.max(0, tank.readyGallonsSquare), needNewByShape.square),
      round: Math.min(Math.max(0, tank.readyGallonsRound), needNewByShape.round),
    };
    const fromReady =
      fromReadyByShape.slim + fromReadyByShape.square + fromReadyByShape.round;
    const fromTankGallons =
      refillGallons +
      (needNewByShape.slim - fromReadyByShape.slim) +
      (needNewByShape.square - fromReadyByShape.square) +
      (needNewByShape.round - fromReadyByShape.round);
    const litersFromTank = fromTankGallons * tank.litersPerGallon;

    if (fromTankGallons > 0 && tank.currentLiters + 1e-9 < litersFromTank) {
      throw badRequest(
        `Not enough water to prepare ${gallons} gallon(s). Ready slim/square/round: ${tank.readyGallonsSlim}/${tank.readyGallonsSquare}/${tank.readyGallonsRound}; tank shortfall needs ${litersFromTank} L but only ${tank.currentLiters} L left.`,
      );
    }

    for (const line of order.lines) {
      if (line.kind === 'new') {
        const shapeKey =
          line.shape === 'square' ? 'square' : line.shape === 'round' ? 'round' : 'slim';
        const container = await findSkuFlexible(tx, `container_${shapeKey}`);
        if (container) {
          await deductSku(tx, container, line.quantity, note);
        }
      }
    }

    // Deduct caps + seals only for gallons freshly filled from the tank (no ready stock for that shape).
    // Categories covered by ready gallons are already capped and sealed — do not deduct accessories.
    if (fromTankGallons > 0) {
      await deductSku(tx, capsSku, fromTankGallons, note);
      await deductSku(tx, sealsSku, fromTankGallons, note);
    }

    const nextSlim = Math.max(0, tank.readyGallonsSlim - fromReadyByShape.slim);
    const nextSquare = Math.max(0, tank.readyGallonsSquare - fromReadyByShape.square);
    const nextRound = Math.max(0, tank.readyGallonsRound - fromReadyByShape.round);

    await tx.tank.update({
      where: { id: tank.id },
      data: {
        readyGallonsSlim: nextSlim,
        readyGallonsSquare: nextSquare,
        readyGallonsRound: nextRound,
        readyGallons: nextSlim + nextSquare + nextRound,
        currentLiters: Math.max(0, tank.currentLiters - litersFromTank),
      },
    });

    await tx.order.update({
      where: { id: orderId },
      data: {
        inventoryConsumedAt: new Date(),
        inventoryReadyGallonsUsed: fromReady,
        inventoryTankLitersUsed: litersFromTank,
      },
    });

    return {
      alreadyConsumed: false,
      repaired: false,
      gallons,
      liters: litersFromTank,
      fromReady,
      fromReadyByShape,
      fromTankGallons,
    };
  });
}

/**
 * Idempotent reverse of consumeInventoryForOrder (e.g. customer/admin cancel after prepare).
 * Restores "new" gallons to ready gallons only — never adds back SKU levels (containers,
 * caps, seals) and never refills tank liters.
 */
export async function restoreInventoryForOrder(orderId: string) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: { lines: true },
    });
    if (!order) throw notFound('Order not found');
    if (!order.inventoryConsumedAt) {
      return { restored: false, alreadyRestored: false, gallons: 0, liters: 0 };
    }

    const gallons = order.lines.reduce((sum, line) => sum + line.quantity, 0);
    if (gallons <= 0) {
      await tx.order.update({
        where: { id: orderId },
        data: { inventoryConsumedAt: null },
      });
      return { restored: true, alreadyRestored: false, gallons: 0, liters: 0 };
    }

    const tank = await tx.tank.findFirst();
    if (!tank) throw notFound('Tank not configured');

    // Return only "new" gallons to ready gallons by container shape — refills are not added,
    // and tank liters are never refilled.
    const readyBackByShape: Record<ReadyShape, number> = { slim: 0, square: 0, round: 0 };
    for (const line of order.lines) {
      if (line.kind !== 'new') continue;
      readyBackByShape[lineShapeKey(line.shape)] += line.quantity;
    }
    const readyBack =
      readyBackByShape.slim + readyBackByShape.square + readyBackByShape.round;

    if (readyBack > 0) {
      const nextSlim = tank.readyGallonsSlim + readyBackByShape.slim;
      const nextSquare = tank.readyGallonsSquare + readyBackByShape.square;
      const nextRound = tank.readyGallonsRound + readyBackByShape.round;

      await tx.tank.update({
        where: { id: tank.id },
        data: {
          readyGallonsSlim: nextSlim,
          readyGallonsSquare: nextSquare,
          readyGallonsRound: nextRound,
          readyGallons: nextSlim + nextSquare + nextRound,
        },
      });
    }

    await tx.order.update({
      where: { id: orderId },
      data: {
        inventoryConsumedAt: null,
        inventoryReadyGallonsUsed: null,
        inventoryTankLitersUsed: null,
      },
    });

    return { restored: true, alreadyRestored: false, gallons, liters: 0, readyBack, readyBackByShape };
  });
}
