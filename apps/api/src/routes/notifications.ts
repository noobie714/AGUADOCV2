import type { FastifyPluginAsync } from 'fastify';
import { requireAuth } from '../plugins/auth.js';
import * as notifications from '../services/notifications.service.js';

export const notificationRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', requireAuth());

  app.get('/', async (request) => {
    const unreadOnly = (request.query as { unreadOnly?: string }).unreadOnly === 'true';
    const items = await notifications.listNotifications({
      userId: request.user!.id,
      role: request.user!.role,
      unreadOnly,
    });
    return { notifications: items };
  });

  app.post('/:id/read', async (request) => {
    const { id } = request.params as { id: string };
    await notifications.markNotificationRead(id, request.user!.id);
    return { ok: true };
  });

  app.post('/read-all', async (request) => {
    await notifications.markAllNotificationsRead(request.user!.id, request.user!.role);
    return { ok: true };
  });
};
