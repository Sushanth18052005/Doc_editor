// Usage: BASE_URL=http://localhost:3000 node scripts/capture-screenshots.mjs
// Creates a sample document in that database, so point it at a local copy, not the live site.
import { mkdirSync } from 'node:fs';

import { chromium } from '@playwright/test';

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const OUT = process.env.OUT_DIR || 'docs/screenshots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const open = async (userId, viewport = { width: 1440, height: 900 }) => {
  const page = await (await browser.newContext({ viewport })).newPage();
  if (userId) await page.request.post(`${BASE}/api/auth/login`, { data: { userId } });
  return page;
};
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` });

const guest = await open();
await guest.goto(`${BASE}/login`);
await guest.waitForTimeout(3500);
await shot(guest, '01-login');

const maya = await open('usr_maya');
const arun = await open('usr_arun');
const editor = (page) => page.getByTestId('doc-editor');
await Promise.all([maya, arun].map((page) => page.goto(`${BASE}/documents/doc_launch_brief`)));
await editor(arun).locator('ol li').first().click();
await arun.keyboard.press('End');
await arun.keyboard.type(' Kite & Co. said yes.', { delay: 25 });
await maya.locator('.caret-flag').waitFor();
await maya.waitForTimeout(400);
await shot(maya, '02-editing-together');

await maya.getByRole('button', { name: 'Share document' }).click();
await maya.waitForTimeout(400);
await shot(maya, '03-share');
await maya.getByRole('button', { name: 'Done' }).click();
await maya.goto(`${BASE}/`);
await maya.getByText('Arun is in here').waitFor();
await shot(maya, '04-documents');

const sofia = await open('usr_sofia');
await sofia.goto(`${BASE}/documents/doc_launch_brief`);
await sofia.locator('.caret-flag, .outline-item').first().waitFor();
await shot(sofia, '05-view-only');

const phone = await open('usr_maya', { width: 390, height: 844 });
await phone.goto(`${BASE}/`);
await shot(phone, '06-phone-documents');
await phone.goto(`${BASE}/documents/doc_launch_brief`);
await phone.locator('.tool').first().waitFor();
await phone.waitForTimeout(900);
await shot(phone, '07-phone-editor');
await browser.close();
