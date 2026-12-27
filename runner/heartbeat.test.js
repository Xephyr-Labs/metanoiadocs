import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

async function runOnce(t, heartbeatStatus) {
  const requests = [];
  const server = createServer(async (req, res) => {
    if (req.url === '/api/me') return res.end('{"name":"Test runner"}');
    if (req.url === '/api/agent/runs/next') return res.end(JSON.stringify({
      id: 'job', trigger: 'manual', claimId: 'current', heartbeatMs: 50,
      prompt: 'Review the launch plan', task: { title: 'Launch', status: 'todo', project_name: 'Website' },
    }));
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push({ path: req.url, ...JSON.parse(body) });
    res.writeHead(req.url.endsWith('/heartbeat') ? heartbeatStatus : 204).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const child = spawn(process.execPath, [
    fileURLToPath(new URL('./index.js', import.meta.url)), '--once',
    '--url', 'http://127.0.0.1:' + server.address().port,
    '--command', 'node -e process.stdin.pipe(process.stdout);setTimeout(()=>console.log("finished-work"),400)',
  ], { env: { ...process.env, METANOIA_TOKEN: 'local-test' }, timeout: 8000 });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  const [exit] = await once(child, 'close');
  assert.equal(exit, 0);
  return { requests, output };
}

test('the runner renews its active claim and reports the same identifier', async t => {
  const { requests } = await runOnce(t, 204);
  assert.ok(requests.length > 1);
  assert.ok(requests.every(r => r.claimId === 'current'));
  assert.ok(requests.slice(0, -1).every(r => r.path === '/api/agent/runs/job/heartbeat'));
  assert.equal(requests.at(-1).path, '/api/agent/runs/job/result');
  assert.match(requests.at(-1).result, /Review the launch plan/);
});

test('HTTP 404 on renewal stops local work and suppresses the result', async t => {
  const { requests, output } = await runOnce(t, 404);
  assert.deepEqual(requests, [{ path: '/api/agent/runs/job/heartbeat', claimId: 'current' }]);
  assert.match(output, /claim lost/);
  assert.doesNotMatch(output, /^finished-work$/m);
});

test('a temporary server error still allows the command to finish and report', async t => {
  const { requests } = await runOnce(t, 503);
  assert.equal(requests.at(-1).path, '/api/agent/runs/job/result');
  assert.match(requests.at(-1).result, /finished-work/);
});
