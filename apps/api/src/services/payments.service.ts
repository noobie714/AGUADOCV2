import { prisma } from '../lib/prisma.js';
import { badRequest, notFound } from '../lib/errors.js';
import { getXenditSecrets } from './settings.service.js';
import { createNotification } from './notifications.service.js';
import { formatPHP, subtractMoney } from '@aguadoc/shared';

async function notifyAdminPayment(input: {
  title: string;
  body: string;
  meta?: Record<string, unknown>;
}) {
  await createNotification({
    audience: 'admin',
    type: 'Payment',
    title: input.title,
    body: input.body,
    meta: input.meta,
  });
}

export async function createXenditCheckout(orderId: string, customerId: string) {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) throw notFound('Order not found');
  if (order.customerId !== customerId) throw badRequest('Not your order');
  if (order.paymentMode !== 'online') throw badRequest('Order is not online payment');
  if (order.paymentStatus === 'paid') throw badRequest('Already paid');

  const { secretKey, frontendUrl, backendPublicUrl } = await getXenditSecrets();
  if (!secretKey) {
    // Dev fallback: mark as checkout-ready without provider
    return {
      checkoutUrl: `${frontendUrl}/checkout/return?orderId=${orderId}&status=demo_success`,
      sessionId: null,
      demo: true,
    };
  }

  const successUrl = `${frontendUrl}/checkout/return?orderId=${orderId}&status=success`;
  const failureUrl = `${frontendUrl}/checkout/return?orderId=${orderId}&status=cancel`;

  const res = await fetch('https://api.xendit.co/sessions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`,
    },
    body: JSON.stringify({
      reference_id: order.orderNumber,
      session_type: 'PAY',
      mode: 'PAYMENT_LINK',
      amount: order.totalCentavos / 100,
      currency: 'PHP',
      country: 'PH',
      success_return_url: successUrl,
      failure_return_url: failureUrl,
      cancel_return_url: failureUrl,
      description: `AguaDoc order ${order.orderNumber}`,
      metadata: { orderId: order.id },
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw badRequest(`Xendit error: ${text}`);
  }

  const data = (await res.json()) as {
    id?: string;
    payment_session_id?: string;
    payment_link_url?: string;
    payment_session_url?: string;
  };
  const sessionId = data.payment_session_id ?? data.id ?? null;
  const checkoutUrl = data.payment_link_url ?? data.payment_session_url ?? successUrl;

  await prisma.order.update({
    where: { id: orderId },
    data: { xenditSessionId: sessionId },
  });

  return { checkoutUrl, sessionId, demo: false, webhookHint: `${backendPublicUrl}/api/payments/xendit/webhook` };
}

type XenditWebhookBody = {
  token?: string;
  event?: string;
  data?: Record<string, unknown>;
  // Some payloads may place session fields at the top level
  reference_id?: string;
  status?: string;
  payment_session_id?: string;
  payment_id?: string;
  id?: string;
  metadata?: { orderId?: string };
};

async function applyXenditPaid(input: {
  orderId: string;
  externalId: string;
  referenceNo: string | null;
  note?: string;
}) {
  const order = await prisma.order.findUnique({ where: { id: input.orderId } });
  if (!order) throw notFound('Order not found');
  if (order.paymentStatus === 'paid') return { alreadyPaid: true as const, orderId: order.id };

  const existingPayment = await prisma.payment.findUnique({ where: { externalId: input.externalId } });
  if (existingPayment) {
    // Order is unpaid here (paid already returned above) — sync status if payment row exists.
    if (existingPayment.orderId === order.id) {
      await prisma.order.update({ where: { id: order.id }, data: { paymentStatus: 'paid' } });
    }
    return { alreadyPaid: true as const, orderId: order.id };
  }

  await prisma.$transaction([
    prisma.order.update({
      where: { id: order.id },
      data: { paymentStatus: 'paid' },
    }),
    prisma.payment.create({
      data: {
        orderId: order.id,
        amountCentavos: order.totalCentavos,
        method: 'xendit',
        status: 'paid',
        externalId: input.externalId,
        referenceNo: input.referenceNo,
        note: input.note ?? (input.referenceNo ? `Xendit · ref ${input.referenceNo}` : 'Xendit payment'),
      },
    }),
  ]);

  const amountLabel = formatPHP(order.totalCentavos);
  if (order.customerId) {
    await createNotification({
      userId: order.customerId,
      audience: 'customer',
      type: 'Payment',
      title: 'Payment received',
      body: input.referenceNo
        ? `Payment for order ${order.orderNumber} confirmed (ref ${input.referenceNo}).`
        : `Payment for order ${order.orderNumber} confirmed.`,
      meta: { orderId: order.id, referenceNo: input.referenceNo },
    }).catch(() => null);
  }

  await notifyAdminPayment({
    title: 'Online payment received',
    body: input.referenceNo
      ? `${amountLabel} paid for order ${order.orderNumber} via Xendit (ref ${input.referenceNo}).`
      : `${amountLabel} paid for order ${order.orderNumber} via Xendit.`,
    meta: {
      orderId: order.id,
      orderNumber: order.orderNumber,
      amountCentavos: order.totalCentavos,
      method: 'xendit',
      referenceNo: input.referenceNo,
    },
  }).catch(() => null);

  return { paid: true as const, orderId: order.id };
}

