import {
  addMoney,
  formatPHP,
  multiplyMoney,
  type CreateOrderInput,
  type TripLeg,
} from '@aguadoc/shared';
import { prisma } from '../lib/prisma.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { mapOrder } from '../lib/mappers.js';
import { toDbStatus } from '../lib/order-status.js';
import { getDeliveryFeeCentavos } from './settings.service.js';
import { createNotification } from './notifications.service.js';
import {
  assertCanPrepareOrders,
  consumeInventoryForOrder,
  restoreInventoryForOrder,
} from './inventory.service.js';
import { notifyCustomerSms } from './sms.service.js';
import { issueAndEmailReceipt } from './receipts.service.js';
import {
  postOrderExcessCreditToDebt,
  postOrderShortfallToDebt,
  reverseOrderExcessCredit,
} from './debt.service.js';

function settlementAmounts(totalCentavos: number, collected: number | null | undefined) {
  const paid = collected == null ? totalCentavos : Math.max(0, Math.round(collected));
  const balanceDueCentavos = Math.max(0, totalCentavos - paid);
  const excessCentavos = Math.max(0, paid - totalCentavos);
  return {
    paidCentavos: Math.min(paid, totalCentavos),
    balanceDueCentavos,
    excessCentavos,
    rawCollected: paid,
  };
}

function orderInclude() {
  return {
    lines: true,
    rider: true,
    customer: true,
  } as const;
}

async function nextOrderNumber(): Promise<string> {
  const today = new Date();
  const y = today.getFullYear().toString().slice(-2);
  const m = String(today.getMonth() + 1).padStart(2, '0');
  const d = String(today.getDate()).padStart(2, '0');
  const prefix = `AD${y}${m}${d}`;
  const count = await prisma.order.count({
    where: { orderNumber: { startsWith: prefix } },
  });
  return `${prefix}-${String(count + 1).padStart(4, '0')}`;
}

export async function createOrder(customerId: string, input: CreateOrderInput) {
  const products = await prisma.product.findMany({
    where: { id: { in: input.lines.map((l) => l.productId) }, active: true },
  });
  if (products.length !== input.lines.length) throw badRequest('Invalid product selection');

  const productMap = new Map(products.map((p) => [p.id, p]));
  let subtotal = 0;
  const lineData = input.lines.map((line) => {
    const product = productMap.get(line.productId)!;
    const lineTotal = multiplyMoney(product.priceCentavos, line.quantity);
    subtotal = addMoney(subtotal, lineTotal);
    return {
      productId: product.id,
      productName: product.name,
      kind: product.kind,
      shape: product.shape,
      quantity: line.quantity,
      unitPriceCentavos: product.priceCentavos,
      lineTotalCentavos: lineTotal,
    };
  });

  const deliveryFee =
    input.type === 'delivery' ? await getDeliveryFeeCentavos() : 0;
  const total = addMoney(subtotal, deliveryFee);
  const hasRefill = lineData.some((l) => l.kind === 'refill');

  const customer = await prisma.user.findUnique({ where: { id: customerId } });
  if (!customer) throw notFound('Customer not found');

  const lineKey = (lines: { productId: string; quantity: number }[]) =>
    [...lines]
      .map((l) => `${l.productId}:${l.quantity}`)
      .sort()
      .join('|');
  const incomingKey = lineKey(input.lines);

  // Guard double-submit: reuse a matching Pending order from the last 2 minutes
  const order = await prisma.$transaction(async (tx) => {
    const since = new Date(Date.now() - 2 * 60 * 1000);
    const recent = await tx.order.findMany({
      where: {
        customerId,
        type: input.type,
        paymentMode: input.paymentMode,
        status: 'Pending',
        totalCentavos: total,
        createdAt: { gte: since },
      },
      include: orderInclude(),
      orderBy: { createdAt: 'desc' },
      take: 5,
    });
    const duplicate = recent.find((o) => lineKey(o.lines) === incomingKey);
    if (duplicate) return { order: duplicate, created: false as const };

    const isWalkIn = input.type === 'walk_in';
    const created = await tx.order.create({
      data: {
        orderNumber: await nextOrderNumber(),
        type: input.type,
        status: 'Pending',
        paymentMode: isWalkIn ? 'walk_in' : input.paymentMode,
        paymentStatus: 'pending',
        customerId,
        customerName: customer.fullName,
        customerPhone: input.phone ?? customer.phone,
        address: isWalkIn ? null : (input.address ?? customer.address),
        notes: input.notes ?? null,
        lat: isWalkIn ? null : (input.lat ?? null),
        lng: isWalkIn ? null : (input.lng ?? null),
        scheduledFor: input.scheduledFor ? new Date(input.scheduledFor) : null,
        deliveryFeeCentavos: deliveryFee,
        subtotalCentavos: subtotal,
        totalCentavos: total,
        tripLeg:
          input.type === 'delivery' && hasRefill
            ? 'pickup'
            : input.type === 'delivery'
              ? 'deliver'
              : null,
        lines: { create: lineData },
      },
      include: orderInclude(),
    });
    return { order: created, created: true as const };
  });

  if (order.created) {
    await createNotification({
      audience: 'admin',
      type: 'Order',
      title: 'New order',
      body: `Order ${order.order.orderNumber} placed (${input.type}).`,
      meta: { orderId: order.order.id },
    });
  }

  return mapOrder(order.order);
}

