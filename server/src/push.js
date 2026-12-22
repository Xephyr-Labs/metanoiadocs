// Web Push: the half of notifications that works with the app closed.
//
// The in-page Notification API needs an open tab, so a mention that arrives
// after someone shuts the laptop is only ever found by going and looking. This
// hands the message to the browser vendor's push service instead, which wakes
// the service worker whether or not Metanoia is open.
import webpush from 'web-push';
import { pool, getSetting } from './db.js';
import { hostOf, isGone, linkFor } from './push-rules.js';
import { isFcmToken, sendFcm } from './fcm.js';
import { sendChat } from './chat-connect.js';

/** Where the VAPID pair lives when it was not handed in by the environment. */
const VAPID_SETTING = 'vapid';

/**
 * VAPID identifies this server to every push service, and the identity has to
 * outlive a restart: rotating the pair silently invalidates every subscription
 * already handed out, and the browsers holding them never say so. So the pair
 * is generated once and kept — in the database by default, which means a fresh
 * deployment needs no key ceremony, and an operator who would rather hold them
 * can set VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY and win.
 */
async function vapidKeys() {
  const fromEnv = {
    publicKey: process.env.VAPID_PUBLIC_KEY || '',
    privateKey: process.env.VAPID_PRIVATE_KEY || '',
  };
  if (fromEnv.publicKey && fromEnv.privateKey) return fromEnv;

  const stored = await getSetting(VAPID_SETTING);
  if (stored?.publicKey && stored?.privateKey) return stored;

  const made = webpush.generateVAPIDKeys();
  // DO NOTHING rather than setSetting's upsert: two boots racing here must end
  // up with one pair, not with the loser overwriting the winner's — every
  // subscription taken against the discarded key would stop working.
  await pool.query(
    `INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING`,
    [VAPID_SETTING, JSON.stringify(made)]
  );
  return (await getSetting(VAPID_SETTING)) ?? made;
}

/** A push service wants to know who to complain to. An address is enough. */
function contact() {
  if (process.env.VAPID_SUBJECT) return process.env.VAPID_SUBJECT;
  const from = process.env.SMTP_FROM || '';
  const angled = from.match(/<([^>]+)>/);
  const address = angled ? angled[1] : (from.includes('@') ? from.trim() : '');
  return address ? `mailto:${address}` : 'mailto:no-reply@metanoiadocs.local';
}

/**
 * How every alert is handed to the push service.
 *
 * Urgency is the one that matters. Left at the default ("normal"), FCM — which
 * carries Chrome and Edge on Android — holds the message while the phone is
 * idle and delivers the batch when it next wakes, which in practice is the
 * moment someone opens the app: exactly "notifications only arrive when I open
 * it". "high" is what a mention or an assignment is: something a person would
 * want to be interrupted for.
 *
 * A day of TTL rather than the library's four weeks: an alert for something
 * that happened last week is noise by the time a laptop comes back online, and
 * the inbox still has it.
 */
export const PUSH_OPTIONS = { urgency: 'high', TTL: 24 * 60 * 60 };

let ready = null;
/** Configure web-push once per process, and hand back the public key. */
function configure() {
  ready ??= (async () => {
    const keys = await vapidKeys();
    webpush.setVapidDetails(contact(), keys.publicKey, keys.privateKey);
    return keys.publicKey;
  })().catch((err) => {
    // Let the next caller try again rather than caching the failure forever.
    ready = null;
    throw err;
  });
  return ready;
}

/**
 * Push one notification to every device a person has switched alerts on in:
 * browsers through Web Push, the Android app through FCM.
 *
 * Best-effort in the same way the email is: a comment must still save when a
 * push service is down, so every caller fires this without awaiting it.
 *
 * `chat: true` marks something said or given to this person, which also goes to
 * their linked chat. Due-date reminders stay out: they are far too many.
 */
export async function sendPush(userId, message) {
  if (message.chat) sendChat(userId, message).catch((err) => console.error('[chat]', err.message));
  const [web, app] = await Promise.all([
    sendWebPush(userId, message),
    sendFcm(userId, {
      title: message.title,
      body: String(message.body || '').slice(0, 400),
      tag: message.tag,
      url: linkFor({ docId: message.docId, projectId: message.projectId, taskId: message.taskId, suggestionId: message.suggestionId, kind: message.kind }),
    }).catch((err) => { console.error('[fcm]', err.message); return 0; }),
  ]);
  return web + app;
}

