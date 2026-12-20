import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import type { AuthRole } from '@aguadoc/shared';
import { forbidden, unauthorized } from '../lib/errors.js';
import { verifyAccessToken, type AccessPayload } from '../lib/tokens.js';
import { prisma } from '../lib/prisma.js';

declare module 'fastify' {
  interface FastifyRequest {
    user?: AccessPayload & { id: string };
  }
}

async function resolveUser(request: FastifyRequest): Promise<AccessPayload | null> {
  const cookieToken = request.cookies?.access_token;
  const header = request.headers.authorization;
  const bearer = header?.startsWith('Bearer ') ? header.slice(7) : null;
  const token = bearer || cookieToken;
  if (!token) return null;
  try {
    return verifyAccessToken(token);
  } catch {
    return null;
  }
}

export const authPlugin: FastifyPluginAsync = fp(async (app) => {
  app.decorateRequest('user', undefined);

  app.addHook('preHandler', async (request) => {
    const payload = await resolveUser(request);
    if (payload) {
      request.user = { ...payload, id: payload.sub };
    }
  });
});

export function requireAuth(roles?: AuthRole[]) {
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    if (!request.user) throw unauthorized();
    const dbUser = await prisma.user.findUnique({ where: { id: request.user.id } });
    if (!dbUser || !dbUser.active) throw unauthorized('Account inactive or missing');
    if (roles && !roles.includes(dbUser.role)) throw forbidden();
    request.user = {
      sub: dbUser.id,
      id: dbUser.id,
      role: dbUser.role,
      username: dbUser.username,
    };
  };
}

export function requireAdmin() {
  return requireAuth(['admin', 'staff']);
}