export async function getOrderById(id: string) {
  const order = await prisma.order.findUnique({ where: { id }, include: orderInclude() });
  if (!order) throw notFound('Order not found');
  return mapOrder(order);
}

export async function listOrders(filters: {
  customerId?: string;
  riderId?: string;
  status?: string;
  type?: string;
  unassigned?: boolean;
  q?: string;
  page?: number;
  pageSize?: number;
  board?: 'open' | 'active' | 'history';
}) {
  const page = filters.page ?? 1;
  const pageSize = Math.min(filters.pageSize ?? 20, 100);
  const where: Record<string, unknown> = {};

  if (filters.customerId) where.customerId = filters.customerId;
  if (filters.riderId) where.riderId = filters.riderId;
  if (filters.type) where.type = filters.type;
  if (filters.unassigned) where.riderId = null;
  if (filters.status) where.status = toDbStatus(filters.status as never);

  if (filters.board === 'open') {
    where.type = 'delivery';
    where.status = { in: ['Pending', 'Assigned'] };
    where.OR = [{ riderId: null }, { riderId: filters.riderId }];
  } else if (filters.board === 'active') {
    where.type = 'delivery';
    where.riderId = filters.riderId;
    where.status = { in: ['Assigned', 'Accepted', 'Processing', 'Out_for_Delivery'] };
  } else if (filters.board === 'history') {
    where.type = 'delivery';
    where.riderId = filters.riderId;
    where.status = { in: ['Delivered', 'Cancelled'] };
  }

  if (filters.q) {
    where.OR = [
      { orderNumber: { contains: filters.q } },
      { customerName: { contains: filters.q } },
      { address: { contains: filters.q } },
      { customerPhone: { contains: filters.q } },
    ];
  }

  const [total, rows] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({
      where,
      include: orderInclude(),
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return {
    items: rows.map(mapOrder),
    total,
    page,
    pageSize,
    totalPages: Math.ceil(total / pageSize),
  };
}

export async function assignRider(orderId: string, riderId: string) {
  const rider = await prisma.user.findFirst({ where: { id: riderId, role: 'rider', active: true } });
  if (!rider) throw badRequest('Invalid rider');

  const existing = await prisma.order.findUnique({ where: { id: orderId } });
  if (!existing) throw notFound('Order not found');
  if (existing.type === 'walk_in') {
    throw badRequest('Walk-in orders are handled at the station — no rider assignment');
  }
  if (['Delivered', 'Cancelled'].includes(existing.status)) {
    throw badRequest('Cannot assign a rider to a delivered or cancelled order');
  }

  const order = await prisma.order.update({
    where: { id: orderId },
    data: {
      riderId,
      status: 'Assigned',
      assignedAt: new Date(),
    },
    include: orderInclude(),
  });

  await createNotification({
    userId: riderId,
    audience: 'rider',
    type: 'Order',
    title: 'New assignment',
    body: `Order ${order.orderNumber} assigned to you.`,
    meta: { orderId },
  });

  return mapOrder(order);
}

export async function claimOrder(orderId: string, riderId: string) {
  const existing = await prisma.order.findUnique({ where: { id: orderId } });
  if (!existing) throw notFound('Order not found');
  if (existing.type === 'walk_in') {
    throw badRequest('Walk-in orders stay at the station — riders cannot claim them');
  }
  if (existing.riderId && existing.riderId !== riderId) throw conflictClaim();
  if (!['Pending', 'Assigned'].includes(existing.status)) {
    throw badRequest('Order is not claimable');
  }

  const order = await prisma.order.update({
    where: { id: orderId },
    data: {
      riderId,
      status: 'Assigned',
      assignedAt: existing.assignedAt ?? new Date(),
    },
    include: orderInclude(),
  });
  return mapOrder(order);
}

function conflictClaim(): never {
  throw badRequest('Order already claimed by another rider');
}

export async function declineOrder(orderId: string, riderId: string, reason: string) {
  const existing = await prisma.order.findUnique({ where: { id: orderId } });
  if (!existing) throw notFound('Order not found');
  if (existing.riderId !== riderId) throw forbidden();
  if (!['Assigned', 'Accepted'].includes(existing.status)) {
    throw badRequest('Cannot decline at this stage');
  }

  const order = await prisma.order.update({
    where: { id: orderId },
    data: {
      riderId: null,
      status: 'Pending',
      assignedAt: null,
      acceptedAt: null,
      declineReason: reason,
    },
    include: orderInclude(),
  });

  await createNotification({
    audience: 'admin',
    type: 'Order',
    title: 'Rider declined',
    body: `Order ${order.orderNumber} declined: ${reason}`,
    meta: { orderId },
  });

  return mapOrder(order);
}

const ADVANCE: Record<string, string[]> = {
  Assigned: ['Accepted'],
  Accepted: ['Processing', 'Out_for_Delivery', 'Ready_to_Go'],
  Processing: ['Out_for_Delivery', 'Ready_to_Go', 'Delivered'],
  Out_for_Delivery: ['Delivered'],
  Ready_to_Go: ['Delivered'],
  Pending: ['Assigned', 'Cancelled'],
};

export async function riderAdvanceStatus(
  orderId: string,
  riderId: string,
  nextApiStatus: 'Accepted' | 'Out for Delivery' | 'Delivered',
) {
  const existing = await prisma.order.findUnique({
    where: { id: orderId },
    include: { lines: true },
  });
  if (!existing) throw notFound('Order not found');
  if (existing.riderId !== riderId) throw forbidden();

  const nextDb = toDbStatus(nextApiStatus);
  const allowed = ADVANCE[existing.status] ?? [];
  if (!allowed.includes(nextDb) && !(existing.status === 'Accepted' && nextDb === 'Out_for_Delivery')) {
    // allow Accepted -> Out for Delivery directly
    if (!(existing.status === 'Accepted' && nextDb === 'Out_for_Delivery')) {
      throw badRequest(`Cannot move from ${existing.status} to ${nextDb}`);
    }
  }

  if (nextDb === 'Delivered') {
    const hasRefill = existing.lines.some((l) => l.kind === 'refill');
    if (hasRefill && existing.tripLeg !== 'deliver') {
      throw badRequest('Complete all refill trip legs before marking Delivered');
    }
    if (hasRefill && !existing.inventoryConsumedAt) {
      throw badRequest(
        'Admin must deduct stock while the rider is heading back to the station before this refill can be delivered.',
      );
    }
  }

  const data: Record<string, unknown> = { status: nextDb };
  if (nextDb === 'Accepted') data.acceptedAt = new Date();
  if (nextDb === 'Out_for_Delivery') data.outForDeliveryAt = new Date();
  if (nextDb === 'Delivered') data.deliveredAt = new Date();

  const order = await prisma.order.update({
    where: { id: orderId },
    data,
    include: orderInclude(),
  });

  if (nextDb === 'Accepted') {
    await notifyCustomerSms({
      phone: order.customerPhone,
      name: order.customerName,
      orderNumber: order.orderNumber,
      status: 'Accepted',
      address: order.address,
      template:
        'Hi [Name], your AguaDoc order [Order] was accepted by a rider. Status: [Status].',
    });
  }
  if (nextDb === 'Out_for_Delivery') {
    const isRefillPickup =
      order.lines.some((l) => l.kind === 'refill') &&
      (order.tripLeg === 'pickup' || order.tripLeg === null);
    // Stock was deducted at station prepare — do not deduct again on assign/accept/out-for-delivery.
    await notifyCustomerSms({
      phone: order.customerPhone,
      name: order.customerName,
      orderNumber: order.orderNumber,
      status: isRefillPickup ? 'Pickup on the way' : 'Out for Delivery',
      address: order.address,
      template: isRefillPickup
        ? 'Hi [Name], our rider is on the way to pick up your empty container(s) for AguaDoc refill order [Order]. Track them in the app!'
        : 'Hi [Name], your AguaDoc order [Order] is out for delivery. Track it in the app!',
    });
    if (order.customerId) {
      await createNotification({
        userId: order.customerId,
        audience: 'customer',
        type: 'Order',
        title: isRefillPickup ? 'Rider on the way for pickup' : 'Out for delivery',
        body: isRefillPickup
          ? `Our rider is on the way to pick up your empty container(s) for ${order.orderNumber}.`
          : `Order ${order.orderNumber} is on the way.`,
        meta: { orderId },
      });
    }
  }

  if (nextDb === 'Delivered') {
    if (!order.lines.some((l) => l.kind === 'refill')) {
      await consumeInventoryForOrder(orderId);
    }
    void issueAndEmailReceipt(orderId).catch(() => null);
  }

  return mapOrder(order);
}

export async function setTripLeg(orderId: string, riderId: string, tripLeg: TripLeg) {
  const existing = await prisma.order.findUnique({
    where: { id: orderId },
    include: { lines: true },
  });
  if (!existing) throw notFound('Order not found');
  if (existing.riderId !== riderId) throw forbidden();

  const hasRefill = existing.lines.some((l) => l.kind === 'refill');
  if (!hasRefill) throw badRequest('Trip legs only apply to refill orders');

  const order = ['pickup', 'to_station', 'deliver'];
  const currentIdx = existing.tripLeg ? order.indexOf(existing.tripLeg) : -1;
  const nextIdx = order.indexOf(tripLeg);
  if (nextIdx < currentIdx) throw badRequest('Cannot go backwards on trip legs');
  if (nextIdx > currentIdx + 1) throw badRequest('Advance one trip leg at a time');
  if (tripLeg === 'deliver' && !existing.inventoryConsumedAt) {
    throw badRequest(
      'Wait for the station to deduct stock while you are heading back before starting delivery.',
    );
  }

  const updated = await prisma.order.update({
    where: { id: orderId },
    data: { tripLeg },
    include: orderInclude(),
  });

  if (tripLeg === 'deliver') {
    await notifyCustomerSms({
      phone: updated.customerPhone,
      name: updated.customerName,
      orderNumber: updated.orderNumber,
      status: 'Out for Delivery',
      address: updated.address,
      template:
        'Hi [Name], your refilled AguaDoc order [Order] is now out for delivery! Track it in the app.',
    });
    if (updated.customerId) {
      await createNotification({
        userId: updated.customerId,
        audience: 'customer',
        type: 'Order',
        title: 'Refill out for delivery',
        body: `Your refilled order ${updated.orderNumber} is on the way back to you.`,
        meta: { orderId },
      });
    }
  }

  // Tank/SKU already deducted when station prepared the order — not on trip-leg changes.
  return mapOrder(updated);
}

/** Refill delivery: deduct tank/accessories only while the rider is heading back to the station. */
export async function deductRefillStockAtStation(orderId: string) {
  const existing = await prisma.order.findUnique({
    where: { id: orderId },
    include: { lines: true },
  });
  if (!existing) throw notFound('Order not found');
  if (existing.status === 'Cancelled') throw badRequest('Order is cancelled');
  if (existing.status === 'Delivered') throw badRequest('Order already completed');
  if (existing.type !== 'delivery' || !existing.lines.some((l) => l.kind === 'refill')) {
    throw badRequest('Stock deduct at station return only applies to refill deliveries');
  }
  if (existing.tripLeg !== 'to_station') {
    throw badRequest('Deduct stock when the rider is heading back to the station');
  }
  if (existing.inventoryConsumedAt) {
    throw badRequest('Stock was already deducted for this order');
  }
  await assertCanPrepareOrders();
  await consumeInventoryForOrder(orderId);
  return mapOrder(await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude() }));
}

