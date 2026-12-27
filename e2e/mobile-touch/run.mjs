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
const tap = name => (name === 'More' ? page.getByRole('navigation', { name: 'Main' }) : page).getByRole('button', { name, exact: true }).first().tap();
const check = async (name, run) => {
  try { await run(); console.log('PASS', name); }
  catch (e) { console.log('FAIL', name, e.message.split('\n').slice(0, 6).join(' ')); process.exitCode = 1; }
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
  const fullScreen = () => page.waitForFunction(() => {
    const rect = document.querySelector('[data-modal-panel]')?.getBoundingClientRect();
    return rect && Math.abs(rect.left) < 1 && Math.abs(rect.width - innerWidth) < 1
      && Math.abs(rect.height - innerHeight) < 1;
  });
  await open();
  await check('More and Create close before leaving the document', async () => {
    await tap('More');
    await fullScreen();
    const more = page.getByRole('dialog', { name: 'More' });
    assert.equal(await more.getByRole('button', { name: /^(Home|Docs|Tasks|Inbox)$/ }).count(), 0);
    await page.goBack();
    await more.waitFor({ state: 'detached' });
    await tap('Create');
    await tap('From a template');
    await page.getByRole('button', { name: 'Back to Create' }).waitFor();
    await page.goBack();
    await page.getByRole('button', { name: 'From a template' }).waitFor();
    await page.goBack();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    assert.equal(new URL(page.url()).pathname, path);
  });
  await check('Create opens the saved page and Back returns to Docs', async () => {
    await page.goto('/?view=docs');
    await tap('Create');
    const saved = page.waitForResponse(r => new URL(r.url()).pathname === '/api/docs' && r.request().method() === 'POST');
    await tap('Page');
    const {id} = await (await saved).json();
    await page.waitForURL('**/d/' + id);
    await page.getByRole('dialog').waitFor({state: 'detached'});
    await page.getByRole('button', {name:'Page actions', exact:true}).waitFor();
    assert.equal(new URL(page.url()).pathname, '/d/' + id);
    await tap('Back');
    await page.getByLabel('Filter documents').waitFor();
  });
  await check('Tasks opens Projects and browser Back restores Tasks', async () => {
    await page.goto('/');
    await tap('Tasks');
    await tap('Projects');
    await tap('New project');
    const input = page.getByLabel('New project name');
    await input.fill('Touch project');
    await input.press('Enter');
    await page.waitForURL('**/db/**');
    await tap('Back');
    await page.getByRole('heading', { name: 'All projects' }).waitFor();
    await page.goBack();
    await page.getByRole('heading', { name: 'Tasks', exact: true }).waitFor();
    assert.equal(new URL(page.url()).search, '?view=tasks');
    await tap('Create');
    await tap('Task');
    await page.getByRole('button', { name: 'Add task' }).waitFor();
    await page.keyboard.press('Escape');
  });
  await check('Docs restores scroll and a direct child link goes up twice', async () => {
    const rows = await (await page.request.get('/api/docs')).json();
    const target = rows.find(row => '/d/' + row.id === path);
    const parent = rows.find(row => row.id !== target.id);
    const docs = Array.from({length: 30}, (_, i) => ({
      ...target, id: i === 18 ? target.id : 'fixture-' + i,
      title: 'Navigation ' + String(i).padStart(2, '0'),
      parent_id: i === 18 ? parent.id : null,
      updated_at: new Date(Date.now() - i * 60000).toISOString(),
    }));
    await page.route('**/api/docs', route => route.fulfill({json: [...docs, parent]}));
    try {
      await page.goto('/?view=docs');
      const filter = page.getByLabel('Filter documents');
      await filter.fill('Navigation');
      await filter.blur();
      const row = page.getByText('Navigation 18', {exact:true});
      await row.evaluate(el => el.scrollIntoView({block:'center'}));
      const top = () => page.locator('[data-view-scroll]').evaluate(el => el.scrollTop);
      const saved = await top();
      assert.ok(saved > 0);
      await row.tap();
      await table.locator('td').first().waitFor({timeout:20000});
      await tap('Back');
      await row.waitFor();
      assert.equal(await filter.inputValue(), 'Navigation');
      await page.waitForFunction(y => Math.abs(document.querySelector('[data-view-scroll]').scrollTop - y) < 2, saved);
      await open();
      await tap('Back');
      await page.waitForURL('**/d/' + parent.id);
      await tap('Back');
      await row.waitFor();
    } finally {
      await page.unroute('**/api/docs');
    }
  });
  await open();
  await check('Settings sections open full screen and return to the list', async () => {
    await tap('More');
    await tap('Settings');
    await fullScreen();
    await tap('Preferences');
    const toggle = page.getByRole('switch').first();
    await toggle.waitFor();
    const box = await toggle.boundingBox();
    assert.ok(box.width > box.height, 'Switch track is stretched vertically');
    await tap('Back to settings');
    await tap('Preferences');
    await page.keyboard.press('Escape');
    await page.getByRole('button', {name: 'Preferences', exact: true}).waitFor();
    await tap('Close settings');
  });
  await check('Inbox filters and notification actions fit the phone', async () => {
    const shared = {actor_name: 'Alex', created_at: new Date().toISOString()};
    await page.route('**/api/inbox', route => route.fulfill({json: [
      {...shared, id: 'one', kind: 'mention', doc_id: 'doc', doc_title: 'Release', comment_id: 'comment', body: 'Please review'},
      {...shared, id: 'two', kind: 'assigned', task_id: 'task', task_title: 'Prepare slides'},
    ]}));
    await page.route('**/api/inbox/*/action', route => route.fulfill({json: {ok: true}}));
    try {
      await open();
      await tap('Inbox');
      await fullScreen();
      const filters = page.getByRole('group', {name: 'Filter inbox'});
      const rows = page.locator('[data-inbox-open]');
      await rows.nth(1).waitFor();
      await filters.getByText('Tasks').tap();
      await rows.getByText('Prepare slides').waitFor();
      assert.equal(await rows.count(), 1);
      await filters.getByText('Mentions').tap();
      await rows.getByText('Please review').waitFor();
      const menu = page.getByRole('button', {name: 'Notification actions'});
      assert.equal((await menu.boundingBox()).width, 44);
      await menu.tap();
      await page.getByRole('menuitem', {name:'Reply'}).tap();
      await page.getByRole('textbox', {name:'Reply to comment'}).waitFor();
      await menu.tap();
      await page.getByRole('menuitem', {name:'Archive'}).tap();
      await tap('Undo');
      await rows.getByText('Please review').waitFor();
      await tap('Close inbox');
      await page.waitForFunction(() => !document.body.hasAttribute('data-scroll-locked'));
    } finally {
      await page.unroute('**/api/inbox');
      await page.unroute('**/api/inbox/*/action');
    }
  });
  await open();
  await check('Settings releases navigation and scroll lock', async () => {
    for (let i = 0; i < 2; i++) {
      await tap('More');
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
  await check('More opens Workflows and releases the drawer', async () => {
    await tap('More');
    await tap('Workflows');
    await page.getByRole('heading', { name: 'Existing automations' }).waitFor();
    await page.waitForFunction(() => !document.body.hasAttribute('data-scroll-locked'));
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  });
  await open();
  await check('create a workflow, open it and edit an automation by touch', async () => {
    await tap('More');
    await tap('Workflows');
    await page.getByRole('dialog', { name: 'More' }).waitFor({state: 'detached'});
    await page.getByRole('heading', { name: 'Existing automations' }).waitFor();
    await page.getByRole('button', { name: /Start a workflow/ }).tap();
    await page.getByLabel('Project name').fill('Mobile launch');
    await tap('Create workflow');
    await page.getByText('Workflow ready', { exact: true }).waitFor();
    await tap('Open project');
    await page.waitForURL('**/db/**');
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
