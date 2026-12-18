// Electron harness: env -u ELECTRON_RUN_AS_NODE DISPLAY=:99 npx electron test/terminal-electron-main.js --no-sandbox --disable-gpu
const { app } = require('electron');
const fs = require('fs');
const { MeshClient, probeCert } = require('../dist/mesh.js');
const { registerTerminalIpc, openTerminalWindow } = require('../dist/terminal/index.js');
const SHOT = process.env.SHOT || '/tmp/term-shot.png';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (m) => { console.log('FAIL', m); app.exit(1); throw new Error(m); };
app.whenReady().then(async () => {
  const S = 'https://localhost:4431', p = await probeCert(S);
  const c = new MeshClient(S, p.hash); await c.connect('testadmin', 'Test-Pass-123!');
  const dev = (await c.getDevices()).find((d) => d.name === 'dev-mesh' && d.online);
  registerTerminalIpc(() => c);
  const w = openTerminalWindow(dev, 1);
  const logs = []; w.webContents.on('console-message', (e) => logs.push(e.message || JSON.stringify(e)));
  await new Promise((r) => w.webContents.once('did-finish-load', r));
  const text = () => w.webContents.executeJavaScript(`document.querySelector('.xterm-rows').innerText + '|' + document.getElementById('status').textContent`);
  const waitFor = async (re, what) => { for (let i = 0; i < 80; i++) { const t = await text(); if (re.test(t)) return t; await sleep(250); } fail('timeout ' + what + ': ' + (await text())); };
  const type = async (s) => { for (const ch of s) { if (ch === '\n') { w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' }); w.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' }); } else { w.webContents.sendInputEvent({ type: 'keyDown', keyCode: ch }); w.webContents.sendInputEvent({ type: 'char', keyCode: ch }); w.webContents.sendInputEvent({ type: 'keyUp', keyCode: ch }); } } };
  await waitFor(/\|Connected/, 'connected'); console.log('PASS page connected, status line shows Connected');
  w.webContents.focus();
  await type('echo ui_$((6*7))_ok\n');
  await waitFor(/\nui_42_ok\s*\n/, 'typed command output'); console.log('PASS typed keystrokes reach shell, output rendered in xterm');
  w.setSize(1200, 700); await sleep(1000);
  await type('stty size\n'); await sleep(1500);
  const t = await text(); const m = t.match(/\n(\d+) (\d+)\s*\n/); console.log(m ? 'PASS resize propagated: stty size = ' + m[1] + ' ' + m[2] : 'FAIL no stty size'); 
  fs.writeFileSync(SHOT, (await w.webContents.capturePage()).toPNG());
  // end session from remote, then reconnect via button
  await type('exit\n');
  await waitFor(/\|Session ended/, 'ended status'); console.log('PASS ended status shown after remote exit');
  await w.webContents.executeJavaScript(`document.getElementById('re').click()`);
  await waitFor(/\|Connected/, 'reconnected'); w.webContents.focus();
  await type('echo back_$((1+2))\n'); await waitFor(/back_3\s*\n/, 'reconnect output'); console.log('PASS reconnect button opens fresh session');
  // shell type selector: an unsupported value is refused; choosing another type opens a fresh session with it
  const bad = await w.webContents.executeJavaScript(`window.term.setProtocol(99)`); console.log(bad && bad.ok === false ? 'PASS unsupported shell type refused' : 'FAIL unsupported shell type accepted ' + JSON.stringify(bad));
  await w.webContents.executeJavaScript(`(()=>{const s=document.getElementById('shell');s.value='8';s.dispatchEvent(new Event('change'))})()`);
  await sleep(500); await waitFor(/\|Connected/, 'reconnected after shell change'); w.webContents.focus();
  await type('echo shell_$((2+3))\n'); await waitFor(/shell_5\s*\n/, 'output after shell change'); console.log('PASS choosing another shell type opens a new session');
  const sel = await w.webContents.executeJavaScript(`[...document.getElementById('shell').options].map(o=>o.value).join(',')`); console.log(sel === '1,6,8,9' ? 'PASS shell selector offers admin/user cmd and PowerShell' : 'FAIL options ' + sel);
  const csp = logs.filter((l) => /Content Security Policy|Refused/i.test(l)); console.log(csp.length ? 'FAIL CSP violations: ' + csp.join(' / ') : 'PASS no CSP violations');
  const iso = await w.webContents.executeJavaScript(`typeof require + typeof process`); console.log(iso === 'undefinedundefined' ? 'PASS renderer has no node globals' : 'FAIL ' + iso);
  c.close(); app.exit(0);
});
setTimeout(() => { console.log('FAIL global timeout'); app.exit(2); }, 90000);
