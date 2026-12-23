import { expect, test, type Page } from '@playwright/test';

const editorOf = (page: Page) => page.getByTestId('doc-editor');

async function signIn(page: Page, userId: string) {
  await page.request.post('/api/auth/login', { data: { userId } });
}

async function create(page: Page, title: string, contentHtml = '<p>Text</p>') {
  const response = await page.request.post('/api/documents', { data: { title, contentHtml } });
  return ((await response.json()) as { document: { id: string } }).document.id;
}

test('selects several documents and deletes them together', async ({ page }) => {
  await signIn(page, 'usr_maya');
  for (const name of ['Bulk one', 'Bulk two', 'Bulk three', 'Keep me']) await create(page, name);
  await page.goto('/');
  // Newest first: Keep me, Bulk three, Bulk two, Bulk one.
  await page.getByRole('checkbox', { name: 'Select Bulk three' }).click();
  await page.getByRole('checkbox', { name: 'Select Bulk one' }).click({ modifiers: ['Shift'] });
  const bar = page.getByRole('region', { name: 'Selected documents' });
  await expect(bar).toContainText('3 selected');
  await bar.getByRole('button', { name: 'Delete' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete 3 documents?' });
  await expect(dialog.getByRole('listitem')).toHaveCount(3);
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('link', { name: /Bulk/ })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('link', { name: /Bulk/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Keep me/ })).toBeVisible();

  await page.getByRole('button', { name: 'Delete Keep me' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('link', { name: /Keep me/ })).toHaveCount(0);
});

test('takes a shared document off your list without deleting it', async ({ page }) => {
  await signIn(page, 'usr_maya');
  const id = await create(page, 'Shared to leave');
  await page.request.post(`/api/documents/${id}/shares`, { data: { userId: 'usr_jordan', role: 'viewer' } });
  await signIn(page, 'usr_jordan');
  await page.goto('/');
  await page.getByRole('button', { name: 'Remove Shared to leave from your list' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByRole('link', { name: /Shared to leave/ })).toHaveCount(0);
  await signIn(page, 'usr_maya');
  expect((await page.request.get(`/api/documents/${id}`)).ok()).toBe(true);
});

test('switches to viewing mode, and opens links with Ctrl+click while editing', async ({ page, context }) => {
  await context.route('https://example.com/**', (route) => route.fulfill({ body: 'opened' }));
  await signIn(page, 'usr_maya');
  const id = await create(page, 'Modes', '<p>Go to <a href="https://example.com/page">the site</a> now</p>');
  await page.goto(`/documents/${id}`);
  const link = editorOf(page).getByRole('link', { name: 'the site' });
  await expect(page.locator('.toolbar')).toBeVisible();
  await link.click();
  await page.waitForTimeout(300);
  expect(context.pages()).toHaveLength(1);
  const [opened] = await Promise.all([context.waitForEvent('page'), link.click({ modifiers: ['Control'] })]);
  await expect(opened).toHaveURL('https://example.com/page');
  await page.waitForTimeout(300);
  expect(context.pages()).toHaveLength(2);
  await opened.close();

  await page.getByLabel('Mode').selectOption('viewing');
  await expect(page.locator('.toolbar')).toHaveCount(0);
  await expect(editorOf(page)).toHaveAttribute('contenteditable', 'false');
  await page.getByLabel('Mode').selectOption('editing');
  await expect(editorOf(page)).toHaveAttribute('contenteditable', 'true');
});

test('keeps Word formatting, and changes font, size and color', async ({ page }) => {
  await signIn(page, 'usr_maya');
  await page.goto('/');
  await page.getByRole('button', { name: 'Import file' }).click();
  await page.locator('#import-file-input').setInputFiles('tests/fixtures/sample.docx');
  await page.getByRole('button', { name: 'Create document' }).click();
  await page.waitForURL(/\/documents\/doc_/);
  await expect(page.locator('.paper .toolbar')).toBeVisible();
  const id = page.url().split('/').pop();
  const heading = editorOf(page).locator('h1').first();
  await expect(heading).toHaveCSS('font-family', /Calibri|Cambria/);

  await editorOf(page).getByText('underlined text').dblclick();
  await page.getByLabel('Font', { exact: true }).selectOption('Georgia');
  await page.getByLabel('Font size').selectOption('24');
  await page.getByLabel('Text color').fill('#c8322b');
  await expect(page.getByLabel('Font', { exact: true })).toHaveValue('Georgia');
  await expect
    .poll(async () => (await (await page.request.get(`/api/documents/${id}`)).json()).document.contentHtml)
    .toMatch(/font-family: Georgia; font-size: 24pt; color: #c8322b/);
});
