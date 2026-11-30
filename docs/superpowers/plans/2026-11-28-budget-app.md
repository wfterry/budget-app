# Budget App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a self-hosted budgeting app that imports bank CSV downloads, categorizes them through a rules system, links card payments, reports monthly and yearly summaries, and tracks budgets, packaged as a Docker Compose deployment for a Linux server.

**Architecture:** A TypeScript monorepo. A Fastify API (`apps/api`) owns the database, import pipeline, rules engine, transfer matcher, and reports. A React + Vite SPA (`apps/web`) is built to static files that the API serves. Shared Zod schemas and types live in `packages/shared`. PostgreSQL 16 runs as a second container. Bank parsing is code-defined per institution profile; accounts, categories, and rules are data created in the UI.

**Tech Stack:** Node.js 22 LTS, TypeScript, pnpm workspaces, Fastify, Zod, Drizzle ORM, PostgreSQL 16, React, Vite, Recharts, csv-parse, argon2, Vitest, Playwright, Docker Compose.

**Spec:** `docs/superpowers/specs/2026-11-28-budget-app-design.md` (v4, approved). Section references below (§) point to it.

## Global Constraints

- Node.js 22 LTS; TypeScript in all packages (`strict: true`).
- PostgreSQL 16; schema and migrations via Drizzle, migration files committed in `apps/api/drizzle/`.
- Money is stored as `bigint` cents. Negative = outflow or charge; positive = inflow or payment. Never floats.
- Transaction dates are `date`. Chase rows keep both `transaction_date` and `posted_on`.
- Every core table has `household_id`. v1 has one household row.
- One login in v1. Password hashed with argon2. Session cookie `HttpOnly`, `Secure`, `SameSite=Lax`.
- CSV is the only import format in v1. Profiles: `capital_one_checking`, `boa_card`, `chase_card`, `generic_csv`.
- Bank payee text is HTML-unescaped on import. `payee_raw` is never edited by rules or the owner.
- Dedupe key = account + posted date + amount + normalized payee + bank reference (when present) + occurrence index.
- A transaction flagged `is_transfer` is excluded from income and spending, paired or not.
- Money assigned to an expense subcategory nets against that subcategory's spending; it is not income.
- No real financial data in the repository. Test fixtures are anonymized copies.
- Commit after each task with a conventional message (`feat:`, `test:`, `chore:`).

## Review Focus

1. Same-day identical charges (two `365 VEND` for $2.90 on 11/25) are stored as two transactions, not collapsed. Owned by Task 11.
2. Re-importing the same file adds zero rows. Owned by Task 12.
3. Overlapping downloads (a 30-day file then a 60-day file) add only the new rows. A partial-day overlap is flagged in the preview, not guessed. Owned by Task 11.
4. A checking payment matches the right Chase card when amounts differ, and matches across a 3-day posting lag. Owned by Task 18.
5. Re-running rules never overwrites a row the owner edited by hand. Owned by Task 14.

---

## Milestone 1: Foundation

