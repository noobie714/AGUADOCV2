import { prisma } from '../lib/prisma.js';
import { badRequest, notFound } from '../lib/errors.js';
import { mapDebtCustomer, mapDebtLedgerEntry } from '../lib/mappers.js';
import { addMoney, multiplyMoney } from '@aguadoc/shared';
import type { DebtUserLookupView } from '@aguadoc/shared';

function phoneLookupVariants(phone: string): string[] {
  const digits = phone.replace(/\D/g, '');
  const last10 = digits.slice(-10);
  const variants = new Set<string>([
    phone.trim(),
    digits,
    last10,
    last10 ? `0${last10}` : '',
    last10 ? `63${last10}` : '',
    last10 ? `+63${last10}` : '',
  ]);
  return [...variants].filter((v) => v.length >= 10);
}

/** Store due dates as UTC midnight for the given YYYY-MM-DD. */
function parseDueDate(value: string | null | undefined): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value.trim() === '') return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw badRequest('Due date must be YYYY-MM-DD');
  }
  const d = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) throw badRequest('Invalid due date');
  return d;
}

const registeredUserSelect = {
  id: true,
  fullName: true,
  username: true,
  phone: true,
  email: true,
  address: true,
} as const;

function looksLikePhoneQuery(q: string): boolean {
  const digits = q.replace(/\D/g, '');
  return digits.length >= 7 && digits.length >= q.replace(/\s/g, '').length * 0.6;
}

async function findRegisteredCustomerByPhone(phone: string) {
  const variants = phoneLookupVariants(phone);
  if (!variants.length) return null;
  return prisma.user.findFirst({
    where: {
      role: 'customer',
      active: true,
      OR: variants.map((p) => ({ phone: p })),
    },
    select: registeredUserSelect,
  });
}

async function findRegisteredCustomersByName(name: string) {
  const term = name.trim();
  if (term.length < 2) return [];
  return prisma.user.findMany({
    where: {
      role: 'customer',
      active: true,
      OR: [
        { fullName: { contains: term } },
        { username: { contains: term } },
      ],
    },
    select: registeredUserSelect,
    take: 20,
    orderBy: { fullName: 'asc' },
  });
}

async function findDebtCustomerByPhoneOrUser(phone?: string | null, linkedUserId?: string | null) {
  if (linkedUserId) {
    const byUser = await prisma.debtCustomer.findFirst({
      where: { linkedUserId },
      include: { linkedUser: { select: { fullName: true, username: true } } },
    });
    if (byUser) return byUser;
  }
  if (phone) {
    const variants = phoneLookupVariants(phone);
    if (variants.length) {
      return prisma.debtCustomer.findFirst({
        where: { OR: variants.map((p) => ({ phone: p })) },
        include: { linkedUser: { select: { fullName: true, username: true } } },
      });
    }
  }
  return null;
}

async function findDebtCustomersByName(name: string) {
  const term = name.trim();
  if (term.length < 2) return [];
  return prisma.debtCustomer.findMany({
    where: { name: { contains: term } },
    include: { linkedUser: { select: { fullName: true, username: true } } },
    take: 20,
    orderBy: { name: 'asc' },
  });
}

function matchLabel(
  registered: {
    fullName: string | null;
    username: string;
    phone: string | null;
    email: string;
  } | null,
  debt: { name: string; phone: string | null; balanceCentavos: number } | null,
) {
  const name = registered?.fullName || registered?.username || debt?.name || 'Customer';
  const phone = registered?.phone || debt?.phone;
  const bits = [name];
  if (phone) bits.push(phone);
  if (registered) bits.push('registered');
  else bits.push('walk-in');
  return bits.join(' · ');
}

/**
 * Find or create a debt ledger row for this customer and add a shortfall (utang).
 * Prefer linked app user, then matching phone, otherwise create a new ledger customer.
 * Idempotent per order when orderId / orderNumber already has a charge ledger row.
 */
