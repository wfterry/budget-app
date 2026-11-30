import { randomBytes } from 'node:crypto';
import { defineConfig } from '@playwright/test';
import { hashPassword } from '../api/src/auth/password.ts';

// Dedicated database: dropped and recreated on every run, never the live DB.
const E2E_DB = 'budget_e2e';
const PORT = process.env.E2E_PORT ?? '3101';
const BASE_URL = `http://localhost:${PORT}`;

// Credentials are generated per run and live only in the process environment.
// Setting them on process.env here makes Playwright workers inherit the same values.
process.env.E2E_OWNER_EMAIL ??= 'owner@e2e.test';
process.env.E2E_OWNER_PASSWORD ??= randomBytes(18).toString('base64url');
process.env.E2E_OWNER_PASSWORD_HASH ??= await hashPassword(process.env.E2E_OWNER_PASSWORD);

const pgBase = process.env.E2E_PG_URL ?? `postgres://${process.env.USER ?? 'postgres'}@localhost:5432`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  outputDir: './test-results',
  use: { baseURL: BASE_URL, trace: 'off' },
  webServer: {
    // Fresh DB, fresh web build, fresh API build, then serve both from the API process.
    command: [
      `psql "${pgBase}/postgres" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS ${E2E_DB}" -c "CREATE DATABASE ${E2E_DB}"`,
      'pnpm --filter @budget/web build',
      'pnpm --filter @budget/api build',
      'node ../api/dist/index.js',
    ].join(' && '),
    url: `${BASE_URL}/api/health`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '',
      NODE_ENV: 'production',
      PORT,
      DATABASE_URL: `${pgBase}/${E2E_DB}`,
      OWNER_EMAIL: process.env.E2E_OWNER_EMAIL,
      OWNER_PASSWORD_HASH: process.env.E2E_OWNER_PASSWORD_HASH,
      SESSION_SECRET: randomBytes(32).toString('hex'),
    },
  },
});
