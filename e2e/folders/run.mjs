// Renaming, right-clicking, picking and dragging on a folder's own page, not
// only in the sidebar.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseURL = process.env.BASE;
assert.ok(['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname));
const browser = await chromium.launch();
const page = await browser.newPage({ baseURL, viewport: { width: 1360, height: 850 } });
page.setDefaultTimeout(5000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const api = page.request;
const post = async (route, data) => {
  const r = await api.post('/api/' + route, { data });
  assert.ok(r.ok(), route + ' ' + r.status());
  return r.json();
};
const step = async (name, fn) => { await fn(); console.log('PASS ' + name); };
try {
  const account = { name: 'Demo', username: 'demo', email: 'demo@example.com', password: 'workspace-start-test' };
  if (process.env.E2E_USER) {
    account.username = process.env.E2E_USER;
    account.password = process.env.E2E_PASSWORD;
  } else await api.post('/api/setup', { data: account });
  await post('auth/login', account);
  const s = Date.now().toString().slice(-6);
  const parent = await post('folders', { name: 'Parent ' + s });
  const child = await post('folders', { name: 'Child ' + s, parentId: parent.id });
  await post('docs', { title: 'Page ' + s, folderId: parent.id });
  const nameOf = async (id) => (await (await api.get('/api/folders')).json()).find((f) => f.id === id).name;

  await page.goto('/f/' + parent.id);
  const view = page.locator('[data-view-scroll]');
  const title = view.getByRole('heading', { level: 1 });
  const row = (name) => view.getByRole('button', { name: new RegExp('^' + name) });
  const item = (name) => page.getByRole('menuitem', { name, exact: true });
  const input = view.getByLabel(/^Rename /);
  await title.getByText('Parent ' + s).waitFor();

  await step('Clicking the title renames the folder', async () => {
    await title.getByText('Parent ' + s).click();
    await input.fill('Clicked ' + s);
    await input.press('Enter');
    await title.getByText('Clicked ' + s).waitFor();
    assert.equal(await nameOf(parent.id), 'Clicked ' + s);
  });
  await step('Escape leaves the title alone', async () => {
    await title.getByText('Clicked ' + s).click();
    await input.fill('Nope');
    await input.press('Escape');
    await title.getByText('Clicked ' + s).waitFor();
    assert.equal(await nameOf(parent.id), 'Clicked ' + s);
  });
  await step('Right-clicking the title offers Rename, and the field keeps focus', async () => {
    await title.click({ button: 'right' });
    await item('Rename').click();
    await page.waitForTimeout(300);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Titled ' + s);
    await page.keyboard.press('Enter');
    await title.getByText('Titled ' + s).waitFor();
  });
  await step('Right-clicking a subfolder row renames it in place', async () => {
    await row('Child ' + s).click({ button: 'right' });
    await item('Rename').click();
    await page.waitForTimeout(300);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Kid ' + s);
    await page.keyboard.press('Enter');
    await row('Kid ' + s).waitFor();
    assert.equal(await nameOf(child.id), 'Kid ' + s);
    assert.ok(page.url().endsWith(parent.id), 'stayed on the parent');
  });
  await step('A subfolder row has the same menu on its actions button', async () => {
    await row('Kid ' + s).hover();
    await view.getByRole('button', { name: 'Actions for Kid ' + s }).click();
    await item('Delete folder').waitFor();
    await page.keyboard.press('Escape');
  });
  await step('Submenus work from a right-click', async () => {
    await row('Kid ' + s).click({ button: 'right' });
    await item('Color').hover();
    await item('Blue').click();
    await item('Color').waitFor({ state: 'detached' });
    const folders = await (await api.get('/api/folders')).json();
    assert.equal(folders.find((f) => f.id === child.id).color, 'blue');
  });
  await step('Right-clicking a page row opens its menu', async () => {
    await row('Page ' + s).click({ button: 'right' });
    await item('Move to Trash').waitFor();
    await page.keyboard.press('Escape');
  });
  await step('The sidebar menu still renames', async () => {
    const side = page.locator('aside').getByRole('treeitem').filter({ hasText: 'Titled ' + s });
    await side.hover();
    await side.getByRole('button', { name: 'Folder actions' }).click();
    await item('Rename').click();
    const field = page.locator('aside').getByLabel(/^Rename /);
    await field.fill('Side ' + s);
    await field.press('Enter');
    await title.getByText('Side ' + s).waitFor();
  });
  const docs = {};
  for (const n of ['A', 'B', 'C', 'D']) docs[n] = (await post('docs', { title: `${n} doc ${s}`, content: 'Text', folderId: n === 'D' ? null : parent.id })).id;
  const sub = (await post(`docs/${docs.D}/children`, { title: 'D sub ' + s })).id;
  const homes = async () => Object.fromEntries((await (await api.get('/api/docs')).json()).map((d) => [d.id, d]));
  const until = async (what, ok) => {
    for (let i = 0; i < 40; i++) { if (ok(await homes())) return; await page.waitForTimeout(100); }
    assert.fail(what);
  };
  await page.reload();
  await step('Dragging one page onto a subfolder row files it there', async () => {
    await row('Page ' + s).dragTo(row('Kid ' + s));
    await row('Page ' + s).waitFor({ state: 'detached' });
  });
  await step('Ctrl-click and shift-click pick pages, Escape drops them', async () => {
    await row('A doc').click({ modifiers: ['ControlOrMeta'] });
    await row('C doc').click({ modifiers: ['Shift'] });
    await page.getByText('3 selected').waitFor();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-picked.png' });
    await page.keyboard.press('Escape');
    await page.getByText('3 selected').waitFor({ state: 'detached' });
  });
  await step('Dragging one of several picked pages files them all', async () => {
    await view.getByLabel('Select A doc ' + s).check();
    await view.getByLabel('Select B doc ' + s).check();
    await row('B doc').dragTo(row('Kid ' + s));
    await until('A and B filed', (d) => d[docs.A].folder_id === child.id && d[docs.B].folder_id === child.id);
    assert.equal((await homes())[docs.C].folder_id, parent.id);
    await page.getByRole('toolbar', { name: 'Selected pages' }).waitFor({ state: 'detached' });
  });
  await step('Move to files the picked pages without a drag', async () => {
    await view.getByLabel('Select C doc ' + s).check();
    await page.getByRole('button', { name: 'Move to', exact: true }).click();
    await item('Kid ' + s).click();
    await until('C filed', (d) => d[docs.C].folder_id === child.id);
  });
  await step('From All documents onto a sidebar folder, sub-pages stay nested', async () => {
    await page.locator('aside').getByRole('button', { name: 'Docs', exact: true }).click();
    await view.getByLabel('Select D doc ' + s).check();
    await view.getByLabel('Select D sub ' + s).check();
    const side = page.locator('aside').getByRole('treeitem').filter({ hasText: 'Side ' + s });
    await row('D doc').dragTo(side);
    await until('D filed', (d) => d[docs.D].folder_id === parent.id);
    await page.waitForTimeout(300);
    assert.equal((await homes())[sub].parent_id, docs.D);
    assert.equal(await row('D doc').locator('span').first().evaluate((el) => getComputedStyle(el).opacity), '1', 'icon is back');
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-all.png' });
    await page.goBack();
  });
  await step('A group changing space asks once, and No moves nothing', async () => {
    const space = await post('spaces', { name: 'Other ' + s });
    const far = await post('folders', { name: 'Far ' + s, spaceId: space.id });
    const ids = [];
    for (const n of ['E', 'F']) ids.push((await post('docs', { title: `${n} doc ${s}`, folderId: parent.id })).id);
    await page.goto('/f/' + parent.id);
    const asked = [];
    let answer = false;
    page.on('dialog', (d) => { asked.push(d.message()); return answer ? d.accept() : d.dismiss(); });
    await view.getByLabel('Select E doc ' + s).check();
    await view.getByLabel('Select F doc ' + s).check();
    const move = async () => {
      await page.getByRole('button', { name: 'Move to', exact: true }).click();
      await item('Far ' + s).click();
    };
    await move();
    await page.waitForTimeout(500);
    assert.equal(asked.length, 1);
    assert.match(asked[0], /2 pages/);
    assert.ok(ids.every((id) => id), 'made');
    assert.equal((await homes())[ids[0]].folder_id, parent.id);
    await page.getByText('2 selected').waitFor();
    answer = true;
    await move();
    await until('E and F moved', (d) => ids.every((id) => d[id].folder_id === far.id));
    assert.equal(asked.length, 2);
  });
  await step('One refused page does not stop the others, and is reported', async () => {
    const ids = [];
    for (const n of ['G', 'H']) ids.push((await post('docs', { title: `${n} doc ${s}`, folderId: parent.id })).id);
    await page.goto('/f/' + parent.id);
    await page.route('**/api/docs/' + ids[0], (r) => (r.request().method() === 'PATCH'
      ? r.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"forbidden"}' }) : r.continue()));
    await view.getByLabel('Select G doc ' + s).check();
    await view.getByLabel('Select H doc ' + s).check();
    await row('G doc').dragTo(row('Kid ' + s));
    await page.getByText(/1 of 2 pages did not move/).waitFor();
    const d = await homes();
    assert.equal(d[ids[0]].folder_id, parent.id);
    assert.equal(d[ids[1]].folder_id, child.id);
  });
  await step('Right-clicking inside an open actions menu does not stack a second', async () => {
    await page.keyboard.press('Escape');
    await row('Kid ' + s).hover();
    await view.getByRole('button', { name: 'Actions for Kid ' + s }).click();
    const opened = await page.getByRole('menu').getAttribute('id');
    await item('Copy link').click({ button: 'right' });
    await page.waitForTimeout(300);
    const left = await page.getByRole('menu').evaluateAll((els) => els.map((el) => el.id));
    assert.deepEqual(left.filter((id) => id !== opened), [], 'no other menu');
    await page.keyboard.press('Escape');
  });
  if (process.env.SHOT) {
    await row('Kid ' + s).click({ button: 'right' });
    await page.waitForTimeout(300);
    await page.screenshot({ path: process.env.SHOT + '-menu.png' });
    await page.keyboard.press('Escape');
    await title.getByText('Side ' + s).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: process.env.SHOT + '-title.png' });
  }
  assert.deepEqual(errors, []);
} catch (e) {
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-fail.png' });
  throw e;
} finally {
  await browser.close();
}