### Task 1: Monorepo scaffold

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.gitignore`, `.nvmrc`
- Create: `packages/shared/package.json`, `packages/shared/src/index.ts`, `packages/shared/src/index.test.ts`
- Create: `apps/api/package.json`, `apps/web/package.json`
- Test: `packages/shared/src/index.test.ts`

**Interfaces:**
- Produces: workspace packages `@budget/shared`, `@budget/api`, `@budget/web`. `pnpm -r test` runs Vitest in each.

- [ ] **Step 1: Initialize git and pnpm workspace.** `git init`; root `package.json` with `"private": true`; `.nvmrc` = `22`; `.gitignore` covers `node_modules`, `dist`, `.env`, `backups/`.
- [ ] **Step 2: Write a failing smoke test** in `packages/shared/src/index.test.ts`: `expect(APP_NAME).toBe("budget")` importing from `./index`.
- [ ] **Step 3: Run** `pnpm --filter @budget/shared test`. Expected: FAIL (module missing).
- [ ] **Step 4: Implement** `packages/shared/src/index.ts` exporting `APP_NAME = "budget"`. Add `vitest` to each package.
- [ ] **Step 5: Run** `pnpm -r test`. Expected: PASS in all packages that have tests.
- [ ] **Step 6: Commit** `chore: scaffold pnpm monorepo`.

### Task 2: PostgreSQL, Drizzle, and first migration

**Files:**
- Create: `docker-compose.yml` (service `postgres`, image `postgres:16`, named volume `pgdata`, env from `.env`)
- Create: `apps/api/src/db/client.ts`, `apps/api/src/db/schema.ts`, `apps/api/drizzle.config.ts`
- Create: `apps/api/drizzle/` (generated migration)
- Test: `apps/api/src/db/migrate.test.ts`

**Interfaces:**
- Produces: `db` (Drizzle client) from `client.ts`, built from `DATABASE_URL`. `runMigrations(): Promise<void>` in `client.ts`.
- Schema (§9): `household(id, name)`, `app_user(id, household_id, email unique, password_hash, role, created_at)`, `session(id, user_id, expires_at)`.

- [ ] **Step 1: Write the failing test.** `runMigrations()` against a test DB, then `select count(*) from household` returns a number. Use `DATABASE_URL_TEST`.
- [ ] **Step 2: Run** `pnpm --filter @budget/api vitest run src/db/migrate.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the three tables in `schema.ts`, `client.ts`, and `drizzle.config.ts`. Generate the migration with `drizzle-kit generate`.
- [ ] **Step 4: Start Postgres** with `docker compose up -d postgres`, then re-run the test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): postgres compose service and initial schema`.

### Task 3: Owner login and sessions

**Files:**
- Create: `apps/api/src/auth/password.ts`, `apps/api/src/auth/routes.ts`, `apps/api/src/auth/seed.ts`
- Test: `apps/api/src/auth/routes.test.ts`

**Interfaces:**
- Produces: `hashPassword(plain: string): Promise<string>`, `verifyPassword(hash: string, plain: string): Promise<boolean>` (argon2id). Routes: `POST /api/session` body `{ email, password }` sets cookie `sid`; `DELETE /api/session` clears it.
- Seed: on startup, if no `app_user` exists, create the household and owner from `OWNER_EMAIL` and `OWNER_PASSWORD_HASH` env vars.

- [ ] **Step 1: Write failing tests:** correct password returns 200 and a `Set-Cookie` with `HttpOnly`, `Secure`, `SameSite=Lax`; wrong password returns 401; `DELETE` clears the cookie.
- [ ] **Step 2: Run** the test. Expected: FAIL.
- [ ] **Step 3: Implement** the password helpers, the two routes, and an `authRequired` preHandler that every `/api/*` route except `/api/session` and `/api/health` uses.
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(auth): single owner login with argon2 and session cookie`.

### Task 4: Health check, app server, and container build

**Files:**
- Create: `apps/api/src/server.ts`, `apps/api/src/index.ts`, `apps/api/src/health.ts`
- Create: `Dockerfile` (multi-stage: `build` installs and compiles API and web; `runtime` uses `node:22-slim`, non-root user)
- Modify: `docker-compose.yml` (add `budget-app` service, depends on `postgres`, port `3000`)
- Test: `apps/api/src/health.test.ts`

**Interfaces:**
- Produces: `buildServer(): FastifyInstance`. `GET /api/health` returns `{ status: "ok", db: "ok" }` and returns 503 if the DB query fails.
- Startup order: run migrations, run the owner seed, then listen on `PORT` (default 3000).

- [ ] **Step 1: Write failing test:** `GET /api/health` returns 200 and `{status:"ok"}`.
- [ ] **Step 2: Run** the test. Expected: FAIL.
- [ ] **Step 3: Implement** `buildServer()` and the startup sequence in `index.ts`.
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Verify the image:** `docker compose up --build -d`, then `curl -s localhost:3000/api/health`. Expected: `{"status":"ok","db":"ok"}`.
- [ ] **Step 6: Commit** `feat: health endpoint and docker image`.

---

## Milestone 2: Accounts and categories

### Task 5: Institutions and accounts

**Files:**
- Modify: `apps/api/src/db/schema.ts` (add `institution`, `import_profile`, `account`)
- Create: `apps/api/src/accounts/routes.ts`, `packages/shared/src/accounts.ts` (Zod)
- Test: `apps/api/src/accounts/routes.test.ts`

**Interfaces:**
- `ACCOUNT_TYPES = ["checking","savings","credit_card","investment","loan","cash","other"] as const` in shared.
- `CreateAccountSchema = z.object({ name: z.string().min(1), institutionName: z.string().min(1), type: z.enum(ACCOUNT_TYPES), last4: z.string().regex(/^\d{4}$/).optional(), importProfileKey: z.string(), isBudgetAccount: z.boolean() })`
- Routes: `GET /api/accounts`, `POST /api/accounts`, `PATCH /api/accounts/:id` (name, archived, importProfileKey, isBudgetAccount).
- `institution` rows are created on demand by name (unique per household).

- [ ] **Step 1: Write failing tests:** create a `credit_card` account for "Chase" with `importProfileKey: "chase_card"` returns 201; an unknown `type` returns 400; a second account reusing an institution name reuses the institution row.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** schema additions, Zod schema, and routes.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(accounts): data-driven accounts and institutions`.

### Task 6: Category groups, subcategories, and seeds

**Files:**
- Modify: `apps/api/src/db/schema.ts` (add `category_group`, `category`)
- Create: `apps/api/src/categories/routes.ts`, `apps/api/src/categories/seed.ts`, `packages/shared/src/categories.ts`
- Test: `apps/api/src/categories/routes.test.ts`

**Interfaces:**
- `CATEGORY_KINDS = ["income","expense"] as const`.
- Seed on first run (only when the household has no groups): `Income` (kind per subcategory) with `Paycheck` (income), `Family Income` (income); `Kids` with `Sam's School` (expense); `Fees & Interest` with `Interest & Fees` (expense). The owner can rename, archive, or add to these.
- Routes: `GET /api/categories` (tree), `POST/PATCH /api/categories/groups`, `POST/PATCH/DELETE /api/categories`. Delete of a category that has transactions returns 409; the owner archives instead.

- [ ] **Step 1: Write failing tests:** the seed creates `Sam's School` with `kind: "expense"`; `DELETE` on a used category returns 409; creating a subcategory under a missing group returns 404.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** schema, seed, routes.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(categories): two-level categories with income/expense kind`.

### Task 7: Account and category UI

**Files:**
- Create: `apps/web/src/main.tsx`, `apps/web/src/App.tsx`, `apps/web/src/api/client.ts`, `apps/web/src/pages/Accounts.tsx`, `apps/web/src/pages/Categories.tsx`, `apps/web/src/pages/Login.tsx`
- Test: `apps/web/src/pages/Categories.test.tsx` (Vitest + Testing Library)

**Interfaces:**
- `api.get<T>(path)`, `api.post<T>(path, body)`, `api.patch<T>(path, body)` in `client.ts`, all sending credentials.
- Routes: `/login`, `/accounts`, `/categories`. Unauthenticated users are redirected to `/login`.

- [ ] **Step 1: Write failing component test:** the Categories page renders the seeded `Sam's School` under `Kids`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the pages and client. Keep each page to its list and a create form.
- [ ] **Step 4: Run** Vitest. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): login, accounts, and categories screens`.

---

## Milestone 3: Import and rules

### Task 8: Money, date, and text normalization

**Files:**
- Create: `packages/shared/src/normalize.ts`
- Test: `packages/shared/src/normalize.test.ts`

**Interfaces:**
- `parseAmountToCents(text: string): bigint` — accepts `-2.90`, `4470.9`, `1,500.00`. Rejects empty input.
- `parseDate(text: string, format: "MM/DD/YYYY" | "MM/DD/YY"): string` — ISO `YYYY-MM-DD`. Two-digit years map to 2000–2099.
- `unescapeHtml(text: string): string` — `&amp;` → `&`, trims padding.
- `normalizePayee(text: string): string` — trims, collapses whitespace, uppercases. Used for dedupe only.

- [ ] **Step 1: Write failing tests** with the spec values: `parseAmountToCents("4470.9") === 447090n`; `parseAmountToCents("-2.90") === -290n`; `parseDate("11/28/26","MM/DD/YY") === "2026-11-28"`; `unescapeHtml("BARNES &amp; NOBLE") === "BARNES & NOBLE"`; `parseAmountToCents("")` throws.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the four functions.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(shared): money, date, and payee normalization`.

### Task 9: Import profile contract and Capital One checking profile

**Files:**
- Create: `packages/shared/src/import/types.ts`, `apps/api/src/import/profiles/capital-one-checking.ts`, `apps/api/src/import/profiles/index.ts`
- Create: `tests/fixtures/capital_one_checking.csv` (anonymized: keep row patterns, replace account number)
- Test: `apps/api/src/import/profiles/capital-one-checking.test.ts`

**Interfaces:**
```ts
export interface ParsedRow {
  postedOn: string;            // ISO date
  transactionDate?: string;    // ISO date, when the file has one
  amountCents: bigint;         // signed
  payeeRaw: string;            // unescaped
  memoRaw?: string;
  bankReference?: string;
  balanceAfterCents?: bigint;
  suggestedCategory?: string;  // bank's own category, suggestion only
}
export interface ImportProfile {
  key: string;
  parse(csvText: string): { rows: ParsedRow[]; errors: { line: number; message: string }[] };
}
```
- Capital One: amount is unsigned; `Transaction Type` `Debit` → negative, `Credit` → positive. Dates `MM/DD/YY`. File is newest-first; output preserves file order. `balanceAfterCents` from `Balance`.

- [ ] **Step 1: Write failing tests:** a `Debit` of `9.00` → `-900n`; a `Credit` of `450.00` → `45000n`; the `Changed Changed` payee comes through unchanged in `payeeRaw` (renaming is the rules engine's job); a malformed row produces an `errors` entry and does not throw.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the profile and register it in `profiles/index.ts` under `capital_one_checking`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): profile contract and capital one checking parser`.

### Task 10: BoA card and Chase card profiles, generic mapper

**Files:**
- Create: `apps/api/src/import/profiles/boa-card.ts`, `apps/api/src/import/profiles/chase-card.ts`, `apps/api/src/import/profiles/generic-csv.ts`
- Create: `tests/fixtures/boa_card.csv`, `tests/fixtures/chase_disney_card.csv`
- Test: `apps/api/src/import/profiles/card-profiles.test.ts`

**Interfaces:**
- `boa_card`: columns `Posted Date, Reference Number, Payee, Address, Amount`; `MM/DD/YYYY`; amount already signed; `bankReference` = Reference Number when non-blank; `payeeRaw` unescaped.
- `chase_card`: columns `Transaction Date, Post Date, Description, Category, Type, Amount, Memo`; `postedOn` = Post Date; `transactionDate` = Transaction Date; `suggestedCategory` = Category when non-blank.
- `generic_csv`: `ImportProfile` whose `parse` uses a `columnMapping` (`{ postedOn, amount, payee, date_format, sign: "signed" | "debit_credit" }`) passed in at construction: `genericCsvProfile(mapping): ImportProfile`.

- [ ] **Step 1: Write failing tests:** BoA `Reference Number` blank → `bankReference` undefined; Chase row's `postedOn` is Post Date, not Transaction Date; Chase `Type: Payment` row keeps a positive amount; the generic mapper parses a debit/credit file when given a mapping.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the three profiles, register them, and add fixtures.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): boa, chase, and generic csv profiles`.

### Task 11: Dedupe keys and occurrence index

**Files:**
- Create: `apps/api/src/import/dedupe.ts`
- Test: `apps/api/src/import/dedupe.test.ts`

**Interfaces:**
- `assignDedupeKeys(accountId: string, rows: ParsedRow[]): { row: ParsedRow; dedupeKey: string; occurrence: number }[]`
- Key = `sha256` of `accountId|postedOn|amountCents|normalizePayee(payeeRaw)|bankReference ?? ""|occurrence`. `occurrence` is the 1-based index of this row among identical rows (same date, amount, normalized payee, and reference) in the same file, in file order.
- `classifyAgainstHistory(keys, existingKeys): Map<key, "new" | "duplicate">` plus a `flagged` list for a file that starts or ends mid-day relative to existing history (same account, same date has keys in both sets but counts differ).

- [ ] **Step 1: Write failing tests:**
  - Two `365 VEND` rows, `-290n`, same date → occurrences 1 and 2, keys differ, both `new`.
  - Re-importing the same rows against their own keys → both `duplicate`.
  - A 60-day file whose first 30 days match an earlier 30-day file → the overlap is `duplicate`, the rest `new`.
  - A file whose day has one `365 VEND` when history has two → the day is `flagged`, not silently merged.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the key function and classifier.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): dedupe keys with occurrence index`.

### Task 12: Import preview and confirm

**Files:**
- Modify: `apps/api/src/db/schema.ts` (add `bank_import` with `status: "preview"|"confirmed"`, `import_row` staging table)
- Create: `apps/api/src/import/routes.ts`, `apps/api/src/import/service.ts`
- Test: `apps/api/src/import/service.test.ts`

**Interfaces:**
- `POST /api/imports/preview` multipart: `accountId`, `file`. Stores the file hash, parses with the account's profile, stages rows, and returns `{ importId, counts: { new, duplicate, flagged, errors }, flaggedRows, errorRows }`. Rejects a file whose SHA-256 is already `confirmed` for this account with 409.
- `POST /api/imports/:importId/confirm` writes staged `new` rows into `transaction` in one DB transaction, then sets `status = confirmed`. Returns counts.
- Staged rows get the rules engine run on them in Task 14's hook (`applyRulesToRows`) if present; this task leaves that hook as a no-op.

- [ ] **Step 1: Write failing tests:**
  - Preview then confirm the Chase Disney fixture → transaction count equals the `new` count.
  - Confirming the same file again is rejected with 409 (Review Focus 2).
  - Uploading the 30-day file, then the 60-day file → only the non-overlapping rows are added.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the service and routes.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): preview and confirm with file hash guard`.

### Task 13: Transaction list

**Files:**
- Modify: `apps/api/src/db/schema.ts` (add `transaction`)
- Create: `apps/api/src/transactions/routes.ts`, `packages/shared/src/transactions.ts`
- Test: `apps/api/src/transactions/routes.test.ts`

**Interfaces:**
- `transaction(id, household_id, account_id, import_id, transaction_date, posted_on, amount_cents bigint, payee_raw, payee_display, memo_raw, bank_reference, balance_after_cents, suggested_category, category_id, is_transfer bool default false, transfer_pair_id, applied_rule_id, manually_edited bool default false, cleared bool default false, notes, dedupe_key unique per account, created_at)`
- `GET /api/transactions?accountId&month=YYYY-MM&categoryId&q` returns rows with `payee = payee_display ?? payee_raw`, sorted by `posted_on` desc.
- `PATCH /api/transactions/:id` accepts `categoryId`, `payeeDisplay`, `notes`, `cleared`, `isTransfer`. Any PATCH sets `manually_edited = true`.

- [ ] **Step 1: Write failing tests:** a filtered list returns only the requested month; a PATCH sets `manually_edited`; `payee` falls back to `payee_raw` when `payee_display` is null.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** schema, routes, and the Zod schemas.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(transactions): list, filter, and edit`.

### Task 14: Rules engine

**Files:**
- Modify: `apps/api/src/db/schema.ts` (add `payee_rule`, add `applied_rule_id` if missing)
- Create: `apps/api/src/rules/engine.ts`, `apps/api/src/rules/routes.ts`, `packages/shared/src/rules.ts`
- Test: `apps/api/src/rules/engine.test.ts`

**Interfaces:**
- `payee_rule(id, household_id, account_id nullable, match_text, match_type: "contains"|"starts"|"equals"|"regex", amount_min_cents nullable, amount_max_cents nullable, rename_to nullable, sets_category_id nullable, sets_transfer nullable bool, priority int, enabled bool)`
- `ruleMatches(rule: PayeeRule, tx: { accountId: string; payeeRaw: string; amountCents: bigint }): boolean` — case-insensitive text match; regex compiled once.
- `applyRules(tx: TxInput, rules: PayeeRule[]): TxPatch` — rules sorted by `priority` ascending; first rule to set each field wins; returns `{ payeeDisplay?, categoryId?, isTransfer?, appliedRuleId? }`.
- `rerunRules(householdId: string, opts: { dryRun: boolean; includeManual: boolean }): { changed: number; skippedManual: number }`. Rows with `manually_edited = true` are skipped unless `includeManual` is true.
- Routes: `GET/POST/PATCH/DELETE /api/rules`, `POST /api/rules/preview` (returns `changed` count for a draft rule), `POST /api/rules/apply` (calls `rerunRules`).

- [ ] **Step 1: Write failing tests:**
  - A rule `contains "Changed Changed"` with `rename_to "Changed"`, `sets_transfer true` returns that patch for a matching row.
  - Two rules setting `sets_category_id`: the lower priority number wins.
  - Review Focus 5: a row with `manually_edited = true` is not changed by `rerunRules({dryRun:false, includeManual:false})`, and `skippedManual` counts it.
  - A `regex` rule with an invalid pattern is rejected with 400 at save time.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the engine, routes, and schema.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(rules): payee rename, category, and transfer rules`.

### Task 15: Rules hook into import and seed rules from the design

**Files:**
- Modify: `apps/api/src/import/service.ts` (replace the no-op hook from Task 12 with `applyRules` on staged rows)
- Create: `apps/api/src/rules/seed.ts`
- Test: `apps/api/src/rules/seed.test.ts`

**Interfaces:**
- `seedInitialRules(householdId: string): Promise<void>` — runs once when the household has no rules. Creates the rules in §10.5 table: `Changed Changed` (rename `Changed`, transfer), `CHASE CREDIT CRD EPAY` (transfer), `BANK OF AMERICA PAYMENT` (transfer), `Acorns` (transfer), `Paycheck Percentage Transfer` (transfer), `ACME CORP PAYROLL` (Income → Paycheck), `PAT JONES` (Kids → Sam's School), `John Sample` (Income → Family Income), `Deposit from Household` (transfer), `Deposit from Vacation` (transfer), `Withdrawal to Jordan Checking` (transfer), `INTEREST CHARGE` (Fees & Interest → Interest & Fees).

- [ ] **Step 1: Write failing tests:** importing the Capital One fixture after seeding gives the `Changed Changed` rows `payee_display = "Changed"` and `is_transfer = true`; a `PAT JONES` row gets the `Sam's School` category and stays `is_transfer = false`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the seed and the import hook.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(rules): seed rules from design and apply on import`.

### Task 16: Import and rules screens

**Files:**
- Create: `apps/web/src/pages/Import.tsx`, `apps/web/src/pages/Rules.tsx`, `apps/web/src/pages/Transactions.tsx`
- Test: `apps/web/src/pages/Import.test.tsx`

**Interfaces:**
- Import page: account select, file input, preview table with counts, flagged rows highlighted, Confirm button.
- Rules page: list, create/edit form (match text, match type, optional amount range, rename, category, transfer), and a "Preview changes" button calling `POST /api/rules/preview`.
- Transactions page: month and account filter, category dropdown per row calling `PATCH`.

- [ ] **Step 1: Write failing component test:** the Import page shows `new`/`duplicate` counts from a mocked preview response.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the three pages.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): import, rules, and transactions screens`.

---

## Milestone 4: Categorization at scale

### Task 17: Bulk categorize

**Files:**
- Create: `apps/api/src/transactions/bulk.ts`
- Modify: `apps/api/src/transactions/routes.ts`
- Test: `apps/api/src/transactions/bulk.test.ts`

**Interfaces:**
- `POST /api/transactions/bulk-categorize` body `{ transactionIds: string[], categoryId: string }`. Sets `category_id` and `manually_edited = true` on each row in one DB transaction. Returns `{ updated: number }`.

- [ ] **Step 1: Write failing test:** three selected rows are updated, one unselected row is unchanged, and all three have `manually_edited = true`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(transactions): bulk categorize`.

---

## Milestone 5: Card payment linking

### Task 18: Transfer matcher

**Files:**
- Create: `apps/api/src/transfers/matcher.ts`
- Test: `apps/api/src/transfers/matcher.test.ts`

**Interfaces:**
- `suggestPairs(outflows: TxRef[], inflows: TxRef[], windowDays = 7): PairSuggestion[]` where `TxRef = { id: string; accountId: string; postedOn: string; amountCents: bigint }` and `PairSuggestion = { outId: string; inId: string; daysApart: number; score: number }`.
- A pair is a candidate when `outflow.amountCents === -inflow.amountCents`, the accounts differ, and `|daysApart| <= windowDays`. Score is higher for smaller `daysApart`. Each transaction appears in at most one suggestion; ties go to the closest date.

- [ ] **Step 1: Write failing tests** using the spec's real examples:
  - Checking `-600.00` on 11/16 and Southwest `+600.00` on 11/13 → one suggestion, `daysApart = 3`.
  - Checking `-500.00` on 11/18 and Disney `+500.00` on 11/17 → one suggestion.
  - Checking `-450.00` on 11/12 and BoA `+450.00` on 11/12 → one suggestion, `daysApart = 0`.
  - Review Focus 4: checking `-1000.00` on 11/16 with both Chase cards available and only Disney having `+1000.00` within the window → the suggestion points to Disney, not Southwest.
  - A `+600.00` Southwest payment and `-600.00` checking on 11/30 (17 days apart) → no suggestion.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** `suggestPairs`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(transfers): pair matcher with posting-lag window`.

### Task 19: Transfer suggestions API and screen

**Files:**
- Create: `apps/api/src/transfers/routes.ts`, `apps/api/src/transfers/service.ts`
- Modify: `apps/api/src/db/schema.ts` (add `transfer_suggestion(id, out_txn_id, in_txn_id, status: suggested|confirmed|rejected, days_apart)`)
- Create: `apps/web/src/pages/Transfers.tsx`
- Test: `apps/api/src/transfers/routes.test.ts`

**Interfaces:**
- `GET /api/transfers/suggestions` — runs `suggestPairs` over transactions that are not yet paired, returns pending suggestions and the "unmatched transfers" list (rows with `is_transfer = true` and no `transfer_pair_id`).
- `POST /api/transfers/:id/confirm` sets `transfer_pair_id` on both transactions, `is_transfer = true` on both, and status `confirmed`.
- `POST /api/transfers/:id/reject` sets status `rejected` and leaves both rows unchanged.

- [ ] **Step 1: Write failing tests:** confirming a suggestion sets `transfer_pair_id` on both rows; rejecting leaves `transfer_pair_id` null; an unpaired `Deposit from Vacation` row appears in the unmatched list.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the service, routes, and the Transfers screen (list suggestions with Confirm/Reject, then the unmatched list).
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(transfers): suggestions, confirm, reject, and unmatched list`.

---

## Milestone 6: Reports

### Task 20: Monthly and yearly summary queries

**Files:**
- Create: `apps/api/src/reports/queries.ts`, `apps/api/src/reports/routes.ts`, `packages/shared/src/reports.ts`
- Test: `apps/api/src/reports/queries.test.ts`

**Interfaces:**
- `monthlySummary(householdId: string, month: string): Promise<MonthlySummary>` where `MonthlySummary = { month: string; incomeCents: bigint; spendingCents: bigint; netCents: bigint; bySubcategory: { categoryId: string; group: string; name: string; kind: "income"|"expense"; netCents: bigint }[] }`.
- Rules: exclude `is_transfer = true`. Income = sum of positive amounts in `income` subcategories. For `expense` subcategories, spending per subcategory = `-(sum of amounts)`, so a reimbursement inflow reduces it; `spendingCents` = sum of those per-subcategory spendings. Uncategorized rows count toward spending in an "Uncategorized" line.
- `yearlySummary(householdId, year: number): Promise<MonthlySummary[]>`. Routes: `GET /api/reports/monthly?month=YYYY-MM`, `GET /api/reports/yearly?year=YYYY`.

- [ ] **Step 1: Write failing tests:**
  - A transfer row is excluded from income and spending.
  - Sam's School: a -$500 charge and a +$500 Pat Jones deposit in the same month → school spending is $0 and income is $0 (reimbursement, not income).
  - A +$105 Family Income deposit → `incomeCents` = 10500.
  - An uncategorized -$20 row → `spendingCents` includes 2000.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the queries and routes.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(reports): monthly and yearly summary with reimbursement netting`.

### Task 21: Report screens with charts

**Files:**
- Create: `apps/web/src/pages/Reports.tsx`, `apps/web/src/components/charts/SpendingBar.tsx`, `apps/web/src/components/charts/MonthlyTrend.tsx`, `apps/web/src/components/charts/GroupDonut.tsx`
- Test: `apps/web/src/pages/Reports.test.tsx`

**Interfaces:**
- Monthly view: income, spending, and net tiles; `SpendingBar` by subcategory; `GroupDonut` by group.
- Yearly view: `MonthlyTrend` (stacked bars of spending, line of net) from `GET /api/reports/yearly`.
- Charts use Recharts. Colors come from CSS variables so light and dark mode both work.

- [ ] **Step 1: Write failing component test:** the Monthly view renders the three tiles with values from a mocked summary.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the components and page.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): monthly and yearly report screens`.

---

## Milestone 7: Budgets

### Task 22: Budget storage and suggestions

**Files:**
- Modify: `apps/api/src/db/schema.ts` (add `budget_month(id, household_id, month date, category_id, budgeted_cents bigint, unique(household_id, month, category_id))`)
- Create: `apps/api/src/budgets/service.ts`, `apps/api/src/budgets/routes.ts`
- Test: `apps/api/src/budgets/service.test.ts`

**Interfaces:**
- `suggestBudgets(householdId: string, lookbackMonths: number, endMonth: string): Promise<{ categoryId: string; suggestedCents: bigint }[]>` — average monthly spending per expense subcategory over the lookback window, rounded to whole dollars (`suggestedCents` multiple of 100n). Nothing is saved.
- Routes: `GET /api/budgets?month=YYYY-MM`, `PUT /api/budgets/:month/:categoryId` body `{ budgetedCents }`, `POST /api/budgets/suggest` body `{ lookbackMonths, endMonth }`.

- [ ] **Step 1: Write failing tests:** a category spending $300, $200, $100 over three months suggests $200; the suggestion is not written to `budget_month`; `PUT` upserts on the unique key.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(budgets): storage, upsert, and history suggestion`.

### Task 23: Budget screen with budget vs. actual

**Files:**
- Create: `apps/web/src/pages/Budgets.tsx`
- Test: `apps/web/src/pages/Budgets.test.tsx`

**Interfaces:**
- Table per expense subcategory: budgeted, actual (from `monthlySummary`), remaining. Overspent rows are marked.
- "Suggest from history" button shows proposals in editable inputs; nothing is saved until "Save budget".

- [ ] **Step 1: Write failing component test:** a category with budget $200 and actual $240 shows remaining `-$40` and the overspent marker.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): budget vs actual screen with history suggestions`.

---

## Milestone 8: Hardening

### Task 24: Nightly backups and restore test

**Files:**
- Create: `deploy/backup.sh`, `deploy/restore.sh`
- Modify: `docker-compose.yml` (add `backup` service using the `postgres` image, runs `backup.sh` daily, writes to `backups` volume, keeps 14 days)
- Test: `deploy/restore.test.sh`

**Interfaces:**
- `backup.sh`: `pg_dump --format=custom` to `/backups/budget-YYYYMMDD.dump`, then deletes files older than 14 days.
- `restore.sh <file>`: restores into a scratch database `budget_restore_test`, not the live one.

- [ ] **Step 1: Write the failing restore test:** run `backup.sh`, then `restore.sh` the newest file into the scratch DB, then compare the row count of `transaction` in both databases.
- [ ] **Step 2: Run** it. Expected: FAIL (scripts missing).
- [ ] **Step 3: Implement** both scripts and the compose service.
- [ ] **Step 4: Run.** Expected: counts match.
- [ ] **Step 5: Commit** `chore(deploy): nightly backup and restore script`.

### Task 25: End-to-end smoke test

**Files:**
- Create: `apps/web/e2e/smoke.spec.ts`, `apps/web/playwright.config.ts`

**Interfaces:**
- Uses the pre-installed Chromium through Playwright (`chromium.launch()`), with `--trace off`.

- [ ] **Step 1: Write the test:** log in, create a Chase card account, import `tests/fixtures/chase_disney_card.csv`, confirm, open Reports, and assert the Monthly view shows a spending value.
- [ ] **Step 2: Run** `pnpm --filter @budget/web exec playwright test --trace off`. Expected: FAIL until the flow works.
- [ ] **Step 3: Fix** any gaps found by the run (in code, not by weakening the test).
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `test(e2e): smoke test for import to report`.

### Task 26: README and deployment guide

**Files:**
- Create: `README.md`, `.env.example`

**Interfaces:**
- README sections: what the app does, environment variables (`DATABASE_URL`, `OWNER_EMAIL`, `OWNER_PASSWORD_HASH`, `SESSION_SECRET`, `PORT`), `docker compose up -d --build`, backups and restore, and "LAN only until the reverse proxy plan is done" with a link to `docs/superpowers/specs/2026-11-28-reverse-proxy-and-tls-plan.md`.

- [ ] **Step 1: Write** the README and `.env.example` (no real values).
- [ ] **Step 2: Verify** by following the README on a clean checkout: `docker compose up -d --build`, then `curl -s localhost:3000/api/health`. Expected: `{"status":"ok","db":"ok"}`.
- [ ] **Step 3: Commit** `docs: README and deployment guide`.

---

## Self-Review Notes

- **Spec coverage:** §2 goals map to Tasks 9–21 (import, categories, card linking, reports, budgets) and 2, 4, 24, 26 (Docker, persistence, backups). §9.1 profiles: Tasks 9–10. §10.5 rules: Tasks 14–15. §10.2 matcher: Tasks 18–19. §10.4 budgets: Tasks 22–23. §11 API: covered by the route tasks. §13 deployment: Tasks 2, 4, 24, 26. §14 testing: Tasks 9–11 fixtures, 25 smoke test. §3 non-goals are not built.
- **Milestone 4 and 5 mapping:** §15 lists Milestone 4 as transactions and categorization. Task 13 covers the list and edit, Task 14 the rules, and Task 17 bulk categorize. Milestone 5 (card linking) is Tasks 18–19.
- **Type consistency:** `ParsedRow`, `ImportProfile`, `PayeeRule`, `TxRef`, `PairSuggestion`, and `MonthlySummary` are defined once and reused by name in later tasks.
- **Review Focus:** each of the five lines has a test in its owning task (Tasks 11, 12, 11, 18, 14).