export async function postOrderShortfallToDebt(input: {
  linkedUserId?: string | null;
  name: string;
  phone?: string | null;
  address?: string | null;
  shortfallCentavos: number;
  orderNumber: string;
  orderId?: string | null;
}) {
  if (input.shortfallCentavos <= 0) return null;

  const alreadyPosted = await prisma.debtLedgerEntry.findFirst({
    where: {
      kind: { in: ['charge', 'debit_note'] },
      OR: [
        ...(input.orderId ? [{ orderId: input.orderId }] : []),
        { note: { contains: input.orderNumber } },
      ],
    },
    select: { id: true, debtCustomerId: true },
  });
  if (alreadyPosted) {
    const existing = await prisma.debtCustomer.findUnique({
      where: { id: alreadyPosted.debtCustomerId },
      include: { linkedUser: { select: { fullName: true, username: true } } },
    });
    return existing ? mapDebtCustomer(existing) : null;
  }

  const customer = await ensureDebtCustomer({
    name: input.name || 'Customer',
    phone: input.phone ?? null,
    address: input.address ?? null,
    linkedUserId: input.linkedUserId ?? null,
    notes: 'Auto-created from partial order payment',
  });

  return adjustDebtBalance(
    customer.id,
    input.shortfallCentavos,
    `Balance due from order ${input.orderNumber} (partial payment)`,
    {
      kind: 'charge',
      orderNumber: input.orderNumber,
      orderId: input.orderId ?? null,
    },
  );
}

/**
 * Post overpayment as store credit (credit_note). Negative debt balance = customer credit.
 * Idempotent per order.
 */
export async function postOrderExcessCreditToDebt(input: {
  linkedUserId?: string | null;
  name: string;
  phone?: string | null;
  address?: string | null;
  excessCentavos: number;
  orderNumber: string;
  orderId?: string | null;
  recordedById?: string | null;
}) {
  if (input.excessCentavos <= 0) return null;

  const alreadyPosted = await prisma.debtLedgerEntry.findFirst({
    where: {
      kind: 'credit_note',
      OR: [
        ...(input.orderId ? [{ orderId: input.orderId }] : []),
        { note: { contains: `Overpayment credit from order ${input.orderNumber}` } },
      ],
    },
    select: { id: true, debtCustomerId: true },
  });
  if (alreadyPosted) {
    const existing = await prisma.debtCustomer.findUnique({
      where: { id: alreadyPosted.debtCustomerId },
      include: { linkedUser: { select: { fullName: true, username: true } } },
    });
    return existing ? mapDebtCustomer(existing) : null;
  }

  const customer = await ensureDebtCustomer({
    name: input.name || 'Customer',
    phone: input.phone ?? null,
    address: input.address ?? null,
    linkedUserId: input.linkedUserId ?? null,
    notes: 'Auto-created from excess payment credit',
  });

  return adjustDebtBalance(
    customer.id,
    -input.excessCentavos,
    `Overpayment credit from order ${input.orderNumber}`,
    {
      kind: 'credit_note',
      orderNumber: input.orderNumber,
      orderId: input.orderId ?? null,
      recordedById: input.recordedById ?? null,
      allowStoreCredit: true,
    },
  );
}

/** Reverse store credit when excess is refunded as cash. */
export async function reverseOrderExcessCredit(input: {
  orderId: string;
  orderNumber: string;
  excessCentavos: number;
  recordedById?: string | null;
}) {
  if (input.excessCentavos <= 0) return null;

  const credit = await prisma.debtLedgerEntry.findFirst({
    where: {
      kind: 'credit_note',
      OR: [
        { orderId: input.orderId },
        { note: { contains: `Overpayment credit from order ${input.orderNumber}` } },
      ],
    },
    orderBy: { createdAt: 'desc' },
  });
  if (!credit) return null;

  const alreadyReversed = await prisma.debtLedgerEntry.findFirst({
    where: {
      debtCustomerId: credit.debtCustomerId,
      kind: 'debit_note',
      OR: [
        { orderId: input.orderId },
        { note: { contains: `Excess refund for order ${input.orderNumber}` } },
      ],
    },
    select: { id: true },
  });
  if (alreadyReversed) return null;

  return adjustDebtBalance(
    credit.debtCustomerId,
    input.excessCentavos,
    `Excess refund for order ${input.orderNumber}`,
    {
      kind: 'debit_note',
      orderNumber: input.orderNumber,
      orderId: input.orderId,
      recordedById: input.recordedById ?? null,
    },
  );
}