/**
 * Station prepare / counter flow.
 * Walk-in: Pending → Processing → Ready_to_Go → Delivered
 * Delivery: Pending|Assigned|Accepted → Processing (stock deducted here) → rider Out for Delivery
 * Tank + SKUs deduct on prepare — not on rider assign/accept.
 */
export async function advanceWalkInStation(
  orderId: string,
  input: {
    action: 'prepare' | 'ready' | 'complete';
    note?: string | null;
    cashCollectedCentavos?: number | null;
    actorId: string;
  },
) {
  const existing = await prisma.order.findUnique({
    where: { id: orderId },
    include: { lines: true, customer: true },
  });
  if (!existing) throw notFound('Order not found');
  if (existing.status === 'Cancelled') throw badRequest('Order is cancelled');
  if (existing.status === 'Delivered') throw badRequest('Order already completed');

  if (input.action === 'prepare') {
    const isRefillDelivery =
      existing.type === 'delivery' && existing.lines.some((l) => l.kind === 'refill');
    if (isRefillDelivery) {
      throw badRequest(
        'Refill stock is deducted when the rider is heading back to the station — use Deduct stock on that order.',
      );
    }
    const walkInOk = existing.type === 'walk_in' && existing.status === 'Pending';
    const deliveryOk =
      existing.type === 'delivery' &&
      ['Pending', 'Assigned', 'Accepted'].includes(existing.status);
    if (!walkInOk && !deliveryOk) {
      if (existing.inventoryConsumedAt || existing.status === 'Processing') {
        throw badRequest('Order is already prepared');
      }
      throw badRequest(
        existing.type === 'delivery'
          ? 'Delivery orders can only be prepared while Pending, Assigned, or Accepted'
          : 'Only queued walk-ins can start preparing',
      );
    }
    await assertCanPrepareOrders();
    const order = await prisma.order.update({
      where: { id: orderId },
      data: { status: 'Processing' },
      include: orderInclude(),
    });
    // Deduct tank water / ready gallons / caps / seals / containers when prepared
    await consumeInventoryForOrder(orderId);
    if (order.customerId) {
      await createNotification({
        userId: order.customerId,
        audience: 'customer',
        type: 'Order',
        title: 'Preparing your order',
        body: `Order ${order.orderNumber} is being prepared at the station.`,
        meta: { orderId },
      });
    }
    return mapOrder(await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude() }));
  }

  if (existing.type !== 'walk_in') {
    throw badRequest('Ready / complete station actions only apply to walk-in orders');
  }

  if (input.action === 'ready') {
    if (!['Pending', 'Processing'].includes(existing.status)) {
      throw badRequest('Mark preparing first, or order is already past ready');
    }
    if (!existing.inventoryConsumedAt) {
      await assertCanPrepareOrders();
      await consumeInventoryForOrder(orderId);
    }
    const order = await prisma.order.update({
      where: { id: orderId },
      data: { status: 'Ready_to_Go' },
      include: orderInclude(),
    });
    await notifyCustomerSms({
      phone: order.customerPhone,
      name: order.customerName,
      orderNumber: order.orderNumber,
      status: 'Ready for pickup',
      address: order.address,
      template:
        'Hi [Name], your AguaDoc order [Order] is ready for pickup at the station. Salamat!',
    });
    if (order.customerId) {
      await createNotification({
        userId: order.customerId,
        audience: 'customer',
        type: 'Order',
        title: 'Ready for pickup',
        body: `Order ${order.orderNumber} is ready at the station.`,
        meta: { orderId },
      });
    }
    return mapOrder(order);
  }

  // complete — customer collected at counter
  if (!['Ready_to_Go', 'Processing', 'Pending'].includes(existing.status)) {
    throw badRequest('Order cannot be completed from this status');
  }
  if (!existing.inventoryConsumedAt) {
    // One-tap complete / skipped prepare — still consume once
    await assertCanPrepareOrders();
    await consumeInventoryForOrder(orderId);
  }

  const collected =
    input.cashCollectedCentavos ?? existing.codCollectedCentavos ?? existing.totalCentavos;
  const { paidCentavos, balanceDueCentavos, excessCentavos, rawCollected } = settlementAmounts(
    existing.totalCentavos,
    collected,
  );

  const order = await prisma.order.update({
    where: { id: orderId },
    data: {
      status: 'Delivered',
      deliveredAt: new Date(),
      podNote: input.note ?? existing.podNote,
      codCollectedCentavos: rawCollected,
      balanceDueCentavos,
      excessCentavos,
      excessRefundedAt: null,
      paymentStatus: balanceDueCentavos > 0 ? 'pending' : 'paid',
    },
    include: orderInclude(),
  });

  if (paidCentavos > 0 && existing.paymentStatus !== 'paid') {
    await prisma.payment.create({
      data: {
        orderId: order.id,
        amountCentavos: paidCentavos,
        method: 'cash',
        status: 'paid',
        note:
          balanceDueCentavos > 0
            ? `Walk-in partial collection · balance due ${balanceDueCentavos} centavos`
            : excessCentavos > 0
              ? `Walk-in station collection · excess ${excessCentavos} centavos credited`
              : 'Walk-in station collection',
        recordedById: input.actorId,
      },
    });
  }

  if (balanceDueCentavos > 0) {
    await postOrderShortfallToDebt({
      linkedUserId: order.customerId,
      name: order.customerName || 'Walk-in customer',
      phone: order.customerPhone,
      address: order.address,
      shortfallCentavos: balanceDueCentavos,
      orderNumber: order.orderNumber,
      orderId: order.id,
    });
  }

  if (excessCentavos > 0) {
    await postOrderExcessCreditToDebt({
      linkedUserId: order.customerId,
      name: order.customerName || 'Walk-in customer',
      phone: order.customerPhone,
      address: order.address,
      excessCentavos,
      orderNumber: order.orderNumber,
      orderId: order.id,
      recordedById: input.actorId,
    });
  }

  if (paidCentavos > 0 && existing.paymentStatus !== 'paid') {
    await createNotification({
      audience: 'admin',
      type: 'Payment',
      title: 'Walk-in payment collected',
      body:
        balanceDueCentavos > 0
          ? `${formatPHP(paidCentavos)} collected for order ${order.orderNumber} (balance due ${formatPHP(balanceDueCentavos)}).`
          : excessCentavos > 0
            ? `${formatPHP(rawCollected)} collected for order ${order.orderNumber} (${formatPHP(excessCentavos)} store credit).`
            : `${formatPHP(paidCentavos)} collected for order ${order.orderNumber} at station.`,
      meta: { orderId: order.id, amountCentavos: paidCentavos, method: 'cash', excessCentavos },
    }).catch(() => null);
  }

  if (order.customerId) {
    await createNotification({
      userId: order.customerId,
      audience: 'customer',
      type: 'Order',
      title: 'Picked up',
      body:
        balanceDueCentavos > 0
          ? `Order ${order.orderNumber} collected. Remaining balance is on your account.`
          : excessCentavos > 0
            ? `Order ${order.orderNumber} was collected. ${formatPHP(excessCentavos)} was saved as store credit.`
            : `Order ${order.orderNumber} was collected. Salamat!`,
      meta: { orderId },
    }).catch(() => null);
  }

  void issueAndEmailReceipt(orderId).catch(() => null);

  return mapOrder(order);
}

