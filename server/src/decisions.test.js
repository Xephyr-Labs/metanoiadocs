import test from 'node:test';
import assert from 'node:assert/strict';
import { findPhrase, impactsFor, exceptionFor } from './decisions.js';

test('phrases are literal, Unicode-aware and never change parts of words', () => {
  assert.equal(findPhrase('114 days', '14 days'), null);
  assert.equal(findPhrase('caféine', 'café'), null);
  assert.equal(findPhrase('test [v1.0]!', '[v1.0]').index, 5);
  assert.equal(findPhrase('Use CAFÉ', 'café')[0], 'CAFÉ');
});
const rule = { active: { previous: '14 days', current: '30 days' }, task_id: null, exceptions: {} };
const task = { id: 'a', title: 'Test 14 DAYS', status: 'todo' };
test('task-specific rule never changes unrelated work or history', () => {
  assert.equal(impactsFor({ ...rule, task_id: 'b' }, [task], []).length, 0);
  assert.equal(impactsFor(rule, [{ ...task, status: 'done' }], []).length, 0);
  assert.equal(impactsFor(rule, [task], [])[0].proposed, 'Test 30 days');
});
test('exceptions lapse after edits and expiry', () => {
  const r = { ...rule, exceptions: { a: { title: task.title, reason: 'Legacy', expires: 200 } } };
  assert.equal(exceptionFor(r, task, 100), 'Legacy');
  assert.equal(exceptionFor(r, task, 201), null);
  assert.equal(exceptionFor(r, { ...task, title: 'Other' }, 100), null);
});

test('matches all old revisions but never re-applies a replacement inside approved text', () => {
  const r = {
    ...rule,
    active: { current: '14 days notice', previous: '14 days' },
    history: [{ previous: '7 days', current: '14 days' }],
  };
  const work = (title) => impactsFor(r, [{ ...task, title }], []);
  assert.deepEqual(work('Give 14 days notice'), []);
  assert.equal(work('Give 7 days')[0].proposed, 'Give 14 days notice');
  assert.equal(work('14 days notice, also 14 days')[0].proposed, '14 days notice, also 14 days notice');
  assert.equal(work('7 days')[0].proposed, '14 days notice');
});

import { readPublicRun } from './decision-run.js';
test('test evidence comes from the public run, with no secrets or redirects', async () => {
  const url = 'https://github.com/example/work/actions/runs/42';
  const run = {
    html_url: url,
    id: 42,
    name: 'Check onboarding',
    status: 'completed',
    conclusion: 'success',
    head_sha: 'a'.repeat(40),
    updated_at: '2026-01-01T00:00:00Z',
  };
  const request = async (path, options) => {
    assert.equal(path, 'https://api.github.com/repos/example/work/actions/runs/42');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, undefined);
    return { ok: true, json: async () => run };
  };
  assert.equal((await readPublicRun(url, request)).result, 'pass');
  run.conclusion = 'cancelled';
  await assert.rejects(readPublicRun(url, request), /completed/);
  await assert.rejects(readPublicRun(url + '?query', request), /Paste/);
  run.id = 52;
  await assert.rejects(readPublicRun(url, request), /mismatched/);
});

import express from 'express';
import { once } from 'node:events';
import { initSchema, pool } from './db.js';
import { registerDecisionRoutes } from './decisions.js';
import { needsPerson, canEdit } from './approval.js';

test(
  'only human sessions approve, private page checks stay personal, target rights and stale revision are enforced',
  {
    skip: !process.env.DECISION_TEST_DATABASE_URL,
  },
  async (t) => {
    const schema = 'rules_' + process.pid;
    pool.options.connectionString = process.env.DECISION_TEST_DATABASE_URL;
    pool.options.options = '-c search_path=' + schema + ',public';
    await pool.query('CREATE SCHEMA ' + schema);
    t.after(async () => {
      await pool.query('DROP SCHEMA ' + schema + ' CASCADE');
      await pool.end();
    });
    await initSchema();
    await pool.query(`
    INSERT INTO users (id,email) VALUES ('owner','a@example.test'),('reader','b@example.test');
    INSERT INTO projects (id) VALUES ('p'),('other');
    INSERT INTO docs (id,visibility,title,search_text) VALUES ('private','private','Secret','Private plan 14 days');
    INSERT INTO doc_access (doc_id,user_id,role) VALUES ('private','owner','owner');
    INSERT INTO tasks (id,title,project_id,doc_id) VALUES ('task','Give 14 days','p','private'),('elsewhere','14 days','other',null);
  `);
    const app = express();
    app.use(express.json());
    registerDecisionRoutes(app, {
      wrap: (fn) => (req, res, next) => fn(req, res).catch(next),
      grantOn: async (_, user) => (user === 'owner' ? 'owner' : null),
      needsPerson,
      canEdit,
      requireUser(req, res, next) {
        req.user = { id: req.headers.user, kind: req.headers.user === 'bot' ? 'agent' : 'person' };
        req.token = req.headers.token;
        next();
      },
    });
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    const call = (user, body, token = '') =>
      fetch('http://127.0.0.1:' + server.address().port + '/api/projects/p/decisions', {
        method: body ? 'POST' : 'GET',
        headers: { user, token, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    const approve = { action: 'approve', previous: '14 days', current: '30 days', rationale: 'Extend trial' };
    assert.equal((await call('bot', approve)).status, 403);
    assert.equal((await call('owner', approve, 'api')).status, 403);
    assert.equal((await call('owner', { ...approve, taskId: 'elsewhere' })).status, 409);
    const { id, revision } = await (await call('owner', approve)).json();
    assert.equal(revision, 1);
    assert.equal(
      (
        await call('owner', {
          id,
          revision,
          action: 'check',
          pageId: 'private',
          question: 'Private question',
          expected: 'plan',
        })
      ).status,
      200,
    );
    const read = async (user) => await (await call(user)).json();
    assert.equal((await read('owner')).decisions[0].checks[0].passed, true);
    assert.doesNotMatch(JSON.stringify(await read('reader')), /private|secret/i);
    const repair = {
      id,
      revision,
      action: 'repair',
      targetId: 'task',
      title: 'Give 14 days',
      replacement: 'Give 30 days',
    };
    assert.equal((await call('reader', repair)).status, 403);
    const revise = { ...approve, id, revision, previous: '30 days', current: '60 days' };
    assert.equal((await call('reader', revise)).status, 403);
    const results = await Promise.all([call('owner', revise), call('owner', revise)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    assert.equal((await call('owner', repair)).status, 409);
    assert.equal((await read('owner')).decisions[0].impacts[0].proposed, 'Give 60 days');
    await pool.query("DELETE FROM doc_access WHERE doc_id='private'");
    const report = await read('owner');
    assert.ok(report.decisions[0].checks[0].unavailable);
    assert.equal(report.pages.length, 0);
    assert.equal(report.decisions[0].impacts.length, 1);
  },
);
