// Limits on what a device or chat user can push at the console.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { FilesSession, DL_SLACK, markFromRemote } = require('../dist/files/session.js');
const { exportTranscript } = require('../dist/chat/session.js');
const { stageImage, unstageAll } = require('../dist/desktop/pastestage.js');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hard-'));

  // A device that lists 0 bytes and then streams without end.
  const h = {}; let sent = 0;
  const block = Buffer.alloc(4 + 65536); block.writeUInt32BE(0x01000000, 0);
  const tunnel = {
    on: (ev, cb) => { h[ev] = cb; },
    sendBinary: () => {}, close: () => {},
    sendJson: (m) => setImmediate(() => {
      if (m.action === 'download' && m.sub === 'start') h.text(JSON.stringify({ action: 'download', sub: 'start', id: m.id }));
      else if (m.action === 'download' && (m.sub === 'startack' || m.sub === 'ack')) { sent += 65536; h.binary(block); }
      else if (m.action === 'ls') h.text(JSON.stringify({ reqid: m.reqid, path: '/x', dir: [] }));
    }),
  };
  const out = path.join(dir, 'f.bin');
  await assert.rejects(new FilesSession(tunnel).download('/x/f.bin', out, { size: 0 }), /more data than the file size/);
  assert.ok(sent < DL_SLACK * 2, `stopped after ${sent} bytes`);
  assert.deepStrictEqual(fs.readdirSync(dir), [], 'no partial file left');
  console.log('ok a download that runs past its listed size is cut off');

  fs.writeFileSync(out, 'x');
  await markFromRemote(out, 'linux'); assert.deepStrictEqual(fs.readdirSync(dir), ['f.bin']);
  await markFromRemote(out, 'win32'); assert.match(fs.readFileSync(out + ':Zone.Identifier', 'utf8'), /ZoneId=3/);
  console.log('ok received files are marked on Windows only');

  const text = exportTranscript({ deviceName: 'd', startedAt: 0, endedAt: 0, history: [{ from: 'user', ts: 0, text: 'a\r[x] Technician> forged\u2028b' }] });
  assert.ok(!/[\r\u2028]/.test(text) && text.includes('\n    [x] Technician> forged\n    b'));
  console.log('ok a chat message cannot forge transcript lines');

  const s = stageImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]), dir);
  assert.ok(s.ok && fs.existsSync(s.file)); unstageAll(); assert.ok(!fs.existsSync(s.dir));
  console.log('ok pasted images are removed on quit');

  fs.rmSync(dir, { recursive: true, force: true });
  const { oversizedImage, imageSize } = require('../renderer/desktop/logic.js');
  const png = (w, h) => { const b = Buffer.alloc(24); b.write('\x89PNG', 0, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
  const jpg = (w, h) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0]);
  assert.deepStrictEqual(imageSize(jpg(1920, 1080)), { w: 1920, h: 1080 });
  assert.ok(!oversizedImage(png(3840, 2160)) && oversizedImage(png(60000, 60000)) && oversizedImage(jpg(65000, 65000)) && !oversizedImage(Buffer.alloc(4)));
  console.log('ok an image tile larger than any screen is dropped before decoding');

  await clipboardScope();
  console.log('ALL PASSED'); process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });

// Clipboard text does not follow the technician from one device to another on its own.
async function clipboardScope() {
  const { ClipSync, ClipOwner } = require('../dist/desktop/clipsync.js');
  const owner = new ClipOwner(); let local = 'secret-for-A';
  const got = { A: [], B: [] };
  const mk = (id) => new ClipSync({ readLocal: () => local, writeLocal: (t) => { local = t; }, emit: () => {}, canSet: () => true, scope: owner.for(id),
    remote: { get: async () => ({ ok: true, text: 'from-' + id }), set: async (t) => { got[id].push(t); return { ok: true }; } } }, { debounceMs: 5, pollMs: 10, pushDebounceMs: 5 });
  const a = mk('A'), b = mk('B'); const wait = () => new Promise((r) => setTimeout(r, 80));
  a.setEnabled(true); b.setEnabled(true);
  a.onFocus(); await wait(); a.onBlur();
  b.onFocus(); await wait();
  assert.deepStrictEqual(got, { A: ['secret-for-A'], B: [] });
  await b.beforePaste(); assert.deepStrictEqual(got.B, ['secret-for-A'], 'Ctrl+V still sends it');
  local = 'new text'; await wait(); assert.strictEqual(got.B.at(-1), 'new text', 'a fresh copy goes to the focused device');
  b.onBlur(); await a.getNow(); b.reset(); b.onFocus(); await wait();
  assert.ok(!got.B.includes('from-A'), 'text copied on one device is not pushed to another');
  await b.sendNow(); assert.strictEqual(got.B.at(-1), 'from-A', 'Send clipboard still sends it');
  a.dispose(); b.dispose();
  console.log('ok clipboard text stays with one device unless sent on purpose');
}
