import Fastify from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { ZodError } from 'zod';
import { env } from './config.js';
import { AppError } from './lib/errors.js';
import { authPlugin } from './plugins/auth.js';
import { authRoutes } from './routes/auth.js';
import { catalogRoutes } from './routes/catalog.js';
import { orderRoutes } from './routes/orders.js';
import { paymentRoutes } from './routes/payments.js';
import { inventoryRoutes } from './routes/inventory.js';
import { settingsRoutes } from './routes/settings.js';
import { riderRoutes } from './routes/riders.js';
import { debtRoutes } from './routes/debt.js';
import { notificationRoutes } from './routes/notifications.js';
import { mapsRoutes } from './routes/maps.js';
import { smsRoutes } from './routes/sms.js';
import { adminRoutes } from './routes/admin.js';
import { termsRoutes } from './routes/terms.js';
import { receiptRoutes, orderReceiptRoutes } from './routes/receipts.js';
import { registerUploadRoutes } from './lib/uploads.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveWebDist() {
  const candidates = [
    process.env.WEB_DIST_DIR,
    // Preferred: copied next to the API during `pnpm build` (Hostinger-safe)
    path.resolve(__dirname, '../public'),
    path.resolve(__dirname, '../../web/dist'),
    path.resolve(process.cwd(), 'apps/api/public'),
    path.resolve(process.cwd(), 'apps/web/dist'),
    path.resolve(process.cwd(), 'web/dist'),
    path.resolve(process.cwd(), 'dist/web'),
  ].filter(Boolean) as string[];

  return candidates.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) ?? null;
}

export async function buildApp() {
  const app = Fastify({
    logger: {
      transport:
        env.nodeEnv === 'development'
          ? { target: 'pino-pretty', options: { colorize: true } }
          : undefined,
    },
  });

  const corsOrigin = env.frontendUrl;
  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (origin === corsOrigin) return cb(null, true);
      try {
        const allowed = new URL(corsOrigin);
        const incoming = new URL(origin);
        if (allowed.host === incoming.host) return cb(null, true);
      } catch {
        /* ignore */
      }
      cb(null, false);
    },
    credentials: true,
  });
  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: 8 * 1024 * 1024 } });
  await app.register(authPlugin);

  await registerUploadRoutes(app);

  app.get('/api/health', async () => ({
    ok: true,
    service: 'aguadoc-api',
    uploadDir: env.uploadDir,
  }));

  await app.register(authRoutes, { prefix: '/api/auth' });
  await app.register(catalogRoutes, { prefix: '/api/catalog' });
  await app.register(orderRoutes, { prefix: '/api/orders' });
  await app.register(orderReceiptRoutes, { prefix: '/api/orders' });
  await app.register(receiptRoutes, { prefix: '/api/receipts' });
  await app.register(paymentRoutes, { prefix: '/api/payments' });
  await app.register(inventoryRoutes, { prefix: '/api/inventory' });
  await app.register(settingsRoutes, { prefix: '/api/settings' });
  await app.register(riderRoutes, { prefix: '/api/riders' });
  await app.register(debtRoutes, { prefix: '/api/debt' });
  await app.register(notificationRoutes, { prefix: '/api/notifications' });
  await app.register(mapsRoutes, { prefix: '/api/maps' });
  await app.register(smsRoutes, { prefix: '/api/sms' });
  await app.register(adminRoutes, { prefix: '/api/admin' });
  await app.register(termsRoutes, { prefix: '/api/terms' });

  app.setErrorHandler((err, _request, reply) => {
    // Zod may come from shared or api copy — don't rely only on instanceof
    const issues = (err as { issues?: unknown })?.issues;
    const zodLike =
      err instanceof ZodError ||
      (err &&
        typeof err === 'object' &&
        (Array.isArray(issues) ||
          (err as { name?: string }).name === 'ZodError' ||
          // Fastify sometimes stringifies Zod issues into Error.message
          (typeof (err as Error).message === 'string' &&
            /^\s*\[\s*\{/.test((err as Error).message) &&
            (err as Error).message.includes('"code"'))));
    if (zodLike) {
      type IssueLike = { path?: (string | number)[]; message?: string; code?: string; validation?: string };
      const zerr = err as ZodError & { issues?: IssueLike[] };
      let issues: IssueLike[] | null = Array.isArray(zerr.issues) ? zerr.issues : null;
      if (!issues) {
        const raw = typeof (err as Error).message === 'string' ? (err as Error).message.trim() : '';
        if (/^\s*\[\s*\{/.test(raw)) {
          try {
            const parsed = JSON.parse(raw) as IssueLike[];
            if (Array.isArray(parsed)) issues = parsed;
          } catch {
            /* ignore */
          }
        }
      }

      const fieldLabel = (key: string) => {
        const labels: Record<string, string> = {
          otpCode: 'SMS verification code',
          phone: 'Phone',
          email: 'Email',
          username: 'Username',
          password: 'Password',
          fullName: 'Full name',
          address: 'Address',
          acceptTerms: 'Terms & Agreement',
        };
        return labels[key] || key;
      };

      let flat: { formErrors: string[]; fieldErrors: Record<string, string[]> };
      if (issues?.length) {
        flat = { formErrors: [], fieldErrors: {} };
        for (const issue of issues) {
          const key = issue.path?.map(String).join('.') || '';
          let msg = issue.message || 'Invalid';
          if (key === 'otpCode' && /required|undefined|invalid_type/i.test(msg)) {
            msg = 'Please verify your phone with the SMS code first';
          }
          if (key === 'username' && (/^invalid$/i.test(msg) || issue.validation === 'regex')) {
            msg = 'letters, numbers, and underscore only (no email)';
          }
          if (!key) flat.formErrors.push(msg);
          else (flat.fieldErrors[key] ??= []).push(msg);
        }
      } else if (typeof zerr.flatten === 'function') {
        flat = zerr.flatten() as typeof flat;
      } else {
        flat = { formErrors: ['Please check the form and try again'], fieldErrors: {} };
      }

      const firstField = Object.entries(flat.fieldErrors ?? {}).find(([, msgs]) => msgs?.length);
      const summary =
        flat.formErrors?.[0] ||
        (firstField ? `${fieldLabel(firstField[0])}: ${firstField[1]![0]}` : 'Please check the form and try again');
      return reply.status(400).send({
        error: summary,
        message: summary,
        details: flat,
      });
    }
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({ error: err.message, message: err.message, code: err.code });
    }
    app.log.error(err);
    return reply.status(500).send({ error: 'Internal server error', message: 'Internal server error' });
  });

  // Hostinger / single-process production: serve the Vite build from the API.
  const webDist = resolveWebDist();
  if (webDist) {
    await app.register(fastifyStatic, {
      root: webDist,
      prefix: '/',
      decorateReply: false,
      wildcard: false,
    });

    app.setNotFoundHandler((request, reply) => {
      const pathOnly = request.url.split('?')[0] ?? '';
      if (pathOnly.startsWith('/api') || pathOnly.startsWith('/uploads')) {
        return reply.status(404).send({ error: 'Not found' });
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return reply.status(404).send({ error: 'Not found' });
      }
      const indexPath = path.join(webDist, 'index.html');
      return reply.type('text/html').send(fs.readFileSync(indexPath));
    });
    app.log.info({ webDist }, 'Serving web app from API');
  }

  return app;
}
