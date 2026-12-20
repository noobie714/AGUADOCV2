/**
 * If Hostinger auto-set Root directory to apps/web, this file exists so
 * "Entry file not found" does not happen — but the real app needs repo root.
 * We re-export the monorepo boot when the parent tree is present.
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';

const webDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(webDir, '../..');
const port = Number(process.env.PORT || 3001);

const rootServer = path.join(root, 'server.js');
if (fs.existsSync(path.join(root, 'pnpm-workspace.yaml')) && fs.existsSync(rootServer)) {
  process.chdir(root);
  await import(pathToFileURL(rootServer).href);
} else {
  http
    .createServer((_req, res) => {
      res.writeHead(503, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><body style="font-family:system-ui;padding:2rem">
        <h1>Wrong Hostinger Root directory</h1>
        <p>This site was deployed with Root directory <code>apps/web</code>, but AguaDoc needs the <b>repository root</b>.</p>
        <ol>
          <li>In hPanel → Deployments / Build settings</li>
          <li>Set <b>Root directory</b> to empty (<code>/</code>)</li>
          <li>Application type: <b>other</b></li>
          <li>Build script: <b>build</b></li>
          <li>Entry file: <b>server.js</b></li>
          <li>Redeploy + Restart</li>
        </ol>
      </body></html>`);
    })
    .listen(port, '0.0.0.0');
}
