# Budget App: Design Document

Date: 2026-11-28
Status: Draft v4, pending owner approval. v4 records the owner's answers on a relative's deposits, Changed, and Pat Jones, and adds reimbursement netting to the category model.

## 1. Intent

A self-hosted personal budgeting application, in the spirit of Actual Budget, YNAB, and Origin. The owner imports bank downloads, keeps every bank transaction as recorded, organizes spending into a two-level category tree the owner controls, links credit card payments so they are not double counted, reviews monthly and yearly summaries with charts, and builds budgets either by typing them in or from past spending.

It ships as a Docker image that runs on a Linux server the owner already operates.

## 2. Goals

- Import bank data from downloaded CSV files from the four accounts in use (Capital One checking, Bank of America card, two Chase cards) without losing any transaction.
- Keep raw bank transactions separate from the owner's categorization, so a re-categorization never edits the bank record.
- Two-level categories (Category → Subcategory), fully user-defined: create, rename, reorder, archive.
- Link credit card payments to the card account so the payment on checking and the charges on the card are counted once.
- Monthly and yearly summaries with charts (income, spending by category, trends, net).
- Budgets per category per month, entered manually or seeded from the average of past actuals.
- Runs as one Docker image plus a database container, configured by environment variables, with persistent storage.

## 3. Non-goals (v1)

- Live bank connections (Plaid, OFX Direct Connect, etc.). Import is file-based by design.
- Multi-currency. Everything is in one currency.
- Mobile native apps. The web UI is responsive and that is sufficient.
- A second login (e.g. a partner). v1 has one login, but the data model is prepared for it (§9, `app_user` and `household`), so adding it later is a feature, not a rewrite.
- OFX/QFX import. The owner's current downloads are all CSV; OFX is deferred until a bank is needed that only offers it.
- Reverse proxy, TLS, and domain setup. Deferred to a separate plan (`2026-11-28-reverse-proxy-and-tls-plan.md`).
- Investment holdings, lot tracking, tax reporting. Investment accounts are supported for cash activity and transfers only; holdings and performance come later.

## 4. Anti-goals

- Importing must never silently drop, merge, or alter a transaction. A duplicate is shown to the owner, not discarded without a trace.
- Categorization must never change the stored bank amount, date, or description.
- The app must not require internet access to run.

## 5. Constraints

- Owner's languages: TypeScript and C# are familiar; Python is not used.
- Target host: Linux server, Docker available, self-hosted, no cloud dependency.
- Data is personal financial data: stored only on the owner's server, backups are the owner's responsibility (documented in the README).
- Language: TypeScript for the backend (owner's choice of TypeScript or C#; TypeScript chosen as the author's call, see §6).
- Real bank files contain personal data. They are never committed; test fixtures are anonymized copies.

## 6. Approaches considered

1. **Fork or extend Actual Budget.** Fastest to a working app, but its data model and sync design constrain card-payment linking and the category tree. Rejected: the owner wants the data rules to be theirs.
2. **Build from scratch, TypeScript end to end, PostgreSQL.** Chosen. Full control of the model, one language across API and UI, shared types.
3. **Build from scratch, C# (ASP.NET Core) + PostgreSQL + React.** Viable and also familiar. Not chosen only because a single TypeScript codebase means the API and the UI share types and the validation schemas, which reduces the most likely source of bugs in a budgeting app.
4. **Build from scratch with SQLite instead of PostgreSQL.** Simpler to run, but PostgreSQL gives better concurrency behavior if a second login is added later and better tooling for reporting queries. Rejected for v1 scope; see the database section.

**Chosen: option 2.** This is the owner's call for language (TypeScript) and database (PostgreSQL) recorded in this doc. Choices below marked **(our call)** were made by the author and should be checked during review.

## 7. Architecture

```mermaid
flowchart LR
    subgraph Browser
        UI[React SPA<br/>Vite + TypeScript<br/>Recharts for graphs]
    end

    subgraph Docker host
        subgraph app[budget-app container<br/>Node 22 LTS]
            API[Fastify REST API<br/>TypeScript]
            IMP[Import pipeline<br/>CSV / OFX / QFX parsers]
            MATCH[Transfer matcher<br/>card payment linking]
            RPT[Report service<br/>monthly / yearly aggregates]
            BUD[Budget service<br/>manual + historical seed]
            STATIC[Serves built SPA]
        end
        DB[(PostgreSQL 16<br/>postgres container<br/>volume: pgdata)]
        BK[Backup job<br/>pg_dump nightly<br/>volume: backups]
    end

    UI -- HTTPS via reverse proxy --> API
    UI -. static files .-> STATIC
    API --> IMP
    API --> MATCH
    API --> RPT
    API --> BUD
    IMP --> DB
    MATCH --> DB
    RPT --> DB
    BUD --> DB
    BK --> DB
```