export async function completeDeliveryWithPod(input: {
  orderId: string;
  riderId: string;
  note?: string | null;
  codCollectedCentavos?: number | null;
  podPhotoUrl?: string | null;
}) {
  const existing = await prisma.order.findUnique({
    where: { id: input.orderId },
    include: { lines: true },
  });
  if (!existing) throw notFound('Order not found');
  if (existing.type === 'walk_in') {
    throw badRequest('Walk-in orders are completed at the station counter, not via delivery POD');
  }
  if (existing.riderId !== input.riderId) throw forbidden();

  const hasRefill = existing.lines.some((l) => l.kind === 'refill');
  if (hasRefill && existing.tripLeg !== 'deliver') {
    throw badRequest('Complete refill trip legs before POD');
  }
  if (hasRefill && !existing.inventoryConsumedAt) {
    throw badRequest(
      'Admin must deduct stock while the rider is heading back to the station before completing this refill.',
    );
  }
  if (!['Out_for_Delivery', 'Ready_to_Go', 'Accepted', 'Processing'].includes(existing.status)) {
    throw badRequest('Order not ready for delivery completion');
  }

  const isCashLike = existing.paymentMode === 'cod' || existing.paymentMode === 'walk_in';
  const collected = isCashLike
    ? (input.codCollectedCentavos ?? existing.totalCentavos)
    : existing.totalCentavos;
  const settled = isCashLike
    ? settlementAmounts(existing.totalCentavos, collected)
    : {
        paidCentavos: existing.totalCentavos,
        balanceDueCentavos: 0,
        excessCentavos: 0,
        rawCollected: null as number | null,
      };
  const { paidCentavos, balanceDueCentavos, excessCentavos, rawCollected } = settled;

  const order = await prisma.order.update({
    where: { id: input.orderId },
    data: {
      status: 'Delivered',
      deliveredAt: new Date(),
      podNote: input.note ?? null,
      podPhotoUrl: input.podPhotoUrl ?? null,
      codCollectedCentavos: isCashLike ? rawCollected : input.codCollectedCentavos ?? null,
      balanceDueCentavos: isCashLike ? balanceDueCentavos : 0,
      excessCentavos: isCashLike ? excessCentavos : 0,
      excessRefundedAt: null,
      paymentStatus: isCashLike
        ? balanceDueCentavos > 0
          ? 'pending'
          : 'paid'
        : existing.paymentStatus,
    },
    include: orderInclude(),
  });

  if (!hasRefill) {
    await consumeInventoryForOrder(order.id);
  }

  const method = existing.paymentMode === 'cod' ? 'cod' : 'cash';
  if (isCashLike && existing.paymentStatus !== 'paid' && paidCentavos > 0) {
    await prisma.payment.create({
      data: {
        orderId: order.id,
        amountCentavos: paidCentavos,
        method,
        status: 'paid',
        note:
          balanceDueCentavos > 0
            ? `Partial COD · balance due ${balanceDueCentavos} centavos`
            : excessCentavos > 0
              ? `Settled on delivery · excess ${excessCentavos} centavos credited`
              : 'Settled on delivery / walk-in',
        recordedById: input.riderId,
      },
    });
  }

  if (isCashLike && balanceDueCentavos > 0) {
    await postOrderShortfallToDebt({
      linkedUserId: order.customerId,
      name: order.customerName || 'Customer',
      phone: order.customerPhone,
      address: order.address,
      shortfallCentavos: balanceDueCentavos,
      orderNumber: order.orderNumber,
      orderId: order.id,
    });
  }

  if (isCashLike && excessCentavos > 0) {
    await postOrderExcessCreditToDebt({
      linkedUserId: order.customerId,
      name: order.customerName || 'Customer',
      phone: order.customerPhone,
      address: order.address,
      excessCentavos,
      orderNumber: order.orderNumber,
      orderId: order.id,
      recordedById: input.riderId,
    });
  }

  if (isCashLike && existing.paymentStatus !== 'paid' && paidCentavos > 0) {
    await createNotification({
      audience: 'admin',
      type: 'Payment',
      title: method === 'cod' ? 'COD payment collected' : 'Payment collected',
      body:
        balanceDueCentavos > 0
          ? `${formatPHP(paidCentavos)} collected for order ${order.orderNumber} (balance due ${formatPHP(balanceDueCentavos)}).`
          : excessCentavos > 0
            ? `${formatPHP(rawCollected ?? paidCentavos)} collected for order ${order.orderNumber} (${formatPHP(excessCentavos)} store credit).`
            : `${formatPHP(paidCentavos)} collected for order ${order.orderNumber} on delivery.`,
      meta: { orderId: order.id, amountCentavos: paidCentavos, method, excessCentavos },
    }).catch(() => null);
  }

  if (order.customerId) {
    await createNotification({
      userId: order.customerId,
      audience: 'customer',
      type: 'Order',
      title: 'Delivered',
      body:
        balanceDueCentavos > 0
          ? `Order ${order.orderNumber} delivered. Remaining balance is on your account (utang).`
          : excessCentavos > 0
            ? `Order ${order.orderNumber} was delivered. ${formatPHP(excessCentavos)} was saved as store credit.`
            : `Order ${order.orderNumber} was delivered. Your e-receipt is ready in Orders.`,
      meta: { orderId: order.id },
    }).catch(() => null);
  }

  void issueAndEmailReceipt(order.id).catch(() => null);

  return mapOrder(order);
}

