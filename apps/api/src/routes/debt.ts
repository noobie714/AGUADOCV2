import type { FastifyPluginAsync } from 'fastify';
import { debtCreditSaleSchema, debtCustomerSchema, debtNoteSchema } from '@aguadoc/shared';
import { requireAdmin, requireAuth } from '../plugins/auth.js';
import { badRequest } from '../lib/errors.js';
import * as debt from '../services/debt.service.js';
import { sendDebtDueReminders } from '../services/debt-due-sms.service.js';

export const debtRoutes: FastifyPluginAsync = async (app) => {
  app.get('/mine', { preHandler: requireAuth(['customer']) }, async (request) => {
    return debt.getMyDebt(request.user!.id);
  });

  await app.register(async (admin) => {
    admin.addHook('preHandler', requireAdmin());

    admin.get('/', async (request) => {
      const q = request.query as {
        filter?: string;
        page?: string;
        pageSize?: string;
      };
      const filter = (q.filter ?? 'all') as 'all' | 'debtors' | 'cleared';
      return debt.listDebtCustomers({
        filter,
        page: q.page ? Number(q.page) : 1,
        pageSize: q.pageSize ? Number(q.pageSize) : 10,
        syncOrderShortfalls: true,
      });
    });

    admin.post('/sync-order-shortfalls', async () => {
      return debt.syncMissingOrderBalanceDebts();
    });

    /** Send SMS for debtors whose due date is today or earlier (Manila). */
    admin.post('/send-due-reminders', async () => {
      return sendDebtDueReminders();
    });

    admin.get('/lookup', async (request) => {
      const q = request.query as { q?: string; phone?: string; name?: string };
      const query = String(q.q ?? q.phone ?? q.name ?? '').trim();
      if (!query) throw badRequest('Enter a phone number or customer name');
      return debt.lookupDebtCustomer(query);
    });

    admin.post('/', async (request) => {
      const body = debtCustomerSchema.parse(request.body);
      return { customer: await debt.createDebtCustomer(body) };
    });

    admin.post('/credit-sale', async (request) => {
      const body = debtCreditSaleSchema.parse(request.body);
      const result = await debt.recordCreditSale({
        ...body,
        recordedById: request.user!.id,
      });
      return result;
    });

    admin.patch('/:id', async (request) => {
      const { id } = request.params as { id: string };
      const body = debtCustomerSchema.partial().parse(request.body);
      return { customer: await debt.updateDebtCustomer(id, body) };
    });

    admin.delete('/:id', async (request) => {
      const { id } = request.params as { id: string };
      await debt.deleteDebtCustomer(id);
      return { ok: true };
    });

    admin.post('/:id/adjust', async (request) => {
      const { id } = request.params as { id: string };
      const body = request.body as { deltaCentavos: number; note?: string };
      return {
        customer: await debt.adjustDebtBalance(id, body.deltaCentavos, body.note, {
          recordedById: request.user!.id,
        }),
      };
    });

    admin.post('/:id/note', async (request) => {
      const { id } = request.params as { id: string };
      const body = debtNoteSchema.parse(request.body);
      return {
        customer: await debt.recordDebtNote({
          debtCustomerId: id,
          type: body.type,
          amountCentavos: body.amountCentavos,
          reason: body.reason,
          recordedById: request.user!.id,
        }),
      };
    });

    admin.get('/:id/history', async (request) => {
      const { id } = request.params as { id: string };
      return { entries: await debt.getDebtHistory(id) };
    });

    admin.get('/:id/settlements', async (request) => {
      const { id } = request.params as { id: string };
      const settlements = await debt.getDebtSettlements(id);
      return {
        settlements: settlements.map((s) => ({
          id: s.id,
          amountCentavos: s.amountCentavos,
          method: s.method,
          note: s.note,
          createdAt: s.createdAt.toISOString(),
        })),
      };
    });
  });
};
