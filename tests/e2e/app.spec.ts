import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

test.describe.configure({ mode: 'serial' });

async function loginAs(page: Page, name: string) {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Who’s writing?' })).toBeVisible();
  await page.getByRole('button', { name: new RegExp(name, 'i') }).click();
  await page.waitForURL((url) => url.pathname === '/', { timeout: 30_000 });
  await expect(page.locator('.dash-title')).toBeVisible();
}

function docIdFromUrl(page: Page): string {
  const match = new URL(page.url()).pathname.match(/^\/documents\/([^/]+)$/);
  if (!match) throw new Error(`Not on a document URL: ${page.url()}`);
  return match[1];
}

async function fetchDoc(page: Page, id: string) {
  const response = await page.request.get(`/api/documents/${id}`);
  if (!response.ok()) throw new Error(`GET document failed with ${response.status()}`);
  return ((await response.json()) as { document: Record<string, unknown> }).document;
}

async function waitForDoc(page: Page, id: string, field: 'contentHtml' | 'title', needle: string) {
  await expect
    .poll(async () => String((await fetchDoc(page, id))[field]), { timeout: 15_000, intervals: [250, 500, 1000] })
    .toContain(needle);
}

async function expectSaved(page: Page) {
  await expect(page.getByTestId('save-status')).toContainText('Saved', { timeout: 15_000 });
}

async function switchAccount(page: Page, nextName: string) {
  await page.locator('.account-trigger').click();
  await page.getByRole('menuitem', { name: new RegExp(nextName, 'i') }).click();
  await page.waitForURL((url) => url.pathname === '/', { timeout: 30_000 });
  await expect(page.locator('.dash-head .account-trigger')).toContainText(nextName, { timeout: 30_000 });
}

async function expectNoHorizontalOverflow(page: Page) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

test('signed-out visitors are redirected and APIs reject anonymous requests', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();

  await page.goto('/documents/doc_launch_brief');
  await page.waitForURL(/\/login\?next=%2Fdocuments%2Fdoc_launch_brief/);
  await expect(page.getByRole('heading', { name: 'Who’s writing?' })).toBeVisible();

  const documents = await page.request.get('/api/documents');
  expect(documents.status()).toBe(401);
  expect(await documents.json()).toMatchObject({ code: 'UNAUTHENTICATED' });

  const attachment = await page.request.get('/api/attachments/att_shortlist');
  expect(attachment.status()).toBe(401);

  await context.close();
});

test('login page lists seeded accounts and the dashboard separates owned from shared documents', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('button', { name: /Maya Chen/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Arun Patel/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Sofia Reyes/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Jordan Lee/ })).toBeVisible();

  await page.getByRole('button', { name: /Maya Chen/ }).click();
  await page.waitForURL((url) => url.pathname === '/');
  await expect(page.locator('.dash-title')).toHaveText('Documents');

  const filters = page.getByRole('group', { name: 'Filter documents' });
  await expect(filters.getByRole('button', { name: 'All 4' })).toBeVisible();
  await expect(filters.getByRole('button', { name: 'Yours 2' })).toBeVisible();
  await expect(filters.getByRole('button', { name: 'Shared with you 2' })).toBeVisible();

  const ownedSection = page.locator('.doc-section').filter({ hasText: 'Your documents' });
  const sharedSection = page.locator('.doc-section').filter({ hasText: 'Shared with you' });
  await expect(ownedSection.locator('.doc-row')).toHaveCount(2);
  await expect(sharedSection.locator('.doc-row')).toHaveCount(2);

  const launch = ownedSection.getByRole('link', { name: /Q1 Launch Brief/ });
  await expect(launch.locator('.access')).toHaveText('Owner');
  await expect(launch).toContainText('Shared with 2');

  const rfc = sharedSection.getByRole('link', { name: /Sync Engine RFC/ });
  await expect(rfc.locator('.access')).toHaveText('Can edit');
  await expect(rfc).toContainText('Arun Patel');

  const onboarding = sharedSection.getByRole('link', { name: /Onboarding Redesign/ });
  await expect(onboarding.locator('.access')).toHaveText('View only');

  await page.getByRole('searchbox', { name: 'Search documents' }).fill('onboarding');
  await expect(page.getByRole('link', { name: /Onboarding Redesign/ })).toHaveCount(1);
  await expect(page.locator('.doc-row')).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Search documents' }).fill('');

  await filters.getByRole('button', { name: /Shared with you/ }).click();
  await expect(page.locator('.doc-row')).toHaveCount(2);

  await expectNoHorizontalOverflow(page);
});