async function findOrderForXendit(opts: {
  orderId?: string | null;
  reference?: string | null;
  sessionId?: string | null;
}) {
  if (opts.orderId) {
    const byId = await prisma.order.findUnique({ where: { id: opts.orderId } });
    if (byId) return byId;
  }
  if (opts.sessionId) {
    const bySession = await prisma.order.findFirst({ where: { xenditSessionId: opts.sessionId } });
    if (bySession) return bySession;
  }
  if (opts.reference) {
    const byRef = await prisma.order.findFirst({ where: { orderNumber: opts.reference } });
    if (byRef) return byRef;
  }
  return null;
}

export async function handleXenditWebhook(payload: XenditWebhookBody) {
  const { webhookToken } = await getXenditSecrets();
  if (webhookToken && payload.token && payload.token !== webhookToken) {
    throw badRequest('Invalid webhook token');
  }

  const data = (payload.data ?? payload) as Record<string, unknown>;
  const meta =
    data.metadata && typeof data.metadata === 'object'
      ? (data.metadata as { orderId?: string })
      : payload.metadata;
  const event = String(payload.event ?? '').toLowerCase();
  const status = String(data.status ?? payload.status ?? '').toUpperCase();
  const reference = String(data.reference_id ?? payload.reference_id ?? '').trim() || null;
  const sessionId =
    String(data.payment_session_id ?? payload.payment_session_id ?? '').trim() || null;
  const paymentId = String(data.payment_id ?? payload.payment_id ?? data.id ?? payload.id ?? '').trim() || null;
  const orderIdFromMeta = meta?.orderId ?? null;

  const successEvent =
    event === 'payment_session.completed' ||
    event === 'payment.succeeded' ||
    event === 'payment.capture' ||
    event.endsWith('.succeeded') ||
    event.endsWith('.completed');
  const successStatus = ['PAID', 'SUCCEEDED', 'COMPLETED', 'SUCCESS', 'CAPTURED'].includes(status);

  if (!successEvent && !successStatus) {
    return { ignored: true, event, status };
  }

  const order = await findOrderForXendit({
    orderId: orderIdFromMeta,
    reference,
    sessionId,
  });
  if (!order) throw notFound('Order for webhook not found');

  const externalId =
    paymentId || sessionId || reference || `xendit-${order.id}-${Date.now()}`;

  return applyXenditPaid({
    orderId: order.id,
    externalId,
    referenceNo: reference || order.orderNumber,
    note: `Xendit ${event || status || 'payment'} · ref ${reference || order.orderNumber}`,
  });
}