/** Backfill debt ledgers for delivered orders that still show a remaining balance. */
export async function syncMissingOrderBalanceDebts() {
  const orders = await prisma.order.findMany({
    where: {
      status: 'Delivered',
      balanceDueCentavos: { gt: 0 },
    },
    orderBy: { deliveredAt: 'desc' },
    take: 100,
  });

  let synced = 0;
  const errors: string[] = [];
  for (const order of orders) {
    try {
      const before = await prisma.debtLedgerEntry.findFirst({
        where: {
          kind: { in: ['charge', 'debit_note'] },
          OR: [{ orderId: order.id }, { note: { contains: order.orderNumber } }],
        },
        select: { id: true },
      });
      if (before) continue;

      await postOrderShortfallToDebt({
        linkedUserId: order.customerId,
        name: order.customerName || 'Customer',
        phone: order.customerPhone,
        address: order.address,
        shortfallCentavos: order.balanceDueCentavos,
        orderNumber: order.orderNumber,
        orderId: order.id,
      });
      synced += 1;
    } catch (err) {
      errors.push(
        `${order.orderNumber}: ${err instanceof Error ? err.message : 'failed to sync'}`,
      );
    }
  }

  return { checked: orders.length, synced, errors };
}

export async function lookupDebtCustomer(query: string): Promise<DebtUserLookupView> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    throw badRequest('Enter a phone number or customer name');
  }

  const queryType = looksLikePhoneQuery(trimmed) ? 'phone' : 'name';
  type Match = DebtUserLookupView['matches'][number];
  const matches: Match[] = [];
  const seenUsers = new Set<string>();
  const seenDebt = new Set<string>();

  if (queryType === 'phone') {
    if (phoneLookupVariants(trimmed).length === 0) {
      throw badRequest('Enter a valid phone number or customer name');
    }
    const registeredUser = await findRegisteredCustomerByPhone(trimmed);
    const debtCustomer = await findDebtCustomerByPhoneOrUser(trimmed, registeredUser?.id ?? null);
    if (registeredUser || debtCustomer) {
      if (registeredUser) seenUsers.add(registeredUser.id);
      if (debtCustomer) seenDebt.add(debtCustomer.id);
      matches.push({
        label: matchLabel(registeredUser, debtCustomer),
        registeredUser,
        debtCustomer: debtCustomer ? mapDebtCustomer(debtCustomer) : null,
      });
    }
  } else {
    const [users, debtRows] = await Promise.all([
      findRegisteredCustomersByName(trimmed),
      findDebtCustomersByName(trimmed),
    ]);

    for (const user of users) {
      seenUsers.add(user.id);
      const linkedDebt =
        (await findDebtCustomerByPhoneOrUser(user.phone, user.id)) ??
        debtRows.find((d) => d.linkedUserId === user.id) ??
        null;
      if (linkedDebt) seenDebt.add(linkedDebt.id);
      matches.push({
        label: matchLabel(user, linkedDebt),
        registeredUser: user,
        debtCustomer: linkedDebt ? mapDebtCustomer(linkedDebt) : null,
      });
    }

    for (const row of debtRows) {
      if (seenDebt.has(row.id)) continue;
      if (row.linkedUserId && seenUsers.has(row.linkedUserId)) continue;
      seenDebt.add(row.id);
      matches.push({
        label: matchLabel(null, row),
        registeredUser: null,
        debtCustomer: mapDebtCustomer(row),
      });
    }
  }

  const first = matches[0] ?? null;
  return {
    query: trimmed,
    queryType,
    registeredUser: first?.registeredUser ?? null,
    debtCustomer: first?.debtCustomer ?? null,
    matches,
  };
}

/** @deprecated use lookupDebtCustomer */
export async function lookupDebtCustomerByPhone(phone: string) {
  return lookupDebtCustomer(phone);
}

