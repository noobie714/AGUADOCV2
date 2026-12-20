import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'apps/web/dist');
const apiPublic = path.join(root, 'apps/api/public');
const rootDist = path.join(root, 'dist');

if (!fs.existsSync(path.join(src, 'index.html'))) {
  console.error('[copy-web] Missing apps/web/dist/index.html — build the web app first.');
  process.exit(1);
}

function mirrorDir(from, to) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(to, { recursive: true });
  fs.cpSync(from, to, { recursive: true });
  console.log(`[copy-web] Copied ${from} → ${to}`);
}

mirrorDir(src, apiPublic);
mirrorDir(src, rootDist);

// Hostinger static/public_html: serve SPA from site root (fixes bare "/" 403).
// Never overwrite deploy entrypoints / lockfiles with Vite public assets.
const preserveAtRoot = new Set([
  '.htaccess',
  'server.js',
  'server.cjs',
  'app.js',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  '.npmrc',
  '.gitignore',
]);
const rootFiles = fs.readdirSync(src);
for (const name of rootFiles) {
  if (preserveAtRoot.has(name)) {
    console.log(`[copy-web] Skipping overwrite of protected root file: ${name}`);
    continue;
  }
  const from = path.join(src, name);
  const to = path.join(root, name);
  if (name === 'assets' || fs.statSync(from).isDirectory()) {
    fs.rmSync(to, { recursive: true, force: true });
    fs.cpSync(from, to, { recursive: true });
  } else {
    fs.copyFileSync(from, to);
  }
}
console.log(`[copy-web] Mirrored SPA files to repo root for Hostinger public_html`);
