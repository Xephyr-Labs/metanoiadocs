// A team chat (Mattermost first) connected to this workspace: people link their
// own account once, then the chat can preview pages, make tasks and pages, open
// a page in its side panel, and deliver notifications as direct messages.
//
// Nothing here knows about Mattermost. A chat plugin is any server that holds
// the shared secret and answers two addresses under the URL an admin saves:
// `<url>/connect/done` (browser, ends the linking) and `<url>/notify`.
//
// A linked person's token is deliberately weak: it opens only /api/chat/v1/*,
// and only when the request also carries the shared secret (see chatTokenMay).
import crypto from 'node:crypto';
import cookie from 'cookie';
import { needsPerson } from './approval.js';
import { pool as dbPool, getSetting, setSetting } from './db.js';
import { linkFor } from './push-rules.js';
import { signPayload } from './webhooks.js';

export const CHAT_SETTING = 'chat_connect';
export const EMBED_COOKIE = 'md_embed';
const TOKEN_SCOPE = 'chat';
const CODE_TTL_MS = 2 * 60_000;
const TICKET_TTL_MS = 60_000;
const EMBED_HOURS = 12;

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const same = (a, b) => crypto.timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Text someone typed, safe inside a markdown link label. */
const label = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ').replace(/([\\[\]])/g, '\\$1');

export async function initChatConnect(pool = dbPool) {
  await pool.query('ALTER TABLE api_tokens ADD COLUMN IF NOT EXISTS scope TEXT');
}

export async function chatConfig(get = getSetting) {
  const s = (await get(CHAT_SETTING)) || {};
  const url = String(s.url || '').replace(/\/+$/, '');
  return { enabled: !!s.enabled, name: s.name || 'Mattermost', url, secret: s.secret || '', ready: !!(s.enabled && url && s.secret) };
}

const httpUrl = (u) => {
  try { const p = new URL(String(u)); return ['http:', 'https:'].includes(p.protocol) && !p.username && !p.hash && !p.search; } catch { return false; }
};

/** May this request use a chat token? Its own routes only, with the chat server's secret beside it. */
export async function chatTokenMay(req, get = getSetting) {
  const path = String((req.baseUrl || '') + req.path).toLowerCase();
  if (!path.startsWith('/api/chat/v1/')) return false;
  const c = await chatConfig(get);
  const given = req.headers['x-chat-secret'];
  return c.ready && typeof given === 'string' && same(given, c.secret);
}

/** The page, or task, one of this workspace's links points at; null for any other address. */
export function chatTarget(href, baseUrl) {
  let url; let base;
  try { url = new URL(String(href)); base = new URL(baseUrl); } catch { return null; }
  if (url.origin !== base.origin) return null;
  let m;
  try {
    if ((m = /^\/d\/([^/]+)\/?$/.exec(url.pathname))) return { docId: decodeURIComponent(m[1]) };
    if ((m = /^\/db\/([^/]+)(?:\/[^/]+)?\/?$/.exec(url.pathname))) {
      return { projectId: decodeURIComponent(m[1]), taskId: url.searchParams.get('task') };
    }
  } catch { return null; }
  return null;
}

