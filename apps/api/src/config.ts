import { config as loadEnv } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
/** apps/api root — stable whether cwd is monorepo root (Hostinger) or apps/api */
const apiRoot = path.resolve(__dirname, '..');
loadEnv({ path: path.resolve(apiRoot, '.env') });
loadEnv({ path: path.resolve(apiRoot, '../../.env') });

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) throw new Error(`Missing env: ${name}`);
  return value;
}

function resolveUploadDir() {
  const raw = process.env.UPLOAD_DIR ?? 'uploads';
  if (path.isAbsolute(raw)) return raw;
  // Relative paths are always under apps/api (not process.cwd())
  return path.resolve(apiRoot, raw);
}

export const env = {
  port: Number(process.env.PORT ?? 3001),
  databaseUrl: required('DATABASE_URL'),
  jwtAccessSecret: required('JWT_ACCESS_SECRET'),
  jwtRefreshSecret: required('JWT_REFRESH_SECRET'),
  accessTokenTtl: process.env.ACCESS_TOKEN_TTL ?? '15m',
  refreshTokenTtl: process.env.REFRESH_TOKEN_TTL ?? '7d',
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  frontendUrl: process.env.FRONTEND_URL ?? 'http://localhost:5173',
  backendPublicUrl: process.env.BACKEND_PUBLIC_URL ?? 'http://localhost:3001',
  uploadDir: resolveUploadDir(),
  apiRoot,
  xenditSecretKey: process.env.XENDIT_SECRET_KEY ?? '',
  xenditWebhookToken: process.env.XENDIT_WEBHOOK_TOKEN ?? '',
  semaphoreApiKey: process.env.SEMAPHORE_API_KEY ?? '',
  semaphoreSenderName: process.env.SEMAPHORE_SENDER_NAME ?? 'AguaDoc',
  geoapifyApiKey: process.env.GEOAPIFY_API_KEY ?? '',
  geminiApiKey: process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY ?? '',
  geminiModel: process.env.GEMINI_MODEL ?? 'gemini-3.8-flash',
  smtpHost: process.env.SMTP_HOST ?? '',
  smtpPort: Number(process.env.SMTP_PORT ?? 587),
  smtpSecure: process.env.SMTP_SECURE === 'true',
  smtpUser: process.env.SMTP_USER ?? '',
  smtpPass: process.env.SMTP_PASS ?? '',
  smtpFrom: process.env.SMTP_FROM ?? '',
  nodeEnv: process.env.NODE_ENV ?? 'development',
};
