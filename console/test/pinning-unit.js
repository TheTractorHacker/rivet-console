// A pinned (not publicly trusted) server certificate must be enforced before anything is written to the socket.
const assert = require('assert');
const https = require('https');
const tls = require('tls');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const WebSocket = require('ws');
const { MeshClient } = require('../dist/mesh.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pin-'));
function cert(name) {
  const key = path.join(dir, name + '.key'), crt = path.join(dir, name + '.crt');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', key, '-out', crt], { stdio: 'ignore' });
  const c = { key: fs.readFileSync(key), cert: fs.readFileSync(crt) };
  c.hash = crypto.createHash('sha384').update(new crypto.X509Certificate(c.cert).raw).digest('hex');
  return c;
}

(async () => {
  const good = cert('good'), evil = cert('evil');
  let requests = [];
  const srv = https.createServer({ key: good.key, cert: good.cert });
  const wss = new WebSocket.Server({ noServer: true });
  srv.on('upgrade', (req, sock, head) => { requests.push(req.url); wss.handleUpgrade(req, sock, head, (ws) => ws.on('message', () => ws.send(JSON.stringify({ action: 'serverinfo', serverinfo: {} })))); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port, base = `https://localhost:${port}`;

  const dial = (pin) => new Promise((resolve) => {
    const c = new MeshClient(base); c.tlsPin = pin;
    const ws = new WebSocket(c.wsUrl('meshrelay.ashx', 'auth=cookie'), c.wsOptions());
    ws.on('open', () => { ws.close(); resolve('open'); });
    ws.on('error', (e) => resolve(e.message));
  });

  assert.strictEqual(await dial(good.hash), 'open');
  assert.strictEqual(requests.length, 1);
  assert.match(await dial(evil.hash), /Pinned certificate mismatch/);
  assert.strictEqual(requests.length, 1, 'nothing reaches a server with the wrong certificate');
  assert.match(await dial(undefined), /self.signed/i, 'no pin: an untrusted certificate is refused');
  console.log('ok relay socket enforces the pin');

  const c = new MeshClient(base, good.hash); await c.connect('u', 'p'); c.close();
  console.log('ok sign-in works with the right pin');

  // The attack: the certificate probe reaches the real server, the next connection does not.
  let handshakes = 0;
  srv.on('secureConnection', () => { if (++handshakes === 1) srv.setSecureContext({ key: evil.key, cert: evil.cert }); });
  requests = [];
  const victim = new MeshClient(base, good.hash);
  await assert.rejects(victim.connect('u', 'p'), /Pinned certificate mismatch/);
  assert.strictEqual(requests.length, 0);
  console.log('ok certificate swapped after the probe is refused before anything is sent');

  wss.close(); srv.closeAllConnections(); srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log('ALL PASSED'); process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
