import { describe, it, expect } from 'vitest';
import { sql } from 'drizzle-orm';

// Tests only ever touch DATABASE_URL_TEST, never a dev database.
const testUrl = process.env.DATABASE_URL_TEST;
if (!testUrl) throw new Error('DATABASE_URL_TEST is required to run tests');
process.env.DATABASE_URL = testUrl;

describe('runMigrations', () => {
  it('applies migrations so household, app_user and session are queryable', async () => {
    const { db, runMigrations } = await import('./client.js');
    await runMigrations();
    for (const table of ['household', 'app_user', 'session']) {
      const res = await db.execute(sql`select count(*)::int as n from ${sql.identifier(table)}`);
      expect(typeof res.rows[0].n).toBe('number');
    }
  });
});
