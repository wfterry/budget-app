import { defineConfig } from 'vitest/config';

// Test files share one database (DATABASE_URL_TEST) and truncate tables,
// so run them one at a time. The "development" condition makes
// @budget/shared resolve to its TypeScript source instead of dist.
export default defineConfig({
  resolve: { conditions: ['development'] },
  ssr: { resolve: { conditions: ['development'] } },
  test: { fileParallelism: false },
});