/** The first words of a page. One made from markdown keeps its marks in search_text until someone edits it. */
export function excerpt(text, max = 220) {
  return String(text || '')
    .replace(/!?\[([^\]]*)\]\([^)\s]*\)/g, '$1')
    .replace(/^\s*(?:#{1,6}|[-*+>])\s+(?:\[[ xX]\]\s+)?/gm, '')
    .replace(/\*\*|__|~~|`+/g, '')
    .replace(/\s+/g, ' ').trim().slice(0, max);
}

/** An address inside the app a side panel may start at. Never another origin. */
export function embedPath(to) {
  const s = String(to || '/');
  return /^\/(?:$|(?:d|db|f|s)\/[^/\\][^\\\r\n]*$)/.test(s) ? s : '/';
}

/**
 * Tell a person's chat about something, if they linked one. Best-effort, like
 * every other alert: never awaited by the write that caused it.
 * shortcut: retries live in this process, so a restart drops a DM (the inbox
 * still has it); move to the webhook delivery queue if that ever matters.
 */
export async function sendChat(userId, message, { pool = dbPool, get = getSetting, fetch: f = fetch, baseUrl = process.env.BASE_URL || '', waits = [2_000, 15_000] } = {}) {
  const c = await chatConfig(get);
  if (!c.ready) return false;
  const { rowCount } = await pool.query('SELECT 1 FROM api_tokens WHERE user_id = $1 AND scope = $2 LIMIT 1', [userId, TOKEN_SCOPE]);
  if (!rowCount) return false;
  const body = JSON.stringify({
    id: message.tag, userId, title: message.title, body: String(message.body || '').slice(0, 400),
    url: `${String(baseUrl).replace(/\/+$/, '')}${linkFor(message)}`,
  });
  for (let i = 0; ; i++) {
    try {
      const ts = String(Math.floor(Date.now() / 1000));
      const res = await f(`${c.url}/notify`, {
        method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(10_000),
        headers: { 'Content-Type': 'application/json', 'X-Metanoia-Timestamp': ts, 'X-Metanoia-Signature': signPayload(c.secret, ts, body) },
      });
      if (res.ok) return true;
      if (res.status < 500 && res.status !== 429) { console.error('[chat] refused:', res.status); return false; }
    } catch (e) { if (i >= waits.length) console.error('[chat]', e.message); }
    if (i >= waits.length) return false;
    await new Promise((r) => setTimeout(r, waits[i]));
  }
}

const page = (title, body) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>:root{color-scheme:light dark}body{font:16px/1.5 system-ui,sans-serif;max-width:26rem;margin:12vh auto;padding:0 1.25rem}h1{font-size:1.375rem;line-height:1.3}button,a.b{font:inherit;font-weight:600;display:inline-block;padding:.625rem 1rem;border-radius:.5rem;border:0;background:#1c6fd1;color:#fff;text-decoration:none;cursor:pointer}li{margin:.25rem 0}</style>
<h1>${esc(title)}</h1>${body}</html>`;

export function registerChatRoutes(app, {
  requireUser, requireAdmin, wrap, grantOn, createDocRow, createTaskRow, ensureTaskPage, visibleFolder, spaceForFolder, sessionUser,
  pool = dbPool, baseUrl = process.env.BASE_URL || '', get = getSetting, set = setSetting, now = Date.now,
}) {
  // shortcut: in-process maps; a second server instance would need these in the DB.
  const codes = new Map(); // code -> { userId, exp }
  const tickets = new Map(); // ticket -> { userId, path, exp }
  const put = (map, v, ttl) => {
    for (const [k, x] of map) if (x.exp < now()) map.delete(k);
    const key = crypto.randomBytes(32).toString('base64url');
    map.set(key, { ...v, exp: now() + ttl });
    return key;
  };
  const take = (map, key) => {
    const v = map.get(String(key || ''));
    if (v) map.delete(String(key));
    return v && v.exp >= now() ? v : null;
  };
  const html = (res, status, title, body) => {
    res.status(status).setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    res.type('html').send(page(title, body));
  };

  // ── settings ─────────────────────────────────────────────────────────────
  app.get('/api/settings/chat', requireUser, requireAdmin, needsPerson, wrap(async (_req, res) => {
    const c = await chatConfig(get);
    res.json({ enabled: c.enabled, name: c.name, url: c.url, secretSet: !!c.secret });
  }));
  // A blank secret keeps the stored one, as with the AI key.
  app.put('/api/settings/chat', requireUser, requireAdmin, needsPerson, wrap(async (req, res) => {
    const old = (await get(CHAT_SETTING)) || {};
    const b = req.body || {};
    const next = {
      enabled: b.enabled === undefined ? !!old.enabled : !!b.enabled,
      name: (typeof b.name === 'string' ? b.name.trim().slice(0, 40) : old.name) || 'Mattermost',
      url: typeof b.url === 'string' ? b.url.trim().replace(/\/+$/, '') : old.url || '',
      secret: typeof b.secret === 'string' && b.secret.trim() ? b.secret.trim() : old.secret || '',
    };
    if (next.url && !httpUrl(next.url)) return res.status(400).json({ error: 'Enter the plugin address, starting with https://' });
    if (next.secret && (next.secret.length < 24 || next.secret.length > 200)) return res.status(400).json({ error: 'The secret must be 24 to 200 characters.' });
    if (next.enabled && !(next.url && next.secret)) return res.status(400).json({ error: 'Add the plugin address and secret first.' });
    await set(CHAT_SETTING, next);
    res.json({ ok: true });
  }));

  // ── linking an account ───────────────────────────────────────────────────
  // `state` is the chat server's: it ties the answer to the chat user who asked.
  // The answer only ever goes to the address an admin saved, so there is no
  // redirect parameter to abuse. The cookie is SameSite=Lax, so no other site
  // can submit the form.
  app.get('/connect/chat', wrap(async (req, res) => {
    const c = await chatConfig(get);
    const state = String(req.query.state || '');
    if (!c.ready || !/^[\w-]{16,200}$/.test(state)) return html(res, 400, 'This link does not work', '<p>Start again from your chat app.</p>');
    const user = await sessionUser(req);
    if (!user) return html(res, 401, 'Sign in first', `<p>Sign in to MetanoiaDocs, then come back to this tab and reload it.</p><a class="b" href="/" target="_blank" rel="noopener">Sign in</a>`);
    if (user.kind === 'agent') return html(res, 403, 'This needs a person', '<p>An agent account cannot be connected to chat.</p>');
    html(res, 200, `Connect ${c.name} to MetanoiaDocs?`, `<p>You are signed in as <b>${esc(user.name || user.email)}</b>. ${esc(c.name)} will be able to:</p>
<ul><li>show previews of pages and tasks you can open</li><li>create tasks and pages as you</li><li>open MetanoiaDocs in its side panel, signed in as you</li><li>send you your mentions and assignments</li></ul>
<form method="post" action="/connect/chat"><input type="hidden" name="state" value="${esc(state)}"><button>Connect</button></form>`);
  }));
  app.post('/connect/chat', wrap(async (req, res) => {
    const c = await chatConfig(get);
    const state = String(req.body?.state || '');
    const user = await sessionUser(req);
    if (!c.ready || !user || user.kind === 'agent' || !/^[\w-]{16,200}$/.test(state)) return html(res, 400, 'This link does not work', '<p>Start again from your chat app.</p>');
    const code = put(codes, { userId: user.id }, CODE_TTL_MS);
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.redirect(303, `${c.url}/connect/done?${new URLSearchParams({ code, state })}`);
  }));
  app.post('/api/chat/token', wrap(async (req, res) => {
    const c = await chatConfig(get);
    if (!c.ready || typeof req.headers['x-chat-secret'] !== 'string' || !same(req.headers['x-chat-secret'], c.secret)) return res.status(401).json({ error: 'unauthorized' });
    const got = take(codes, req.body?.code);
    if (!got) return res.status(400).json({ error: 'That code has expired. Connect again.' });
    const token = `mtc_${crypto.randomBytes(32).toString('base64url')}`;
    const { rows: [u] } = await pool.query('SELECT id, name, email FROM users WHERE id = $1', [got.userId]);
    if (!u) return res.status(400).json({ error: 'No such account.' });
    await pool.query('INSERT INTO api_tokens (id, user_id, name, token_hash, scope) VALUES ($1, $2, $3, $4, $5)',
      [crypto.randomUUID(), u.id, `${c.name} connection`, sha256(token), TOKEN_SCOPE]);
    res.json({ token, user: { id: u.id, name: u.name || u.email } });
  }));

  // ── what a linked person's chat may do ───────────────────────────────────
  app.delete('/api/chat/v1/link', requireUser, wrap(async (req, res) => {
    await pool.query('DELETE FROM api_tokens WHERE id = $1 AND scope = $2', [req.token?.id ?? '', TOKEN_SCOPE]);
    await pool.query("DELETE FROM sessions WHERE user_id = $1 AND via = 'embed'", [req.user.id]);
    res.json({ ok: true });
  }));

  app.get('/api/chat/v1/options', requireUser, wrap(async (_req, res) => {
    const [projects, folders] = await Promise.all([
      pool.query('SELECT id, name FROM projects WHERE archived_at IS NULL ORDER BY lower(name)'),
      pool.query(`WITH RECURSIVE t AS (
          SELECT id, name::text AS name, 1 AS depth FROM folders WHERE parent_id IS NULL AND deleted_at IS NULL
          UNION ALL SELECT f.id, t.name || ' / ' || f.name, t.depth + 1 FROM folders f JOIN t ON f.parent_id = t.id WHERE f.deleted_at IS NULL AND t.depth < 20)
        SELECT id, name FROM t ORDER BY lower(name)`),
    ]);
    res.json({ projects: projects.rows, folders: folders.rows });
  }));

  app.get('/api/chat/v1/preview', requireUser, wrap(async (req, res) => {
    const t = chatTarget(req.query.url, baseUrl);
    const none = () => res.status(404).json({ error: 'not found' }); // the same answer for "no such page" and "not yours"
    if (!t) return none();
    if (t.docId) {
      if (!(await grantOn(t.docId, req.user.id))) return none();
      const { rows: [d] } = await pool.query(
        `SELECT d.title, d.icon, d.updated_at, left(d.search_text, 1000) AS text, f.name AS folder, coalesce(u.name, u.email) AS by_name
           FROM docs d LEFT JOIN folders f ON f.id = d.folder_id LEFT JOIN users u ON u.id = d.updated_by
          WHERE d.id = $1 AND d.deleted_at IS NULL`, [t.docId]);
      if (!d) return none();
      return res.json({ type: 'page', title: d.title, icon: d.icon, excerpt: excerpt(d.text), folder: d.folder, updatedAt: d.updated_at, updatedBy: d.by_name });
    }
    if (t.taskId) {
      const { rows: [k] } = await pool.query(
        `SELECT t.title, t.status, t.due_at::text AS due, p.name AS project, p.icon,
                (SELECT string_agg(coalesce(u.name, u.email), ', ') FROM task_assignees a JOIN users u ON u.id = a.user_id WHERE a.task_id = t.id) AS people
           FROM tasks t JOIN projects p ON p.id = t.project_id WHERE t.id = $1 AND t.project_id = $2 AND t.deleted_at IS NULL`, [t.taskId, t.projectId]);
      if (!k) return none();
      return res.json({ type: 'task', title: k.title, icon: k.icon, status: k.status, due: k.due?.slice(0, 10) ?? null, assignees: k.people, project: k.project });
    }
    const { rows: [p] } = await pool.query('SELECT name, icon FROM projects WHERE id = $1 AND archived_at IS NULL', [t.projectId]);
    return p ? res.json({ type: 'project', title: p.name, icon: p.icon }) : none();
  }));

  app.post('/api/chat/v1/tasks', requireUser, wrap(async (req, res) => {
    const b = req.body || {};
    const title = String(b.title || '').trim();
    if (!title) return res.status(400).json({ error: 'Give the task a title.' });
    const made = await createTaskRow({ projectId: b.projectId, title, assigneeIds: b.assignToMe ? [req.user.id] : [] }, req.user, { createDocRow });
    if (made.error) return res.status(made.status).json({ error: made.error });
    // The way back to the conversation, on the task's own page. Only the link:
    // every member can open a task, and the chat decides who may read a message.
    if (httpLink(b.sourceUrl)) await ensureTaskPage(made.task.id, req.user.id, createDocRow, `From chat: [open the conversation](${httpLink(b.sourceUrl)})`);
    res.json({ id: made.task.id, title: made.task.title, url: `${baseUrl}${linkFor({ projectId: made.task.project_id, taskId: made.task.id })}` });
  }));

  app.post('/api/chat/v1/pages', requireUser, wrap(async (req, res) => {
    const b = req.body || {};
    const title = String(b.title || '').trim().slice(0, 200);
    if (!title) return res.status(400).json({ error: 'Give the page a title.' });
    const folderId = typeof b.folderId === 'string' && b.folderId ? b.folderId : null;
    if (folderId && !(await visibleFolder(folderId, req.user.id))) return res.status(400).json({ error: 'That folder is gone. Pick another.' });
    const src = httpLink(b.sourceUrl);
    const content = `${src ? `From chat: [${label('open the conversation')}](${src})\n\n` : ''}${String(b.content || '').slice(0, 200_000)}`;
    // Private unless told otherwise: a page made from a message must never be more public than asked.
    const doc = await createDocRow({ title, icon: src ? '💬' : '📄', userId: req.user.id, folderId, visibility: b.visibility === 'team' ? 'team' : 'private', kind: 'doc', content, spaceId: await spaceForFolder(folderId) });
    res.json({ id: doc.id, title, visibility: doc.visibility, url: `${baseUrl}/d/${doc.id}` });
  }));

  // ── the side panel ───────────────────────────────────────────────────────
  // The chat runs on another site, where the browser withholds the normal
  // cookie. A one-minute, one-use ticket starts a short session of its own in a
  // partitioned cookie: the browser sends it only inside that chat's pages.
  app.post('/api/chat/v1/ticket', requireUser, wrap(async (req, res) => {
    const ticket = put(tickets, { userId: req.user.id, path: embedPath(req.body?.path) }, TICKET_TTL_MS);
    res.json({ url: `${baseUrl}/connect/open?ticket=${ticket}` });
  }));
  app.get('/connect/open', wrap(async (req, res) => {
    const got = take(tickets, req.query.ticket);
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    if (!got) return res.status(400).type('html').send(page('This panel timed out', '<p>Close it and open the page again.</p>'));
    const session = crypto.randomBytes(32).toString('base64url');
    await pool.query("DELETE FROM sessions WHERE via = 'embed' AND expires_at < now()");
    await pool.query("INSERT INTO sessions (token, user_id, expires_at, via) VALUES ($1, $2, now() + make_interval(hours => $3), 'embed')", [session, got.userId, EMBED_HOURS]);
    res.setHeader('Set-Cookie', embedCookie(session, EMBED_HOURS * 3600));
    res.redirect(303, got.path);
  }));
}

/** Browsers accept Secure cookies on http://localhost, so this also works in development. */
export const embedCookie = (value, maxAge) => `${cookie.serialize(EMBED_COOKIE, value, { httpOnly: true, sameSite: 'none', secure: true, path: '/', maxAge })}; Partitioned`;

/** An http(s) address safe to drop into a markdown link, or ''. */
function httpLink(u) {
  try { const p = new URL(String(u || '')); return /^https?:$/.test(p.protocol) ? p.href.replace(/[()\s<>]/g, encodeURIComponent) : ''; } catch { return ''; }
}
