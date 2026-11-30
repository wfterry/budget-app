import type { FastifyPluginAsync } from 'fastify';
import multipart from '@fastify/multipart';
import { confirmImport, ImportError, previewImport } from './service.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

/**
 * Must be registered inside the guarded scope: relies on req.user.
 * The household always comes from the session, never from the request body.
 */
export const importRoutes: FastifyPluginAsync = async (app) => {
  // Scoped to this plugin: only the import routes accept multipart bodies.
  await app.register(multipart, {
    limits: { fileSize: MAX_IMPORT_BYTES, files: 1, fields: 5, fieldSize: 1024 },
  });

  app.post('/imports/preview', async (req, reply) => {
    const householdId = req.user!.householdId;
    if (!req.isMultipart()) {
      return reply.code(400).send({ error: 'expected multipart/form-data' });
    }

    let accountId: string | undefined;
    let file: { filename: string; buffer: Buffer } | undefined;
    try {
      for await (const part of req.parts()) {
        if (part.type === 'file') {
          const buffer = await part.toBuffer();
          if (part.fieldname === 'file' && !file) file = { filename: part.filename, buffer };
        } else if (part.fieldname === 'accountId' && typeof part.value === 'string') {
          accountId = part.value.trim();
        }
      }
    } catch (err) {
      if (err instanceof app.multipartErrors.RequestFileTooLargeError) {
        return reply.code(413).send({ error: 'file too large' });
      }
      if (err instanceof Error && 'code' in err && String(err.code).startsWith('FST_')) {
        return reply.code(400).send({ error: 'invalid multipart body' });
      }
      throw err;
    }

    if (!file) return reply.code(400).send({ error: 'file is required' });
    if (!accountId) return reply.code(400).send({ error: 'accountId is required' });
    if (!UUID_RE.test(accountId)) return reply.code(404).send({ error: 'not found' });

    try {
      return await previewImport({ householdId, accountId, filename: file.filename, file: file.buffer });
    } catch (err) {
      if (err instanceof ImportError) return reply.code(err.statusCode).send(err.body);
      throw err;
    }
  });

  app.post<{ Params: { importId: string } }>('/imports/:importId/confirm', async (req, reply) => {
    const householdId = req.user!.householdId;
    const { importId } = req.params;
    if (!UUID_RE.test(importId)) return reply.code(404).send({ error: 'not found' });
    try {
      return await confirmImport(householdId, importId);
    } catch (err) {
      if (err instanceof ImportError) return reply.code(err.statusCode).send(err.body);
      throw err;
    }
  });
};
