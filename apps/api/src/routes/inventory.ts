import type { FastifyPluginAsync } from 'fastify';
import { restockSchema, tankUpdateSchema } from '@aguadoc/shared';
import { requireAdmin } from '../plugins/auth.js';
import * as inventory from '../services/inventory.service.js';

export const inventoryRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', requireAdmin());

  app.get('/tank', async () => ({ tank: await inventory.getTank() }));
  app.patch('/tank', async (request) => {
    const body = tankUpdateSchema.parse(request.body);
    return { tank: await inventory.updateTank(body) };
  });

  app.get('/skus', async () => ({ skus: await inventory.listSkus() }));
  app.post('/restock', async (request) => {
    const body = restockSchema.parse(request.body);
    const sku = await inventory.restock({
      ...body,
      actorId: request.user!.id,
    });
    return { sku };
  });

  app.get('/restock-logs', async (request) => {
    const q = request.query as { page?: string; pageSize?: string };
    const result = await inventory.listRestockLogs({
      page: q.page ? Number(q.page) : 1,
      pageSize: q.pageSize ? Number(q.pageSize) : 15,
    });
    return {
      logs: result.items.map((l) => ({
        id: l.id,
        skuName: l.sku.name,
        quantityDelta: l.quantityDelta,
        quantityAfter: l.quantityAfter,
        notes: l.notes,
        actor: l.actor?.fullName ?? l.actor?.username ?? null,
        createdAt: l.createdAt.toISOString(),
      })),
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
      totalPages: result.totalPages,
    };
  });

  app.post('/repair-consumes', async () => {
    return inventory.repairMissingAccessoryConsumes();
  });
};