/** Verify Payment Session with Xendit and mark paid (checkout return fallback). */
export async function confirmXenditPayment(orderId: string, customerId: string) {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) throw notFound('Order not found');
  if (order.customerId !== customerId) throw badRequest('Not your order');
  if (order.paymentStatus === 'paid') return { alreadyPaid: true as const, orderId: order.id, status: 'paid' };

  const { secretKey } = await getXenditSecrets();
  if (!secretKey) {
    return markOrderPaidDemo(orderId, customerId);
  }
  if (!order.xenditSessionId) {
    throw badRequest('No Xendit checkout session found for this order');
  }

  const res = await fetch(`https://api.xendit.co/sessions/${order.xenditSessionId}`, {
    headers: {
      Authorization: `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`,
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw badRequest(`Xendit session check failed: ${text}`);
  }

  const session = (await res.json()) as {
    status?: string;
    payment_session_id?: string;
    payment_id?: string;
    reference_id?: string;
  };
  const status = (session.status ?? '').toUpperCase();
  if (status !== 'COMPLETED') {
    return { paid: false as const, orderId: order.id, status: session.status ?? 'unknown' };
  }

  const result = await applyXenditPaid({
    orderId: order.id,
    externalId: session.payment_id || session.payment_session_id || order.xenditSessionId,
    referenceNo: session.reference_id || order.orderNumber,
    note: `Xendit session confirmed · ref ${session.reference_id || order.orderNumber}`,
  });
  return { ...result, status: 'COMPLETED' };
}

/** Demo / return-page helper when webhook not available */
export async function markOrderPaidDemo(orderId: string, customerId: string) {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) throw notFound('Order not found');
  if (order.customerId !== customerId) throw badRequest('Not your order');
  if (order.paymentStatus === 'paid') return { alreadyPaid: true as const, orderId: order.id, status: 'paid' };

  const { secretKey } = await getXenditSecrets();
  if (secretKey) throw badRequest('Use Xendit webhook or confirm endpoint in production mode');

  await prisma.$transaction([
    prisma.order.update({ where: { id: orderId }, data: { paymentStatus: 'paid' } }),
    prisma.payment.create({
      data: {
        orderId,
        amountCentavos: order.totalCentavos,
        method: 'online',
        status: 'paid',
        externalId: `demo-${orderId}`,
        referenceNo: order.orderNumber,
        note: `Demo checkout success · ref ${order.orderNumber}`,
      },
    }),
  ]);

  await notifyAdminPayment({
    title: 'Online payment received',
    body: `${formatPHP(order.totalCentavos)} paid for order ${order.orderNumber} (demo checkout).`,
    meta: {
      orderId: order.id,
      orderNumber: order.orderNumber,
      amountCentavos: order.totalCentavos,
      method: 'online',
      referenceNo: order.orderNumber,
    },
  });

  return { paid: true as const, orderId: order.id, status: 'paid' };
}

function paymentNeedsReference(method: string) {
  return method === 'online' || method === 'gcash' || method === 'maya';
}

