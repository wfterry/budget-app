import {
  pgTable,
  uuid,
  text,
  timestamp,
  integer,
  boolean,
  jsonb,
  unique,
  bigint,
  date,
  index,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const household = pgTable('household', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  rulesSeededAt: timestamp('rules_seeded_at', { withTimezone: true }),
});

export const appUser = pgTable('app_user', {
  id: uuid('id').primaryKey().defaultRandom(),
  householdId: uuid('household_id')
    .notNull()
    .references(() => household.id),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull().default('member'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => appUser.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

export const institution = pgTable(
  'institution',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => household.id),
    name: text('name').notNull(),
  },
  (t) => [unique('institution_household_name_unique').on(t.householdId, t.name)],
);

export const importProfile = pgTable('import_profile', {
  id: uuid('id').primaryKey().defaultRandom(),
  key: text('key').notNull().unique(),
  description: text('description').notNull().default(''),
  version: integer('version').notNull().default(1),
});

export const account = pgTable('account', {
  id: uuid('id').primaryKey().defaultRandom(),
  householdId: uuid('household_id')
    .notNull()
    .references(() => household.id),
  institutionId: uuid('institution_id')
    .notNull()
    .references(() => institution.id),
  importProfileId: uuid('import_profile_id')
    .notNull()
    .references(() => importProfile.id),
  name: text('name').notNull(),
  type: text('type').notNull(),
  last4: text('last4'),
  isBudgetAccount: boolean('is_budget_account').notNull().default(true),
  archived: boolean('archived').notNull().default(false),
  columnMapping: jsonb('column_mapping'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const categoryGroup = pgTable(
  'category_group',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => household.id),
    name: text('name').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    archived: boolean('archived').notNull().default(false),
  },
  (t) => [unique('category_group_household_name_unique').on(t.householdId, t.name)],
);

export const category = pgTable(
  'category',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => household.id),
    groupId: uuid('group_id')
      .notNull()
      .references(() => categoryGroup.id),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    archived: boolean('archived').notNull().default(false),
  },
  (t) => [
    unique('category_group_name_unique').on(t.groupId, t.name),
    check('category_kind_check', sql`${t.kind} in ('income','expense')`),
  ],
);

/** One uploaded bank file. `preview` until confirmed; `confirmed` rows are final. */
export const bankImport = pgTable(
  'bank_import',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => household.id),
    accountId: uuid('account_id')
      .notNull()
      .references(() => account.id),
    fileSha256: text('file_sha256').notNull(),
    filename: text('filename').notNull(),
    status: text('status').notNull().default('preview'), // 'preview' | 'confirmed'
    dateFrom: date('date_from'),
    dateTo: date('date_to'),
    rowsTotal: integer('rows_total').notNull().default(0),
    rowsNew: integer('rows_new').notNull().default(0),
    rowsDuplicate: integer('rows_duplicate').notNull().default(0),
    rowsFlagged: integer('rows_flagged').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
  },
  (t) => [index('bank_import_account_sha_idx').on(t.accountId, t.fileSha256)],
);

