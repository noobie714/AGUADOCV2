import type { FastifyPluginAsync } from 'fastify';
import type { Role } from '@prisma/client';
import { requireAdmin } from '../plugins/auth.js';
import { prisma } from '../lib/prisma.js';
import { mapUser } from '../lib/mappers.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import {
  aiSalesPrediction,
  dashboardKpis,
  debtRiskBands,
  demandForecast,
  salesReport,
} from '../services/analytics.service.js';
import {
  listReportCatalog,
  runReport,
  type ReportCategory,
  type ReportRange,
} from '../services/reports.service.js';

const ACCOUNT_ROLES: Role[] = ['customer', 'rider', 'admin', 'staff'];

export const adminRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', requireAdmin());

  app.get('/dashboard', async () => dashboardKpis());
  app.get('/sales-report', async (request) => {
    const range = ((request.query as { range?: string }).range ?? 'weekly') as
      | 'weekly'
      | 'monthly';
    return salesReport(range);
  });
  app.get('/forecast', async () => demandForecast());
  app.get('/ai-sales-prediction', async () => aiSalesPrediction());
  app.get('/debt-risk', async () => ({ risks: await debtRiskBands() }));

  app.get('/reports/catalog', async () => listReportCatalog());
  app.get('/reports/run', async (request) => {
    const q = request.query as {
      category?: string;
      reportId?: string;
      range?: string;
    };
    if (!q.category || !q.reportId) throw badRequest('category and reportId are required');
    return runReport({
      category: q.category as ReportCategory,
      reportId: q.reportId,
      range: (q.range as ReportRange | undefined) ?? 'weekly',
    });
  });

  app.get('/accounts', async (request) => {
    const { q, role, status } = request.query as {
      q?: string;
      role?: string;
      status?: string;
    };
    const roleFilter =
      role && ACCOUNT_ROLES.includes(role as Role) ? (role as Role) : undefined;
    const activeFilter =
      status === 'active' ? true : status === 'disabled' ? false : undefined;

    const users = await prisma.user.findMany({
      where: {
        // Account management is for customers/riders/staff — never list admins.
        role: roleFilter && roleFilter !== 'admin' ? roleFilter : { not: 'admin' },
        ...(activeFilter === undefined ? {} : { active: activeFilter }),
        ...(q
          ? {
              OR: [
                { username: { contains: q } },
                { fullName: { contains: q } },
                { email: { contains: q } },
                { phone: { contains: q } },
              ],
            }
          : {}),
      },
      orderBy: [{ role: 'asc' }, { createdAt: 'desc' }],
    });

    return { accounts: users.map(mapUser) };
  });

  app.patch('/accounts/:id', async (request) => {
    const { id } = request.params as { id: string };
    const body = request.body as { active?: boolean };
    if (typeof body.active !== 'boolean') throw badRequest('active must be a boolean');

    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) throw notFound('Account not found');

    if (id === request.user!.id && body.active === false) {
      throw forbidden('You cannot disable your own account');
    }

    if (existing.role === 'admin' && existing.active && body.active === false) {
      const otherActiveAdmins = await prisma.user.count({
        where: { role: 'admin', active: true, id: { not: id } },
      });
      if (otherActiveAdmins === 0) {
        throw badRequest('Cannot disable the last active admin account');
      }
    }

    const user = await prisma.user.update({
      where: { id },
      data: { active: body.active },
    });

    if (!body.active) {
      await prisma.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    return { account: mapUser(user) };
  });
};
