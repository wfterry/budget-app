import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';

const testUrl = process.env.DATABASE_URL_TEST;
if (!testUrl) throw new Error('DATABASE_URL_TEST is required to run tests');
process.env.DATABASE_URL = testUrl;

let dir: string;
let app: FastifyInstance;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'webdist-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>SHELL</title>');
  writeFileSync(join(dir, 'assets', 'app.js'), 'console.log(1)');
  // Next static export with trailingSlash: each page is <route>/index.html next to its segment data files.
  mkdirSync(join(dir, 'transactions'));
  writeFileSync(join(dir, 'transactions', 'index.html'), '<!doctype html><title>TRANSACTIONS</title>');
  writeFileSync(join(dir, 'transactions', '__next._tree.txt'), 'TREE');
  const { buildServer } = await import('./server.js');
  app = buildServer([], { webDir: dir });
  await app.ready();
});

afterAll(async () => {
  await app?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('static web serving', () => {
  it('serves the shell at /', async () => {
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('SHELL');
  });

  it('serves real files', async () => {
    const res = await app.inject({ method: 'GET', url: '/assets/app.js' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('console.log(1)');
  });

  it('falls back to the shell for client routes', async () => {
    const res = await app.inject({ method: 'GET', url: '/accounts' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('SHELL');
  });

  it('redirects a page URL without its slash, so reloads and deep links reach the right page', async () => {
    const res = await app.inject({ method: 'GET', url: '/transactions' });
    expect(res.statusCode).toBe(301);
    expect(res.headers.location).toBe('/transactions/');
  });

  it('serves the pre-rendered page and its data files', async () => {
    const page = await app.inject({ method: 'GET', url: '/transactions/' });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('TRANSACTIONS');
    const data = await app.inject({ method: 'GET', url: '/transactions/__next._tree.txt' });
    expect(data.statusCode).toBe(200);
    expect(data.body).toBe('TREE');
  });

  it('keeps unknown /api GETs as JSON 404, not the shell', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/unknown' });
    expect(res.statusCode).toBe(404);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.body).not.toContain('SHELL');
  });

  it('does not serve the shell for non-GET unknown routes', async () => {
    const res = await app.inject({ method: 'POST', url: '/nope' });
    expect(res.statusCode).toBe(404);
  });
});

describe('without a web build', () => {
  it('returns JSON 404 for /api/unknown and /', async () => {
    const { buildServer } = await import('./server.js');
    const bare = buildServer([], { webDir: join(dir, 'does-not-exist') });
    await bare.ready();
    try {
      expect((await bare.inject({ method: 'GET', url: '/api/unknown' })).statusCode).toBe(404);
      expect((await bare.inject({ method: 'GET', url: '/' })).statusCode).toBe(404);
    } finally {
      await bare.close();
    }
  });
});
