import { BrowserWindow, clipboard, ipcMain, IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import * as path from 'path';
import { MeshClient } from '../mesh';
import { TerminalSession, isTermProtocol, TermProtocol } from './session';

export { TerminalSession } from './session';

/**
 * IPC channels (all validated; sessions are keyed by the sender's webContents id):
 *  invoke  'term:info'    ()                        -> {name, protocol, title}
 *  invoke  'term:open'    ({cols,rows,tab?})        -> {ok:true} | {ok:false,error}   (also used to reconnect after 'ended')
 *  invoke  'term:tab:new' (protocol) / 'term:tab:close' (tab)   tabs are separate shells; a missing tab id means tab 0
 *  send    'term:input'   (string)                  keystrokes/paste
 *  send    'term:resize'  ({cols,rows})
 *  invoke  'term:close'   ()                        -> true
 *  main->renderer 'term:data' (Uint8Array), 'term:status' ({kind,text,msgid}), 'term:ended' ({reason,message})
 *  main-side API: openTerminalWindow(device, protocol) -> BrowserWindow
 */
interface Tab { protocol: TermProtocol; session?: TerminalSession; inflight: number; paused: boolean }
interface Entry { nodeid: string; name: string; tabs: Map<number, Tab>; nextTab: number; client?: MeshClient }
const entries = new Map<number, Entry>();
let getClient: () => MeshClient | null = () => null;
let registered = false;

/** Tabs per window. Each tab is its own shell session (its own tunnel) on the device. */
export const MAX_TABS = 8;
const HIGH_WATER = 1 << 20, LOW_WATER = 256 << 10, MAX_CLIP = 1 << 20;
const isDim = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 1000;
const tabId = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 1000 ? v : 0); // a missing id means the first tab