/** Admin: refund excess cash that was held as store credit. */
export async function refundOrderExcess(orderId: string, actorId: string) {
  const existing = await prisma.order.findUnique({
    where: { id: orderId },
    include: orderInclude(),
  });
  if (!existing) throw notFound('Order not found');
  if (existing.status !== 'Delivered') {
    throw badRequest('Only completed orders can refund excess payment');
  }
  if ((existing.excessCentavos ?? 0) <= 0) {
    throw badRequest('This order has no excess payment to refund');
  }
  if (existing.excessRefundedAt) {
    throw badRequest('Excess payment was already refunded');
  }

  await reverseOrderExcessCredit({
    orderId: existing.id,
    orderNumber: existing.orderNumber,
    excessCentavos: existing.excessCentavos,
    recordedById: actorId,
  });

  await prisma.payment.create({
    data: {
      orderId: existing.id,
      amountCentavos: existing.excessCentavos,
      method: 'cash',
      status: 'refunded',
      note: `Excess refund · ${existing.excessCentavos} centavos returned to customer`,
      recordedById: actorId,
    },
  });

  const order = await prisma.order.update({
    where: { id: orderId },
    data: { excessRefundedAt: new Date() },
    include: orderInclude(),
  });

  await createNotification({
    audience: 'admin',
    type: 'Payment',
    title: 'Excess payment refunded',
    body: `${formatPHP(existing.excessCentavos)} excess refunded for order ${existing.orderNumber}.`,
    meta: {
      orderId: existing.id,
      amountCentavos: existing.excessCentavos,
      method: 'cash',
    },
  }).catch(() => null);

  if (order.customerId) {
    await createNotification({
      userId: order.customerId,
      audience: 'customer',
      type: 'Payment',
      title: 'Excess payment refunded',
      body: `${formatPHP(existing.excessCentavos)} overpayment for order ${existing.orderNumber} was refunded.`,
      meta: { orderId: order.id },
    }).catch(() => null);
  }

  return mapOrder(order);
}

