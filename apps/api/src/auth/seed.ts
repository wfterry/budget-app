import { sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { appUser, household } from '../db/schema.js';
import { seedCategories } from '../categories/seed.js';
import { seedInitialRules } from '../rules/seed.js';

const PHC_ARGON2ID =
  /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/;

function isAcceptableArgon2idHash(hash: string): boolean {
  const m = PHC_ARGON2ID.exec(hash);
  return m !== null && Number(m[1]) >= 19456 && Number(m[2]) >= 2;
}

/**
 * Creates the household and owner login on first start. Does nothing once any
 * user exists, so changing the env vars later never overwrites the account.
 */
export async function seedOwner(): Promise<void> {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(appUser);
  if (n > 0) {
    // Existing install (e.g. upgraded before categories existed): seed if the household has none.
    const [h] = await db.select({ id: household.id }).from(household).limit(1);
    if (h) {
      await seedCategories(h.id);
      await seedInitialRules(h.id);
    }
    return;
  }

  const email = process.env.OWNER_EMAIL?.trim().toLowerCase();
  const passwordHash = process.env.OWNER_PASSWORD_HASH?.trim();
  if (!email || !passwordHash) {
    throw new Error(
      'No user exists yet: OWNER_EMAIL and OWNER_PASSWORD_HASH must both be set to create the owner login',
    );
  }
  if (!isAcceptableArgon2idHash(passwordHash)) {
    throw new Error(
      'OWNER_PASSWORD_HASH must be a complete argon2id PHC hash (m >= 19456, t >= 2); never put a plain password here. In .env the hash must be wrapped in single quotes, otherwise Docker Compose treats $ as interpolation and truncates it',
    );
  }

  await db.transaction(async (tx) => {
    const [h] = await tx.insert(household).values({ name: 'Household' }).returning();
    await tx.insert(appUser).values({
      householdId: h.id,
      email,
      passwordHash,
      role: 'owner',
    });
    await seedCategories(h.id, tx);
    await seedInitialRules(h.id, tx);
  });
}
