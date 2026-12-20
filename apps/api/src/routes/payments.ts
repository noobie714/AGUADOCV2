import type { FastifyPluginAsync } from 'fastify';
import { recordPaymentSchema } from '@aguadoc/shared';
import { requireAuth, requireAdmin } from '../plugins/auth.js';
import * as payments from '../services/payments.service.js';

export const paymentRoutes: FastifyPluginAsync = async (app) => {
  app.get('/mine', { preHandler: requireAuth(['customer']) }, async (request) => {
    const result = await payments.listPayments({ customerId: request.user!.id });
    const rows = Array.isArray(result) ? result : result.items;
    return {
      payments: rows.map((p) => ({
        id: p.id,
        amountCentavos: p.amountCentavos,
        method: p.method,
        status: p.status,
        referenceNo: p.referenceNo,
        note: p.note,
        orderId: p.orderId,
        orderNumber: p.order?.orderNumber ?? null,
        receiptToken: p.order?.receiptToken ?? null,
        createdAt: p.createdAt.toISOString(),
      })),
    };
  });

  app.get('/transactions', { preHandler: requireAuth(['customer']) }, async (request) => {
    return payments.listCustomerTransactions(request.user!.id);
  });

  app.get('/', { preHandler: requireAdmin() }, async (request) => {
    const q = request.query as { page?: string; pageSize?: string };
    const page = q.page ? Number(q.page) : 1;
    const pageSize = q.pageSize ? Number(q.pageSize) : 15;
    const result = await payments.listPayments({ page, pageSize });
    if (Array.isArray(result)) {
      return {
        payments: result.map((p) => ({
          id: p.id,
          amountCentavos: p.amountCentavos,
          method: p.method,
          status: p.status,
          referenceNo: p.referenceNo,
          note: p.note,
          orderNumber: p.order?.orderNumber ?? null,
          debtCustomerName: p.debtCustomer?.name ?? null,
          createdAt: p.createdAt.toISOString(),
        })),
      };
    }
    return {
      payments: result.items.map((p) => ({
        id: p.id,
        amountCentavos: p.amountCentavos,
        method: p.method,
        status: p.status,
        referenceNo: p.referenceNo,
        note: p.note,
        orderNumber: p.order?.orderNumber ?? null,
        debtCustomerName: p.debtCustomer?.name ?? null,
        createdAt: p.createdAt.toISOString(),
      })),
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
      totalPages: result.totalPages,
      collectedCentavos: result.collectedCentavos,
      paidCount: result.paidCount,
    };
  });

  app.get('/open-refunds', { preHandler: requireAdmin() }, async () => {
    const items = await payments.listOpenOnlineRefunds();
    return { items };
  });

  app.post('/refund/:orderId', { preHandler: requireAdmin() }, async (request) => {
    const { orderId } = request.params as { orderId: string };
    const result = await payments.refundCancelledOnlineOrder(orderId, request.user!.id);
    return result;
  });

  app.post('/record', { preHandler: requireAdmin() }, async (request) => {
    const body = recordPaymentSchema.parse(request.body);
    const payment = await payments.recordLedgerPayment({
      ...body,
      recordedById: request.user!.id,
    });
    return { payment };
  });

  app.post('/xendit/webhook', async (request) => {
    const headers = request.headers;
    const token =
      (headers['x-callback-token'] as string | undefined) ??
      (typeof request.body === 'object' && request.body && 'token' in request.body
        ? String((request.body as { token?: string }).token)
        : undefined);

    const result = await payments.handleXenditWebhook({
      token,
      ...(typeof request.body === 'object' && request.body ? (request.body as object) : {}),
    });
    return result;
  });

  /** Checkout return: verify Xendit session and mark order paid when webhook is delayed/missing. */
  app.post('/confirm/:orderId', { preHandler: requireAuth(['customer']) }, async (request) => {
    const { orderId } = request.params as { orderId: string };
    return payments.confirmXenditPayment(orderId, request.user!.id);
  });

  app.post('/demo-complete/:orderId', { preHandler: requireAuth(['customer']) }, async (request) => {
    const { orderId } = request.params as { orderId: string };
    return payments.markOrderPaidDemo(orderId, request.user!.id);
  });
};
