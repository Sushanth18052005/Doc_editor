import { expect, test, type Browser, type Page } from '@playwright/test';

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

async function signedIn(browser: Browser, userId: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.request.post('/api/auth/login', { data: { userId } });
  return page;
}

async function createShared(page: Page, title: string, role: 'editor' | 'viewer' = 'editor'): Promise<string> {
  const response = await page.request.post('/api/documents', { data: { title, contentHtml: '<p>Shared start</p>' } });
  const { document } = (await response.json()) as { document: { id: string } };
  await page.request.post(`/api/documents/${document.id}/shares`, { data: { userId: 'usr_arun', role } });
  return document.id;
}

const editorOf = (page: Page) => page.getByTestId('doc-editor');
const contentOf = async (page: Page, id: string) =>
  ((await (await page.request.get(`/api/documents/${id}`)).json()) as { document: { contentHtml: string } }).document
    .contentHtml;

test('two people edit the same document live and see each other', async ({ browser }) => {
  const maya = await signedIn(browser, 'usr_maya');
  const arun = await signedIn(browser, 'usr_arun');
  const id = await createShared(maya, 'Live test');
  await Promise.all([maya.goto(`/documents/${id}`), arun.goto(`/documents/${id}`)]);
  await expect(maya.getByTestId('people-present')).toContainText('Arun is here');

  await editorOf(maya).click();
  await maya.keyboard.press('Control+Home');
  await editorOf(arun).click();
  await arun.keyboard.press('Control+End');
  // Each person sees the other's cursor in place before typing starts.
  await expect(maya.locator('.caret-flag')).toBeVisible();
  await expect(arun.locator('.caret-flag')).toBeVisible();
  await Promise.all([
    maya.keyboard.type('From Maya. ', { delay: 30 }),
    arun.keyboard.type(' And from Arun.', { delay: 30 }),
  ]);

  const merged = 'From Maya. Shared start And from Arun.';
  // The other person's cursor sits inside the text, so compare with its name flag removed.
  const textOf = (page: Page) =>
    editorOf(page).evaluate((element) => {
      const copy = element.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('.caret').forEach((caret) => caret.remove());
      return copy.textContent?.replace(/[\u2060\ufeff]/g, '');
    });
  await expect.poll(() => textOf(maya)).toBe(merged);
  await expect.poll(() => textOf(arun)).toBe(merged);
  await expect(maya.locator('.caret-flag')).toHaveText('Arun');
  await expect(arun.getByTestId('people-present')).toContainText('Maya');

  // Undo only takes back your own typing.
  await maya.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => textOf(arun)).toBe('Shared start And from Arun.');

  await maya.getByTestId('doc-title').fill('Renamed live');
  await expect(arun.getByTestId('doc-title')).toHaveValue('Renamed live');

  await arun.close();
  await expect(maya.getByTestId('people-present')).toBeEmpty({ timeout: 20_000 });
});

test('text typed just before leaving is saved', async ({ browser }) => {
  const title = `Leaving test ${Date.now()}`;
  const page = await signedIn(browser, 'usr_maya');
  const id = await createShared(page, title);
  await page.goto('/');
  await page.getByRole('link', { name: new RegExp(title) }).click();
  await editorOf(page).click();
  await page.keyboard.type('BACKBUTTON ');
  await page.goBack();
  await expect.poll(() => contentOf(page, id)).toContain('BACKBUTTON');

  await page.getByRole('link', { name: new RegExp(title) }).click();
  await editorOf(page).click();
  await page.keyboard.type('SWITCHING ');
  await page.locator('.account-trigger').click();
  await page.getByRole('menuitem', { name: 'Arun Patel' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  await expect.poll(() => contentOf(page, id)).toContain('SWITCHING');
});

test('losing access takes effect while the document is open', async ({ browser }) => {
  const maya = await signedIn(browser, 'usr_maya');
  const arun = await signedIn(browser, 'usr_arun');
  const id = await createShared(maya, 'Access test');
  await arun.goto(`/documents/${id}`);
  await expect(arun.locator('.toolbar-wrap')).toBeVisible();

  await maya.request.post(`/api/documents/${id}/shares`, { data: { userId: 'usr_arun', role: 'viewer' } });
  await expect(arun.locator('.viewer-banner')).toBeVisible();
  await expect(editorOf(arun)).toHaveAttribute('contenteditable', 'false');

  await maya.request.delete(`/api/documents/${id}`);
  await expect(arun.getByRole('heading', { name: 'You can no longer open this document' })).toBeVisible();
});

test('adds a picture, a table and an outline, and restores an earlier version', async ({ browser }) => {
  const page = await signedIn(browser, 'usr_maya');
  const id = await createShared(page, 'Rich content');
  await page.goto(`/documents/${id}`);
  await editorOf(page).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('## Budget');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('navigation', { name: 'Document outline' })).toContainText('Budget');

  await page.getByLabel('Choose pictures to add').setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: PIXEL });
  const picture = editorOf(page).locator('img[alt="dot"]');
  await expect(picture).toBeVisible();
  expect(await picture.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1);

  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Insert table' }).click();
  await page.keyboard.type('Cost');
  await expect.poll(() => contentOf(page, id)).toMatch(/<img[^>]+\/api\/attachments\/[\s\S]*<th[^>]*><p>Cost/);

  await page.getByRole('button', { name: 'More document actions' }).click();
  await page.getByRole('menuitem', { name: 'Version history' }).click();
  await page.locator('.history-item').last().click();
  await expect(page.locator('.history-preview')).toContainText('Shared start');
  await page.getByRole('button', { name: 'Restore this version' }).click();
  await expect(editorOf(page)).not.toContainText('Budget');
  await expect.poll(() => contentOf(page, id)).toBe('<p>Shared start</p>');
});