Two containers from one `docker-compose.yml`: `budget-app` (API plus the built UI) and `postgres`. A reverse proxy (Caddy or nginx, owner's choice) terminates TLS in front of the app; the app itself listens on HTTP inside the Docker network.

## 8. Technology stack

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript everywhere | One language for API, UI, and shared validation types |
| Runtime | Node.js 22 LTS | Long-term support, runs in a slim Docker image |
| API framework | Fastify | Fast, schema-first validation, straightforward plugins |
| Validation | Zod, shared between API and UI | Same rules on both sides |
| ORM / SQL | Drizzle ORM | Typed SQL close to the database, migrations as files in the repo; no heavy runtime magic |
| Database | PostgreSQL 16 | Strong types (numeric, date, jsonb), constraints, good reporting SQL, mature Docker image |
| UI | React + Vite | Standard, well documented, builds to static files the API serves |
| Charts | Recharts | React-native charts for bar, line, and pie |
| Money handling | Integer minor units (cents) in the database, `bigint` in TS | Avoids floating point errors |
| Auth | Single login in v1, password hashed with argon2, server-side session cookie. `app_user` and `household` tables exist from day one | Simple now; a second login later needs only a membership row and a UI |
| CSV parsing | `csv-parse` | Handles quoted fields, BOMs, and encodings |
| Bank file parsing | Per-institution CSV profiles (§9.1). OFX/QFX deferred | The four real exports are all CSV, each with a different layout |
| Tests | Vitest for unit and API tests, Playwright for one end-to-end smoke test | Same test runner for backend and frontend |
| Container | Multi-stage Dockerfile, non-root user, `node:22-slim` base | Small, safe image |

## 9. Data model

All money is stored as `bigint` in cents. Dates are `date` (no time component) for transactions. Every table has `created_at`.

```
app_user           id, household_id, email, password_hash, role (owner|member),
                   created_at                              -- one row in v1
household          id, name                                -- one row in v1

institution        id, name (e.g. "Capital One"), default_profile_id (nullable)

import_profile    id, key (e.g. capital_one_checking, boa_card, chase_card, generic_csv),
                  description, version                    -- code-defined parsers, data-registered

account            id, household_id, institution_id, name (owner's label, e.g. "Household Savings"),
                   type (checking|savings|credit_card|investment|loan|cash|other),
                   last4, import_profile_id, column_mapping (jsonb, for generic_csv only),
                   is_budget_account (bool), opening_balance_cents, archived, created_at

                   -- Accounts are data, not code. New accounts are created in the UI.
                   -- Investment accounts (Public, Acorns, E*Trade) take cash activity and
                   -- transfers in v1; holdings are not modeled yet.

bank_import        id, account_id, filename, file_sha256, format (csv),
                   date_range_from, date_range_to, imported_at,
                   rows_total, rows_new, rows_duplicate, rows_flagged

transaction        id, account_id, import_id, household_id,
                   transaction_date (nullable), posted_on,
                   amount_cents (negative = outflow / charge), payee_raw (HTML-unescaped),
                   memo_raw, bank_reference (nullable), balance_after_cents (nullable),
                   dedupe_key (unique per account), category_id (nullable),
                   payee_display (nullable, set by rule or owner), is_transfer (bool),
                   transfer_pair_id (nullable, FK transaction), applied_rule_id (nullable),
                   manually_edited (bool), cleared (bool), notes

category_group     id, name, sort_order, archived          -- the "Category"
category           id, group_id, name, kind (income|expense), sort_order, archived
                   -- kind = "expense" for spending categories, "income" for money in.
                   -- Money assigned to an expense category nets against its spending
                   -- (reimbursements), so it is not counted as income.

payee              id, name (normalized), default_category_id (nullable)
payee_rule         id, household_id, account_id (nullable), match_text,
                   match_type (contains|starts|equals|regex), amount_min_cents (nullable),
                   amount_max_cents (nullable), rename_to (nullable),
                   sets_category_id (nullable), sets_transfer (nullable bool),
                   priority, enabled

budget_month      id, month (first day of month), category_id, budgeted_cents,
                  UNIQUE(month, category_id)

card_payment_link  id, payment_txn_id (checking outflow), card_account_id,
                   covers_from, covers_to, status (suggested|confirmed|rejected)
```

Key rules:

- **Bank transactions are immutable** except for owner-facing fields: `category_id`, `payee`, `notes`, `cleared`, transfer linkage. Amount, date, and raw description are never edited; if an error is found in the bank data, it is handled by a new import.
- **`dedupe_key`** is a hash of account, posted date, amount, normalized raw payee, and the bank's reference number when the file has one. Re-importing the same file is a no-op (checked by `file_sha256`, then by key).
- **Same-day identical charges are real.** The Chase Disney export has two `365 VEND` rows on 11/25 for $2.90 each. The key therefore includes an occurrence index: the Nth identical row on a given day is key N. Overlapping downloads (e.g. a 30-day file and a 60-day file) produce the same occurrence numbers for the same days, so they dedupe cleanly. Partial-day overlaps are flagged in the preview rather than guessed.
- **Amount sign is normalized on import.** Capital One gives an unsigned amount plus a Debit/Credit column; the importer converts it to signed cents. Chase and BoA already sign amounts (negative = charge, positive = payment or credit).
- **Subcategory is the only category a transaction holds.** The group is derived. This keeps "Automotive → Gas" a single relation.
- **Income vs. expense** is set per subcategory (`kind`). Income subcategories count toward income. Expense subcategories net their inflows (reimbursements) against spending.

### 9.1 Bank formats (from the owner's sample downloads)

Four files were supplied. Each needs its own import profile. Two of them are the same institution's card format, so v1 ships three profiles and a generic CSV mapper for anything new.

| Account | File columns | Date format | Amount | Notes found in the sample |
|---|---|---|---|---|
| Capital One Main Checking (acct ending 3333) | Account Number, Transaction Description, Transaction Date, Transaction Type, Transaction Amount, Balance | MM/DD/YY (2-digit year) | **Unsigned**; direction is in Transaction Type (Credit/Debit) | Newest first. Descriptions are generic ("Withdrawal from X", "Deposit from X", "Debit Card Purchase - X") and some payees are the placeholder "Changed Changed", so the merchant is not visible and those rows need a rule or manual categorization. Balance column allows a running-balance check on import. |
| Bank of America card (`BoA`) | Posted Date, Reference Number, Payee, Address, Amount | MM/DD/YYYY | Signed (charges negative, payments positive) | Reference Number is blank on interest and some fee rows, so it cannot be the only dedupe key. Address is often blank or padded. Payee text is HTML-escaped in places ("&amp;"). |
| Chase Disney card (acct ending 1111) | Transaction Date, Post Date, Description, Category, Type, Amount, Memo | MM/DD/YYYY | Signed (charges negative, payments and returns positive) | Chase supplies its own Category (Food & Drink, Gas, Shopping, Groceries, Fees & Adjustments, …). Store it as a suggestion, not as the owner's category. Some descriptions contain `&amp;`. Memo is blank in the sample. Contains same-day identical rows (two `365 VEND` on 11/25, $2.90 each). |
| Chase Southwest card (acct ending 2222) | Same as Disney | MM/DD/YYYY | Same as Disney | Same as Disney. |

**Accounts without samples yet.** The owner will add later: a Capital One Household savings account, a Capital One Vacation savings account, Jordan's checking account, and investment accounts at Public, Acorns, and E*Trade. None of them has a sample file, so none has a profile yet. Adding one means writing a parser and registering it under a new `import_profile` key. That needs no schema change, and the owner can then create the account in the UI and pick its profile. The generic CSV mapper (§9.1 above) covers an account before a dedicated profile exists.

Consequences for the design:

- **Interest and fees are real transactions.** Chase "PURCHASE INTEREST CHARGE" rows and the annual fee and late fees are spending in the "Fees & Adjustments" group, not transfers. The owner should see them in the monthly report.
- **Payments on the card side are not spending.** Chase "Payment Thank You" and BoA "ONLINE/MOBILE PAYMENT" rows are the card's side of a transfer and are matched to checking (§10.2).
- **Checking has more than card payments.** The Capital One sample includes "Acorns" round-ups and transfers, "Paycheck Percentage Transfer" lines, Zelle transfers, and a rent payment. These need transfer or category rules the owner confirms. They are not auto-classified as spending.
- **Chase payments on checking do not name which Chase card they pay.** Checking shows "CHASE CREDIT CRD EPAY" with no card number, so the matcher must consider both Chase cards and resolve by amount and date.
- **Posting lag is normal.** For example, a card payment can post on the card on one day and leave checking up to three days later. The matcher uses a window of several days, not an exact date.
- **Exact matches exist too.** A BoA "ONLINE/MOBILE PAYMENT" can match the checking "BANK OF AMERICA PAYMENT" for the same amount on the same day.
- **Dates differ by column.** Chase has a Transaction Date and a Post Date; store both and use Post Date for matching and Transaction Date for spending reports. Capital One has one date; treat it as the posted date.

## 10. Core flows

### 10.1 Importing a bank download

1. Owner selects an account and uploads a CSV file.
2. The account's import profile (§9.1) parses the file: column names, date format, sign convention, and HTML-unescaping. Accounts on an unknown layout use the generic mapper, which asks the owner to map columns once and then saves the mapping to the account.
3. The import builds a preview: new rows, duplicates (skipped and listed), and rows with parse problems (shown, not dropped).
4. Owner confirms. The import is written in one database transaction and recorded in `bank_import` with the file's SHA-256, so the same file cannot be imported twice by accident.
5. Payee rules run on new rows to suggest a payee and category; the owner can accept or change them. **(our call)** rules are applied at import time, editable afterward.

### 10.2 Credit card payment linking

The problem: a checking outflow of $800 "Chase Card Payment" and the card's own charges represent the same money.

- Transactions on the card account are real spending; the payment on checking is **not** spending. It is marked `is_transfer` and linked to the card account.
- The **transfer matcher** runs after each import and suggests `card_payment_link` rows: a checking outflow whose amount is close to the card's balance change over the covered period, and whose payee text mentions the card issuer or last four digits.
- Owner confirms or rejects each suggestion. Confirmed links exclude both sides from income and spending totals and show the card payment as a transfer.
- Transfers between any two of the owner's own accounts (checking → savings, checking → investment, checking → another person's checking if that account is added) use the same mechanism. The matcher does not care which accounts are involved; it only needs both accounts to exist.
- **Unpaired transfers still count as transfers.** If a checking deposit says "Deposit from Vacation" but the Vacation savings account has not been added yet, the row is marked as a transfer and excluded from income and spending. It appears in an "Unmatched transfers" list so the owner can see what is waiting for its other side. When the other account is added and imported, the matcher pairs the rows and nothing else changes.

