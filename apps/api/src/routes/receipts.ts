import type { FastifyPluginAsync } from 'fastify';
import { requireAuth } from '../plugins/auth.js';
import * as receipts from '../services/receipts.service.js';

export const receiptRoutes: FastifyPluginAsync = async (app) => {
  /** Public HTML e-receipt (view / print / download). */
  app.get('/:token', async (request, reply) => {
    const { token } = request.params as { token: string };
    const q = request.query as { download?: string };
    const data = await receipts.buildReceiptView({ token });
    const html = receipts.renderReceiptHtml(data);
    if (q.download === '1') {
      reply.header(
        'Content-Disposition',
        `attachment; filename="${data.receiptNumber}.html"`,
      );
    }
    return reply.type('text/html; charset=utf-8').send(html);
  });

  app.get('/:token/json', async (request) => {
    const { token } = request.params as { token: string };
    return receipts.buildReceiptView({ token });
  });
};

export const orderReceiptRoutes: FastifyPluginAsync = async (app) => {
  app.get('/:id/receipt', { preHandler: requireAuth() }, async (request) => {
    const { id } = request.params as { id: string };
    await receipts.assertCanAccessOrderReceipt(id, request.user!);
    return receipts.buildReceiptView({ orderId: id });
  });

  app.get('/:id/receipt.html', { preHandler: requireAuth() }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await receipts.assertCanAccessOrderReceipt(id, request.user!);
    const data = await receipts.buildReceiptView({ orderId: id });
    const html = receipts.renderReceiptHtml(data);
    const q = request.query as { download?: string };
    if (q.download === '1') {
      reply.header('Content-Disposition', `attachment; filename="${data.receiptNumber}.html"`);
    }
    return reply.type('text/html; charset=utf-8').send(html);
  });

  app.post('/:id/receipt/email', { preHandler: requireAuth() }, async (request) => {
    const { id } = request.params as { id: string };
    await receipts.assertCanAccessOrderReceipt(id, request.user!);
    const forceResend =
      request.user!.role === 'admin' ||
      request.user!.role === 'staff' ||
      (request.body as { force?: boolean } | undefined)?.force === true;
    return receipts.issueAndEmailReceipt(id, { forceResend });
  });
};
