/**
 * Fallback if Hostinger Root directory is apps/web.
 * Prefer repo-root server.cjs with Root directory = /.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { pathToFileURL } = require('node:url');

const webDir = __dirname;
const root = path.resolve(webDir, '../..');
const port = Number(process.env.PORT || 3001);
const rootEntry = path.join(root, 'server.cjs');

if (fs.existsSync(path.join(root, 'pnpm-workspace.yaml')) && fs.existsSync(rootEntry)) {
  process.chdir(root);
  require(rootEntry);
} else {
  http
    .createServer((_req, res) => {
      res.writeHead(503, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><body style="font-family:system-ui;padding:2rem">
        <h1>Wrong Root directory</h1>
        <p>Set Hostinger <b>Root directory</b> to empty (/), Entry file to <b>server.cjs</b>, Build to <b>build</b>.</p>
      </body></html>`);
    })
    .listen(port, '0.0.0.0');
}