### 10.3 Monthly and yearly reports

- Reports come from aggregate queries over `transaction` grouped by month and category, excluding transfers. Results are cached per month and invalidated when that month's transactions change.
- Monthly view: income, spending, net, spending by group and subcategory, budget vs. actual per category.
- Yearly view: month-by-month income, spending, and net; category totals; trend lines per category.
- Charts: bar (spending by category), stacked bar (monthly spending), line (net over time), pie or donut (share by group).

### 10.4 Budgets

- **Manual:** owner enters an amount per subcategory per month, or sets one amount and applies it to a range of months.
- **From history:** owner picks a lookback window (default 3 months) and the app proposes the average actual spending per subcategory, rounded to whole dollars. Owner edits the proposal before saving. Nothing is saved until confirmed.
- Budget vs. actual shows remaining amount per category and flags overspending.

### 10.5 Rules system (rename and categorize)

Rules are the main way the owner cleans up bank data. They replace hard-coded fixes such as renaming "Changed Changed".

A rule has:

- **Match:** any of account (optional), payee text (`contains`, `starts with`, `equals`, or `regex`, case-insensitive), and amount range (optional).
- **Actions:** rename payee (display name only; `payee_raw` is never changed), set subcategory, set transfer flag.
- **Priority:** lower number runs first. When two rules set the same field, the higher-priority rule wins.