export async function cancelOrder(orderId: string, actor: { id: string; role: string }) {
  const existing = await prisma.order.findUnique({
    where: { id: orderId },
    include: { lines: true },
  });
  if (!existing) throw notFound('Order not found');
  if (actor.role === 'customer' && existing.customerId !== actor.id) throw forbidden();
  if (['Delivered', 'Cancelled'].includes(existing.status)) {
    throw badRequest('Cannot cancel this order');
  }

  // Customers may cancel delivery orders only, never refill orders, and not once the rider is already en route.
  if (actor.role === 'customer') {
    if (existing.type !== 'delivery') {
      throw badRequest('Only delivery orders can be cancelled from the customer app');
    }
    if (existing.lines.some((l) => l.kind === 'refill')) {
      throw badRequest('Refill orders cannot be cancelled (no cancellation policy)');
    }
    if (['Out_for_Delivery', 'Delivered'].includes(existing.status)) {
      throw badRequest('Cannot cancel — rider is already out for delivery');
    }
  }

  // Put tank / ready gallons / SKUs back if the station already prepared this order
  if (existing.inventoryConsumedAt) {
    await restoreInventoryForOrder(orderId);
  }

  const order = await prisma.order.update({
    where: { id: orderId },
    data: { status: 'Cancelled', cancelledAt: new Date() },
    include: orderInclude(),
  });

  const paidOnline =
    existing.paymentStatus === 'paid' &&
    (existing.paymentMode === 'online' ||
      (await prisma.payment.count({
        where: {
          orderId,
          status: 'paid',
          method: { in: ['online', 'xendit', 'gcash', 'maya'] },
        },
      })) > 0);

  await createNotification({
    audience: 'admin',
    type: paidOnline ? 'Payment' : 'Order',
    title: paidOnline ? 'Refund needed — cancelled paid order' : 'Order cancelled',
    body: paidOnline
      ? `${order.orderNumber} was cancelled${actor.role === 'customer' ? ' by the customer' : ''} after online payment (${formatPHP(order.totalCentavos)}). Open Payments to refund.`
      : `${order.orderNumber} was cancelled${actor.role === 'customer' ? ' by the customer' : ''}. Stock restored if it had been prepared.`,
    meta: { orderId, refundNeeded: paidOnline, amountCentavos: order.totalCentavos },
  });
  if (order.riderId) {
    await createNotification({
      userId: order.riderId,
      audience: 'rider',
      type: 'Order',
      title: 'Job cancelled',
      body: `Order ${order.orderNumber} was cancelled.`,
      meta: { orderId },
    });
  }

  return mapOrder(order);
}

