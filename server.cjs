/**
 * Hostinger / LiteSpeed entry (CommonJS — lsnode uses require()).
 *
 * Do NOT set Entry to dist/index.js (that file is ESM and will crash lsnode).
 *
 * hPanel:
 *   Application type : other
 *   Root directory   : /   (empty)
 *   Entry file       : server.cjs
 *   Build script     : build
 *   Node.js          : 20
 *   Package manager  : pnpm
 */
'use strict';

const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');

const root = __dirname;
process.chdir(root);

const port = Number(process.env.PORT || 3001);

function listenErrorPage(message) {
  console.error('[aguadoc] Boot failure:', message);
  http
    .createServer((_req, res) => {
      res.writeHead(503, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><body style="font-family:system-ui;max-width:740px;margin:40px auto;padding:0 16px">
        <h1>AguaDoc failed to start</h1>
        <pre style="background:#111;color:#eee;padding:16px;border-radius:12px;overflow:auto;white-space:pre-wrap">${String(message)
          .replaceAll('&', '&amp;')
          .replaceAll('<', '&lt;')}</pre>
        <p>Entry = <b>server.cjs</b>, Root = <b>/</b>, Build = <b>build</b>. Do not use dist/index.js as entry.</p>
      </body></html>`);
    })
    .listen(port, '0.0.0.0', () => {
      console.error(`[aguadoc] Error page listening on ${port}`);
    });
}

function runMigrate() {
  if (!process.env.DATABASE_URL) return;
  const prismaJs = path.join(root, 'node_modules', 'prisma', 'build', 'index.js');
  if (!fs.existsSync(prismaJs)) return;
  try {
    console.log('[aguadoc] prisma migrate deploy…');
    execFileSync(process.execPath, [prismaJs, 'migrate', 'deploy'], {
      cwd: path.join(root, 'apps', 'api'),
      stdio: 'inherit',
      env: process.env,
    });
  } catch (e) {
    console.warn('[aguadoc] migrate warning:', e instanceof Error ? e.message : e);
  }
}

// No top-level await — LiteSpeed require() forbids TLA on the entry module.
Promise.resolve()
  .then(async () => {
    if (!fs.existsSync(path.join(root, 'pnpm-workspace.yaml'))) {
      throw new Error(`Not monorepo root (${root}). Set Root directory to / (empty), not apps/web or apps/api.`);
    }
    const apiEntry = path.join(root, 'apps', 'api', 'dist', 'index.js');
    if (!fs.existsSync(apiEntry)) {
      throw new Error('Missing apps/api/dist/index.js — set Build script to "build" and redeploy.');
    }
    runMigrate();
    await import(pathToFileURL(apiEntry).href);
    console.log('[aguadoc] API loaded via server.cjs');
  })
  .catch((err) => {
    listenErrorPage(err instanceof Error ? err.stack || err.message : String(err));
  });
