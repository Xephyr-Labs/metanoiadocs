import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { randomUUID } from 'node:crypto';

const baseURL = process.env.BASE;
assert.ok(['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname) && process.env.DISPOSABLE === 'yes');
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(12000);
  const api = page.request;
  const account = {
    name: 'Reviewer',
    username: process.env.E2E_USER || 'reviewer',
    email: 'reviewer@example.test',
    password: process.env.E2E_PASSWORD || randomUUID(),
  };
  if (!process.env.E2E_USER) await api.post('/api/setup', { data: account });
  assert.ok((await api.post('/api/auth/login', { data: account })).ok());
  const post = async (url, data) => {
    const res = await api.post(url, { data });
    assert.ok(res.ok(), await res.text());
    return res.json();
  };
  const doc = await post('/api/docs', {
    title: 'Private launch notes',
    visibility: 'private',
    content: 'Internal pilot lasts 14 days.',
  });
  const project = await post('/api/projects', { name: 'Launch', docId: doc.id });
  const task = await post('/api/tasks', { projectId: project.id, title: 'Offer 14 days' });
  const path = '/api/projects/' + project.id + '/decisions';
  const read = async () => (await api.get(path)).json();
  const projectURL = '/db/' + project.id + '?decisions=1';
  await page.goto(projectURL);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const fill = (name, val) => page.locator('[name="' + name + '"]').fill(val);
  await fill('previous', '14 days');
  await fill('current', '30 days');
  await fill('rationale', 'Give people time to try the product');
  await button('Approve and check').click();
  await button('Update title').waitFor();
  const [d] = (await read()).decisions;
  const version = { id: d.id, revision: d.revision };
  assert.equal(d.impacts.length, 2);
  assert.ok(await page.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  if (process.env.SHOT) await page.screenshot({path:process.env.SHOT});
  await button('Check a plan').click();
  await fill('plan', 'Allow 14 days');
  await button('Check plan').click();
  await page.getByText('1 possible conflict').waitFor();
  await button('Handover').click();
  const [download] = await Promise.all([page.waitForEvent('download'), button('Download Markdown').click()]);
  const md = await (await import('node:fs/promises')).readFile(await download.path(), 'utf8');
  assert.match(md, /30 days/);
  assert.doesNotMatch(md, /Private launch|Internal pilot/);
  await button('Review').click();
  const evidence = await (await api.get('/api/search?q=days&decisions=1')).json();
  assert.ok(evidence.some((i) => i.kind === 'decision' && i.id === d.id && i.snippet.includes('30 days')));
  await post(path, {
    ...version,
    action: 'check',
    question: 'Private wording?',
    expected: 'Internal pilot',
    pageId: doc.id,
  });
  assert.equal((await read()).decisions[0].checks[0].passed, true);
  const item = d.impacts.find((i) => i.kind === 'page');
  await post(path, { ...version, action: 'suggest', targetId: doc.id, excerpt: item.excerpt });
  const target = { targetId: task.id, title: task.title };
  await post(path, { ...version, ...target, action: 'except', reason: 'Legacy' });
  assert.equal((await read()).decisions[0].impacts.find((i) => i.kind === 'task').exception, 'Legacy');
  await post(path, { ...version, ...target, action: 'restore' });
  const repair = { ...version, ...target, action: 'repair', replacement: 'Offer 30 days' };
  const race = await Promise.all([1, 2].map(() => api.post(path, { data: repair })));
  assert.deepEqual(race.map((r) => r.status()).sort(), [200, 409]);
  assert.match((await read()).tasks[0].title, /^[A-Z0-9]+-1: Offer 30 days$/);
  await post(path, { ...version, action: 'check', question: 'Trial length?', expected: '30 days' });
  await post(path, { ...version, action: 'evidence', label: 'Staging', reference: 'build 123', result: 'pass' });
  assert.ok((await read()).decisions[0].checks[1].passed);
  await post(path, {
    ...version,
    action: 'approve',
    previous: '30 days',
    current: '60 days',
    rationale: 'Extended pilot',
  });
  const revised = (await read()).decisions[0];
  assert.equal(revised.history[0].current, '30 days');
  assert.equal(revised.evidence[0].revision, 1);
  assert.equal(revised.checks[1].passed, false);
  assert.equal((await api.post(path, { data: { ...version, action: 'retire' } })).status(), 409);
  await page.addInitScript(() => {
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer?.getChannelData(0).some(v => Math.abs(v) > 0.001)) window.heardBriefing = true;
      return start.apply(this,args);
    };
  });
  await page.goto('/');
  await button('Listen to briefing').click();
  await page.waitForFunction(()=>window.heardBriefing,undefined,{timeout:30000});
  await button('Stop').click();
  console.log('PASS briefing produced non-silent audio and stopped');

  await page
    .getByRole('region', { name: 'Personal briefing' })
    .getByText('60 days', { exact: true })
    .first()
    .click();
  await page.getByRole('dialog').getByText('Affected work').waitFor();
  console.log(
    'PASS mobile review, plan, private handover exclusion, inline suggestion, exception, concurrent repair, revision, regression, briefing',
  );
} finally {
  await browser.close();
}
