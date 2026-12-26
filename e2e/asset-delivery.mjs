// Run against the production build served by the disposable local server.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';

const dir = new URL('../web-react/dist/assets/', import.meta.url);
const files = (await readdir(dir)).filter(name => name.endsWith('.gz'));
assert.ok(files.length > 0);
let largest = '', size = 0;
for (const file of files) {
  const name = file.slice(0, -3);
  const original = await readFile(new URL(name, dir));
  const compressed = await readFile(new URL(file, dir));
  assert.ok(original.equals(gunzipSync(compressed)), name);
  if (original.length > size) { largest = name; size = original.length; }
}
console.log('PASS compressed asset parity', files.length);
const url = new URL('/assets/' + largest, process.env.BASE);
assert.ok(['localhost','127.0.0.1'].includes(url.hostname));
for (const encoding of ['gzip', 'identity', 'gzip;q=0']) {
  const response = await fetch(url, { headers: { 'Accept-Encoding': encoding } });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('vary'), /Accept-Encoding/i);
  assert.equal(response.headers.get('content-encoding'), encoding === 'gzip' ? 'gzip' : null);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.ok(bytes.equals(await readFile(new URL(largest, dir))));
}
console.log('PASS gzip and uncompressed delivery');
