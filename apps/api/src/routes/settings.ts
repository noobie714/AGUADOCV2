import type { FastifyPluginAsync } from 'fastify';
import { settingsUpdateSchema } from '@aguadoc/shared';
import { requireAdmin } from '../plugins/auth.js';
import {
  getAdminSettings,
  getMapsPublicConfig,
  updateSettings,
} from '../services/settings.service.js';

export const settingsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/maps', async () => ({ config: await getMapsPublicConfig() }));

  app.get('/', { preHandler: requireAdmin() }, async () => ({
    settings: await getAdminSettings(),
  }));

  app.put('/', { preHandler: requireAdmin() }, async (request) => {
    const body = settingsUpdateSchema.parse(request.body);
    const settings = await updateSettings(body);
    return { settings };
  });
};