test('creates, formats, autosaves, reopens, and renames a document', async ({ page }) => {
  await loginAs(page, 'Maya Chen');

  await page.locator('.dash-top').getByRole('button', { name: 'New document' }).click();
  await page.waitForURL(/\/documents\/doc_/);
  const id = docIdFromUrl(page);

  await expect(page.getByTestId('doc-editor')).toBeVisible();
  await expect(page.getByTestId('doc-title')).toHaveValue('Untitled document');

  await page.getByTestId('doc-title').fill('E2E Field Notes');
  await page.getByTestId('doc-editor').click();

  await page.getByLabel('Text style').selectOption('h1');
  await page.keyboard.type('Launch notes');
  await page.keyboard.press('Enter');

  await page.keyboard.type('This is ');
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  await page.keyboard.type('important');
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  await page.keyboard.type(' and ');
  await page.getByRole('button', { name: 'Italic', exact: true }).click();
  await page.keyboard.type('urgent');
  await page.getByRole('button', { name: 'Italic', exact: true }).click();
  await page.keyboard.type('.');
  await page.keyboard.press('Enter');

  await page.getByRole('button', { name: 'Underline', exact: true }).click();
  await page.keyboard.type('Underlined phrase');
  await page.getByRole('button', { name: 'Underline', exact: true }).click();
  await page.keyboard.press('Enter');

  await page.getByRole('button', { name: 'Bulleted list' }).click();
  await page.keyboard.type('First item');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Second item');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');

  await page.getByRole('button', { name: 'Numbered list' }).click();
  await page.keyboard.type('Step one');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Step two');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');

  const html = await page.getByTestId('doc-editor').innerHTML();
  expect(html).toContain('<h1>Launch notes</h1>');
  expect(html).toContain('<strong>important</strong>');
  expect(html).toContain('<em>urgent</em>');
  expect(html).toContain('<u>Underlined phrase</u>');
  expect(html).toContain('<ul');
  expect(html).toContain('<ol');
  expect(html).toContain('Step two');

  await waitForDoc(page, id, 'contentHtml', 'Step two');
  await expectSaved(page);

  const saved = await fetchDoc(page, id);
  expect(saved.title).toBe('E2E Field Notes');
  expect(Number(saved.wordCount)).toBeGreaterThan(8);

  await page.reload();
  await expect(page.getByTestId('doc-editor')).toBeVisible();
  await expect(page.getByTestId('doc-title')).toHaveValue('E2E Field Notes');
  await expect(page.getByTestId('doc-editor').locator('h1')).toHaveText('Launch notes');
  await expect(page.getByTestId('doc-editor').locator('strong')).toHaveText('important');
  await expect(page.getByTestId('doc-editor').locator('em')).toHaveText('urgent');
  await expect(page.getByTestId('doc-editor').locator('u')).toHaveText('Underlined phrase');
  await expect(page.getByTestId('doc-editor').locator('ul li')).toHaveCount(2);
  await expect(page.getByTestId('doc-editor').locator('ol li')).toHaveCount(2);
  await expect(page.getByTestId('save-status')).toContainText('Saved');

  await page.getByTestId('doc-title').fill('E2E Field Notes — Revised');
  await page.getByTestId('doc-title').blur();
  await waitForDoc(page, id, 'title', 'E2E Field Notes — Revised');
  await page.reload();
  await expect(page.getByTestId('doc-title')).toHaveValue('E2E Field Notes — Revised');

  await page.getByRole('link', { name: 'Back to documents' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  const ownedSection = page.locator('.doc-section').filter({ hasText: 'Your documents' });
  await expect(ownedSection.locator('.doc-row')).toHaveCount(3);
  await expect(ownedSection.getByRole('link', { name: /E2E Field Notes/ })).toBeVisible();
});

