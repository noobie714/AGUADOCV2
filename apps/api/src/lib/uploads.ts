import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { env } from '../config.js';

/** Public URL path for POD / media files (routed via Node `/api/*` on Hostinger). */
export const UPLOADS_PUBLIC_PREFIX = '/api/uploads';

export function publicUploadUrl(filename: string): string {
  return `${UPLOADS_PUBLIC_PREFIX}/${path.basename(filename)}`;
}

/** Normalize legacy `/uploads/...` paths stored before Hostinger fix. */
export function normalizeUploadUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith('/uploads/')) {
    return `${UPLOADS_PUBLIC_PREFIX}/${path.basename(url)}`;
  }
  if (/^https?:\/\//i.test(url)) {
    try {
      const parsed = new URL(url);
      if (parsed.pathname.startsWith('/uploads/')) {
        return `${UPLOADS_PUBLIC_PREFIX}/${path.basename(parsed.pathname)}`;
      }
    } catch {
      /* keep original */
    }
  }
  return url;
}

function contentTypeFor(filename: string): string {
  switch (path.extname(filename).toLowerCase()) {
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.jpg':
    case '.jpeg':
    default:
      return 'image/jpeg';
  }
}

function findUploadFile(filename: string): string | null {
  const candidates = [
    path.join(env.uploadDir, filename),
    // Legacy Hostinger cwd = monorepo root with UPLOAD_DIR=./uploads
    path.resolve(process.cwd(), 'uploads', filename),
    path.resolve(env.apiRoot, '../../uploads', filename),
  ];
  for (const candidate of candidates) {
    try {
      const resolved = path.resolve(candidate);
      if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
        return resolved;
      }
    } catch {
      /* try next */
    }
  }
  return null;
}

async function sendUploadFile(
  request: FastifyRequest<{ Params: { filename: string } }>,
  reply: FastifyReply,
) {
  const filename = path.basename(request.params.filename || '');
  if (!filename || filename === '.' || filename === '..') {
    return reply.status(404).send({ error: 'Not found' });
  }

  const resolved = findUploadFile(filename);
  if (!resolved) {
    request.log.warn({ filename, uploadDir: env.uploadDir }, 'Upload file missing');
    return reply.status(404).send({ error: 'Not found' });
  }

  const stat = await fs.promises.stat(resolved);
  reply.header('Cache-Control', 'public, max-age=86400, immutable');
  reply.header('Content-Length', String(stat.size));
  return reply.type(contentTypeFor(filename)).send(fs.createReadStream(resolved));
}

/**
 * Serve uploaded POD photos under `/api/uploads` (and legacy `/uploads`).
 * Hostinger/LiteSpeed often does not forward bare `/uploads` to Node — `/api/*` does.
 */
export async function registerUploadRoutes(app: FastifyInstance) {
  fs.mkdirSync(env.uploadDir, { recursive: true });
  app.log.info({ uploadDir: env.uploadDir }, 'Upload directory ready');

  app.get('/api/uploads/:filename', sendUploadFile);
  app.get('/uploads/:filename', sendUploadFile);
}
