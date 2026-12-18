// In-process Electron checks (no Mesh server needed): paste of files and images, clean-up settings, history operations.
//   env -u ELECTRON_RUN_AS_NODE DISPLAY=:99 npx electron test/clipplus-electron.js --no-sandbox --disable-gpu
const { app, ipcMain, clipboard, ClipboardItem } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path');
const d = (p) => require(path.join(__dirname, '..', 'dist', p));
const { registerDesktop } = d('desktop/index.js');
const { FILES_DISABLED_MESSAGE } = d('launch/capabilities.js');
let fails = 0; const check = (n, ok, ev) => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok || ev === undefined ? '' : '  [' + JSON.stringify(ev) + ']')); if (!ok) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await f(); if (v) return v; } catch { /* retry */ } await sleep(100); } return false; };
const png = fs.readFileSync(path.join(__dirname, 'fixtures-paste.png'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rivet-clipplus-'));

app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const drops = []; const prefsLog = { scrub: [], hist: [] };
  const host = {
    getClient: () => null,
    onDrop: (i) => { drops.push(i.paths.slice()); return { ok: false, message: 'test: not sent' }; },
    prefs: { clipSync: () => false, setClipSync() {}, getBounds: () => undefined, setBounds() {}, clipScrub: () => ({ trim: false, ascii: false, invisible: false, singleLine: false, eol: 'keep' }), setClipScrub: (o) => prefsLog.scrub.push(o), clipHistory: () => true, setClipHistory: (v) => prefsLog.hist.push(v) },
  };
  const desk = registerDesktop(ipcMain, host);
  const open = async (caps) => {
    const r = desk.openWindow('node//CLIPPLUS-TEST-' + Math.random().toString(16).slice(2), 'LAB', { caps, client: undefined });
    const w = r.window; await until(() => !w.webContents.isLoading()); await sleep(300); w.show(); w.focus(); await sleep(200);
    return w;
  };
  const toastText = (w) => w.webContents.executeJavaScript(`document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent`);
  const call = (w, code) => w.webContents.executeJavaScript(code);

  const w = await open({ clipboard: true, files: true });
  // --- files ---
  const f1 = path.join(tmp, 'hello world.txt'); fs.writeFileSync(f1, 'hi');
  await clipboard.write([new ClipboardItem({ 'text/uri-list': 'file://' + encodeURI(f1) + '\r\n' })]);
  drops.length = 0; await call(w, 'window.desktopApi.pasteFiles()');
  check('paste files: the copied file is queued with its real path', await until(() => drops.length === 1 && drops[0].length === 1 && drops[0][0] === f1), drops);

  // --- image ---
  await clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })]);
  drops.length = 0; await call(w, 'window.desktopApi.pasteFiles()');
  const got = await until(() => drops.length === 1 && drops[0].length === 1 && drops[0][0]);
  check('paste image: staged as a Rivet-paste-<time>.png file in a private rivet-paste-* folder', !!got && /rivet-paste-[0-9a-f]+[\\/]Rivet-paste-\d{8}-\d{6}\.png$/.test(got), got);
  let bytes = null; try { bytes = fs.readFileSync(got); } catch { /* checked below */ }
  check('...and it holds a real PNG', !!bytes && bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), bytes && bytes.length);
  if (got && process.platform !== 'win32') check('...in a 0700 folder', (fs.statSync(path.dirname(got)).mode & 0o777) === 0o700);

  // --- nothing useful on the clipboard ---
  await clipboard.writeText('just some text');
  drops.length = 0; await call(w, 'window.desktopApi.pasteFiles()');
  check('text only on the clipboard: no transfer, and the window says why', await until(async () => /no file or image/i.test(await toastText(w))) && drops.length === 0, await toastText(w));

  // --- not armed: a paste the page did not ask for never starts a transfer ---
  await clipboard.write([new ClipboardItem({ 'text/uri-list': 'file://' + encodeURI(f1) + '\r\n' })]);
  drops.length = 0; w.webContents.paste(); await sleep(800);
  check('an unarmed paste event starts nothing', drops.length === 0, drops);

  // --- Ctrl+Alt+Shift+V is a local shortcut: it pastes files, and is not sent to the device ---
  drops.length = 0;
  await call(w, `document.getElementById('cv').focus(); window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyV', key: 'V', ctrlKey: true, altKey: true, shiftKey: true, bubbles: true, cancelable: true }))`);
  check('Ctrl+Alt+Shift+V pastes files', await until(() => drops.length === 1 && drops[0][0] === f1), drops);

  // --- file transfer disabled for the session ---
  const w2 = await open({ clipboard: true, files: false });
  drops.length = 0; await call(w2, 'window.desktopApi.pasteFiles()');
  check('files disabled: refused with the policy message, nothing queued', await until(async () => (await toastText(w2)) === FILES_DISABLED_MESSAGE) && drops.length === 0, await toastText(w2));
  check('files disabled: the Paste files button is hidden', await call(w2, `document.getElementById('bPasteFiles').hidden === true`));

  // --- clipboard disabled, files allowed: the menu stays for Paste files only ---
  const w3 = await open({ clipboard: false, files: true });
  check('clipboard off, files on: Paste files stays, clipboard-only items are hidden', await call(w3, `!document.getElementById('mClip').hidden && !document.getElementById('bPasteFiles').hidden && [...document.querySelectorAll('#pClip [data-clip]')].every((e) => e.hidden)`));

  // --- scrub settings reach prefs, sanitised ---
  await call(w, `window.desktopApi.setScrub({ trim: true, ascii: 'yes', invisible: true, singleLine: false, eol: 'bogus', extra: 1 })`); await sleep(300);
  check('scrub options are sanitised and stored', JSON.stringify(prefsLog.scrub.at(-1)) === JSON.stringify({ trim: true, ascii: false, invisible: true, singleLine: false, eol: 'keep' }), prefsLog.scrub);

  // --- history operations ---
  const h0 = await call(w, `window.desktopApi.clipHistory()`);
  check('history starts empty and on', h0.enabled === true && h0.items.length === 0, h0);
  const bad = await call(w, `window.desktopApi.clipHistOp({ op: 'send', id: 12345 })`);
  check('history: an unknown entry is refused with a message', bad.ok === false && /no longer/.test(bad.error || ''), bad);
  const badOp = await call(w, `window.desktopApi.clipHistOp({ op: 'rm -rf', id: 1 })`);
  check('history: an unknown operation is refused', badOp.ok === false, badOp);
  const p1 = await call(w, `window.desktopApi.clipHistOp({ op: 'pause', on: false })`);
  check('history: pause turns it off and remembers the choice', p1.ok && p1.enabled === false && prefsLog.hist.at(-1) === false, p1);
  const p2 = await call(w, `window.desktopApi.clipHistOp({ op: 'pause', on: true })`);
  check('history: resume turns it on', p2.ok && p2.enabled === true && prefsLog.hist.at(-1) === true);
  check('history: Clear works on an empty history', (await call(w, `window.desktopApi.clipHistOp({ op: 'clear' })`)).ok === true);

  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ }
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  app.exit(fails ? 1 : 0);
});
setTimeout(() => { console.log('FAIL global timeout'); app.exit(2); }, 90000);