export async function ensureDebtCustomer(input: {
  debtCustomerId?: string | null;
  name?: string;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
  dueDate?: string | null;
  linkedUserId?: string | null;
}) {
  const dueDate = parseDueDate(input.dueDate);

  if (input.debtCustomerId) {
    const existing = await prisma.debtCustomer.findUnique({
      where: { id: input.debtCustomerId },
      include: { linkedUser: { select: { fullName: true, username: true } } },
    });
    if (!existing) throw notFound('Debt customer not found');
    if (dueDate !== undefined) {
      const dueChanged =
        (existing.dueDate?.toISOString().slice(0, 10) ?? null) !==
        (dueDate ? dueDate.toISOString().slice(0, 10) : null);
      return prisma.debtCustomer.update({
        where: { id: existing.id },
        data: {
          dueDate,
          ...(dueChanged ? { dueReminderSentAt: null } : {}),
        },
        include: { linkedUser: { select: { fullName: true, username: true } } },
      });
    }
    return existing;
  }

  let linkedUserId = input.linkedUserId ?? null;
  let name = input.name?.trim() || '';
  let phone = input.phone?.trim() || null;
  let address = input.address?.trim() || null;

  if (phone && !linkedUserId) {
    const registered = await findRegisteredCustomerByPhone(phone);
    if (registered) {
      linkedUserId = registered.id;
      if (!name) name = registered.fullName || registered.username;
      if (!address) address = registered.address;
      if (!phone) phone = registered.phone;
    }
  }

  if (linkedUserId) {
    const user = await prisma.user.findUnique({ where: { id: linkedUserId } });
    if (!user || user.role !== 'customer') {
      // Order may still carry a stale customerId — fall back to walk-in ledger by name/phone.
      linkedUserId = null;
    } else {
      if (!name) name = user.fullName || user.username;
      if (!phone) phone = user.phone;
      if (!address) address = user.address;
    }
  }

  const existing = await findDebtCustomerByPhoneOrUser(phone, linkedUserId);
  if (existing) {
    const patch: {
      name?: string;
      phone?: string | null;
      address?: string | null;
      notes?: string | null;
      dueDate?: Date | null;
      dueReminderSentAt?: Date | null;
      linkedUserId?: string | null;
    } = {};
    if (name && name !== existing.name) patch.name = name;
    if (phone && phone !== existing.phone) patch.phone = phone;
    if (address && address !== existing.address) patch.address = address;
    if (input.notes && input.notes !== existing.notes) patch.notes = input.notes;
    if (dueDate !== undefined) {
      const dueChanged =
        (existing.dueDate?.toISOString().slice(0, 10) ?? null) !==
        (dueDate ? dueDate.toISOString().slice(0, 10) : null);
      patch.dueDate = dueDate;
      if (dueChanged) patch.dueReminderSentAt = null;
    }
    if (linkedUserId && !existing.linkedUserId) patch.linkedUserId = linkedUserId;
    if (Object.keys(patch).length) {
      return prisma.debtCustomer.update({
        where: { id: existing.id },
        data: patch,
        include: { linkedUser: { select: { fullName: true, username: true } } },
      });
    }
    return existing;
  }

  if (!name || name.length < 2) {
    throw badRequest('Customer name is required when no registered account is found');
  }

  return prisma.debtCustomer.create({
    data: {
      name,
      phone,
      address,
      notes: input.notes ?? null,
      dueDate: dueDate === undefined ? null : dueDate,
      linkedUserId,
      balanceCentavos: 0,
    },
    include: { linkedUser: { select: { fullName: true, username: true } } },
  });
}