export function registerTerminalIpc(clientGetter: () => MeshClient | null, snippets?: { get(): unknown[]; set(raw: unknown): unknown[] }) {
  getClient = clientGetter;
  if (registered) return; registered = true;
  const entryOf = (e: IpcMainEvent | IpcMainInvokeEvent) => (e.senderFrame?.parent ? undefined : entries.get(e.sender.id));
  const tabOf = (e: IpcMainEvent | IpcMainInvokeEvent, t: unknown) => entryOf(e)?.tabs.get(tabId(t));
  const stop = (tab: Tab) => { const s = tab.session; tab.session = undefined; tab.inflight = 0; tab.paused = false; if (s) { s.removeAllListeners(); s.close(); } };

  ipcMain.handle('term:info', (e) => { const en = entryOf(e); const t = en?.tabs.get(0); return en ? { name: en.name, protocol: t?.protocol ?? 1, title: `${en.name} - Terminal`, maxTabs: MAX_TABS } : null; });
  // Shell type chosen in the window (as in the Mesh web UI): 1 admin shell, 6 admin PowerShell, 8 user shell, 9 user PowerShell.
  // The renderer reopens that tab's session afterwards (term:open); the old session is closed there.
  ipcMain.handle('term:set-protocol', (e, p: unknown, t?: unknown) => { const tab = tabOf(e, t); if (!tab || !isTermProtocol(p)) return { ok: false }; tab.protocol = p; return { ok: true, protocol: p }; });
  // New tab: a fresh, not yet opened slot. The renderer then calls term:open with the returned id.
  ipcMain.handle('term:tab:new', (e, p: unknown) => {
    const en = entryOf(e); if (!en) return { ok: false, error: 'Unknown window' };
    if (en.tabs.size >= MAX_TABS) return { ok: false, error: `At most ${MAX_TABS} tabs` };
    if (!isTermProtocol(p)) return { ok: false, error: 'Unsupported terminal protocol' };
    const id = en.nextTab++; en.tabs.set(id, { protocol: p, inflight: 0, paused: false }); return { ok: true, tab: id };
  });
  ipcMain.handle('term:tab:close', (e, t: unknown) => { const en = entryOf(e), tab = tabOf(e, t); if (!en || !tab) return false; stop(tab); en.tabs.delete(tabId(t)); return true; });
  ipcMain.handle('term:open', async (e, a: { cols?: number; rows?: number; tab?: number }) => {
    const en = entryOf(e), tab = tabOf(e, a?.tab);
    if (!en || !tab) return { ok: false, error: 'Unknown window' };
    const c = en.client ?? getClient(); // a launch session's window uses that session's own client
    if (!c) return { ok: false, error: 'Not signed in' };
    stop(tab); // no spurious 'ended' for the replaced session
    const cols = isDim(a?.cols) ? a.cols : 80, rows = isDim(a?.rows) ? a.rows : 25, id = tabId(a?.tab);
    const s = new TerminalSession(c, en.nodeid, tab.protocol, { cols, rows });
    tab.session = s;
    const wc = e.sender;
    const send = (ch: string, p: unknown) => { if (!wc.isDestroyed()) wc.send(ch, p, id); };
    s.on('data', (b: Buffer) => {
      if (tab.session !== s) return;
      tab.inflight += b.length; send('term:data', new Uint8Array(b));
      if (!tab.paused && tab.inflight > HIGH_WATER) { tab.paused = true; s.pause(); }
    });
    s.on('status', (st) => send('term:status', st));
    s.on('ended', (x) => { if (tab.session === s) send('term:ended', x); });
    try { await s.open(); return { ok: true }; }
    catch (err: any) { if (tab.session === s) tab.session = undefined; return { ok: false, error: String(err?.message || err) }; }
  });
  ipcMain.on('term:input', (e, d, t) => { if (typeof d === 'string' && d.length < 1 << 20) tabOf(e, t)?.session?.write(d); });
  ipcMain.on('term:resize', (e, a) => { if (a && isDim(a.cols) && isDim(a.rows)) tabOf(e, a.tab)?.session?.resize(a.cols, a.rows); });
  // Renderer acks bytes xterm has actually parsed; that tab's tunnel is paused while too many are unacked.
  ipcMain.on('term:ack', (e, n, t) => {
    const tab = tabOf(e, t); if (!tab || typeof n !== 'number' || !Number.isFinite(n) || n < 0) return;
    tab.inflight = Math.max(0, tab.inflight - Math.min(n, tab.inflight));
    if (tab.paused && tab.inflight < LOW_WATER) { tab.paused = false; tab.session?.resume(); }
  });
  ipcMain.on('term:clip-write', (e, t) => { if (entryOf(e) && typeof t === 'string' && t.length <= MAX_CLIP) clipboard.writeText(t); });
  ipcMain.handle('term:clip-read', async (e) => (entryOf(e) ? String(await clipboard.readText()).slice(0, MAX_CLIP) : ''));
  // Saved commands (this PC only). The renderer decides when to insert or run one; main only stores the validated list.
  ipcMain.handle('term:snip:list', (e) => (entryOf(e) && snippets ? { ok: true, items: snippets.get() } : { ok: false, items: [] }));
  ipcMain.handle('term:snip:save', (e, raw: unknown) => (entryOf(e) && snippets ? { ok: true, items: snippets.set(raw) } : { ok: false, items: [] }));
  // With a tab id: end that tab's session. Without: end them all (the page is going away).
  ipcMain.handle('term:close', (e, t?: unknown) => { const en = entryOf(e); if (!en) return true; if (t === undefined) for (const tab of en.tabs.values()) tab.session?.close(); else tabOf(e, t)?.session?.close(); return true; });
}

/**
 * Open a terminal window for a device. protocol: 1 admin shell (default), 6 admin PowerShell, 8 user shell, 9 user PowerShell.
 * `client`: the MeshClient this window must use (a launch session's own client); omitted = the direct-mode client.
 */
export function openTerminalWindow(device: { id: string; name: string }, protocol: number = 1, client?: MeshClient): BrowserWindow {
  if (!isTermProtocol(protocol)) throw new Error('Unsupported terminal protocol');
  const w = new BrowserWindow({
    width: 900, height: 560, backgroundColor: '#14171c', title: `${device.name} - Terminal`, autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, spellcheck: false },
  });
  const id = w.webContents.id;
  entries.set(id, { nodeid: device.id, name: device.name, tabs: new Map([[0, { protocol, inflight: 0, paused: false }]]), nextTab: 1, client });
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.on('closed', () => { for (const t of entries.get(id)?.tabs.values() ?? []) { const s = t.session; s?.removeAllListeners(); s?.close(); } entries.delete(id); });
  w.loadFile(path.join(__dirname, '..', '..', 'renderer', 'terminal', 'terminal.html'));
  return w;
}