Behavior:

- Rules run on new rows at import, and the owner can re-run them over existing transactions at any time.
- A manual edit by the owner always wins. A re-run skips any transaction the owner has edited by hand, unless the owner chooses to override.
- Every applied rule is recorded on the transaction (`applied_rule_id`), so the owner can see why a row looks the way it does.
- A preview shows how many rows a rule would change before it is saved.

Initial rules proposed from the samples (all editable; the owner confirms each):

| Match | Action | Note |
|---|---|---|
| payee = "Changed Changed" (Capital One) | rename payee to "Changed"; set transfer | Round-up funding into the owner's Changed account. Not spending. Pairs when the Changed account is added. |
| payee contains "CHASE CREDIT CRD EPAY" | set transfer | Card payment; matched to a card (§10.2) |
| payee contains "BANK OF AMERICA PAYMENT" | set transfer | Card payment |
| payee contains "Acorns" | set transfer | Savings and investing, not spending |
| payee contains "Paycheck Percentage Transfer" | set transfer | Internal split; owner confirms the destination |
| payee contains "ACME CORP PAYROLL" | set subcategory Income → Paycheck | Payroll |
| payee contains "PAT JONES" (Zelle received) | set subcategory Kids → Sam's School (expense kind, so it nets) | Covers Sam's school payments. A reimbursement, not income. |
| payee contains "John Sample" (Zelle received) | set subcategory Income → Family Income | From a relative. Income by default (§18.1). |
| payee contains "Deposit from Household" (checking) | set transfer | Money from the Household savings account; not income |
| payee contains "Deposit from Vacation" (checking) | set transfer | Money from the Vacation savings account; not income |
| payee contains "Withdrawal to Jordan Checking" | set transfer | Transfer to Jordan's account; pairs when her account is added |
| payee contains "INTEREST CHARGE" (cards) | set subcategory Fees & Interest | Real spending, shown in reports |

