import { createHash, randomBytes } from 'node:crypto';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import cookie, { type CookieSerializeOptions } from '@fastify/cookie';
import { and, eq, gt, lte } from 'drizzle-orm';
import { db } from '../db/client.js';
import { appUser, session } from '../db/schema.js';
import { verifyAgainstDummy, verifyPassword } from './password.js';

export const SESSION_COOKIE = 'sid';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface AuthUser {
  id: string;
  householdId: string;
  role: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null;
  }
}

/**
 * Secure unless COOKIE_SECURE is exactly "false" (case-insensitive, trimmed).
 * Read per request so set and clear always agree. Only for LAN-only plain HTTP.
 */
function cookieOptions(): CookieSerializeOptions {
  const secure = (process.env.COOKIE_SECURE ?? '').trim().toLowerCase() !== 'false';
  return { httpOnly: true, secure, sameSite: 'lax', path: '/' };
}

/** The DB stores only the SHA-256 of the cookie token, never the token itself. */
function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function newToken(): string {
  return randomBytes(32).toString('base64url');
}

const unauthorized = { error: 'unauthorized' };
const invalidCredentials = { error: 'invalid credentials' };

export async function authRequired(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const token = req.cookies[SESSION_COOKIE];
  if (!token) {
    return reply.code(401).send(unauthorized);
  }
  const [row] = await db
    .select({ id: appUser.id, householdId: appUser.householdId, role: appUser.role })
    .from(session)
    .innerJoin(appUser, eq(appUser.id, session.userId))
    .where(and(eq(session.id, hashToken(token)), gt(session.expiresAt, new Date())))
    .limit(1);
  if (!row) {
    return reply.code(401).send(unauthorized);
  }
  req.user = row;
}

interface LoginBody {
  email: string;
  password: string;
}

const loginSchema = {
  body: {
    type: 'object',
    required: ['email', 'password'],
    additionalProperties: false,
    properties: {
      email: { type: 'string', minLength: 1, maxLength: 320 },
      password: { type: 'string', minLength: 1, maxLength: 1024 },
    },
  },
} as const;

const plugin: FastifyPluginAsync = async (app) => {
  await app.register(cookie);
  app.decorateRequest('user', null);

  app.post<{ Body: LoginBody }>(
    '/api/session',
    {
      schema: loginSchema,
      // Needs @fastify/rate-limit registered on the app; ignored otherwise.
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
    const email = req.body.email.trim().toLowerCase();
    const [user] = await db
      .select({ id: appUser.id, passwordHash: appUser.passwordHash })
      .from(appUser)
      .where(eq(appUser.email, email))
      .limit(1);

    const ok = user
      ? await verifyPassword(user.passwordHash, req.body.password)
      : await verifyAgainstDummy(req.body.password);
    if (!user || !ok) {
      return reply.code(401).send(invalidCredentials);
    }

    // Drop any session this client already holds, plus this user's expired ones.
    const previous = req.cookies[SESSION_COOKIE];
    if (previous) {
      await db.delete(session).where(eq(session.id, hashToken(previous)));
    }
    await db
      .delete(session)
      .where(and(eq(session.userId, user.id), lte(session.expiresAt, new Date())));

    const token = newToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    await db.insert(session).values({ id: hashToken(token), userId: user.id, expiresAt });

    reply.setCookie(SESSION_COOKIE, token, { ...cookieOptions(), expires: expiresAt });
    return { ok: true };
    },
  );

  // Public: reports who the cookie belongs to (401 when nobody), so the SPA can
  // decide whether to show the login page. Reads the cookie like authRequired.
  app.get('/api/session', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (!token) return reply.code(401).send(unauthorized);
    const [row] = await db
      .select({ email: appUser.email, householdId: appUser.householdId, role: appUser.role })
      .from(session)
      .innerJoin(appUser, eq(appUser.id, session.userId))
      .where(and(eq(session.id, hashToken(token)), gt(session.expiresAt, new Date())))
      .limit(1);
    if (!row) return reply.code(401).send(unauthorized);
    return row;
  });

  app.delete('/api/session', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) {
      await db.delete(session).where(eq(session.id, hashToken(token)));
    }
    reply.clearCookie(SESSION_COOKIE, cookieOptions());
    return reply.code(204).send();
  });
};

/**
 * Registers cookie parsing, the `req.user` decoration and the session routes.
 * Wrapped with fastify-plugin so `authRequired` works on routes registered
 * anywhere on the parent instance.
 */
export const authPlugin = fp(plugin, { name: 'auth' });
