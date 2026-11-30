import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const FIXTURE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../tests/fixtures/chase_disney_card.csv',
);
// Every row in the fixture is dated November 2026.
const MONTH = '2026-11';

test('log in, add a card, import the Chase CSV, see spending in Reports', async ({ page }) => {
  const email = process.env.E2E_OWNER_EMAIL!;
  const password = process.env.E2E_OWNER_PASSWORD!;

  // Login
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Accounts' })).toBeVisible();

  // Create the account through the UI
  await page.getByLabel('Name').fill('Chase Disney');
  await page.getByLabel('Institution').fill('Chase');
  await page.getByRole('button', { name: /Type$/ }).click();
  await page.getByRole('option', { name: 'Credit card' }).click();
  await page.getByLabel('Last 4').fill('1111');
  await page.getByLabel('Import profile key').fill('chase_card');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('rowheader', { name: /Chase Disney/ })).toBeVisible();

  // Import: preview, then confirm
  await page.getByRole('link', { name: 'Import' }).click();
  await expect(page.getByRole('heading', { name: 'Import' })).toBeVisible();
  await page.getByRole('button', { name: /Account$/ }).click();
  await page.getByRole('option', { name: 'Chase Disney' }).click();
  await page.getByLabel('File').setInputFiles(FIXTURE);
  await page.getByRole('button', { name: 'Preview import' }).click();

  const preview = page.getByRole('region', { name: 'Import preview' });
  await expect(preview).toBeVisible();
  await expect(preview.getByText(/^New: [1-9]\d*$/)).toBeVisible();
  await expect(preview.getByText(/^Duplicate: \d+$/)).toBeVisible();
  await expect(preview.getByText(/^Flagged: \d+$/)).toBeVisible();
  await expect(preview.getByText(/^Errors: 0$/)).toBeVisible();

  await page.getByRole('button', { name: 'Confirm import' }).click();
  await expect(page.getByRole('status')).toHaveText(/Inserted: [1-9]\d*, Skipped: \d+/);

  // Reports: Monthly spending is a real dollar amount, not zero
  await page.getByRole('link', { name: 'Reports' }).click();
  await expect(page.getByRole('heading', { name: 'Reports' })).toBeVisible();
  await page.getByRole('tab', { name: 'Monthly' }).click();
  await page.getByLabel('Month', { exact: true }).fill(MONTH);

  const spending = page.locator('.report-tile', { hasText: 'Spending' }).locator('strong');
  await expect(spending).toHaveText(/^-?\$[\d,]+\.\d{2}$/);
  await expect(spending).not.toHaveText('$0.00');

  // Reloading or opening a page URL directly lands on that page, not the default one.
  await page.goto('/transactions');
  await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeVisible();
});
