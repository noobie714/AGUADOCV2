/**
 * Full monorepo production build.
 * Safe to call from repo root or from apps/web (Hostinger monorepo auto-detect).
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function findRepoRoot(start) {
  let dir = start;
  for (;;) {
    if (fs.existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error('Could not find monorepo root (pnpm-workspace.yaml)');
    dir = parent;
  }
}

const here = path.dirname(fileURLToPath(import.meta.url));
const root = findRepoRoot(here);
process.chdir(root);
console.log(`[full-build] Repo root: ${root}`);

function run(cmd) {
  console.log(`[full-build] $ ${cmd}`);
  execSync(cmd, { stdio: 'inherit', env: process.env, cwd: root });
}

run('pnpm db:generate');

try {
  run('node scripts/migrate-deploy.mjs');
} catch (err) {
  console.warn('[full-build] migrate deploy skipped/failed (will retry on boot):', err instanceof Error ? err.message : err);
}

run('pnpm --filter @aguadoc/shared build');
run('pnpm --filter @aguadoc/web exec vite build');
// API build also builds shared first; skip duplicate filter shared via direct tsc path
run('pnpm --filter @aguadoc/api exec prisma generate');
run('pnpm --filter @aguadoc/api exec tsc -p tsconfig.build.json');
run('node scripts/copy-web.mjs');
console.log('[full-build] Done');