async function sendWebPush(userId, { title, body, tag, docId, projectId, taskId, suggestionId, kind }) {
  let key;
  try {
    key = await configure();
  } catch (err) {
    console.error('[push] no VAPID keys:', err.message);
    return 0;
  }
  if (!key) return 0;

  const { rows } = await pool.query(
    'SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1',
    [userId]
  );
  if (!rows.length) return 0;

  const payload = JSON.stringify({
    title,
    body: String(body || '').slice(0, 400),
    tag,
    url: linkFor({ docId, projectId, taskId, suggestionId, kind }),
  });

  await Promise.all(rows.map(async (row) => {
    try {
      await webpush.sendNotification(
        { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
        payload,
        PUSH_OPTIONS
      );
    } catch (err) {
      if (isGone(err.statusCode)) {
        await pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [row.endpoint])
          .catch(() => {});
        return;
      }
      console.error('[push] send failed:', err.statusCode ?? '', err.message);
    }
  }));

  // How many devices this went to. Every caller but the test route ignores it;
  // that one needs it to say "sent to nothing" rather than "sent".
  return rows.length;
}

export function registerPushRoutes(app, { requireUser, wrap }) {
  // The public key the browser needs to subscribe. Public by name and by
  // nature, but behind the session like everything else here.
  app.get('/api/push/key', requireUser, wrap(async (_req, res) => {
    res.json({ key: await configure() });
  }));

  app.post('/api/push/subscribe', requireUser, wrap(async (req, res) => {
    const endpoint = String(req.body?.endpoint || '');
    const p256dh = String(req.body?.keys?.p256dh || '');
    const auth = String(req.body?.keys?.auth || '');
    if (!/^https:\/\//i.test(endpoint) || !p256dh || !auth) {
      return res.status(400).json({ error: 'not a push subscription' });
    }
    await pool.query(
      `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (endpoint) DO UPDATE
         SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
      [endpoint, req.user.id, p256dh, auth]
    );
    res.json({ ok: true });
  }));

  app.post('/api/push/unsubscribe', requireUser, wrap(async (req, res) => {
    const endpoint = String(req.body?.endpoint || '');
    // Scoped to the caller: an endpoint is a bearer-ish string, and deleting by
    // it alone would let anyone holding one switch off someone else's alerts.
    if (endpoint) {
      await pool.query(
        'DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2',
        [endpoint, req.user.id]
      );
    }
    res.json({ ok: true });
  }));

  // The Android app, after sign-in: this install's FCM token belongs to the
  // caller now. Removed again on sign-out, so a shared phone stops getting the
  // previous person's mentions.
  app.post('/api/push/fcm', requireUser, wrap(async (req, res) => {
    const token = req.body?.token;
    if (!isFcmToken(token)) return res.status(400).json({ error: 'not an FCM token' });
    await pool.query(
      `INSERT INTO fcm_tokens (token, user_id) VALUES ($1, $2)
       ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id`,
      [token, req.user.id]
    );
    res.json({ ok: true });
  }));

  app.delete('/api/push/fcm', requireUser, wrap(async (req, res) => {
    const token = req.body?.token;
    if (isFcmToken(token)) {
      await pool.query('DELETE FROM fcm_tokens WHERE token = $1 AND user_id = $2', [token, req.user.id]);
    }
    res.json({ ok: true });
  }));

  // Push to the caller's own devices, on demand. A notification that never
  // arrives is otherwise unreproducible: the person reporting it cannot make
  // one happen, so nobody can tell a dead subscription from a quiet operating
  // system. No notification row is written — this is a probe, not an event.
  app.post('/api/push/test', requireUser, wrap(async (req, res) => {
    const devices = await sendPush(req.user.id, {
      title: 'Test notification',
      body: 'Alerts are working on this device.',
      tag: `test-${Date.now()}`,
    });
    res.json({ devices });
  }));

  // Which devices are still listening. The app does not draw this yet; it is
  // here because "my phone went quiet" is otherwise a question with no answer
  // short of a psql prompt, and the endpoint itself must never be shown.
  app.get('/api/push/devices', requireUser, wrap(async (req, res) => {
    const { rows } = await pool.query(
      'SELECT endpoint, created_at FROM push_subscriptions WHERE user_id = $1 ORDER BY created_at',
      [req.user.id]
    );
    res.json(rows.map((r) => ({ host: hostOf(r.endpoint), created_at: r.created_at })));
  }));
}
