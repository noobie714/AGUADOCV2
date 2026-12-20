import type { FastifyPluginAsync } from 'fastify';
import {
  CURRENT_TERMS_VERSION,
  changePasswordSchema,
  loginSchema,
  registerSchema,
  registerSendOtpSchema,
  updateProfileSchema,
} from '@aguadoc/shared';
import { prisma } from '../lib/prisma.js';
import { badRequest, unauthorized } from '../lib/errors.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import {
  createRefreshTokenRaw,
  hashToken,
  refreshExpiryDate,
  signAccessToken,
} from '../lib/tokens.js';
import { mapUser } from '../lib/mappers.js';
import { requireAuth } from '../plugins/auth.js';
import { env } from '../config.js';
import { assertRegistrationOtp, normalizePhone, sendRegistrationOtp } from '../services/otp.service.js';
import { createNotification } from '../services/notifications.service.js';

function setAuthCookies(
  reply: { setCookie: (name: string, value: string, opts: object) => void },
  accessToken: string,
  refreshToken: string,
) {
  const common = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: env.cookieSecure,
    path: '/',
  };
  reply.setCookie('access_token', accessToken, { ...common, maxAge: 60 * 15 });
  reply.setCookie('refresh_token', refreshToken, { ...common, maxAge: 60 * 60 * 24 * 7 });
}

function clearAuthCookies(reply: { clearCookie: (name: string, opts: object) => void }) {
  reply.clearCookie('access_token', { path: '/' });
  reply.clearCookie('refresh_token', { path: '/' });
}

