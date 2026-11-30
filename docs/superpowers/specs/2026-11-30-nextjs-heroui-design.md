# Front end on Next.js + HeroUI: design

Date: 2026-11-30 · Branch: `nextjs-heroui`

## Intent

Bill wants the budget app to look and feel like a clean single-page dashboard: a persistent
navigation menu, consistent components, and a light / dark / system theme switch. Layout
reference: the NextUI dashboard template (left sidebar, top bar, cards and tables in the main
area). The reference is for layout only; no code or branding is copied.

## Goals

- Move `apps/web` from Vite + React Router to Next.js (App Router).
- Use free HeroUI v3 components (`@heroui/react`, `@heroui/styles`) on Tailwind CSS v4.
- App shell: left sidebar with the app's sections, top bar with page title, theme switch and a
  user menu (email, sign out). Sidebar collapses into a drawer on narrow screens.
- Theme: Light / Dark / System, defaulting to System, remembered per browser (`next-themes`).
- Rebuild every screen with HeroUI: Login, Accounts, Categories, Transactions, Import, Rules,
  Transfers, Reports, Budgets.

## Non-goals

- No API, database or auth changes beyond what static serving needs.
- No server-side rendering, Next API routes or middleware.
- No HeroUI Pro (Bill no longer has it).
- Server deployment and its checks are a later task.

## Anti-goals

- Breaking the running Docker instance or its database.
- Committing real financial or family data, or any secret.
- Losing behaviour the current screens have (every existing unit and e2e test must keep passing,
  adjusted only for markup changes, not weakened).

## Approaches considered

1. **Static export served by Fastify (chosen).** `next build` with `output: 'export'` writes plain
   HTML/JS. Fastify keeps serving it from the same port as `/api`, as it serves Vite's `dist` today.
   One process, same cookie and origin, Dockerfile and Playwright config barely change.
2. **Next server in front of Fastify.** Next standalone server proxies `/api` to Fastify. Two
   processes in the container, more Docker and e2e change; gains SSR, which a single-household app
   behind Tailscale doesn't need.
3. **Keep Vite, add HeroUI only.** Least work, but Bill asked for Next.js.

## Design

- **Routing:** App Router, one folder per screen (`app/accounts/page.tsx`, …), plus `app/login`.
  `/` redirects to `/accounts`. All pages are client components that call the existing
  `api` client (`/api/...`, cookie auth). An `(app)` route group holds the shell layout and the
  session check (current `Protected` logic: 401 → `/login`).
- **Static serving:** export to `apps/web/dist` so `DEFAULT_WEB_DIR` and the Dockerfile copy stay
  the same. Fastify static gets `extensions: ['html']` so `/accounts` serves `accounts.html`; the
  not-found fallback serves `index.html` (or `404.html`) as today, keeping `/api` 404s JSON.
- **Theme:** `next-themes` provider (`attribute="class"`, `defaultTheme="system"`, `enableSystem`)
  in a client `providers.tsx`; `<html suppressHydrationWarning>`; a theme menu in the top bar.
  Charts (Recharts, kept) read theme colours from CSS variables so they work in dark mode.
- **Dev:** `next dev` with a rewrite of `/api/*` to `http://localhost:3000`, replacing Vite's proxy.
- **Tests:** unit tests move from Vitest + jsdom on Vite config to Vitest with the React plugin
  (no Vite app config needed); `next/navigation` is mocked in page tests. Playwright smoke test
  keeps the same flow; selectors change only where markup changes (HeroUI keeps accessible labels).
- **Order of work:** (1) Next shell + HeroUI + theme + sidebar, existing page components dropped in
  unchanged; all tests green. (2) Rebuild screens one commit each: Login, Accounts, Transactions,
  Import, Categories, Rules, Transfers, Budgets, Reports. (3) Remove Vite and React Router.
  One PR at the end, assigned to Bill; he merges and rebuilds Docker when ready.

## Left to the builder

Exact HeroUI component choice per widget, icon set (lucide-react, small and tree-shakeable),
sidebar grouping (proposed: Overview = Reports, Budgets; Money = Accounts, Transactions, Transfers;
Setup = Import, Categories, Rules).
