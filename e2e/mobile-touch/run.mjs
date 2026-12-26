// Run against the disposable local server after workspace-start/run.mjs.
// Chromium's touch protocol supplies actual swipe gestures, not mouse drags.
import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';

const baseURL = process.env.BASE;
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname));
const safari = process.env.BROWSER === 'webkit';
const browser = await (safari ? webkit : chromium).launch();
const page = await browser.newPage({
  ...devices[safari ? 'iPhone 13' : 'Pixel 7'], baseURL, serviceWorkers: 'block',
});
page.setDefaultTimeout(7000);
const tap = name => page.getByRole('button', { name, exact: true }).first().tap();
const check = async (name, run) => {
  try { await run(); console.log('PASS', name); }
  catch (e) { console.log('FAIL', name, e.message.split('\n')[0]); process.exitCode = 1; }
};
try {
  const login = await page.request.post('/api/auth/login', { data: {
    username: process.env.E2E_USER || 'demo', password: process.env.E2E_PASSWORD || 'workspace-start-test',
  } });
  assert.ok(login.ok());
  const doc = await page.request.post('/api/docs', { data: {
    title: 'Touch gestures', content: Array.from({ length: 42 }, (_, i) =>
      `| Row ${i} | Two | Three | Four | Five |`).join('\n'),
  } });
  assert.ok(doc.ok());
  const path = '/d/' + (await doc.json()).id;
  const table = page.locator('affine-table').first();
  const open = async () => {
    await page.goto(path);
    await table.locator('td').first().waitFor({timeout: 20000});
    await page.evaluate(() => document.fonts.ready);
  };
  await open();
  await check('Settings releases navigation and scroll lock', async () => {
    for (let i = 0; i < 2; i++) {
      await tap('Menu');
      await tap('Settings');
      await tap('Close settings');
      await page.getByRole('dialog', { name: 'Settings' }).waitFor({state:'detached'});
      const count = await page.locator('[role=dialog]').count();
      assert.equal(count, 0, `${count} dialog(s) still blocking the document`);
      await page.waitForFunction(() => !document.body.hasAttribute('data-scroll-locked'));
    }
    await tap('Tasks');
    await table.waitFor({state:'detached'});
  });
  await open();
  await check('Menu opens Workflows and releases the drawer', async () => {
    await tap('Menu');
    await tap('Workflows');
    await page.getByRole('heading', { name: 'Existing automations' }).waitFor();
    await page.waitForFunction(() => !document.body.hasAttribute('data-scroll-locked'));
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  });
  await open();
  await check('create a workflow, open it and edit an automation by touch', async () => {
    await tap('Menu');
    await tap('Workflows');
    await page.getByRole('button', { name: /Start a workflow/ }).tap();
    await page.getByLabel('Project name').fill('Mobile launch');
    await tap('Create workflow');
    await tap('Open project');
    await tap('Database settings');
    await page.getByText('Automations…', { exact: true }).tap();
    await tap('New rule');
    const trigger = page.getByLabel('Trigger', { exact: true });
    await trigger.selectOption('stale:');
    const days = page.getByLabel('Days without a change');
    await days.fill('400');
    await days.blur();
    await page.getByRole('button', {name: 'New rule'}).waitFor();
    assert.equal(await days.inputValue(), '365');
    assert.ok(await trigger.evaluate(el => el.getBoundingClientRect().right <= innerWidth));
    await page.keyboard.press('Escape');
  });
  await open();
  const handle = table.locator('[data-drag-row-id]').nth(2);
  const cell = table.locator('tr').nth(2).locator('td').first();
  const menu = page.locator('mobile-menu');
  const tapCenter = async locator => {
    const r = await locator.boundingBox();
    await page.touchscreen.tap(r.x + r.width/2, r.y + r.height/2);
  };
  await check('invisible row and column handles ignore taps', async () => {
    for (const h of [handle, table.locator('[data-drag-column-id]').nth(1)]) {
      await tapCenter(h);
      await page.waitForTimeout(250);
      assert.equal(await menu.count(), 0, 'hidden handle opened a full-screen menu');
    }
  });
  await open();
  await check('visible table options open, cover the page and dismiss', async () => {
    await cell.tap();
    await page.waitForFunction(el => getComputedStyle(el).opacity === '1', await handle.elementHandle());
    await tapCenter(handle);
    await menu.waitFor();
    const bg = await menu.evaluate(el => getComputedStyle(el).backgroundColor);
    assert.notEqual(bg, 'rgba(0, 0, 0, 0)', 'table menu is transparent');
    await menu.getByText('Done', { exact: true }).tap();
    await menu.waitFor({state:'detached'});
  });
  if (!safari) await check('scroll vertically and horizontally from a table cell', async () => {
    const session = await page.context().newCDPSession(page);
    async function swipe(dx, dy) {
      const r = await cell.boundingBox();
      const touch = (type, t) => session.send('Input.dispatchTouchEvent', {
        type, touchPoints: type === 'touchEnd' ? [] : [{x:r.x+90+t*dx, y:r.y+20+t*dy}],
      });
      await touch('touchStart', 0);
      for (let i=1; i<=10; i++) {
        await touch('touchMove', i/10);
        await page.waitForTimeout(28);
      }
      await touch('touchEnd', 1);
      await page.waitForTimeout(300);
    }
    const start = await cell.boundingBox();
    await swipe(0,-145);
    assert.ok((await cell.boundingBox()).y < start.y-80, 'vertical swipe blocked');
    await swipe(-84,0);
    assert.ok((await cell.boundingBox()).x < start.x-35, 'horizontal swipe blocked');
    assert.equal(await menu.count(), 0);
  });
} finally { await browser.close(); }