test('imports Markdown as a new document, replaces draft content from a file, and rejects unsupported types', async ({ page }) => {
  await loginAs(page, 'Maya Chen');

  await page.locator('.dash-top').getByRole('button', { name: 'Import file' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  const markdown = '# Imported Launch Memo\n\nA **strong** start with [a link](https://example.com).\n\n- One\n- Two\n';
  await page.locator('#import-file-input').setInputFiles({
    name: 'launch-memo.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from(markdown, 'utf8'),
  });

  await expect(dialog.locator('.import-file-copy strong')).toHaveText('Imported Launch Memo');
  await expect(dialog.locator('.import-preview')).toContainText('A strong start');
  await expect(dialog.locator('.import-preview strong')).toHaveText('strong');
  await expect(dialog.locator('.import-preview a')).toHaveAttribute('href', 'https://example.com');
  await expect(dialog.locator('.import-preview li')).toHaveCount(2);

  await dialog.getByRole('button', { name: 'Create document' }).click();
  await page.waitForURL(/\/documents\/doc_/);
  const id = docIdFromUrl(page);

  await expect(page.getByTestId('doc-title')).toHaveValue('Imported Launch Memo');
  await expect(page.getByTestId('doc-editor').locator('strong')).toHaveText('strong');
  await expect(page.getByTestId('doc-editor').locator('a')).toHaveAttribute('href', 'https://example.com');

  await page.reload();
  await expect(page.getByTestId('doc-title')).toHaveValue('Imported Launch Memo');
  await expect(page.getByTestId('doc-editor')).toContainText('A strong start');

  await page.getByRole('button', { name: 'More document actions' }).click();
  await page.getByRole('menuitem', { name: 'Import file into draft' }).click();
  const replaceDialog = page.getByRole('dialog');
  await page.locator('#import-file-input').setInputFiles({
    name: 'replacement.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Replacement draft text.\n\nSecond paragraph here.', 'utf8'),
  });
  await expect(replaceDialog.locator('.import-preview')).toContainText('Second paragraph here.');
  await replaceDialog.getByRole('button', { name: 'Replace draft' }).click();
  await expect(replaceDialog).toBeHidden();

  await waitForDoc(page, id, 'contentHtml', 'Second paragraph here.');
  await expectSaved(page);
  await expect(page.getByTestId('doc-title')).toHaveValue('Imported Launch Memo');
  await expect(page.getByTestId('doc-editor')).toContainText('Replacement draft text.');
  await expect(page.getByTestId('doc-editor')).not.toContainText('A strong start');

  await page.reload();
  await expect(page.getByTestId('doc-editor')).toContainText('Second paragraph here.');
  await expect(page.getByTestId('doc-title')).toHaveValue('Imported Launch Memo');

  await page.getByRole('button', { name: 'More document actions' }).click();
  await page.getByRole('menuitem', { name: 'Import file into draft' }).click();
  const badDialog = page.getByRole('dialog');
  await page.locator('#import-file-input').setInputFiles({
    name: 'not-supported.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4'),
  });
  await expect(badDialog.getByRole('alert')).toContainText('Unsupported import type');
  await badDialog.getByRole('button', { name: 'Close dialog' }).click();
});

