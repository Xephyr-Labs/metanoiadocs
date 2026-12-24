// Listen, end to end: the page menu reads a page aloud, sound really comes
// out, pause/speed/stop work, a selection is read alone, and nothing is
// fetched from outside or before it is asked for. Stack from run.sh.
//   BROWSER=firefox|webkit runs it there instead of Chromium.
import * as pw from 'playwright';

const BASE = process.env.BASE || 'http://localhost:8114';
const PW = 'listen-test-1';
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 20000) => { const end = Date.now() + ms; let v; while (!(v = await fn()) && Date.now() < end) await sleep(100); return v; };

let cookie = '';
const post = async (path, body) => {
  const r = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
  const set = r.headers.getSetCookie();
  if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
  if (!r.ok) throw new Error(`${path} -> ${r.status} ${await r.text()}`);
  return r.json();
};
await fetch(`${BASE}/api/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Maya', username: 'maya', email: 'maya@example.com', password: PW }) });
await post('/api/auth/login', { username: 'maya', password: PW });
const doc = async (title, content) => (await post('/api/docs', { title, content })).id;
const main = await doc('Garden plan', ['# Next steps', 'Water the beds at 10:30. Are they dry?', '- Buy seeds', '- Tell the team', '```\nrm -rf\n```', 'আমরা কাজ শেষ করেছি', '| Name | Owner |\n| --- | --- |\n| Launch | Maya |'].join('\n\n'));
const bangla = await doc('বাগান', 'আমরা কাজ শেষ করেছি');
const long = await doc('Long page', Array.from({ length: 400 }, (_, i) => `Paragraph ${i + 1} says that the garden needs water every morning, and that the roses bloom in June.`).join('\n\n'));

const browser = await pw[process.env.BROWSER || 'chromium'].launch(process.env.BROWSER ? {} : { args: ['--autoplay-policy=user-gesture-required'] });
const open = async (id, viewport = { width: 1400, height: 900 }) => {
  const ctx = await browser.newContext({ viewport });
  await ctx.addCookies(cookie.split('; ').map((c) => { const [name, ...v] = c.split('='); return { name, value: v.join('='), url: BASE }; }));
  const page = await ctx.newPage();
  page.seen = [];
  page.errors = [];
  page.on('request', (r) => page.seen.push(r.url()));
  page.on('pageerror', (e) => page.errors.push(String(e)));
  // Every sentence that starts to sound: how long, how loud, when.
  await page.addInitScript(() => {
    window.heard = [];
    // Stands in for Safari's: which kind of sound the page asked for, in order.
    window.kinds = [];
    Object.defineProperty(navigator, 'audioSession', { value: { set type(t) { window.kinds.push(t); } } });
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) {
      const d = this.buffer.getChannelData(0);
      window.ctx = this.context;
      window.heard.push({ s: this.buffer.duration, peak: d.reduce((m, v) => Math.max(m, Math.abs(v)), 0), at: performance.now() });
      return start.apply(this, a);
    };
  });
  await page.goto(`${BASE}/d/${id}`);
  await page.waitForSelector('affine-paragraph');
  await sleep(800);
  return page;
};
const listen = async (page) => { await page.getByRole('button', { name: 'More', exact: true }).first().click(); await page.getByRole('menuitem', { name: 'Listen' }).click(); };
const heard = (page) => page.evaluate(() => window.heard);
const player = (page) => page.getByRole('region', { name: 'Listen' });

{
  const page = await open(main);
  check('nothing is fetched before Listen', !page.seen.some((u) => u.includes('/paradee/')));
  await listen(page);
  await until(async () => (await heard(page)).length > 0);
  const [first] = await heard(page);
  check('the first sentence sounds', first?.s > 0.4 && first.peak > 0.05, JSON.stringify(first));
  check('sound is running, not blocked', (await page.evaluate(() => window.ctx?.state)) === 'running');
  const bar = await player(page).innerText();
  check('title, heading, 2 sentences, 2 bullets, 2 table rows', /of 8/.test(bar), bar.replace(/\s+/g, ' '));
  check('says what it skips', bar.includes('Skipping code and non-English text'));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/player.png` });
  const outside = page.seen.filter((u) => !u.startsWith(BASE) && !/^(data|blob):/.test(u));
  check('nothing leaves for another site', outside.length === 0, outside.join(' '));

  await player(page).getByRole('button', { name: 'Pause' }).click();
  const paused = (await heard(page)).length;
  await sleep(2500);
  check('pause holds', (await heard(page)).length === paused);
  await player(page).getByRole('button', { name: /^Speed/ }).click();
  await page.getByRole('menuitemcheckbox', { name: '2×', exact: true }).click();
  await player(page).getByRole('button', { name: 'Play' }).click();
  await until(async () => (await player(page).count()) === 0, 40000);
  const all = await heard(page);
  check('reads to the end, then closes', all.length === 8 && (await player(page).count()) === 0, all.map((h) => h.s.toFixed(1)).join(' '));

  await listen(page);
  await until(async () => (await heard(page)).length > 8);
  await player(page).getByRole('button', { name: 'Stop listening' }).click();
  const n = (await heard(page)).length;
  await sleep(2500);
  check('stop stops', (await player(page).count()) === 0 && (await heard(page)).length === n);

  await page.getByText('Buy seeds').dblclick();
  await listen(page);
  await until(async () => /of \d/.test(await player(page).innerText().catch(() => '')));
  const sel = await player(page).innerText().catch(() => '');
  check('a selection is read alone', /1 of 1/.test(sel), sel.replace(/\s+/g, ' '));
  await player(page).getByRole('button', { name: 'Stop listening' }).click();

  const button = page.locator('.mn-doc-meta').getByRole('button', { name: 'Listen' });
  await page.getByText('Buy seeds').dblclick();
  await button.click();
  await until(async () => /of \d/.test(await player(page).innerText().catch(() => '')));
  const viaButton = await player(page).innerText().catch(() => '');
  check('the button under the title reads a selection alone', /1 of 1/.test(viaButton), viaButton.replace(/\s+/g, ' '));
  check('no page errors', page.errors.length === 0, page.errors.join(' | '));
}
{
  const page = await open(bangla);
  await listen(page);
  check('a Bangla page explains itself', await until(() => page.getByText('Listen speaks English text only').isVisible(), 5000));
  check('and shows no player', (await player(page).count()) === 0);
}
{
  const page = await open(long);
  const t = Date.now();
  await listen(page);
  await until(async () => (await heard(page)).length > 0);
  check('a 400-paragraph page starts within 5 s', Date.now() - t < 5000, `${Date.now() - t} ms`);
  await until(async () => (await heard(page)).length > 1);
  const [a, b] = await heard(page);
  check('no gap between sentences', b.at - a.at - a.s * 1000 < 250, `${Math.round(b.at - a.at - a.s * 1000)} ms`);
  await page.evaluate((id) => { history.pushState({}, '', `/d/${id}`); dispatchEvent(new PopStateEvent('popstate')); }, main);
  check('leaving the page stops it', await until(async () => (await player(page).count()) === 0 && (await page.evaluate(() => window.ctx.state)) === 'closed', 8000));
}
{
  const page = await open(main);
  await listen(page);
  await until(async () => (await heard(page)).length > 0);
  check('asks to be heard on silent', (await page.evaluate(() => window.kinds.join())) === 'playback');
  await page.evaluate(() => window.ctx.suspend());
  const play = player(page).getByRole('button', { name: 'Play', exact: true });
  check('sound stopped by the phone shows Play', await until(() => play.isVisible(), 3000));
  await play.click();
  check('and Play brings it back', await until(() => page.evaluate(() => window.ctx.state === 'running'), 3000));
  await player(page).getByRole('button', { name: 'Stop listening' }).click();
  check('stopping gives the sound setting back', (await page.evaluate(() => window.kinds.join())) === 'playback,auto');
}
{
  const page = await open(main, { width: 390, height: 800 });
  await page.locator('.mn-doc-meta').getByRole('button', { name: 'Listen' }).click();
  await until(async () => (await heard(page)).length > 0);
  const box = await player(page).boundingBox();
  check('fits a phone', box && box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 800 && box.height < 70, JSON.stringify(box));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/phone.png` });
}
{
  const page = await open(main);
  await page.route('**/paradee/**', (r) => r.abort());
  await listen(page);
  check('a voice that cannot load says so', await until(() => page.getByText('Listen could not start').isVisible(), 8000));
  check('and closes', (await player(page).count()) === 0);
}
await browser.close();
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
