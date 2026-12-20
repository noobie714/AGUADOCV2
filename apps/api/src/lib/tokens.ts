import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { AuthRole } from '@aguadoc/shared';
import { env } from '../config.js';

export interface AccessPayload {
  sub: string;
  role: AuthRole;
  username: string;
}

export function signAccessToken(payload: AccessPayload): string {
  return jwt.sign(payload, env.jwtAccessSecret, { expiresIn: env.accessTokenTtl } as jwt.SignOptions);
}

export function verifyAccessToken(token: string): AccessPayload {
  return jwt.verify(token, env.jwtAccessSecret) as AccessPayload;
}

export function createRefreshTokenRaw(): string {
  return crypto.randomBytes(48).toString('base64url');
}

export function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function refreshExpiryDate(): Date {
  const match = /^(\d+)([dhms])$/.exec(env.refreshTokenTtl);
  const now = Date.now();
  if (!match) return new Date(now + 7 * 24 * 60 * 60 * 1000);
  const n = Number(match[1]);
  const unit = match[2];
  const ms =
    unit === 'd'
      ? n * 86400000
      : unit === 'h'
        ? n * 3600000
        : unit === 'm'
          ? n * 60000
          : n * 1000;
  return new Date(now + ms);
}