export async function recordLedgerPayment(input: {
  debtCustomerId?: string | null;
  orderId?: string | null;
  amountCentavos: number;
  method: 'cash' | 'gcash' | 'maya' | 'online' | 'other';
  referenceNo?: string | null;
  note?: string | null;
  recordedById: string;
}) {
  if (!input.debtCustomerId && !input.orderId) {
    throw badRequest('Provide debtCustomerId or orderId');
  }

  const referenceNo = input.referenceNo?.trim() || null;
  if (paymentNeedsReference(input.method) && !referenceNo) {
    throw badRequest('Reference number is required for online / GCash / Maya payments');
  }

  return prisma.$transaction(async (tx) => {
    if (input.debtCustomerId) {
      const customer = await tx.debtCustomer.findUnique({ where: { id: input.debtCustomerId } });
      if (!customer) throw notFound('Debt customer not found');
      const nextBalance = subtractMoney(customer.balanceCentavos, input.amountCentavos);
      await tx.debtCustomer.update({
        where: { id: customer.id },
        data: { balanceCentavos: Math.max(0, nextBalance) },
      });
      const settlementNote = [
        input.note?.trim() || null,
        referenceNo ? `Ref ${referenceNo}` : null,
      ]
        .filter(Boolean)
        .join(' · ');
      await tx.debtSettlement.create({
        data: {
          debtCustomerId: customer.id,
          amountCentavos: input.amountCentavos,
          method: input.method,
          note: settlementNote || null,
        },
      });
      await tx.debtLedgerEntry.create({
        data: {
          debtCustomerId: customer.id,
          kind: 'payment',
          amountCentavos: input.amountCentavos,
          note:
            settlementNote ||
            `Payment · ${input.method}${referenceNo ? ` · ref ${referenceNo}` : ''}`,
          recordedById: input.recordedById,
        },
      });
    }

    if (input.orderId) {
      await tx.order.update({
        where: { id: input.orderId },
        data: { paymentStatus: 'paid' },
      });
    }

    const payment = await tx.payment.create({
      data: {
        orderId: input.orderId ?? null,
        debtCustomerId: input.debtCustomerId ?? null,
        amountCentavos: input.amountCentavos,
        method: input.method,
        status: 'paid',
        referenceNo,
        note: input.note ?? null,
        recordedById: input.recordedById,
      },
    });

    return payment;
  }).then(async (payment) => {
    const amountLabel = formatPHP(input.amountCentavos);
    const methodLabel = input.method.toUpperCase();
    let target = 'ledger payment';
    if (input.orderId) {
      const order = await prisma.order.findUnique({
        where: { id: input.orderId },
        select: { orderNumber: true },
      });
      target = order ? `order ${order.orderNumber}` : 'an order';
    } else if (input.debtCustomerId) {
      const debt = await prisma.debtCustomer.findUnique({
        where: { id: input.debtCustomerId },
        select: { name: true },
      });
      target = debt ? `debt account ${debt.name}` : 'a debt account';
    }

    await notifyAdminPayment({
      title: 'Payment recorded',
      body: referenceNo
        ? `${amountLabel} (${methodLabel}) for ${target} · ref ${referenceNo}.`
        : `${amountLabel} (${methodLabel}) for ${target}.`,
      meta: {
        paymentId: payment.id,
        orderId: input.orderId ?? null,
        debtCustomerId: input.debtCustomerId ?? null,
        amountCentavos: input.amountCentavos,
        method: input.method,
        referenceNo,
      },
    });

    return payment;
  });
}

export async function listPayments(filters: {
  customerId?: string;
  limit?: number;
  page?: number;
  pageSize?: number;
}) {
  const orderIds = filters.customerId
    ? (
        await prisma.order.findMany({
          where: { customerId: filters.customerId },
          select: { id: true },
        })
      ).map((o) => o.id)
    : null;

  const where = orderIds ? { orderId: { in: orderIds } } : undefined;
  const paginate = filters.page != null || filters.pageSize != null;

  if (!paginate) {
    return prisma.payment.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: filters.limit ?? (orderIds ? 50 : 100),
      include: { order: true, debtCustomer: true },
    });
  }

  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, filters.pageSize ?? 15));
  const [total, rows, paidAgg] = await Promise.all([
    prisma.payment.count({ where }),
    prisma.payment.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { order: true, debtCustomer: true },
    }),
    prisma.payment.aggregate({
      where: { ...(where ?? {}), status: 'paid' },
      _sum: { amountCentavos: true },
      _count: { _all: true },
    }),
  ]);

  return {
    items: rows,
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    collectedCentavos: paidAgg._sum.amountCentavos ?? 0,
    paidCount: paidAgg._count._all,
  };
}

export type CustomerTransaction = {
  id: string;
  kind: 'payment' | 'order';
  title: string;
  amountCentavos: number;
  method: string;
  status: string;
  orderId: string | null;
  orderNumber: string | null;
  orderType: string | null;
  receiptToken: string | null;
  receiptNumber: string | null;
  referenceNo: string | null;
  note: string | null;
  createdAt: string;
};

