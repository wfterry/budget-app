import type { FastifyPluginAsync } from 'fastify';
import { confirmSuggestion, getSuggestions, rejectSuggestion, type DecideResult } from './service.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Must be registered inside the guarded scope: relies on req.user. */
export const transferRoutes: FastifyPluginAsync = async (app) => {
  app.get('/transfers/suggestions', async (req) => getSuggestions(req.user!.householdId));

  const decide = (fn: (hh: string, id: string) => Promise<DecideResult>) =>
    async (req: { params: unknown; user?: { householdId: string } | null }, reply: import('fastify').FastifyReply) => {
      const { id } = req.params as { id: string };
      if (!UUID_RE.test(id)) return reply.code(404).send({ error: 'not found' });
      const result = await fn(req.user!.householdId, id);
      if (result === 'not_found') return reply.code(404).send({ error: 'not found' });
      if (result === 'already_decided') return reply.code(409).send({ error: 'already decided' });
      if (result === 'already_paired') return reply.code(409).send({ error: 'already paired' });
      return { ok: true };
    };

  app.post('/transfers/:id/confirm', decide(confirmSuggestion));
  app.post('/transfers/:id/reject', decide(rejectSuggestion));
};
