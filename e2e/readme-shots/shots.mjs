// Takes every screenshot in the README, from the workspace seed.mjs made.
// 1600×1000 at 2× for desktop, an iPhone-sized 390×844 at 3× for phone.
//
//   BASE=http://localhost:8097 node readme-shots/shots.mjs
import { chromium } from 'playwright';
import { zipSync } from '../../server/src/zip.js';

const BASE = process.env.BASE || 'http://localhost:8097';
const OUT = new URL('../../assets/screenshots/', import.meta.url).pathname;

// Home greets by time of day; pick the zone where it is mid-morning now, so
// the shots never say "Still up, Maya".
const offset = ((10 - new Date().getUTCHours() + 36) % 24) - 12;
const timezoneId = offset >= 0 ? `Etc/GMT-${offset}` : `Etc/GMT+${-offset}`;

const browser = await chromium.launch();
async function signedIn(opts) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', timezoneId, colorScheme: 'light', ...opts });
  const r = await ctx.request.post(`${BASE}/api/auth/login`, { data: { username: 'maya', password: 'readme-demo-1' } });
  if (!r.ok()) throw new Error(`login ${r.status()} — run seed.mjs first`);
  return ctx;
}
const desktop = () => signedIn({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
const phone = () => signedIn({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });

const ctx = await desktop();
const docs = await (await ctx.request.get(`${BASE}/api/docs`)).json();
const projects = await (await ctx.request.get(`${BASE}/api/projects`)).json();
const launch = (docs.docs ?? docs).find((d) => d.title.startsWith('Launch plan')).id;
const incident = (docs.docs ?? docs).find((d) => d.title.startsWith('Incident review')).id;
const website = (projects.projects ?? projects).find((p) => p.name === 'Website relaunch').id;

const settle = (page, ms = 1500) => page.waitForLoadState('networkidle').then(() => page.waitForTimeout(ms));
const shot = (page, name) => page.screenshot({ path: OUT + name + '.png' });
async function openDoc(page, id = launch) {
  await page.goto(`${BASE}/d/${id}`);
  await page.waitForSelector('affine-paragraph', { timeout: 60000 });
  await settle(page);
  // No caret blinking in the middle of the title.
  await page.evaluate(() => document.activeElement?.blur?.());
}

const page = await ctx.newPage();

await page.goto(BASE + '/');
await settle(page);
await shot(page, 'home');

async function captureWorkflows(target, name) {
  await target.locator('aside').getByRole('button', { name: 'Workflows', exact: true }).click();
  await target.getByText('Finish the progress bar', { exact: true }).waitFor();
  await settle(target, 300);
  await shot(target, name);
}
await captureWorkflows(page, 'workflows');
await page.goto(BASE + '/');
await settle(page, 300);

await page.getByRole('button', { name: 'Import', exact: true }).first().click();
const picker = page.waitForEvent('filechooser');
await page.getByRole('button', { name: /^Notion/ }).click();
await (await picker).setFiles({ name: 'Research.zip', mimeType: 'application/zip', buffer: zipSync([
  { name: 'Research.md', data: '# Research\n\n[Interviews](Interviews.csv)' },
  { name: 'Interviews.csv', data: 'Name,Team,Status\nOnboarding,Product,Planned\nFirst impressions,Design,Done' },
  { name: 'Interviews/Onboarding.md', data: 'Discuss the first week.' },
  { name: 'Interviews/First impressions.md', data: 'Review the new home page.' },
]) });
await page.getByRole('button', { name: 'Share with team' }).waitFor();
await settle(page, 300);
await shot(page, 'notion-preview');
await page.getByRole('button', { name: 'Cancel', exact: true }).click();

await page.getByRole('button', { name: /^Inbox/ }).click();
await settle(page, 800);
await shot(page, 'inbox');
await page.keyboard.press('Escape');

await page.getByRole('button', { name: 'Settings' }).click();
await page.getByRole('button', { name: 'Members' }).click();
await settle(page, 600);
await page.locator('div').filter({ hasText: /^Ravi Menon/ }).locator('xpath=ancestor::*[.//button][1]').getByRole('button').last().click();
await page.waitForTimeout(500);
await shot(page, 'ai-governance');
await page.keyboard.press('Escape');
await page.keyboard.press('Escape');

for (const view of ['Board', 'Table', 'Gantt', 'Calendar']) {
  await page.goto(`${BASE}/db/${website}`);
  await settle(page, 800);
  // A new database starts with Board and Table; the rest are added from "+".
  if (!await page.getByRole('button', { name: view, exact: true }).count()) {
    await page.getByRole('button', { name: 'Add a view' }).click();
    await page.getByRole('menuitem', { name: view, exact: true }).click();
    await settle(page, 800);
  } else await page.getByRole('button', { name: view, exact: true }).first().click();
  // Clicking the view already open drops its menu down.
  await page.keyboard.press('Escape');
  await settle(page);
  await page.evaluate(() => document.activeElement?.blur?.());
  // Days opens on the start of the project, a month of empty columns ago.
  if (view === 'Gantt') { await page.getByText('Weeks', { exact: true }).click(); await settle(page, 800); }
  await shot(page, view.toLowerCase());
}

await openDoc(page);
await page.getByRole('button', { name: /^Comments/ }).click();
await settle(page, 800);
await shot(page, 'doc-comments');

// An agent's edits, waiting beside the page for a person to decide.
await openDoc(page, incident);
await shot(page, 'ai-approval');

// A retro board with a few stickies on it. Made here, not in the seed: a
// canvas is drawn by the editor.
const retro = await (await ctx.request.post(`${BASE}/api/docs`, { data: { title: 'Sprint 1 retro', icon: '🪴', content: '' } })).json();
await openDoc(page, retro.id ?? retro.doc.id);
await page.getByRole('radio', { name: /Edgeless/ }).or(page.getByRole('button', { name: /^Edgeless$/ })).first().click();
await settle(page);
await page.getByRole('button', { name: /^Add a board/ }).click();
await page.getByText(/^Retro —/).first().click();
await settle(page);
for (const [starter, text] of [
  ['What went well?', 'Content freeze landed on the day'],
  ['What could have gone better?', 'Tokens reached the app a week late'],
  ['Who does what, by when?', 'Maya walks the redirect map with search on Thursday'],
]) {
  // By position: the canvas takes the clicks, not the text under it.
  const box = await page.getByText(starter).boundingBox();
  await page.mouse.dblclick(box.x + 20, box.y + box.height / 2);
  await page.waitForTimeout(400);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(text);
}
// The empty strip between two columns: nothing stays selected.
await page.mouse.click(730, 600);
await settle(page);
await shot(page, 'canvas');
await ctx.close();

const dark = await signedIn({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2, colorScheme: 'dark' });
const darkPage = await dark.newPage();
await openDoc(darkPage);
if (!(await darkPage.evaluate(() => document.documentElement.classList.contains('dark') || document.documentElement.dataset.theme === 'dark'))) {
  await darkPage.getByRole('button', { name: 'Dark mode' }).click();
  await settle(darkPage, 800);
}
await shot(darkPage, 'doc-dark');
await dark.close();

const mobile = await phone();
const mobilePage = await mobile.newPage();
await openDoc(mobilePage);
await shot(mobilePage, 'mobile-doc');
await mobilePage.goto(BASE + '/');
await settle(mobilePage);
await shot(mobilePage, 'mobile-home');
await mobilePage.getByRole('button', { name: 'More', exact: true }).tap();
await captureWorkflows(mobilePage, 'mobile-workflows');
await mobile.close();

await browser.close();
console.log('wrote', OUT);
