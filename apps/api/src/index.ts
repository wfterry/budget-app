import { runMigrations } from './db/client.js';
import { seedOwner } from './auth/seed.js';
import { seedImportProfiles } from './import/profiles/seed.js';
import { buildServer } from './server.js';

async function main(): Promise<void> {
  await runMigrations();
  await seedImportProfiles();
  await seedOwner();
  const app = buildServer();
  const port = Number(process.env.PORT ?? 3000);
  await app.listen({ port, host: '0.0.0.0' });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
