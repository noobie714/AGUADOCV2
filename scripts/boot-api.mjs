/**
 * Shared boot used by root server.js and apps/web/server.js (Hostinger).
 */
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import { execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

function findRepoRoot(start) {
  let dir = start;
  for (;;) {
    if (fs.existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error('Could not find monorepo root');
    dir = parent;
  }
}

const startDir = path.dirname(fileURLToPath(import.meta.url));
const root = findRepoRoot(startDir);
process.chdir(root);
console.log(`[boot] Repo root: ${root}`);

try {
  console.log('[boot] Applying database migrations…');
  execSync('pnpm exec prisma migrate deploy', {
    cwd: path.join(root, 'apps/api'),
    stdio: 'inherit',
    env: process.env,
  });

  const apiEntry = path.join(root, 'apps/api/dist/index.js');
  if (!fs.existsSync(apiEntry)) {
    throw new Error(`API build missing at ${apiEntry}. Hostinger must run the build script (pnpm build / full-build).`);
  }
  await import(pathToFileURL(apiEntry).href);
} catch (err) {
  const message = err instanceof Error ? err.stack || err.message : String(err);
  console.error('[boot] Failed to start API:', message);

  const port = Number(process.env.PORT || 3001);
  http
    .createServer((_req, res) => {
      res.writeHead(503, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html><head><meta charset="utf-8"><title>AguaDoc boot error</title></head>
<body style="font-family:system-ui;max-width:720px;margin:40px auto;padding:0 16px">
  <h1>AguaDoc failed to start</h1>
  <pre style="background:#111;color:#eee;padding:16px;border-radius:12px;overflow:auto">${message
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')}</pre>
  <p>Set DATABASE_URL, JWT secrets, FRONTEND_URL, BACKEND_PUBLIC_URL, COOKIE_SECURE=true. Ensure build ran.</p>
</body></html>`);
    })
    .listen(port, '0.0.0.0', () => {
      console.error(`[boot] Boot-error server listening on ${port}`);
    });
}
