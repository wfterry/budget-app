import { describe, it, expect, beforeAll } from 'vitest';
import { sql } from 'drizzle-orm';

const testUrl = process.env.DATABASE_URL_TEST;
if (!testUrl) throw new Error('DATABASE_URL_TEST is required to run tests');
process.env.DATABASE_URL = testUrl;

let db: (typeof import('../../db/client.js'))['db'];
let seed: typeof import('./seed.js');
let profiles: typeof import('./index.js');

beforeAll(async () => {
  const client = await import('../../db/client.js');
  await client.runMigrations();
  db = client.db;
  seed = await import('./seed.js');
  profiles = await import('./index.js');
});

describe('seedImportProfiles', () => {
  it('creates a row for every built-in profile and is idempotent', async () => {
    await seed.seedImportProfiles();
    await seed.seedImportProfiles();
    const res = await db.execute(sql`select key from import_profile`);
    const keys = (res.rows as { key: string }[]).map((r) => r.key);
    for (const k of profiles.listProfileKeys()) {
      expect(keys.filter((x) => x === k)).toHaveLength(1);
    }
    expect(profiles.listProfileKeys()).toContain('chase_card');
  });
});