test('shares with a viewer, enforces read-only access, and lets an editor update the shared document', async ({ page }) => {
  await loginAs(page, 'Maya Chen');

  await page.getByRole('link', { name: /Q1 Launch Brief/ }).click();
  await page.waitForURL(/\/documents\/doc_launch_brief$/);
  await expect(page.getByTestId('doc-editor')).toBeVisible();

  await page.getByRole('button', { name: 'Share document' }).click();
  const shareDialog = page.getByRole('dialog', { name: 'Share this document' });
  await expect(shareDialog).toBeVisible();
  await expect(shareDialog.locator('.share-person')).toHaveCount(3);

  await shareDialog.getByLabel('Add a teammate').selectOption({ label: 'Jordan Lee, Operations' });
  await shareDialog.getByLabel('Access level for new teammate').selectOption('viewer');
  await shareDialog.getByRole('button', { name: 'Share', exact: true }).click();

  await expect(shareDialog.locator('.share-person')).toHaveCount(4);
  await expect(shareDialog.getByLabel('Access for Jordan Lee')).toHaveValue('viewer');
  await expect(shareDialog.getByText('Shared with Jordan Lee as a viewer.')).toBeVisible();

  await shareDialog.getByLabel('Access for Jordan Lee').selectOption('editor');
  await expect(shareDialog.getByLabel('Access for Jordan Lee')).toHaveValue('editor');
  await expect(shareDialog.getByText('Jordan Lee can now edit this document.')).toBeVisible();
  await shareDialog.getByLabel('Access for Jordan Lee').selectOption('viewer');
  await expect(shareDialog.getByLabel('Access for Jordan Lee')).toHaveValue('viewer');
  await expect(shareDialog.getByText('Jordan Lee can now only view this document.')).toBeVisible();

  await shareDialog.getByRole('button', { name: 'Done' }).click();
  await expect(shareDialog).toBeHidden();

  await page.getByRole('link', { name: 'Back to documents' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  await switchAccount(page, 'Jordan Lee');
  // Regression: the previous account's documents used to stay on screen after switching.
  await expect(page.getByRole('link', { name: /Vendor Onboarding Checklist/ })).toBeVisible();
  await expect(page.locator('.doc-section').filter({ hasText: 'Your documents' }).locator('.doc-row')).toHaveCount(1);
  await expect(page.getByRole('menu')).toHaveCount(0);

  const sharedSection = page.locator('.doc-section').filter({ hasText: 'Shared with you' });
  const launchForJordan = sharedSection.getByRole('link', { name: /Q1 Launch Brief/ });
  await expect(launchForJordan).toBeVisible();
  await expect(launchForJordan.locator('.access')).toHaveText('View only');
  await launchForJordan.click();

  await page.waitForURL(/\/documents\/doc_launch_brief$/);
  await expect(page.locator('.viewer-banner')).toContainText('You can read this document');
  await expect(page.locator('.viewer-banner')).toContainText('Maya Chen');
  await expect(page.getByTestId('doc-title')).toHaveAttribute('readonly', '');
  await expect(page.locator('.toolbar-wrap')).toHaveCount(0);
  await expect(page.getByTestId('doc-editor')).toHaveAttribute('contenteditable', 'false');
  await expect(page.getByTestId('doc-editor')).toContainText('We are launching');

  await page.getByRole('button', { name: /^Files( \d+)?$/ }).click();
  const drawer = page.locator('.files-drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer.locator('.files-drop')).toHaveCount(0);
  await expect(drawer.locator('.files-readonly-note')).toContainText('view-only access');
  await expect(drawer.getByRole('link', { name: 'Download design-partner-shortlist.txt' })).toBeVisible();
  await drawer.getByRole('button', { name: 'Close files panel' }).click();
  await expect(drawer).toBeHidden();

  await page.getByRole('button', { name: 'Share document' }).click();
  const viewerShareDialog = page.getByRole('dialog', { name: 'Share this document' });
  await expect(viewerShareDialog).toContainText('Only the owner can change who has access.');
  await expect(viewerShareDialog.getByLabel('Add a teammate')).toHaveCount(0);
  await expect(viewerShareDialog.locator('.share-person')).toHaveCount(4);
  await expect(viewerShareDialog.locator('.role-select')).toHaveCount(0);
  await viewerShareDialog.getByRole('button', { name: 'Done' }).click();

  await switchAccount(page, 'Arun Patel');

  const launchForArun = page
    .locator('.doc-section')
    .filter({ hasText: 'Shared with you' })
    .getByRole('link', { name: /Q1 Launch Brief/ });
  await expect(launchForArun.locator('.access')).toHaveText('Can edit');
  await launchForArun.click();
  await page.waitForURL(/\/documents\/doc_launch_brief$/);

  await expect(page.locator('.viewer-banner')).toHaveCount(0);
  await expect(page.locator('.toolbar-wrap')).toBeVisible();
  await expect(page.getByTestId('doc-title')).not.toHaveAttribute('readonly', '');

  await page.getByTestId('doc-editor').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Arun added this line during the review.');
  await waitForDoc(page, 'doc_launch_brief', 'contentHtml', 'Arun added this line during the review.');
  await expectSaved(page);

  await page.reload();
  await expect(page.getByTestId('doc-editor')).toContainText('Arun added this line during the review.');
});

test('uploads and downloads an attachment, exports Markdown, and deletes the document', async ({ page }) => {
  await loginAs(page, 'Arun Patel');

  await page.locator('.dash-top').getByRole('button', { name: 'New document' }).click();
  await page.waitForURL(/\/documents\/doc_/);
  const id = docIdFromUrl(page);

  await page.getByTestId('doc-title').fill('Attachment test');
  await page.getByTestId('doc-editor').click();
  await page.keyboard.type('Attachment body text.');
  await waitForDoc(page, id, 'contentHtml', 'Attachment body text.');
  await waitForDoc(page, id, 'title', 'Attachment test');

  await page.getByRole('button', { name: /^Files( \d+)?$/ }).click();
  const drawer = page.locator('.files-drawer');
  await expect(drawer).toBeVisible();
  await drawer.locator('input[type="file"]').setInputFiles({
    name: 'reference.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('file content here', 'utf8'),
  });

  await expect(drawer.locator('.file-item')).toHaveCount(1);
  await expect(drawer.locator('.file-item')).toContainText('reference.txt');
  await expect(drawer.locator('.alert--success')).toContainText('reference.txt attached.');

  const downloadPromise = page.waitForEvent('download');
  await drawer.getByRole('link', { name: 'Download reference.txt' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('reference.txt');
  const downloadPath = await download.path();
  expect(downloadPath).not.toBeNull();
  expect(readFileSync(downloadPath!, 'utf8')).toBe('file content here');

  await drawer.getByRole('button', { name: 'Remove reference.txt' }).click();
  await drawer.locator('.file-item').getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(drawer.locator('.file-item')).toHaveCount(0);
  await expect(drawer.locator('.files-empty')).toBeVisible();
  await drawer.getByRole('button', { name: 'Close files panel' }).click();
  await expect(drawer).toBeHidden();

  await page.getByRole('button', { name: 'More document actions' }).click();
  const exportDownloadPromise = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Export as Markdown' }).click();
  const exportDownload = await exportDownloadPromise;
  expect(exportDownload.suggestedFilename()).toBe('attachment-test.md');
  const exportPath = await exportDownload.path();
  const markdown = readFileSync(exportPath!, 'utf8');
  expect(markdown).toContain('# Attachment test');
  expect(markdown).toContain('Attachment body text.');

  await page.getByRole('button', { name: 'More document actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete document' }).click();
  const deleteDialog = page.getByRole('dialog', { name: /Delete “Attachment test”/ });
  await expect(deleteDialog).toBeVisible();
  await deleteDialog.getByRole('button', { name: 'Delete document' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  await expect(page.getByRole('link', { name: /Attachment test/ })).toHaveCount(0);

  const gone = await page.request.get(`/api/documents/${id}`);
  expect(gone.status()).toBe(404);
});

test('keeps login, dashboard, and editor free of horizontal overflow on mobile widths', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const page = await context.newPage();

  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Who’s writing?' })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole('button', { name: /Sofia Reyes/ }).click();
  await page.waitForURL((url) => url.pathname === '/');
  await expect(page.locator('.dash-title')).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page
    .locator('.doc-section')
    .filter({ hasText: 'Your documents' })
    .getByRole('link', { name: /Onboarding Redesign/ })
    .click();
  await page.waitForURL(/\/documents\/doc_onboarding$/);
  await expect(page.getByTestId('doc-editor')).toBeVisible();
  await expect(page.locator('.toolbar-wrap')).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.setViewportSize({ width: 320, height: 720 });
  await expectNoHorizontalOverflow(page);
  await expect(page.getByRole('button', { name: /^Files( \d+)?$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share document' })).toBeVisible();

  await page.getByRole('button', { name: /^Files( \d+)?$/ }).click();
  const drawer = page.locator('.files-drawer');
  await expect(drawer).toBeVisible();
  const box = await drawer.boundingBox();
  expect(box?.width ?? 0).toBeLessThanOrEqual(321);
  await drawer.getByRole('button', { name: 'Close files panel' }).click();

  await page.getByRole('link', { name: 'Back to documents' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  await expect(page.locator('.dash-title')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNoHorizontalOverflow(page);

  await context.close();
});