export async function listDebtCustomers(opts?: {
  filter?: 'all' | 'debtors' | 'cleared';
  page?: number;
  pageSize?: number;
  syncOrderShortfalls?: boolean;
}) {
  if (opts?.syncOrderShortfalls !== false) {
    // Heal delivered orders that still have remaining balance but no debt ledger row.
    await syncMissingOrderBalanceDebts().catch(() => null);
  }

  const filter = opts?.filter ?? 'all';
  const page = Math.max(1, opts?.page ?? 1);
  const pageSize = Math.min(Math.max(1, opts?.pageSize ?? 10), 100);

  const where =
    filter === 'debtors'
      ? { balanceCentavos: { gt: 0 } }
      : filter === 'cleared'
        ? { balanceCentavos: { equals: 0 } }
        : {};

  const [total, rows] = await Promise.all([
    prisma.debtCustomer.count({ where }),
    prisma.debtCustomer.findMany({
      where,
      include: { linkedUser: { select: { fullName: true, username: true } } },
      orderBy: { name: 'asc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return {
    customers: rows.map(mapDebtCustomer),
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function createDebtCustomer(input: {
  name: string;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
  dueDate?: string | null;
  linkedUserId?: string | null;
}) {
  const row = await ensureDebtCustomer(input);
  return mapDebtCustomer(row);
}

export async function updateDebtCustomer(
  id: string,
  input: {
    name?: string;
    phone?: string | null;
    address?: string | null;
    notes?: string | null;
    dueDate?: string | null;
    linkedUserId?: string | null;
  },
) {
  const { dueDate: dueDateRaw, ...rest } = input;
  const dueDate = parseDueDate(dueDateRaw);
  const existing = await prisma.debtCustomer.findUnique({ where: { id } });
  if (!existing) throw notFound('Debt customer not found');

  const dueChanged =
    dueDate !== undefined &&
    (existing.dueDate?.toISOString().slice(0, 10) ?? null) !==
      (dueDate ? dueDate.toISOString().slice(0, 10) : null);

  const row = await prisma.debtCustomer.update({
    where: { id },
    data: {
      ...rest,
      ...(dueDate !== undefined ? { dueDate } : {}),
      ...(dueChanged ? { dueReminderSentAt: null } : {}),
    },
    include: { linkedUser: { select: { fullName: true, username: true } } },
  });
  return mapDebtCustomer(row);
}

export async function recordDebtNote(input: {
  debtCustomerId: string;
  type: 'debit_note' | 'credit_note';
  amountCentavos: number;
  reason: string;
  recordedById?: string | null;
}) {
  const amount = Math.round(input.amountCentavos);
  if (amount <= 0) throw badRequest('Amount must be greater than zero');
  const reason = input.reason.trim();
  if (reason.length < 3) throw badRequest('Describe the mistake / reason');

  const delta = input.type === 'debit_note' ? amount : -amount;
  const label = input.type === 'debit_note' ? 'Debit note' : 'Credit note';

  return adjustDebtBalance(input.debtCustomerId, delta, `${label}: ${reason}`, {
    kind: input.type,
    recordedById: input.recordedById ?? null,
  });
}

export async function adjustDebtBalance(
  id: string,
  deltaCentavos: number,
  note?: string,
  meta?: {
    kind?: 'charge' | 'payment' | 'adjustment' | 'debit_note' | 'credit_note';
    productId?: string | null;
    productName?: string | null;
    quantity?: number | null;
    unitPriceCentavos?: number | null;
    orderNumber?: string | null;
    orderId?: string | null;
    recordedById?: string | null;
    /** Allow negative balance (store credit) for overpayment credits */
    allowStoreCredit?: boolean;
  },
) {
  return prisma.$transaction(async (tx) => {
    const customer = await tx.debtCustomer.findUnique({
      where: { id },
      include: { linkedUser: { select: { fullName: true, username: true } } },
    });
    if (!customer) throw notFound('Debt customer not found');
    const next = addMoney(customer.balanceCentavos, deltaCentavos);
    const allowCredit =
      meta?.allowStoreCredit === true || meta?.kind === 'credit_note';
    if (next < 0 && !allowCredit) {
      throw badRequest('Balance cannot go negative via this adjust');
    }
    const updated = await tx.debtCustomer.update({
      where: { id },
      data: { balanceCentavos: next },
      include: { linkedUser: { select: { fullName: true, username: true } } },
    });

    const amount = Math.abs(deltaCentavos);
    if (amount > 0) {
      const kind =
        meta?.kind ??
        (deltaCentavos > 0 ? 'charge' : 'payment');
      await tx.debtLedgerEntry.create({
        data: {
          debtCustomerId: id,
          kind,
          productId: meta?.productId ?? null,
          productName: meta?.productName ?? null,
          quantity: meta?.quantity ?? null,
          unitPriceCentavos: meta?.unitPriceCentavos ?? null,
          amountCentavos: amount,
          note:
            note ??
            (meta?.orderNumber
              ? `Balance due from order ${meta.orderNumber}`
              : deltaCentavos > 0
                ? 'Balance increase'
                : 'Payment'),
          orderId: meta?.orderId ?? null,
          recordedById: meta?.recordedById ?? null,
        },
      });
    }

    return mapDebtCustomer(updated);
  });
}

export async function recordCreditSale(input: {
  debtCustomerId?: string | null;
  name?: string;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
  dueDate?: string | null;
  linkedUserId?: string | null;
  lines: Array<{ productId: string; quantity: number }>;
  recordedById?: string | null;
}) {
  if (!input.lines.length) throw badRequest('Add at least one product');

  const productIds = [...new Set(input.lines.map((l) => l.productId))];
  const products = await prisma.product.findMany({
    where: { id: { in: productIds }, active: true },
  });
  if (products.length !== productIds.length) {
    throw badRequest('One or more products were not found or are inactive');
  }
  const byId = new Map(products.map((p) => [p.id, p]));

  const customer = await ensureDebtCustomer({
    debtCustomerId: input.debtCustomerId,
    name: input.name,
    phone: input.phone,
    address: input.address,
    notes: input.notes,
    dueDate: input.dueDate,
    linkedUserId: input.linkedUserId,
  });

  return prisma.$transaction(async (tx) => {
    let totalCharge = 0;
    const createdEntries = [];

    for (const line of input.lines) {
      const product = byId.get(line.productId)!;
      const lineTotal = multiplyMoney(product.priceCentavos, line.quantity);
      totalCharge = addMoney(totalCharge, lineTotal);
      const entry = await tx.debtLedgerEntry.create({
        data: {
          debtCustomerId: customer.id,
          kind: 'charge',
          productId: product.id,
          productName: product.name,
          quantity: line.quantity,
          unitPriceCentavos: product.priceCentavos,
          amountCentavos: lineTotal,
          note: `Credit sale · ${product.name} ×${line.quantity}`,
          recordedById: input.recordedById ?? null,
        },
      });
      createdEntries.push(entry);
    }

    const next = addMoney(customer.balanceCentavos, totalCharge);
    const updated = await tx.debtCustomer.update({
      where: { id: customer.id },
      data: { balanceCentavos: next },
      include: { linkedUser: { select: { fullName: true, username: true } } },
    });

    await tx.debtSettlement.create({
      data: {
        debtCustomerId: customer.id,
        amountCentavos: totalCharge,
        method: 'other',
        note: `Credit sale · ${input.lines.length} item(s)`,
      },
    });

    return {
      customer: mapDebtCustomer(updated),
      entries: createdEntries.map(mapDebtLedgerEntry),
      totalCentavos: totalCharge,
    };
  });
}

export async function getDebtHistory(debtCustomerId: string) {
  const customer = await prisma.debtCustomer.findUnique({ where: { id: debtCustomerId } });
  if (!customer) throw notFound('Debt customer not found');

  const entries = await prisma.debtLedgerEntry.findMany({
    where: { debtCustomerId },
    orderBy: { createdAt: 'desc' },
  });
  return entries.map(mapDebtLedgerEntry);
}

/** Customer app: balance + history for the logged-in account (linked user or matching phone). */
export async function getMyDebt(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.role !== 'customer') throw notFound('Customer not found');

  let customer =
    (await prisma.debtCustomer.findFirst({
      where: { linkedUserId: userId },
      include: { linkedUser: { select: { fullName: true, username: true } } },
    })) ?? null;

  if (!customer && user.phone) {
    customer = await findDebtCustomerByPhoneOrUser(user.phone, null);
    if (customer && !customer.linkedUserId) {
      customer = await prisma.debtCustomer.update({
        where: { id: customer.id },
        data: { linkedUserId: userId },
        include: { linkedUser: { select: { fullName: true, username: true } } },
      });
    }
  }

  if (!customer) {
    return { customer: null, entries: [] as ReturnType<typeof mapDebtLedgerEntry>[] };
  }

  const entries = await prisma.debtLedgerEntry.findMany({
    where: { debtCustomerId: customer.id },
    orderBy: { createdAt: 'desc' },
  });

  return {
    customer: mapDebtCustomer(customer),
    entries: entries.map(mapDebtLedgerEntry),
  };
}

export async function getDebtSettlements(debtCustomerId: string) {
  return prisma.debtSettlement.findMany({
    where: { debtCustomerId },
    orderBy: { createdAt: 'desc' },
  });
}

export async function deleteDebtCustomer(id: string) {
  await prisma.debtCustomer.delete({ where: { id } });
}

/** Used by payments service when collecting against a debtor */
export async function appendPaymentLedgerEntry(input: {
  debtCustomerId: string;
  amountCentavos: number;
  note?: string | null;
  recordedById?: string | null;
  method?: string;
}) {
  await prisma.debtLedgerEntry.create({
    data: {
      debtCustomerId: input.debtCustomerId,
      kind: 'payment',
      amountCentavos: input.amountCentavos,
      note: input.note ?? `Payment · ${input.method ?? 'cash'}`,
      recordedById: input.recordedById ?? null,
    },
  });
}
