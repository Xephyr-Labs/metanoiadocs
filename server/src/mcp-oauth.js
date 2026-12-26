import express from 'express';
import { randomBytes, createHash } from 'node:crypto';
import { mcpAuthRouter } from '@modelcontextprotocol/sdk/server/auth/router.js';
import { InvalidGrantError, InvalidClientMetadataError, InvalidScopeError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import { mintRunCredential, revokeRunCredential } from './workspace-agents.js';

const nonce = () => randomBytes(32).toString('base64url');
const hash = value => createHash('sha256').update(value).digest('hex');
const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const minute = 60_000;

// Single-instance, session-bound grants. A restart discards all registrations,
// consent requests and tokens. Bound each store independently.
function store(ttl, limit = 1000) {
  const entries = new Map();
  function get(key) {
    const entry = entries.get(key);
    if (entry?.expires > Date.now()) return entry.value;
    entries.delete(key);
  }
  return {
    get,
    put(key, value) {
      if (entries.size >= limit) entries.delete(entries.keys().next().value);
      entries.set(key, { value, expires: Date.now() + ttl });
    },
    take(key) { const value = get(key); entries.delete(key); return value; },
  };
}

export function registerMcpOAuth(app, { baseUrl, session, userForSession }) {
  const issuerUrl = new URL(baseUrl);
  const resource = new URL('/mcp', issuerUrl);
  const clients = store(24*60*minute);
  const pending = store(5*minute);
  const codes = store(minute);
  const tokens = store(60*minute);
  const validResource = url => !url || url.href === resource.href;
  const provider = {
    clientsStore: {
      getClient: async id => clients.get(id),
      async registerClient(client) {
        if (client.redirect_uris.some(raw => {
          const u = new URL(raw);
          return u.hash || u.username || u.password || !(u.protocol === 'https:' ||
            (u.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(u.hostname)));
        })) throw new InvalidClientMetadataError('Use HTTPS or a local callback.');
        clients.put(client.client_id, client);
        return client;
      },
    },
    async authorize(client, params, res) {
      if (!validResource(params.resource) || params.scopes.some(s => s !== 'read')) throw new InvalidScopeError();
      const ticket = nonce();
      pending.put(ticket, { clientId: client.client_id, ...params });
      res.redirect(303, '/mcp-consent?ticket=' + ticket);
    },
    async challengeForAuthorizationCode(client, code) {
      const item = codes.get(hash(code));
      if (!item || item.clientId !== client.client_id) throw new InvalidGrantError();
      return item.codeChallenge;
    },
    async exchangeAuthorizationCode(client, code, _verifier, redirect, url) {
      const item = codes.take(hash(code));
      if (!item || item.clientId !== client.client_id || redirect !== item.redirectUri || !validResource(url))
        throw new InvalidGrantError();
      const token = 'mdo_' + nonce();
      tokens.put(hash(token), item.session);
      return { access_token: token, token_type: 'Bearer', expires_in: 3600, scope: 'read' };
    },
    async exchangeRefreshToken() { throw new InvalidGrantError('Please authorize again.'); },
  };
  app.use(mcpAuthRouter({ provider, issuerUrl, resourceServerUrl: resource, scopesSupported: ['read'] }));
  app.get('/mcp-consent', async (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'" });
    const item = pending.get(req.query.ticket);
    if (!item) return res.status(400).send('Request expired. Reconnect from your client.');
    const user = await userForSession(session(req));
    if (!user || user.kind === 'agent') return res.status(401).send('<a href="/" target="_blank" rel="noopener">Sign in to MetanoiaDocs</a> in another tab, then reload this page.');
    const csrf = nonce();
    item.binding = hash(session(req) + csrf);
    res.send(`<!doctype html><meta name="viewport" content="width=device-width"><title>Connect to MetanoiaDocs</title>
      <main><h1>Allow read access?</h1><p>Signed in as <b>${escape(user.username || user.name)}</b>.</p>
      <p>The app at <strong>${escape(new URL(item.redirectUri).origin)}</strong> will be able to read your accessible pages, tasks, comments and workspace listings for one hour, including private content. Only approve an app you trust.</p>
      <form method="post" action="/mcp-consent"><input type="hidden" name="ticket" value="${req.query.ticket}">
      <input type="hidden" name="csrf" value="${csrf}"><button name="choice" value="deny">Deny</button>
      <button name="choice" value="allow">Allow read access</button></form></main>`);
  });
  app.post('/mcp-consent', express.urlencoded({ extended: false }), async (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    const item = pending.get(req.body.ticket);
    const sid = session(req);
    if (!item || !sid || req.headers.origin !== issuerUrl.origin || item.binding !== hash(sid + req.body.csrf))
      return res.sendStatus(403);
    pending.take(req.body.ticket);
    const user = await userForSession(sid);
    if (!user || user.kind === 'agent') return res.sendStatus(403);
    const target = new URL(item.redirectUri);
    if (item.state) target.searchParams.set('state', item.state);
    if (req.body.choice === 'allow') {
      const code = nonce();
      codes.put(hash(code), { ...item, session: sid });
      target.searchParams.set('code', code);
    } else target.searchParams.set('error', 'access_denied');
    res.redirect(303, target.href);
  });

  app.post('/mcp', async (req, res, next) => {
    const challenge = `Bearer resource_metadata="${issuerUrl.origin}/.well-known/oauth-protected-resource/mcp"`;
    const token = req.headers.authorization?.match(/^Bearer\s+(mdo_\S+)$/i)?.[1];
    if (!token) {
      if (!req.headers.authorization && !session(req)) res.set('WWW-Authenticate', challenge);
      return next();
    }
    const sid = tokens.get(hash(token));
    const user = sid && await userForSession(sid);
    if (!user || user.kind === 'agent') return res.set('WWW-Authenticate', challenge).sendStatus(401);
    // Only the internal request receives this credential. Never forward the
    // browser cookie or accept the OAuth bearer at ordinary API endpoints.
    const secret = mintRunCredential({ userId: user.id }, minute);
    res.on('close', () => revokeRunCredential(secret));
    req.mcpRead = { user, secret };
    next();
  });
}
