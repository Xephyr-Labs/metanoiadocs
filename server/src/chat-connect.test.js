import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';

import { chatTarget, chatTokenMay, embedCookie, embedPath, registerChatRoutes, sendChat, excerpt } from './chat-connect.js';
import { signPayload } from './webhooks.js';

const secret = 's'.repeat(32);
const on = async () => ({ enabled: true, url: 'https://chat.example/plugins/x/', secret });

test('a chat token opens only its own routes, only with the secret, only while enabled', async () => {
  const ask = (path, given, get = on) => chatTokenMay({ path, headers: { 'x-chat-secret': given } }, get);
  assert.equal(await ask('/api/chat/v1/preview', secret), true);
  assert.equal(await ask('/api/chat/v1/preview', 'wrong'), false);
  assert.equal(await ask('/api/chat/v1/preview', undefined), false);
  assert.equal(await ask('/api/docs', secret), false);
  assert.equal(await ask('/api/settings/chat', secret), false);
  assert.equal(await ask('/api/chat/v1/preview', secret, async () => ({ ...(await on()), enabled: false })), false);
});

test('chatTarget reads this workspace\'s links and no others', () => {
  const at = (u) => chatTarget(u, 'https://docs.example');
  assert.deepEqual(at('https://docs.example/d/a%2Fb#block'), { docId: 'a/b' });
  assert.deepEqual(at('https://docs.example/db/p1/v1?task=t1'), { projectId: 'p1', taskId: 't1' });
  for (const u of ['https://evil.example/d/a', 'https://docs.example.evil/d/a', 'https://docs.example/share/x', 'https://docs.example/d/%E0%A4%A', 'nope', null]) assert.equal(at(u), null);
});

test('the side panel can only start inside the app', () => {
  assert.equal(embedPath('/d/abc#b1'), '/d/abc#b1');
  assert.equal(embedPath('/db/p?task=t'), '/db/p?task=t');
  for (const p of ['//evil.example', '/\\evil.example', 'https://evil.example', '/api/auth/logout', '/connect/chat', '/d/a\\b', '/d/a\r\nX: y', undefined]) assert.equal(embedPath(p), '/');
  assert.match(embedCookie('x', 60), /HttpOnly.*Secure.*SameSite=None; Partitioned$/);
});

test('a DM goes only to a linked person, signed, and is retried on a server error', async () => {
  const sent = [];
  let codes = [503, 200];
  const deps = (linked) => ({
    get: on, baseUrl: 'https://docs.example', waits: [0], pool: { query: async () => ({ rowCount: linked ? 1 : 0 }) },
    fetch: async (url, o) => { sent.push({ url, o }); const status = codes.shift(); return { ok: status < 400, status }; },
  });
  const m = { title: 'Amy mentioned you', body: 'hi', tag: 'n1', docId: 'd1' };
  assert.equal(await sendChat('u1', m, deps(false)), false);
  assert.equal(sent.length, 0);
  assert.equal(await sendChat('u1', m, deps(true)), true);
  assert.equal(sent.length, 2);
  const { url, o } = sent[1];
  assert.equal(url, 'https://chat.example/plugins/x/notify');
  assert.equal(o.headers['X-Metanoia-Signature'], signPayload(secret, o.headers['X-Metanoia-Timestamp'], o.body));
  assert.equal(JSON.parse(o.body).url, 'https://docs.example/d/d1');
  codes = [403];
  assert.equal(await sendChat('u1', m, deps(true)), false);
  assert.equal(sent.length, 3);
});

test('linking: signed in, confirmed, then a code that works once and only with the secret', async () => {
  const app = express();
  app.use(express.json());
  app.use('/connect/chat', express.urlencoded({ extended: false }));
  let who = null;
  const inserts = [];
  registerChatRoutes(app, {
    requireUser: (_q, _s, n) => n(), requireAdmin: (_q, _s, n) => n(), wrap: (f) => f, sessionUser: async () => who, get: on, baseUrl: 'https://docs.example',
    pool: { query: async (sql, v) => { if (/^INSERT INTO api_tokens/.test(sql)) inserts.push(v); return { rows: [{ id: 'u1', name: '<b>Amy</b>', email: 'a@x' }], rowCount: 1 }; } },
  });
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const state = 'a'.repeat(32);
  const confirm = () => fetch(`${base}/connect/chat`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ state }) });
  const token = (code, s) => fetch(`${base}/api/chat/token`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Chat-Secret': s }, body: JSON.stringify({ code }) });
  try {
    assert.equal((await fetch(`${base}/connect/chat?state=${state}`)).status, 401);
    assert.equal((await confirm()).status, 400);
    who = { id: 'u1', name: '<b>Amy</b>', kind: 'agent' };
    assert.equal((await confirm()).status, 400);
    who.kind = 'person';
    const shown = await fetch(`${base}/connect/chat?state=${state}`);
    assert.match(shown.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.doesNotMatch(await shown.text(), /<b>Amy/);
    const back = new URL((await confirm()).headers.get('location'));
    assert.equal(back.origin + back.pathname, 'https://chat.example/plugins/x/connect/done');
    assert.equal(back.searchParams.get('state'), state);
    const code = back.searchParams.get('code');
    assert.equal((await token(code, 'wrong')).status, 401);
    const got = await token(code, secret);
    assert.match((await got.json()).token, /^mtc_/);
    assert.equal(inserts[0][4], 'chat');
    assert.equal((await token(code, secret)).status, 400);
  } finally { srv.close(); }
});

test('a preview reads as text, not markdown', () => {
  assert.equal(excerpt('We launch on **Friday**. See [the plan](https://x.y/z).\n\n## Before\n\n- [ ] Check `forms`\n> Quote'), 'We launch on Friday. See the plan. Before Check forms Quote');
  assert.equal(excerpt('2 * 3 - 1, C# and snake_case stay'), '2 * 3 - 1, C# and snake_case stay');
  assert.equal(excerpt(null), '');
  assert.equal(excerpt('x'.repeat(500)).length, 220);
});
