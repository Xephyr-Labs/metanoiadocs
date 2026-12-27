import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { chromium } from 'playwright';
import { zipSync } from '../../server/src/zip.js';
import { Client } from '../../server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import { StreamableHTTPClientTransport } from '../../server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/streamableHttp.js';

const base = process.env.BASE;
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ baseURL: base });
  page.setDefaultTimeout(10000);
  const api = page.request;
  const account = { name: 'Demo', username: 'demo', email: 'demo@example.com', password: 'workspace-start-test' };
  if (process.env.E2E_USER) {
    account.username = process.env.E2E_USER;
    account.password = process.env.E2E_PASSWORD;
  } else await api.post('/api/setup', { data: account });
  assert.ok((await api.post('/api/auth/login', { data: account })).ok());
  await page.goto('/');
  await page.getByRole('button', { name: /Start a workflow/ }).click();
  await page.getByRole('region', { name: 'Start a workflow' }).getByText('Research sprint', { exact: true }).click();
  await page.locator('ol').getByText('Recruit participants').waitFor();
  await page.getByLabel('Project name').fill('Customer interviews');
  const created = page.waitForResponse(r => r.url().endsWith('/research/use'));
  await page.getByRole('button', { name: 'Create workflow' }).click();
  const { projectId, milestoneIds } = await (await created).json();
  await page.getByText('Workflow ready').waitFor();
  const tasks = async id => (await api.get('/api/projects/' + id + '/tasks')).json();
  const milestones = await tasks(projectId);
  assert.equal(milestones.length, 3);
  assert.ok(milestones.every(t => t.milestone && milestoneIds.includes(t.id)));
  const button = name => page.getByRole('button', { name, exact: true });
  await button('Open project').click();
  await button('Database settings').waitFor();
  console.log('PASS Open project without reload and three milestones');
  await page.locator('aside').getByRole('button', { name: 'Home', exact: true }).click();

  await page.getByRole('button', { name: 'Import', exact: true }).first().click();
  const before = new Set((await (await api.get('/api/projects')).json()).map(p => p.id));
  const picker = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /^Notion/ }).click();
  const archive = { name: 'Notion.zip', mimeType: 'application/zip', buffer: zipSync([
    { name: 'Overview.md', data: '# Overview\n\n[Research](Research.csv)' },
    { name: 'Research/Interview.md', data: '# Interview\n\nNotes from the interview' },
    { name: 'Research.csv', data: 'Name,Area\nInterview,Design\nReview,Marketing' },
  ]) };
  await (await picker).setFiles(archive);
  await button('Cancel').click();
  await page.getByRole('button', { name: 'Import', exact: true }).first().click();
  const retry = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /^Notion/ }).click();
  await (await retry).setFiles(archive);
  await page.getByText('Row titles from Name').waitFor();
  assert.equal((await (await api.get('/api/projects')).json()).length, before.size);
  const upload = page.waitForResponse(r => r.url().includes("/docs/import-archive") && !r.url().includes("preview=1"));
  assert.equal(await button('Share with team').isDisabled(), true);
  await page.getByRole('checkbox', { name: /^Share all listed pages/ }).check();
  await button('Share with team').click();
  const response = await upload;
  const result = await response.json();
  assert.equal(response.status(), 200, result.error);
  assert.equal(result.summary.rows, 2);
  const projects = await (await api.get('/api/projects')).json();
  const imported = await tasks(projects.find(p => !before.has(p.id) && p.name === 'Research').id);
  assert.equal(imported.length, 2);
  assert.ok(imported.find(t => t.title === 'Interview').doc_id);
  assert.ok(Object.values(imported.find(t => t.title === 'Interview').props).includes('Design'));
  const interview = imported.find(t => t.title === 'Interview');
  const search = async () => (await api.get('/api/search?q=Interview')).json();
  assert.ok((await search()).some(hit => hit.id === interview.id));
  await button('Import').first().click();
  const repeatPicker = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /^Notion/ }).click();
  await (await repeatPicker).setFiles(archive);
  await button('Undo import').waitFor();
  assert.equal(await button('Share with team').count(), 0);
  const undo = page.waitForResponse(r => r.url().endsWith('/notion-imports/' + result.importId + '/undo'));
  await button('Undo import').click();
  assert.equal((await undo).status(), 200);
  assert.equal((await search()).some(hit => hit.id === interview.id || hit.id === interview.doc_id), false);
  assert.equal((await (await api.get('/api/projects')).json()).length, before.size);
  console.log('PASS Notion private preview, cancel, explicit share, linked rows, duplicate, undo and search removal');

  await page.goto('/db/' + projectId);
  await page.getByText('Table', { exact: true }).first().click();
  const cells = page.locator('.mn-task-grid [data-grid-cell]');
  await cells.first().focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await page.evaluate(() => [document.activeElement.parentNode.rowIndex, document.activeElement.cellIndex]), [2, 1]);
  await page.keyboard.press('Home');
  await page.keyboard.press('F2');
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'TEXTAREA');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.cellIndex), 0);
  console.log('PASS table navigation, edit and cancel');

  await page.getByRole('button', { name: 'Database settings', exact: true }).click();
  await page.getByText('Automations…', { exact: true }).click();
  await page.getByRole('button', { name: 'New rule' }).click();
  const patch = async edit => {
    const response = page.waitForResponse(r => r.request().method() === 'PATCH' && r.url().includes('/automations/'));
    await edit();
    const saved = await response;
    assert.ok(saved.ok());
    return saved.json();
  };
  const name = 'Set progress ' + projectId.slice(0, 8);
  const input = page.getByLabel('Rule name');
  await input.fill(name);
  await patch(() => input.blur());
  const rule = await patch(() => page.getByLabel('Trigger', { exact: true }).selectOption('created:'));
  assert.equal(rule.trigger_kind, 'created');
  const checkProgress = async expected => {
    const response = await api.post('/api/tasks', { data: { projectId, title: 'Check progress ' + expected } });
    assert.ok(response.ok());
    const task = await response.json();
    assert.equal((await tasks(projectId)).find(t => t.id === task.id).progress, expected);
  };
  await checkProgress(100);
  const toggle = page.getByLabel(name + ' enabled');
  await patch(() => toggle.click());
  await checkProgress(0);
  await patch(() => toggle.click());
  await checkProgress(100);
  console.log('PASS created trigger saved and task progress 100 → 0 → 100 across active, paused and resumed rules');

  await button('New rule').waitFor();
  await page.keyboard.press('Escape');
  const workflows = page.locator('aside').getByRole('button', { name: 'Workflows', exact: true });
  const requests = [];
  const countRules = req => {
    if (/\/(automation-summary|automations)$/.test(req.url())) requests.push(req.url());
  };
  page.on('request', countRules);
  await workflows.click();
  const listed = page.getByRole('listitem').filter({ hasText: name });
  await listed.getByText('Task created · 1 action').waitFor();
  await listed.getByText('Active', { exact: true }).waitFor();
  page.off('request', countRules);
  assert.equal(requests.length, 1);
  assert.ok(requests[0].endsWith('/api/automation-summary'));
  console.log('PASS Workflows loads all project summaries in one request');
  assert.equal(await workflows.getAttribute('aria-current'), 'page');
  await page.getByLabel('Automation project').selectOption(projectId);
  await button('Run history').click();
  await page.getByText('progress → 100').first().waitFor();
  await page.keyboard.press('Escape');
  await button('Manage rules').click();
  await button('Duplicate').click();
  const copy = page.getByLabel('Copy of ' + name + ' enabled', { exact: true });
  await copy.waitFor();
  assert.equal(await copy.getAttribute('aria-checked'), 'false');
  await button('Delete').last().click();
  await button('Delete').last().click();
  await copy.waitFor({state:'detached'});
  await page.getByLabel('Rule name').waitFor();
  await page.keyboard.press('Escape');
  console.log('PASS Workflows lists active rule, run history, paused duplicate and delete');
  await page.route('**/projects/' + projectId + '/automations', route =>
    route.fulfill({status: 503, json: {error: 'unavailable'}}));
  await button('Manage rules').click();
  await page.getByRole('alert').filter({hasText: 'Could not load automations.'}).waitFor();
  await page.unroute('**/projects/' + projectId + '/automations');
  await button('Reload').click();
  assert.equal(await page.getByLabel('Rule name').inputValue(), name);
  await page.keyboard.press('Escape');
  console.log('PASS failed automation load shows an error and reload restores saved rules');
  const duplicate = await api.post('/api/projects/' + projectId + '/automations', {data: {
    name: 'Repeated progress', trigger: 'manual', actions: [{ type: 'progress', value: 40 }, { type: 'progress', value: 80 }],
  }});
  const manual = await duplicate.json();
  const run = await api.post('/api/tasks/' + milestoneIds[0] + '/automations/' + manual.id + '/run');
  assert.ok(run.ok());
  assert.equal((await tasks(projectId)).find(t => t.id === milestoneIds[0]).progress, 80);
  console.log('PASS repeated action applies the last value once');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: /Start a workflow/ }).click();
  await page.getByRole('region', { name: 'Start a workflow' }).getByText('Content calendar', { exact: true }).click();
  assert.ok(await page.getByRole('radio', { name: 'Content calendar' }).isChecked());
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Create', exact: true }).click();
  await page.getByRole('dialog', { name: 'Create' }).getByRole('button', { name: 'Import…', exact: true }).click();
  await page.getByRole('button', { name: /^Notion/ }).waitFor();
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  console.log('PASS mobile templates and import sheet');

  const challenge = await fetch(base+'/mcp', { method: 'POST' });
  assert.equal(challenge.status, 401);
  assert.match(challenge.headers.get('www-authenticate'), /oauth-protected-resource/);
  const callback = base + '/test-callback';
  const registration = await api.post('/register', { data: { redirect_uris: [callback], token_endpoint_auth_method: 'none' } });
  assert.equal(registration.status(), 201);
  const { client_id } = await registration.json();
  const code_verifier = randomBytes(32).toString('base64url');
  const query = new URLSearchParams({ client_id, redirect_uri: callback, response_type: 'code', scope: 'read',
    code_challenge_method: 'S256', code_challenge: createHash('sha256').update(code_verifier).digest('base64url'), state: 'test' });
  await page.route(callback+'*', r => r.fulfill({ body: 'Done' }));
  async function consent(button) {
    await page.goto('/authorize?' + query);
    await page.getByRole('button', { name: button }).click();
    await page.waitForURL(callback+'*');
    const params = new URL(page.url()).searchParams;
    assert.equal(params.get('state'), 'test');
    return params;
  }
  assert.equal((await consent('Deny')).get('error'), 'access_denied');
  const code = (await consent('Allow read access')).get('code');
  assert.ok(code);
  const exchange = () => api.post('/token', { form: { code, code_verifier, client_id, redirect_uri: callback, grant_type: 'authorization_code' } });
  const invalid = await api.post('/token', { form: { code, code_verifier: 'x'.repeat(43), client_id, redirect_uri: callback, grant_type: 'authorization_code' } });
  assert.equal(invalid.status(), 400);
  const token = await exchange();
  assert.equal(token.status(), 200);
  assert.equal((await exchange()).status(), 400);
  const headers = { Authorization: 'Bearer ' + (await token.json()).access_token };
  const client = new Client({ name: 'workspace-test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', base), { requestInit: { headers } }));
  const { tools } = await client.listTools();
  assert.ok(tools.some(t => t.name === 'list_boards'));
  assert.ok(tools.every(t => /^(list_|read_|search_)/.test(t.name)));
  const boards = await client.callTool({ name: 'list_boards', arguments: {} });
  assert.match(boards.content[0].text, /Customer interviews/);
  await client.close();
  await api.post('/api/auth/logout');
  assert.equal((await fetch(base+'/mcp', { method: 'POST', headers })).status, 401);
  console.log('PASS browser consent, denial, single-use code, read-only tools and logout');
} finally { await browser.close(); }
