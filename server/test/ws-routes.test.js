// MeshCentral's web routes get their sockets from express-ws, and several of them (for example the web SSH relays) accept
// client input only when a text frame arrives as a string. ws 7 delivers strings, ws 8 delivers Buffers. This also checks
// that no installed copy of ws is older than its line's security fix.
'use strict';
const assert = require('assert'), path = require('path'), fs = require('fs');
const dirOf = (name, from) => path.dirname(require.resolve(`${name}/package.json`, { paths: [from] }));
const meshDir = path.dirname(require.resolve('meshcentral/package.json'));
const expressWsDir = dirOf('express-ws', meshDir);
const express = require(require.resolve('express', { paths: [meshDir] }));
const expressWs = require(expressWsDir);
const Client = require('ws');

const atLeast = (v, min) => v.split('.').map(Number).reduce((r, n, i) => r || Math.sign(n - min[i]), 0) >= 0;
const lock = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package-lock.json'), 'utf8'));
for (const [key, p] of Object.entries(lock.packages)) {
  if (!key.endsWith('node_modules/ws')) continue;
  assert(atLeast(p.version, p.version.startsWith('7.') ? [7, 5, 16] : [8, 23, 4]), `${key} ${p.version} is older than the fixed release`);
}

const app = express();
expressWs(app);
app.ws('/echo', (ws) => ws.on('message', (data) => ws.send(`${typeof data}:${data}`)));
const server = app.listen(0, '127.0.0.1', () => {
  const c = new Client(`ws://127.0.0.1:${server.address().port}/echo`);
  const fail = (e) => { console.error('FAIL', e.message); process.exit(1); };
  const timer = setTimeout(() => fail(new Error('no reply')), 5000);
  c.on('error', fail);
  c.on('open', () => c.send('héllo'));
  c.on('message', (m) => {
    clearTimeout(timer);
    try { assert.strictEqual(String(m), 'string:héllo'); } catch (e) { fail(e); }
    console.log('ok   text frames reach express-ws routes as strings; all copies of ws are patched');
    c.close(); server.close(); process.exit(0);
  });
});
