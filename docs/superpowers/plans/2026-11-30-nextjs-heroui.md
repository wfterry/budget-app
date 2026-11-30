# Next.js + HeroUI Front End Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Vite + React Router front end in `apps/web` with a Next.js App Router static export using free HeroUI v3, a sidebar dashboard shell and a Light/Dark/System theme switch.

**Architecture:** `next build` with `output: 'export'` and `distDir: 'dist'` writes static HTML into `apps/web/dist`, which Fastify already serves. Every page is a client component calling the existing `api` client. An `(app)` route group wraps signed-in screens in a session gate and the shell.

**Tech Stack:** Next.js 16 (App Router), React 19, `@heroui/react` + `@heroui/styles` v3, Tailwind CSS v4 (`@tailwindcss/postcss`), `next-themes`, `lucide-react`, Recharts (kept), Vitest + Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-30-nextjs-heroui-design.md`

## Global Constraints

- Free HeroUI only; no Pro packages, tokens or registries.
- No API/DB/auth behaviour changes except Fastify static `extensions: ['html']`.
- Never touch the running Docker stack or its database; tests use local Postgres (`DATABASE_URL_TEST=postgres://$USER@127.0.0.1:5432/budget_test`, `E2E_PG_URL=postgres://$USER@127.0.0.1:5432`).
- Fake fixtures only; no secrets in git.
- Accessible names used by tests (`Email`, `Password`, `Sign in`, `Name`, `Institution`, `Type`, `Last 4`, `Import profile key`, `Add account`, `Account`, `File`, `Preview import`, `Confirm import`, region `Import preview`, role `status`) stay the same.
- Theme default `system`, stored by `next-themes` under its default key.

## Review Focus

1. Deep link / reload on `/transactions` in production build serves that page, not the accounts page or a JSON 404 → API static test for `/transactions` → `transactions.html`.
2. Session expires mid-use (API 401) → user lands on `/login`, not a blank page → `AuthGate` test.
3. Theme set to Dark while OS is light, reload → stays dark, no flash of wrong theme → `suppressHydrationWarning` + `ThemeSwitch` test asserting `setTheme('dark')`.
4. Phone-width screen → sidebar hidden, menu button opens drawer with all nav links → `AppShell` test for menu button and nav links.
5. Charts in dark mode → chart CSS variables switch with `.dark` class, not only `prefers-color-scheme` → `globals.css` uses `.dark` selector.

---

### Task 1: Next.js shell, theme switch, sidebar, static serving

**Files:**
- Create: `apps/web/next.config.ts`, `apps/web/postcss.config.mjs`, `apps/web/app/layout.tsx`, `apps/web/app/providers.tsx`, `apps/web/app/globals.css`, `apps/web/app/page.tsx`, `apps/web/app/login/page.tsx`, `apps/web/app/(app)/layout.tsx`, `apps/web/app/(app)/{accounts,categories,transactions,import,rules,transfers,reports,budgets}/page.tsx`
- Create: `apps/web/src/components/shell/{nav.ts,AppShell.tsx,ThemeSwitch.tsx,AuthGate.tsx}`, `apps/web/src/lib/session.tsx`
- Test: `apps/web/src/components/shell/AppShell.test.tsx`, `ThemeSwitch.test.tsx`, `AuthGate.test.tsx`; `apps/api/src/static.test.ts`
- Modify: `apps/web/package.json`, `apps/web/tsconfig.json`, `apps/web/vitest.config.ts`, `apps/api/src/server.ts` (fastifyStatic options)

**Interfaces:**
- Produces: `NAV_GROUPS: { label: string; items: { href: string; label: string; icon: LucideIcon }[] }[]` (Overview: Reports, Budgets; Money: Accounts, Transactions, Transfers; Setup: Import, Categories, Rules); `useSession(): SessionUser` (throws outside provider); `SessionUser` moves to `src/lib/session.tsx`; `<AuthGate>` loads `/session`, 401 → `router.replace('/login')`; `<AppShell user>` sidebar + top bar (title, ThemeSwitch, user menu with Sign out → `DELETE /api/session` then `/login`).

- [ ] Write failing tests: AppShell renders every nav label as a link with its href and a "Open menu" button; ThemeSwitch selecting Dark calls mocked `setTheme('dark')`; AuthGate with 401 calls `replace('/login')`, with 200 renders children; API static: GET `/transactions` returns `transactions.html` content.
- [ ] Run, confirm failures.
- [ ] Install deps, add configs, implement files above. Existing `src/pages/*` components are rendered unchanged inside the shell.
- [ ] `pnpm --filter @budget/web test`, `pnpm --filter @budget/web build` (dist contains `accounts.html`, `login.html`, `index.html`), API tests pass.
- [ ] Commit.

### Tasks 2–10: Rebuild screens with HeroUI (one commit each)

Order: Login, Accounts, Transactions, Import, Categories, Rules, Transfers, Budgets, Reports. For each: replace raw elements with HeroUI `Card`, `Table`, `TextField`/`Input`, `Select`, `Checkbox`, `Button`, `Alert`; keep accessible names from Global Constraints and existing behaviour; update that page's test only where markup changed; run its test; commit. Reports: chart colours from CSS variables; stat tiles become `Card`s.

### Task 11: Remove Vite and React Router; full verification

- [ ] Delete `index.html`, `src/main.tsx`, `src/App.tsx`, `vite.config.ts`; drop `vite`, `react-router-dom` deps (keep `@vitejs/plugin-react` for Vitest).
- [ ] `pnpm -r test` with local test DB; `npx playwright test` in `apps/web` with `E2E_PG_URL`; update `e2e/smoke.spec.ts` only for navigation markup.
- [ ] Docker image build check skipped (Docker CLI not on PATH; deployment checks deferred) and say so in the PR.
- [ ] Commit, push branch, open PR assigned to bterry-tt.