/** Unified customer transaction history (payments + completed orders without a payment row). */
export async function listCustomerTransactions(customerId: string) {
  const [payments, orders] = await Promise.all([
    prisma.payment.findMany({
      where: { order: { customerId } },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        order: {
          select: {
            id: true,
            orderNumber: true,
            type: true,
            paymentMode: true,
            receiptToken: true,
            receiptNumber: true,
          },
        },
      },
    }),
    prisma.order.findMany({
      where: {
        customerId,
        OR: [{ paymentStatus: 'paid' }, { status: 'Delivered' }],
      },
      orderBy: { updatedAt: 'desc' },
      take: 100,
      select: {
        id: true,
        orderNumber: true,
        type: true,
        status: true,
        paymentMode: true,
        paymentStatus: true,
        totalCentavos: true,
        receiptToken: true,
        receiptNumber: true,
        deliveredAt: true,
        createdAt: true,
        updatedAt: true,
        payments: { select: { id: true } },
      },
    }),
  ]);

  const paidOrderIds = new Set(payments.map((p) => p.orderId).filter(Boolean) as string[]);

  const fromPayments: CustomerTransaction[] = payments.map((p) => ({
    id: `pay-${p.id}`,
    kind: 'payment' as const,
    title: p.order?.orderNumber
      ? `Payment · ${p.order.orderNumber}`
      : p.note?.slice(0, 60) || 'Payment',
    amountCentavos: p.amountCentavos,
    method: p.method,
    status: p.status,
    orderId: p.orderId,
    orderNumber: p.order?.orderNumber ?? null,
    orderType: p.order?.type ?? null,
    receiptToken: p.order?.receiptToken ?? null,
    receiptNumber: p.order?.receiptNumber ?? null,
    referenceNo: p.referenceNo,
    note: p.note,
    createdAt: p.createdAt.toISOString(),
  }));

  const fromOrders: CustomerTransaction[] = orders
    .filter((o) => !paidOrderIds.has(o.id) && o.payments.length === 0)
    .map((o) => ({
      id: `ord-${o.id}`,
      kind: 'order' as const,
      title: `Order · ${o.orderNumber}`,
      amountCentavos: o.totalCentavos,
      method: o.paymentMode,
      status: o.paymentStatus,
      orderId: o.id,
      orderNumber: o.orderNumber,
      orderType: o.type,
      receiptToken: o.receiptToken,
      receiptNumber: o.receiptNumber,
      referenceNo: null,
      note: o.status === 'Delivered' ? 'Order completed' : null,
      createdAt: (o.deliveredAt ?? o.updatedAt ?? o.createdAt).toISOString(),
    }));

  const transactions = [...fromPayments, ...fromOrders].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  const paid = transactions.filter((t) => t.status === 'paid');
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const thisMonth = paid.filter((t) => new Date(t.createdAt) >= monthStart);

  return {
    transactions,
    summary: {
      totalPaidCentavos: paid.reduce((s, t) => s + t.amountCentavos, 0),
      thisMonthCentavos: thisMonth.reduce((s, t) => s + t.amountCentavos, 0),
      paidCount: paid.length,
      pendingCount: transactions.filter((t) => t.status === 'pending').length,
    },
  };
}

function isOnlineLikeMethod(method: string) {
  return method === 'online' || method === 'xendit' || method === 'gcash' || method === 'maya';
}

/** Cancelled orders that were paid online and still need a refund. */
export async function listOpenOnlineRefunds() {
  const orders = await prisma.order.findMany({
    where: {
      status: 'Cancelled',
      paymentStatus: 'paid',
      OR: [
        { paymentMode: 'online' },
        {
          payments: {
            some: {
              status: 'paid',
              method: { in: ['online', 'xendit', 'gcash', 'maya'] },
            },
          },
        },
      ],
    },
    include: {
      payments: {
        where: { status: 'paid' },
        orderBy: { createdAt: 'desc' },
      },
      customer: { select: { fullName: true, username: true, phone: true, email: true } },
    },
    orderBy: { cancelledAt: 'desc' },
    take: 100,
  });

  return orders.map((o) => {
    const paidPayment =
      o.payments.find((p) => isOnlineLikeMethod(p.method)) ?? o.payments[0] ?? null;
    return {
      orderId: o.id,
      orderNumber: o.orderNumber,
      type: o.type,
      paymentMode: o.paymentMode,
      paymentStatus: o.paymentStatus,
      amountCentavos: paidPayment?.amountCentavos ?? o.totalCentavos,
      method: paidPayment?.method ?? o.paymentMode,
      referenceNo: paidPayment?.referenceNo ?? null,
      paymentId: paidPayment?.id ?? null,
      externalId: paidPayment?.externalId ?? null,
      customerName: o.customerName ?? o.customer?.fullName ?? o.customer?.username ?? null,
      customerPhone: o.customerPhone ?? o.customer?.phone ?? null,
      cancelledAt: o.cancelledAt?.toISOString() ?? null,
      createdAt: o.createdAt.toISOString(),
    };
  });
}