export async function adminCreateOrder(input: CreateOrderInput & {
  customerId?: string | null;
  customerName?: string;
  customerPhone?: string;
}) {
  if (input.customerId) return createOrder(input.customerId, input);

  const products = await prisma.product.findMany({
    where: { id: { in: input.lines.map((l) => l.productId) }, active: true },
  });
  if (products.length !== input.lines.length) throw badRequest('Invalid product selection');

  const productMap = new Map(products.map((p) => [p.id, p]));
  let subtotal = 0;
  const lineData = input.lines.map((line) => {
    const product = productMap.get(line.productId)!;
    const lineTotal = multiplyMoney(product.priceCentavos, line.quantity);
    subtotal = addMoney(subtotal, lineTotal);
    return {
      productId: product.id,
      productName: product.name,
      kind: product.kind,
      shape: product.shape,
      quantity: line.quantity,
      unitPriceCentavos: product.priceCentavos,
      lineTotalCentavos: lineTotal,
    };
  });

  const deliveryFee = input.type === 'delivery' ? await getDeliveryFeeCentavos() : 0;
  const hasRefill = lineData.some((l) => l.kind === 'refill');

  const order = await prisma.order.create({
    data: {
      orderNumber: await nextOrderNumber(),
      type: input.type,
      status: 'Pending',
      paymentMode: input.type === 'walk_in' ? 'walk_in' : input.paymentMode,
      paymentStatus: 'pending',
      customerName: input.customerName ?? 'Walk-in',
      customerPhone: input.customerPhone ?? input.phone ?? null,
      address: input.type === 'walk_in' ? null : (input.address ?? null),
      notes: input.notes ?? null,
      lat: input.type === 'walk_in' ? null : (input.lat ?? null),
      lng: input.type === 'walk_in' ? null : (input.lng ?? null),
      scheduledFor: input.scheduledFor ? new Date(input.scheduledFor) : null,
      deliveryFeeCentavos: deliveryFee,
      subtotalCentavos: subtotal,
      totalCentavos: addMoney(subtotal, deliveryFee),
      tripLeg: input.type === 'delivery' && hasRefill ? 'pickup' : input.type === 'delivery' ? 'deliver' : null,
      lines: { create: lineData },
    },
    include: orderInclude(),
  });

  return mapOrder(order);
}
