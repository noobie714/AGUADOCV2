import type { FastifyPluginAsync } from 'fastify';
import { createRiderSchema } from '@aguadoc/shared';
import { requireAdmin } from '../plugins/auth.js';
import { prisma } from '../lib/prisma.js';
import { hashPassword } from '../lib/password.js';
import { mapUser } from '../lib/mappers.js';
import { badRequest, notFound } from '../lib/errors.js';
import { randomBytes } from 'node:crypto';

export const riderRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', requireAdmin());

  app.get('/', async (request) => {
    const q = (request.query as { q?: string }).q;
    const riders = await prisma.user.findMany({
      where: {
        role: 'rider',
        ...(q
          ? {
              OR: [
                { username: { contains: q } },
                { fullName: { contains: q } },
                { phone: { contains: q } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return { riders: riders.map(mapUser) };
  });

  app.post('/', async (request) => {
    const body = createRiderSchema.parse(request.body);

    const usernameTaken = await prisma.user.findFirst({
      where: { username: body.username },
      select: { id: true },
    });
    if (usernameTaken) throw badRequest('Username already exists. Choose a different username.');

    const email = body.email ?? `${body.username}@riders.aguadoc.local`;
    const emailTaken = await prisma.user.findFirst({
      where: { email },
      select: { id: true },
    });
    if (emailTaken) {
      throw badRequest(
        body.email
          ? 'Email already exists. Use a different email.'
          : 'Username already exists. Choose a different username.',
      );
    }

    const tempPassword = body.password ?? `Rider${randomBytes(3).toString('hex')}!`;

    const user = await prisma.user.create({
      data: {
        username: body.username,
        email,
        passwordHash: await hashPassword(tempPassword),
        fullName: body.fullName,
        phone: body.phone,
        role: 'rider',
        termsVersion: '1.0.0',
        termsAcceptedAt: new Date(),
      },
    });

    return { rider: mapUser(user), temporaryPassword: tempPassword };
  });

  app.patch('/:id', async (request) => {
    const { id } = request.params as { id: string };
    const body = request.body as {
      fullName?: string;
      phone?: string;
      email?: string;
      active?: boolean;
    };
    const existing = await prisma.user.findFirst({ where: { id, role: 'rider' } });
    if (!existing) throw notFound('Rider not found');
    const rider = await prisma.user.update({ where: { id }, data: body });
    return { rider: mapUser(rider) };
  });

  app.post('/:id/reset-password', async (request) => {
    const { id } = request.params as { id: string };
    const existing = await prisma.user.findFirst({ where: { id, role: 'rider' } });
    if (!existing) throw notFound('Rider not found');
    const temporaryPassword = `Rider${randomBytes(3).toString('hex')}!`;
    await prisma.user.update({
      where: { id },
      data: { passwordHash: await hashPassword(temporaryPassword) },
    });
    return { temporaryPassword };
  });
};
