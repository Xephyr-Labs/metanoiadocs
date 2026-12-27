import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import pg from 'pg';
import { zipSync } from './zip.js';
const database = 'notion_test_' + randomUUID().replaceAll('-', '');
if (process.env.NOTION_TEST_DATABASE_URL) {
  const url = new URL(process.env.NOTION_TEST_DATABASE_URL);
  url.pathname = '/' + database;
  process.env.DATABASE_URL = url.toString();
}
const { fingerprint, reviewKey } = await import('./notion-publish.js');

test('review binds file contents, person, destination and undo generation', () => {
  const files = new Map([['a', Buffer.from('1')], ['b', Buffer.from('2')]]);
  const hash = fingerprint(files);
  assert.equal(fingerprint(new Map([...files].reverse())), hash);
  const key = reviewKey('owner', hash, 'folder');
  files.set('b', Buffer.from('3'));
  assert.notEqual(reviewKey('owner', fingerprint(files), 'folder'), key);
  assert.notEqual(reviewKey('other', hash, 'folder'), key);
  assert.notEqual(reviewKey('owner', hash, 'elsewhere'), key);
  assert.notEqual(reviewKey('owner', hash, 'folder', 'prior'), key);
});

// Opt in with a disposable server and CREATEDB. Run routes in a
// separate database, so this also exercises rollback of failed blob writes.
test('private review, atomic sharing, repeat detection and guarded undo', {
  skip: !process.env.NOTION_TEST_DATABASE_URL,
}, async t => {
  const { pool, initSchema } = await import('./db.js');
  const { registerArchiveRoutes } = await import('./archive-import.js');
  const admin = new pg.Client({ connectionString: process.env.NOTION_TEST_DATABASE_URL });
  await admin.connect();
  await admin.query('CREATE DATABASE ' + database);
  t.after(async () => {
    await pool.end();
    await admin.query('DROP DATABASE ' + database);
    await admin.end();
  });
  await initSchema();
  await pool.query("INSERT INTO users(id,email) VALUES ('me','me@example.test'),('other','other@example.test')");
  const app = express();
  registerArchiveRoutes(app, {
    raw: express.raw({ type: '*/*' }),
    requireUser(req, res, next) { req.user = { id: req.get('person'), kind: req.get('kind') }; next(); },
    wrap: fn => (req, res, next) => fn(req, res).catch(next),
    async saveBlob(bytes, name, client) {
      await client.query("INSERT INTO blobs(key,data) VALUES ('photo',$1) ON CONFLICT DO NOTHING", [bytes]);
      return '/api/blob/photo';
    },
  });
  app.use((err, req, res, next) => res.status(500).json({ error: err.message }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());
  const body = zipSync([
    { name: 'Tasks.csv', data: 'Name,Stage\nShip,Ready' },
    { name: 'Tasks/Ship.md', data: '# Ship\n![image](../photo.png)\n[missing](lost.md)' },
    { name: 'photo.png', data: 'image' },
    { name: 'ignored.txt', data: 'unused' },
  ]);
  const base = 'http://127.0.0.1:' + server.address().port + '/api/';
  async function post(path, status, person = 'me', review = '', kind = 'person') {
    const res = await fetch(base + path, { method: 'POST', body,
      headers: { 'Content-Type': 'application/octet-stream', person, kind, 'X-Notion-Review': review } });
    const json = await res.json();
    assert.equal(res.status, status, json.error);
    return json;
  }
  const preview = 'docs/import-archive?kind=notion';
  const share = preview + '&share=team';
  const count = async table => (await pool.query('SELECT 1 FROM ' + table)).rowCount;
  const data = await post(preview, 200);
  assert.deepEqual(data.attachments, ['photo.png']);
  assert.deepEqual(data.unused, ['ignored.txt']);
  assert.deepEqual(data.summary.unresolved, ['lost.md']);
  await post(share, 409);
  await post(share, 409, 'other', data.review);
  await post(share, 403, 'me', data.review, 'agent');
  for (const table of ['blobs', 'folders', 'docs', 'projects', 'tasks', 'notion_imports']) assert.equal(await count(table), 0);
  // Fail the final task insert after pages, blobs, projects and columns.
  await pool.query("ALTER TABLE tasks ADD CONSTRAINT simulate_failure CHECK (title <> 'Ship')");
  await post(share, 500, 'me', data.review);
  for (const table of ['blobs', 'folders', 'docs', 'projects', 'db_props', 'tasks', 'notion_imports']) assert.equal(await count(table), 0);
  await pool.query('ALTER TABLE tasks DROP CONSTRAINT simulate_failure');
  const result = await post(share, 200, 'me', data.review);
  await post(share, 409, 'me', data.review);
  assert.equal(await count('projects'), 1);
  assert.equal(await count('tasks'), 1);
  assert.equal(await count("docs WHERE visibility='team'"), 2);
  assert.equal((await post(preview, 200)).undoId, result.importId);
  assert.equal((await post(preview, 200, 'other')).undoId, null);
  const undo = 'notion-imports/' + result.importId + '/undo';
  await post(undo, 409, 'other');
  await pool.query("INSERT INTO comments(id,doc_id,body) VALUES ('new',$1,'Keep me')", [result.id]);
  await post(undo, 409);
  assert.equal(await count('docs WHERE deleted_at IS NULL'), 2);
  await pool.query("DELETE FROM comments WHERE id='new'");
  await post(undo, 200);
  await post(undo, 200);
  assert.equal(await count('projects WHERE archived_at IS NULL'), 0);
  assert.equal(await count('docs WHERE deleted_at IS NULL'), 0);
  assert.equal(await count('folders WHERE deleted_at IS NULL'), 0);
  assert.equal(await count('blobs'), 1);
  await post(share, 409, 'me', data.review);
  const next = await post(share, 200, 'me', (await post(preview, 200)).review);
  await pool.query("UPDATE tasks SET title='Edited' WHERE project_id IN (SELECT id FROM projects WHERE archived_at IS NULL)");
  await post('notion-imports/' + next.importId + '/undo', 409);
  assert.equal(await count('docs WHERE deleted_at IS NULL'), 2);
  assert.equal(await count("tasks WHERE title='Edited'"), 1);
});