/**
 * Admin refunds a cancelled delivery that was already paid online.
 * Attempts Xendit refund when a payment external id is available; always records local refund.
 */
export async function refundCancelledOnlineOrder(orderId: string, actorId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      payments: { orderBy: { createdAt: 'desc' } },
      customer: true,
    },
  });
  if (!order) throw notFound('Order not found');
  if (order.status !== 'Cancelled') {
    throw badRequest('Only cancelled orders can use this online refund action');
  }
  if (order.paymentStatus === 'refunded') {
    throw badRequest('Payment was already refunded');
  }
  if (order.paymentStatus !== 'paid') {
    throw badRequest('Order was not paid — nothing to refund');
  }

  const paidPayment =
    order.payments.find((p) => p.status === 'paid' && isOnlineLikeMethod(p.method)) ??
    order.payments.find((p) => p.status === 'paid') ??
    null;

  const onlineLike =
    order.paymentMode === 'online' ||
    (paidPayment ? isOnlineLikeMethod(paidPayment.method) : false);
  if (!onlineLike) {
    throw badRequest('This cancelled order has no online payment to refund');
  }

  const amountCentavos = paidPayment?.amountCentavos ?? order.totalCentavos;
  let providerRefundId: string | null = null;
  let providerNote = 'Recorded as refunded in AguaDoc';

  const { secretKey } = await getXenditSecrets();
  const xenditPaymentId = paidPayment?.externalId;
  if (secretKey && xenditPaymentId && !xenditPaymentId.startsWith('xendit-') && !xenditPaymentId.startsWith('demo-')) {
    try {
      const res = await fetch('https://api.xendit.co/refunds', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`,
        },
        body: JSON.stringify({
          payment_id: xenditPaymentId,
          amount: amountCentavos / 100,
          reason: 'CANCELLATION',
          reference_id: `refund-${order.orderNumber}`,
        }),
      });
      const text = await res.text();
      if (res.ok) {
        try {
          const data = JSON.parse(text) as { id?: string };
          providerRefundId = data.id ?? null;
        } catch {
          providerRefundId = null;
        }
        providerNote = providerRefundId
          ? `Xendit refund ${providerRefundId}`
          : 'Xendit refund requested';
      } else {
        // Keep raw provider body out of UI-facing notes
        providerNote = 'Local refund recorded — Xendit refund could not be completed automatically';
      }
    } catch {
      providerNote = 'Local refund recorded — Xendit refund could not be completed automatically';
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.order.update({
      where: { id: orderId },
      data: { paymentStatus: 'refunded' },
    });
    if (paidPayment) {
      await tx.payment.update({
        where: { id: paidPayment.id },
        data: {
          status: 'refunded',
          note: [paidPayment.note, `Refunded · ${providerNote}`].filter(Boolean).join(' · '),
        },
      });
    }
    await tx.payment.create({
      data: {
        orderId,
        amountCentavos,
        method: paidPayment?.method ?? 'xendit',
        status: 'refunded',
        externalId: providerRefundId,
        referenceNo: paidPayment?.referenceNo ?? null,
        note: `Online refund for cancelled ${order.orderNumber} · ${providerNote}`,
        recordedById: actorId,
      },
    });
  });

  await notifyAdminPayment({
    title: 'Online payment refunded',
    body: `${formatPHP(amountCentavos)} refunded for cancelled order ${order.orderNumber}.`,
    meta: { orderId, amountCentavos, providerRefundId },
  }).catch(() => null);

  if (order.customerId) {
    await createNotification({
      userId: order.customerId,
      audience: 'customer',
      type: 'Payment',
      title: 'Payment refunded',
      body: `${formatPHP(amountCentavos)} for cancelled order ${order.orderNumber} has been refunded.`,
      meta: { orderId },
    }).catch(() => null);
  }

  return {
    orderId,
    orderNumber: order.orderNumber,
    amountCentavos,
    paymentStatus: 'refunded' as const,
    providerRefundId,
    note: providerNote,
  };
}
