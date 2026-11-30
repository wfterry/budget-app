import { db } from '../../db/client.js';
import { importProfile } from '../../db/schema.js';
import { listProfileKeys } from './index.js';

/**
 * Makes sure every built-in profile has an import_profile row, so accounts can
 * reference it. Idempotent: safe to run on every start.
 */
export async function seedImportProfiles(): Promise<void> {
  const rows = listProfileKeys().map((key) => ({ key, description: key }));
  await db.insert(importProfile).values(rows).onConflictDoNothing({ target: importProfile.key });
}
