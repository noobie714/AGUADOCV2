/**
 * Apply pending Prisma migrations (idempotent).
 * Used by Hostinger build + server.js boot.
 */
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const apiDir = path.join(root, 'apps/api');

if (!process.env.DATABASE_URL) {
  console.error('[migrate] DATABASE_URL is not set — skipping migrate deploy');
  process.exit(1);
}

console.log('[migrate] Running prisma migrate deploy…');
execSync('pnpm exec prisma migrate deploy', {
  cwd: apiDir,
  stdio: 'inherit',
  env: process.env,
});
console.log('[migrate] Done');
