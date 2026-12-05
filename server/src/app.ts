/**
 * Builds the Fastify application. Kept separate from main.ts so tests can
 * create an app with an in-memory database and a test SMTP server.
 */
import Fastify, { type FastifyInstance } from 'fastify';
import type { ServerOptions as HttpsOptions } from 'node:https';
import helmet from '@fastify/helmet';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import type { AppContext } from './context.ts';
import { installErrorHandler } from './http/errors.ts';
import { makeAuthHook } from './http/auth.ts';
import { registerAuthRoutes } from './routes/auth.ts';
import { registerMeRoutes } from './routes/me.ts';
import { registerHomeRoutes } from './routes/homes.ts';
import { registerSyncRoutes } from './routes/sync.ts';
import { registerMiscRoutes } from './routes/misc.ts';
import { registerPageRoutes } from './routes/pages.ts';

/** Origins the Capacitor WebView uses on Android and iOS. */
const CAPACITOR_ORIGINS = ['capacitor://localhost', 'https://localhost', 'http://localhost', 'ionic://localhost'];

export async function buildApp(ctx: AppContext, opts: { https?: HttpsOptions } = {}): Promise<FastifyInstance> {
  const app = Fastify({
    ...(opts.https ? { https: opts.https } : {}),
    trustProxy: ctx.config.TRUST_PROXY,
    bodyLimit: 1024 * 1024,
    logger:
      ctx.config.LOG_LEVEL === 'silent'
        ? false
        : {
            level: ctx.config.LOG_LEVEL,
            // Never log credentials, tokens or personal data.
            redact: {
              paths: [
                'req.headers.authorization',
                'req.headers.cookie',
                'req.body',
                'res.headers["set-cookie"]',
                '*.password',
                '*.token',
                '*.email',
                '*.phone',
              ],
              censor: '[redacted]',
            },
            serializers: {
              req: (r: { method: string; url: string; ip?: string }) => ({ method: r.method, url: r.url.split('?')[0], ip: r.ip }),
            },
          },
  });
  app.decorateRequest('auth', null);

  await app.register(helmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    hsts: { maxAge: 31_536_000, includeSubDomains: true },
    crossOriginResourcePolicy: { policy: 'same-site' },
  });
  const allowed = new Set([...CAPACITOR_ORIGINS, ...ctx.config.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean)]);
  await app.register(cors, {
    origin: (origin, cb) => cb(null, !origin || allowed.has(origin) || (ctx.config.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['content-type', 'authorization', 'if-none-match'],
    exposedHeaders: ['etag'],
    maxAge: 600,
  });
  // Global limit per IP plus stricter per-route limits (auth, OTP, invites).
  // RATE_LIMIT_ENABLED=false exists only for the automated test suite.
  if (ctx.config.RATE_LIMIT_ENABLED) {
    await app.register(rateLimit, { global: true, max: 300, timeWindow: '1 minute', enableDraftSpec: true });
  }

  installErrorHandler(app);
  app.addHook('onRequest', makeAuthHook(ctx));

  app.get('/health', async () => {
    await ctx.db.query('SELECT 1');
    return { status: 'ok', time: ctx.now().toISOString() };
  });

  registerAuthRoutes(app, ctx);
  registerMeRoutes(app, ctx);
  registerHomeRoutes(app, ctx);
  registerSyncRoutes(app, ctx);
  registerMiscRoutes(app, ctx);
  registerPageRoutes(app, ctx);
  return app;
}