/** Parsed rows staged at preview. Confirm writes only from these; the file is never re-parsed. */
export const importRow = pgTable(
  'import_row',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    importId: uuid('import_id')
      .notNull()
      .references(() => bankImport.id, { onDelete: 'cascade' }),
    rowIndex: integer('row_index').notNull(),
    postedOn: date('posted_on').notNull(),
    transactionDate: date('transaction_date'),
    amountCents: bigint('amount_cents', { mode: 'bigint' }).notNull(),
    payeeRaw: text('payee_raw').notNull(),
    memoRaw: text('memo_raw'),
    bankReference: text('bank_reference'),
    balanceAfterCents: bigint('balance_after_cents', { mode: 'bigint' }),
    suggestedCategory: text('suggested_category'),
    baseKey: text('base_key').notNull(),
    occurrence: integer('occurrence').notNull(),
    dedupeKey: text('dedupe_key').notNull(),
    status: text('status').notNull(), // 'new' | 'duplicate'
    // Rule results computed at preview and copied to `transaction` at confirm.
    payeeDisplay: text('payee_display'),
    categoryId: uuid('category_id'), // staged result, deliberately no FK
    isTransfer: boolean('is_transfer').notNull().default(false),
    appliedRuleId: uuid('applied_rule_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('import_row_import_idx').on(t.importId)],
);

/**
 * Bank transactions. Amount, dates and raw text are immutable once written;
 * owner-facing fields (category, payee_display, notes, cleared, transfer) are editable.
 */
export const transaction = pgTable(
  'transaction',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => household.id),
    accountId: uuid('account_id')
      .notNull()
      .references(() => account.id),
    importId: uuid('import_id').references(() => bankImport.id),
    transactionDate: date('transaction_date'),
    postedOn: date('posted_on').notNull(),
    amountCents: bigint('amount_cents', { mode: 'bigint' }).notNull(),
    payeeRaw: text('payee_raw').notNull(),
    payeeDisplay: text('payee_display'),
    memoRaw: text('memo_raw'),
    bankReference: text('bank_reference'),
    balanceAfterCents: bigint('balance_after_cents', { mode: 'bigint' }),
    suggestedCategory: text('suggested_category'),
    categoryId: uuid('category_id').references(() => category.id),
    isTransfer: boolean('is_transfer').notNull().default(false),
    transferPairId: uuid('transfer_pair_id'),
    appliedRuleId: uuid('applied_rule_id'),
    manuallyEdited: boolean('manually_edited').notNull().default(false),
    cleared: boolean('cleared').notNull().default(false),
    notes: text('notes'),
    baseKey: text('base_key').notNull(),
    occurrence: integer('occurrence').notNull(),
    dedupeKey: text('dedupe_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('transaction_account_dedupe_unique').on(t.accountId, t.dedupeKey),
    index('transaction_account_posted_idx').on(t.accountId, t.postedOn),
  ],
);

/** Payee rules: rename, categorize, or mark-as-transfer by matching payee_raw. */
export const payeeRule = pgTable(
  'payee_rule',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => household.id),
    accountId: uuid('account_id').references(() => account.id),
    matchText: text('match_text').notNull(),
    matchType: text('match_type').notNull(),
    amountMinCents: bigint('amount_min_cents', { mode: 'bigint' }),
    amountMaxCents: bigint('amount_max_cents', { mode: 'bigint' }),
    renameTo: text('rename_to'),
    setsCategoryId: uuid('sets_category_id').references(() => category.id),
    setsTransfer: boolean('sets_transfer'),
    priority: integer('priority').notNull().default(0),
    enabled: boolean('enabled').notNull().default(true),
  },
  (t) => [
    check('payee_rule_match_type_check', sql`${t.matchType} in ('contains','starts','equals','regex')`),
    index('payee_rule_household_idx').on(t.householdId),
  ],
);

/** Suggested transfer pairs (outflow + inflow). Rows persist after a decision so rejected pairs are never re-suggested. */
export const transferSuggestion = pgTable(
  'transfer_suggestion',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => household.id),
    outTxnId: uuid('out_txn_id')
      .notNull()
      .references(() => transaction.id, { onDelete: 'cascade' }),
    inTxnId: uuid('in_txn_id')
      .notNull()
      .references(() => transaction.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('suggested'),
    daysApart: integer('days_apart').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('transfer_suggestion_pair_unique').on(t.outTxnId, t.inTxnId),
    check('transfer_suggestion_status_check', sql`${t.status} in ('suggested','confirmed','rejected')`),
    index('transfer_suggestion_household_idx').on(t.householdId),
  ],
);

/** Planned spend per expense category per month. `month` is the first day of the month. */
export const budgetMonth = pgTable(
  'budget_month',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => household.id),
    month: date('month').notNull(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => category.id),
    budgetedCents: bigint('budgeted_cents', { mode: 'bigint' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('budget_month_unique').on(t.householdId, t.month, t.categoryId),
    check('budget_month_nonneg_check', sql`${t.budgetedCents} >= 0`),
  ],
);