export const authRoutes: FastifyPluginAsync = async (app) => {
  app.post('/login', async (request, reply) => {
    const body = loginSchema.parse(request.body);
    const user = await prisma.user.findFirst({
      where: {
        OR: [{ username: body.identifier }, { email: body.identifier }],
        active: true,
      },
    });
    if (!user || !(await verifyPassword(user.passwordHash, body.password))) {
      throw unauthorized('Invalid username/email or password');
    }

    const accessToken = signAccessToken({
      sub: user.id,
      role: user.role,
      username: user.username,
    });
    const refreshRaw = createRefreshTokenRaw();
    await prisma.refreshToken.create({
      data: {
        tokenHash: hashToken(refreshRaw),
        userId: user.id,
        expiresAt: refreshExpiryDate(),
      },
    });
    setAuthCookies(reply, accessToken, refreshRaw);
    return { user: mapUser(user), accessToken };
  });

  app.post('/register/send-otp', async (request) => {
    const parsed = registerSendOtpSchema.safeParse(request.body);
    if (!parsed.success) {
      const usernameIssue = parsed.error.issues.find((i) => i.path[0] === 'username');
      if (usernameIssue) {
        throw badRequest(
          usernameIssue.message ||
            'Username: letters, numbers, and underscore only (no email)',
        );
      }
      const first = parsed.error.issues[0];
      throw badRequest(first?.message || 'Please check the registration form');
    }
    const body = parsed.data;
    if (body.username) {
      const usernameTaken = await prisma.user.findFirst({
        where: { username: body.username },
        select: { id: true },
      });
      if (usernameTaken) {
        throw badRequest('Username already taken — try a different one');
      }
    }
    if (body.email) {
      const emailTaken = await prisma.user.findFirst({
        where: { email: body.email },
        select: { id: true },
      });
      if (emailTaken) {
        throw badRequest('Email already registered — sign in or use another email');
      }
    }
    return sendRegistrationOtp(body.phone);
  });

  app.post('/register', async (request, reply) => {
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) {
      const otpIssue = parsed.error.issues.find((i) => i.path[0] === 'otpCode');
      if (otpIssue) {
        throw badRequest('Please verify your phone with the SMS code first');
      }
      const first = parsed.error.issues[0];
      throw badRequest(first?.message || 'Please check the registration form');
    }
    const body = parsed.data;
    const verified = await assertRegistrationOtp(body.phone, body.otpCode);

    const usernameTaken = await prisma.user.findFirst({ where: { username: body.username } });
    if (usernameTaken) {
      throw badRequest('Username already taken — try a different one (e.g. customer2)');
    }
    const emailTaken = await prisma.user.findFirst({ where: { email: body.email } });
    if (emailTaken) {
      throw badRequest('Email already registered — sign in or use another email');
    }

    const user = await prisma.user.create({
      data: {
        username: body.username,
        email: body.email,
        passwordHash: await hashPassword(body.password),
        phone: verified.phone || normalizePhone(body.phone),
        fullName: body.fullName,
        address: body.address,
        gender: body.gender,
        role: 'customer',
        termsVersion: CURRENT_TERMS_VERSION,
        termsAcceptedAt: new Date(),
      },
    });

    await createNotification({
      audience: 'admin',
      type: 'Account',
      title: 'New customer registered',
      body: `${user.fullName || user.username} created an account${user.phone ? ` · ${user.phone}` : ''}${user.email ? ` · ${user.email}` : ''}.`,
      meta: { userId: user.id, username: user.username, role: user.role },
    });

    const accessToken = signAccessToken({
      sub: user.id,
      role: user.role,
      username: user.username,
    });
    const refreshRaw = createRefreshTokenRaw();
    await prisma.refreshToken.create({
      data: {
        tokenHash: hashToken(refreshRaw),
        userId: user.id,
        expiresAt: refreshExpiryDate(),
      },
    });
    setAuthCookies(reply, accessToken, refreshRaw);
    return { user: mapUser(user), accessToken };
  });

  app.post('/refresh', async (request, reply) => {
    const raw = request.cookies?.refresh_token;
    if (!raw) throw unauthorized('No refresh token');
    const row = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(raw) },
      include: { user: true },
    });
    if (!row || row.revokedAt || row.expiresAt < new Date() || !row.user.active) {
      clearAuthCookies(reply);
      throw unauthorized('Invalid refresh token');
    }

    await prisma.refreshToken.update({
      where: { id: row.id },
      data: { revokedAt: new Date() },
    });

    const accessToken = signAccessToken({
      sub: row.user.id,
      role: row.user.role,
      username: row.user.username,
    });
    const refreshRaw = createRefreshTokenRaw();
    await prisma.refreshToken.create({
      data: {
        tokenHash: hashToken(refreshRaw),
        userId: row.user.id,
        expiresAt: refreshExpiryDate(),
      },
    });
    setAuthCookies(reply, accessToken, refreshRaw);
    return { user: mapUser(row.user), accessToken };
  });

  app.post('/logout', async (request, reply) => {
    const raw = request.cookies?.refresh_token;
    if (raw) {
      await prisma.refreshToken.updateMany({
        where: { tokenHash: hashToken(raw) },
        data: { revokedAt: new Date() },
      });
    }
    clearAuthCookies(reply);
    return { ok: true };
  });

  app.get('/me', { preHandler: requireAuth() }, async (request) => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: request.user!.id } });
    return { user: mapUser(user) };
  });

  app.patch('/me', { preHandler: requireAuth() }, async (request) => {
    const body = updateProfileSchema.parse(request.body);
    if (body.email) {
      const taken = await prisma.user.findFirst({
        where: { email: body.email, NOT: { id: request.user!.id } },
      });
      if (taken) throw badRequest('Email already in use');
    }
    const user = await prisma.user.update({
      where: { id: request.user!.id },
      data: body,
    });
    return { user: mapUser(user) };
  });

  app.post('/me/password', { preHandler: requireAuth() }, async (request) => {
    const body = changePasswordSchema.parse(request.body);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: request.user!.id } });
    if (!(await verifyPassword(user.passwordHash, body.currentPassword))) {
      throw badRequest('Current password is incorrect');
    }
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(body.newPassword) },
    });
    return { ok: true };
  });

  app.post('/accept-terms', { preHandler: requireAuth() }, async (request) => {
    const user = await prisma.user.update({
      where: { id: request.user!.id },
      data: { termsVersion: CURRENT_TERMS_VERSION, termsAcceptedAt: new Date() },
    });
    return { user: mapUser(user) };
  });
};