Categories have a **kind**:

- **Income** subcategories (Paycheck, Family Income) are money the household earns or receives as support. They count toward income totals.
- **Expense** subcategories (Groceries, Gas, Sam's School, and so on) are spending. Money received into an expense subcategory is a reimbursement and reduces that subcategory's spending. Sam's school payments are an example: Pat Jones's Zelle deposits cover them, so they net against the school spending rather than raising income.

The **Changed** round-up account is a transfer, not spending. Its checking-side rows are rounded-up amounts moved into the Changed account. The recurring payments from Changed to the Chase Disney card show up on the card as "Payment Thank You - Web." Those are card payments whose source account is not imported yet, so they appear as unmatched transfers until the Changed account is added.

## 11. API surface (v1, REST, JSON)

```
POST   /api/session                      login
DELETE /api/session                      logout

GET    /api/accounts                     POST /api/accounts
PATCH  /api/accounts/:id

POST   /api/imports/preview              multipart upload, returns preview
POST   /api/imports/:previewId/confirm

GET    /api/transactions?account&month&category&q
PATCH  /api/transactions/:id             category, payee, notes, cleared
POST   /api/transactions/bulk-categorize

GET    /api/categories                   POST/PATCH/DELETE groups and categories
GET    /api/rules                        POST/PATCH/DELETE
POST   /api/rules/preview                 body: rule; returns count of rows it would change
POST   /api/rules/apply                   re-run all enabled rules over existing rows

GET    /api/transfers/suggestions
POST   /api/transfers/:id/confirm|reject

GET    /api/budgets?month                PUT /api/budgets/:month/:categoryId
POST   /api/budgets/suggest               body: lookback months

GET    /api/reports/monthly?month
GET    /api/reports/yearly?year
```

Every request body is validated with a shared Zod schema.

## 12. Database recommendation

**PostgreSQL 16**, run as its own container with a named volume.

Reasons:

- Money and dates are typed correctly (`bigint`, `date`), and check constraints can enforce rules such as "amounts are never zero".
- The unique `dedupe_key` constraint is the real protection against double imports, enforced in the database instead of only in code.
- Reporting is aggregate SQL over one table grouped by month and category; PostgreSQL handles this well and makes the yearly view cheap.
- Official Docker image, nightly backups with `pg_dump`, and well-known restore procedures.

SQLite was considered and is a reasonable simplification if the owner prefers one file. It is not chosen because the schema depends on constraints and reporting queries that PostgreSQL does more cleanly, and the cost of Postgres in a compose file is small.

## 13. Deployment

- `Dockerfile`: multi-stage. Build stage compiles the API and the UI; runtime stage is `node:22-slim`, runs as a non-root user, exposes one port.
- `docker-compose.yml`: `budget-app` and `postgres` services, a `pgdata` volume, a `backups` volume, and secrets passed through an `.env` file (database password, session secret, owner's initial password hash).
- Database migrations run on container start before the API accepts traffic.
- A nightly `pg_dump` runs as a small sidecar or cron job writing to the `backups` volume, keeping 14 daily copies **(our call)**.
- Health check endpoint `GET /api/health` for Docker and the reverse proxy.
- Reverse proxy and TLS are not part of this plan. The owner has no proxy yet; that is covered by the separate deferred plan `2026-11-28-reverse-proxy-and-tls-plan.md`. Until then the app listens on a LAN port only.
- Image delivery: build on the server with `docker compose build` from the repo. No registry in v1. A registry can be added later without changing the app.

## 14. Testing

- Unit tests: the three bank profiles and the generic mapper (quoting, HTML entities, 2-digit years, unsigned amounts), dedupe key generation (including same-day identical charges, which must stay as separate transactions), transfer matching with posting lag, budget averaging.
- API tests: each endpoint against a real PostgreSQL container.
- One Playwright smoke test: log in, import a sample CSV, categorize, see a monthly report.
- Fixtures are anonymized copies of the four sample files under `tests/fixtures/`: payees and amounts kept for realistic patterns, account numbers and addresses replaced. No real financial data is committed.

## 15. Milestones

1. **Foundation:** repo layout, Docker compose with Postgres, migrations, login, health check.
2. **Accounts and categories:** create accounts; category groups and subcategories with CRUD.
3. **Import and rules:** CSV profiles for Capital One checking, BoA card, and Chase cards; preview and confirm; dedupe; rules engine (§10.5) with preview and re-run.
4. **Transactions:** list, filter, categorize, bulk categorize.
5. **Card payment linking:** matcher, suggestions, confirm and reject.
6. **Reports:** monthly and yearly summaries with charts.
7. **Budgets:** manual entry, from-history suggestion, budget vs. actual.
8. **Hardening:** backups, restore test, README, deployment guide.

Each milestone ends in a working, deployable image.

## 16. Repository layout (proposed)

```
budget-app/
  docs/superpowers/specs/      design docs
  apps/api/                    Fastify API, Drizzle schema and migrations
  apps/web/                    React UI
  packages/shared/             Zod schemas and shared types
  tests/fixtures/              fake bank files
  Dockerfile
  docker-compose.yml
  README.md
```

## 17. Owner answers (v2)

1. **Accounts:** Capital One Main Checking; Bank of America card; Chase Disney card (1111); Chase Southwest card (2222). All four provide CSV. The BoA download is a credit card, not a checking account, so it is modeled as `credit_card`.
2. **Logins:** one login for v1, with a second login planned later. Handled by `app_user` and `household` (§9).
3. **Reverse proxy:** none yet. Separate deferred plan: `2026-11-28-reverse-proxy-and-tls-plan.md`.
4. **Image hosting:** build on the server, no registry for v1 (§13).
5. **"Changed Changed" rows:** the owner believes these are their own "Changed" application. Handled by a rules system (§10.5), not hard-coded.
6. **Family money (v4):** Zelle from Pat Jones covers Sam's school payments, so it nets against the school expense. Zelle from a relative is Family Income by default. Deposits from the Household and Vacation savings accounts are transfers, not income.
7. **Changed (v4):** a round-up account. Its checking-side rows are transfers into it, renamed to "Changed."
8. **Accounts:** the owner has one checking account sample now. Household and Vacation savings, Jordan's checking, and Public, Acorns, and E*Trade investment accounts will be added later. The design allows any number of accounts, created in the UI, without code changes.

## 18. Open questions for the owner

1. A relative's Zelle deposits (for example a $100 deposit): is that family income, or a gift you want kept separate? Default: **Family Income**. A separate "Gifts" subcategory is a one-line change.
2. Where are Sam's school payments paid from? None appear in the four samples. Once that account is imported, the school expense rows will be the other side of the Pat Jones reimbursements.
3. The Chase Disney "Payment Thank You - Web" payments (recurring) come from the Changed account, which is not imported yet. Confirm that's the only source of those payments.

## 19. Calls made without owner input (for review)

- Subcategory is the only category a transaction holds; group is derived.
- Payee rules are applied at import time and are editable later.
- Money is stored as integer cents in PostgreSQL.
- Nightly backup keeps 14 days.
- CSV profiles are built in for the three institutions; OFX is deferred.
- Chase's own Category is stored as a suggestion only.
- Interest and fee rows are spending, not transfers.
- Matching window for card payments is several days, and both Chase cards are candidates for each checking payment.
- Fixtures are anonymized copies; no real data in the repo.
