/**
 * Authentication middleware: `Authorization: Bearer <session token>`.
 * Routes that need a signed-in user call `requireAuth(req)`.
 */
import type { FastifyRequest } from 'fastify';
import type { AppContext } from '../context.ts';
import { authenticate, type AuthInfo } from '../services/users.ts';
import { err } from './errors.ts';

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthInfo | null;
  }
}

export function bearer(req: FastifyRequest): string | null {
  const h = req.headers.authorization;
  if (!h || !h.startsWith('Bearer ')) return null;
  return h.slice(7).trim() || null;
}

export function makeAuthHook(ctx: AppContext) {
  return async (req: FastifyRequest) => {
    req.auth = null;
    const token = bearer(req);
    if (token) req.auth = await authenticate(ctx, token);
  };
}

export function requireAuth(req: FastifyRequest): AuthInfo {
  if (!req.auth) throw err.unauthorized();
  return req.auth;
}
