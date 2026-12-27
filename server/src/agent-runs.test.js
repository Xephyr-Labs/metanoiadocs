import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { initSchema, pool } from './db.js';
import { enqueueRun, obsoleteDelivery, registerAgentRoutes } from './agent-runs.js';

test('delivery comparison detects scope and revision changes without depending on order', () => {
  const a = { id: 'a', revision: 1 };
  const b = { id: 'b', revision: 2 };
  const delivery = { projectId: 'p', decisions: [a, b] };
  assert.equal(obsoleteDelivery(null, delivery), null);
  assert.equal(obsoleteDelivery(delivery, { projectId: 'p', decisions: [b, a] }), false);
  for (const decisions of [[a], [a, b, { id: 'c', revision: 1 }], [a, { ...b, revision: 3 }]]) {
    assert.equal(obsoleteDelivery(delivery, { projectId: 'p', decisions }), true);
  }
  assert.equal(obsoleteDelivery(delivery, { ...delivery, projectId: 'other' }), true);
});

// Opt in only on a disposable database. The test uses its own schema.
test('claim, result and history preserve the right rules and enforce page access', {
  skip: !process.env.AGENT_TEST_DATABASE_URL,
}, async t => {
  const schema = 'delivery_' + process.pid;
  pool.options.connectionString = process.env.AGENT_TEST_DATABASE_URL;
  pool.options.options = '-c search_path=' + schema + ',public';
  await pool.query('CREATE SCHEMA ' + schema);
  t.after(async () => {
    await pool.query('DROP SCHEMA ' + schema + ' CASCADE');
    await pool.end();
  });
  await initSchema();
  await pool.query(`
    INSERT INTO users (id,email,kind) VALUES ('bot','bot@example.test','agent'),('person','person@example.test','person');
    INSERT INTO projects (id) VALUES ('p'),('other');
    INSERT INTO docs (id,search_text,verified_by,verified_at,verify_stale_at)
      VALUES ('page','private page text','person',now(),now());
    INSERT INTO tasks (id,title,project_id,doc_id) VALUES ('work','Launch','p','page');
    INSERT INTO project_decisions (id,project_id,task_id,owner_id,revision,active) VALUES
      ('rule','p',NULL,'person',1,'{"current":"Use UTC","rationale":"Consistent time","source":"private source"}'),
      ('different','other',NULL,'person',1,'{"current":"wrong project"}'),
      ('narrow','p','another','person',1,'{"current":"wrong task"}'),
      ('except','p',NULL,'person',1,'{"current":"excepted"}');
    UPDATE project_decisions SET exceptions='{"work":{"title":"Launch","reason":"legacy","expires":9999999999999}}' WHERE id='except';
  `);
  const readers = new Set(['bot', 'person']);
  const app = express();
  app.use(express.json());
  registerAgentRoutes(app, {
    requireUser(req, res, next) {
      const user = req.headers.user || 'bot';
      req.user = { id: user, kind: ['bot', 'admin-bot'].includes(user) ? 'agent' : 'person', role: user.startsWith('admin') ? 'admin' : 'collaborator' };
      next();
    },
    wrap: fn => (req, res, next) => fn(req, res).catch(next),
    grantOn: async (docId, userId) => docId === 'page' && readers.has(userId) ? 'editor' : null,
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const next = () => fetch(base + '/agent/runs/next');
  const history = async (user = 'person') => (await fetch(base + '/tasks/work/runs', { headers: { user } })).json();
  const post = (id, action, body = {}, user = 'bot') => fetch(base + '/agent/runs/' + id + '/' + action, {
    method: 'POST', headers: { 'content-type': 'application/json', user }, body: JSON.stringify(body),
  });
  const queue = { taskId: 'work', agentId: 'bot', docId: 'page' };
  const run = await enqueueRun(queue);
  const report = body => post(run.id, 'result', body);
  const responses = await Promise.all([next(), next()]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 204]);
  const claim = await responses.find(r => r.status === 200).json();
  assert.equal(claim.page.verification.state, 'needs_review');
  assert.equal(claim.page.text, 'private page text');
  assert.deepEqual(claim.decisions, [{ id: 'rule', revision: 1, current: 'Use UTC', rationale: 'Consistent time' }]);
  assert.doesNotMatch(JSON.stringify(claim), /private source/);
  const [running] = await history();
  assert.equal(running.stale, false);
  assert.doesNotMatch(JSON.stringify(running), /private|claimId/);
  await pool.query("UPDATE project_decisions SET revision=2, active='{\"current\":\"Use GMT\"}' WHERE id='rule'");
  assert.equal((await report({ claimId: 'old' })).status, 404);
  assert.equal((await report({ claimId: claim.claimId, result: 'private reply' }).then(r => r.json())).stale, true);
  assert.match((await pool.query("SELECT body FROM comments WHERE doc_id='page'")).rows[0].body, /Review required/);
  const [finished] = await history();
  assert.equal(finished.stale, true);
  assert.deepEqual(finished.delivery.decisions, claim.decisions);
  readers.clear();
  assert.doesNotMatch(JSON.stringify(await history()), /private|needs_review/);
  await enqueueRun({ ...queue, triggerKind: 'mention', prompt: 'private mention' });
  assert.equal((await next()).status, 204);
  await enqueueRun(queue);
  const restricted = await (await next()).json();
  assert.equal(restricted.page, null);
  assert.equal(restricted.decisions[0].revision, 2);
  const legacy = await fetch(base + '/agent/runs/' + restricted.id + '/result', { method: 'POST' });
  assert.deepEqual(await legacy.json(), { ok: true, stale: false, docId: null });
  await pool.query("UPDATE project_decisions SET retired_at=now() WHERE id='rule'");
  assert.equal((await history()).find(row => row.id === restricted.id).stale, true);
  await enqueueRun(queue);
  const initial = await (await next()).json();
  assert.ok(initial.heartbeatMs > 0);
  const age = () => pool.query("UPDATE agent_runs SET started_at=now()-interval '1 day',heartbeat_at=now()-interval '1 day' WHERE id=$1", [initial.id]);
  await age();
  assert.equal((await post(initial.id, 'heartbeat', { claimId: initial.claimId })).status, 204);
  assert.equal((await next()).status, 204, 'live heartbeat prevents a second claim');
  await age();
  const retry = await (await next()).json();
  assert.equal(retry.id, initial.id);
  assert.notEqual(initial.claimId, retry.claimId);
  for (const claimId of [undefined, initial.claimId]) {
    assert.equal((await post(initial.id, 'heartbeat', { claimId })).status, 404);
    assert.equal((await post(initial.id, 'result', { claimId })).status, 404);
  }
  assert.equal((await post(initial.id, 'result', { claimId: retry.claimId })).status, 200);

  for (const user of ['admin', 'person', 'bot']) {
    const queued = await enqueueRun({ ...queue, requestedBy: 'person' });
    assert.equal((await history('stranger')).find(r => r.id === queued.id).canCancel, false);
    assert.equal((await post(queued.id, 'cancel', {}, 'stranger')).status, 404);
    assert.equal((await post(queued.id, 'cancel', {}, 'admin-bot')).status, 404);
    assert.equal((await history(user)).find(r => r.id === queued.id).canCancel, true);
    assert.equal((await post(queued.id, 'cancel', {}, user)).status, 200);
  }

  readers.add('bot');
  readers.add('person');
  await enqueueRun(queue);
  const busyRun = await (await next()).json();
  const later = await enqueueRun({...queue,triggerKind:'mention',prompt:'Follow up separately'});
  assert.equal((await next()).status,204);
  assert.equal((await history()).find(r=>r.id===later.id).status,'queued');
  await post(busyRun.id,'result',{claimId:busyRun.claimId,comment:false});
  const after = await (await next()).json();
  assert.equal(after.prompt,'Follow up separately');
  assert.equal(after.id,later.id);
  await post(after.id,'result',{claimId:after.claimId,comment:false});
  await pool.query("INSERT INTO docs (id) VALUES ('new-page')");
  for (const change of ['revoked', 'relinked', 'moved', 'shared', 'unlinked']) {
    await pool.query("UPDATE tasks SET project_id='p', doc_id='page' WHERE id='work'; UPDATE docs SET visibility='private' WHERE id='page'");
    await enqueueRun({ ...queue, requestedBy: 'person' });
    const current = await (await next()).json();
    assert.equal(current.page.text, 'private page text');
    if (change === 'revoked') readers.delete('bot');
    if (change === 'relinked') await pool.query("UPDATE tasks SET doc_id='new-page' WHERE id='work'");
    if (change === 'moved') await pool.query("UPDATE tasks SET project_id='other' WHERE id='work'");
    if (change === 'shared') await pool.query("UPDATE docs SET visibility='team' WHERE id='page'");
    if (change === 'unlinked') await pool.query("UPDATE tasks SET doc_id=NULL WHERE id='work'");
    const response = await post(current.id, 'result', { result: 'restricted ' + change, claimId: current.claimId });
    assert.equal((await response.json()).docId, null, change);
    if (change === 'shared') assert.equal((await history()).find(r => r.id === current.id).result, '');
    readers.add('bot');
  }
  assert.equal((await pool.query("SELECT 1 FROM comments WHERE body LIKE '%restricted%'")).rowCount, 0);
  assert.equal((await pool.query("SELECT 1 FROM notifications WHERE body LIKE '%restricted%'")).rowCount, 0);
  await pool.query("UPDATE tasks SET doc_id='page' WHERE id='work'");
  await enqueueRun(queue);
  await pool.query("UPDATE projects SET archived_at=now() WHERE id='p'");
  assert.equal((await next()).status, 204);
});
