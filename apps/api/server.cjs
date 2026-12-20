/**
 * Entry when Hostinger Root directory = apps/api.
 * Prefer repo-root server.js with Root = /.
 * (apps/api has "type":"module", so this must be .cjs)
 */
'use strict';

const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');

const apiRoot = __dirname;
const repoRoot = path.resolve(apiRoot, '../..');
const port = Number(process.env.PORT || 3001);

function listenErrorPage(message) {
  console.error('[aguadoc:api] Boot failure:', message);
  http
    .createServer((_req, res) => {
      res.writeHead(503, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><body style="font-family:system-ui;padding:2rem">
        <h1>AguaDoc API failed to start</h1>
        <pre style="background:#111;color:#eee;padding:16px;overflow:auto">${String(message)
          .replaceAll('&', '&amp;')
          .replaceAll('<', '&lt;')}</pre>
        <p>Prefer Hostinger Root directory = <b>/</b> with entry <b>server.js</b>. Do not use dist/index.js (ESM).</p>
      </body></html>`);
    })
    .listen(port, '0.0.0.0');
}

Promise.resolve()
  .then(async () => {
    const workspace = fs.existsSync(path.join(repoRoot, 'pnpm-workspace.yaml'));
    if (workspace) process.chdir(repoRoot);

    const apiEntry = path.join(apiRoot, 'dist', 'index.js');
    if (!fs.existsSync(apiEntry)) {
      throw new Error('Missing dist/index.js — run build first.');
    }

    if (process.env.DATABASE_URL) {
      const prismaJs = path.join(
        workspace ? repoRoot : apiRoot,
        'node_modules',
        'prisma',
        'build',
        'index.js',
      );
      if (fs.existsSync(prismaJs)) {
        try {
          execFileSync(process.execPath, [prismaJs, 'migrate', 'deploy'], {
            cwd: apiRoot,
            stdio: 'inherit',
            env: process.env,
          });
        } catch (e) {
          console.warn('[aguadoc:api] migrate warning:', e instanceof Error ? e.message : e);
        }
      }
    }

    await import(pathToFileURL(apiEntry).href);
    console.log('[aguadoc:api] API loaded');
  })
  .catch((err) => {
    listenErrorPage(err instanceof Error ? err.stack || err.message : String(err));
  });
