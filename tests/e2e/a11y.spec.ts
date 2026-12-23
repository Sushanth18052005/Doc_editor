import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function audit(page: Page, label: string) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const summary = results.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    targets: violation.nodes.map((node) => node.target.join(' ')),
  }));
  expect(summary, `axe violations on ${label}`).toEqual([]);
}

test('login, dashboard, editor, share, files, and viewer screens have no automated WCAG A/AA violations', async ({
  page,
}) => {
  await page.goto('/login');
  await audit(page, 'login');

  await page.getByRole('button', { name: /Maya Chen/ }).click();
  await page.waitForURL((url) => url.pathname === '/');
  await expect(page.locator('.dash-title')).toBeVisible();
  await audit(page, 'dashboard');

  await page.getByRole('link', { name: /Q1 Launch Brief/ }).first().click();
  await page.waitForSelector('[data-testid="doc-editor"]');
  await page.waitForTimeout(500);
  await audit(page, 'editor as owner');

  await page.getByRole('button', { name: 'Share document' }).click();
  await page.waitForSelector('.modal-panel');
  await page.waitForTimeout(350);
  await audit(page, 'share dialog');
  await page.getByRole('button', { name: 'Done' }).click();

  await page.getByRole('button', { name: /^Files( \d+)?$/ }).click();
  await page.waitForSelector('.files-drawer');
  await page.waitForTimeout(350);
  await audit(page, 'files drawer');
  await page.getByRole('button', { name: 'Close files panel' }).click();

  await page.getByRole('button', { name: 'More document actions' }).click();
  await page.getByRole('menuitem', { name: 'Import file into draft' }).click();
  await page.waitForSelector('.modal-panel');
  await page.waitForTimeout(400);
  await audit(page, 'import dialog');
  await page.getByRole('button', { name: 'Close dialog' }).click();

  await page.goto('/documents/doc_onboarding');
  await page.waitForSelector('[data-testid="doc-editor"]');
  await page.waitForTimeout(500);
  await audit(page, 'editor as viewer');

  await page.getByRole('button', { name: 'Share document' }).click();
  await page.waitForSelector('.modal-panel');
  await page.waitForTimeout(350);
  await audit(page, 'read-only share dialog');
});
