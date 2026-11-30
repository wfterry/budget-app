import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance, type FastifyPluginAsync } from 'fastify';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { authPlugin, authRequired } from './auth/routes.js';
import { healthRoutes } from './health.js';
import { accountRoutes } from './accounts/routes.js';
import { categoryRoutes } from './categories/routes.js';
import { importRoutes } from './import/routes.js';
import { transactionRoutes } from './transactions/routes.js';
import { ruleRoutes } from './rules/routes.js';
import { transferRoutes } from './transfers/routes.js';
import { reportRoutes } from './reports/routes.js';
import { budgetRoutes } from './budgets/routes.js';

/**
 * Builds the app. `apiRoutes` are plugins registered inside the guarded scope:
 * every route they add requires a valid session. Public routes (health, login,
 * logout) are registered outside it.
 */
export interface ServerOptions {
  /** Built web app to serve. Defaults to apps/web/dist; skipped if it is missing. */
  webDir?: string;
}

// dist/server.js and src/server.ts both sit two levels below apps/.
const DEFAULT_WEB_DIR = fileURLToPath(new URL('../../web/dist', import.meta.url));

export function buildServer(
  apiRoutes: FastifyPluginAsync[] = [],
  options: ServerOptions = {},
): FastifyInstance {
  // Only trust X-Forwarded-For when a reverse proxy we control sits in front.
  const trustProxy = ['true', '1'].includes((process.env.TRUST_PROXY ?? '').trim().toLowerCase());
  const app = Fastify({ logger: process.env.NODE_ENV !== 'test', trustProxy });

  // global:false -> only routes with config.rateLimit are limited (login).
  app.register(rateLimit, { global: false });
  app.register(authPlugin);
  app.register(healthRoutes);

  app.register(async (guarded) => {
    guarded.addHook('onRequest', authRequired);
    await guarded.register(accountRoutes, { prefix: '/api' });
    await guarded.register(categoryRoutes, { prefix: '/api' });
    await guarded.register(importRoutes, { prefix: '/api' });
    await guarded.register(transactionRoutes, { prefix: '/api' });
    await guarded.register(ruleRoutes, { prefix: '/api' });
    await guarded.register(transferRoutes, { prefix: '/api' });
    await guarded.register(reportRoutes, { prefix: '/api' });
    await guarded.register(budgetRoutes, { prefix: '/api' });
    for (const routes of apiRoutes) {
      await guarded.register(routes, { prefix: '/api' });
    }
  });

  const webDir = options.webDir ?? DEFAULT_WEB_DIR;
  if (existsSync(webDir)) {
    // extensions: a Next static export writes /accounts as accounts.html, so clean URLs and reloads resolve.
    app.register(fastifyStatic, { root: webDir, extensions: ['html'] });
    // SPA fallback: unknown non-API GETs get the shell; everything else stays a JSON 404.
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/') && req.url !== '/api') {
        return reply.sendFile('index.html');
      }
      return reply
        .code(404)
        .send({ message: `Route ${req.method}:${req.url} not found`, error: 'Not Found', statusCode: 404 });
    });
  }

  return app;
}
