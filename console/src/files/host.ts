// Electron-main glue for the file manager: window creation, IPC handlers, per-device transfer queues.
// main.ts wiring (documented in the final report):
//   import { registerFilesIpc, openFileManager, uploadToDevice } from './files/host';
//   registerFilesIpc(ipcMain);                         // once, in app.whenReady
//   openFileManager(client, { id, name, os })          // from the "Files" button
//   uploadToDevice(client, nodeid, paths, remoteDir)   // from 'desktop:drop'
import { BrowserWindow, IpcMain, IpcMainInvokeEvent, nativeImage } from 'electron';
import * as path from 'path';
import { MeshClient } from '../mesh';
import { FilesSession } from './session';
import { TransferQueue, Job, Conflict, BatchHandle } from './queue';
import { rjoin, validName } from './paths';
import * as lfs from './localfs';
import * as fs from 'fs';
import { makeDragRoot, removeDragRoot, sweepDragRoots, isDirectChild, DRAG_MAX_BYTES, DRAG_MAX_ITEMS, DRAG_ICON_PNG_B64 } from './dragout';

export interface DeviceRef { id: string; name: string; os?: string }
interface Ctx { win: BrowserWindow; client: MeshClient; dev: DeviceRef; queue: TransferQueue; onUpdate: (j: Job) => void; onCleared: () => void; dragRoot?: string; dragSeq: number; dragReady: string[]; dragIds: number[] }

/** Audit hook (launch sessions report these to Core). Carries no file contents; `path` is the REMOTE path and is filtered by the reporter. */
export interface FileAuditEvent { type: 'file_upload' | 'file_download' | 'file_delete' | 'file_rename' | 'file_mkdir'; result: 'ok' | 'error' | 'cancelled'; bytes?: number; count?: number; path?: string }
let audit: ((client: MeshClient, ev: FileAuditEvent) => void) | null = null;
export function setFilesAudit(fn: ((client: MeshClient, ev: FileAuditEvent) => void) | null): void { audit = fn; }
const emitAudit = (client: MeshClient, ev: FileAuditEvent) => { try { audit?.(client, ev); } catch { /* auditing never breaks file operations */ } };

const queues = new WeakMap<MeshClient, Map<string, TransferQueue>>();
const allQueues = new Set<TransferQueue>();
/** True while any transfer in any queue is queued or running (the app must not quit then). */
export function anyTransferActive(): boolean { for (const q of allQueues) { if ((q as any).disposed) allQueues.delete(q); else if (q.active > 0) return true; } return false; }
const ctxs = new Map<number, Ctx>(); // webContents.id -> window context
let registered = false;

/** One shared queue per (server connection, device): the file window and the desktop drop target feed the same list. */
export function getTransferQueue(client: MeshClient, nodeid: string): TransferQueue {
  let m = queues.get(client); if (!m) { m = new Map(); queues.set(client, m); client.on('closed', () => { for (const q of m!.values()) q.dispose(); m!.clear(); }); }
  let q = m.get(nodeid);
  if (!q || (q as any).disposed) {
    q = new TransferQueue({ openSession: () => FilesSession.open(client, nodeid), concurrency: 2 }); m.set(nodeid, q); allQueues.add(q);
    const reported = new Set<string>();
    q.on('update', (j: Job) => {
      const result = j.state === 'done' ? 'ok' : j.state === 'failed' ? 'error' : j.state === 'cancelled' ? 'cancelled' : null;
      if (!result || reported.has(`${j.id}:${j.state}:${j.attempts}`)) return;
      reported.add(`${j.id}:${j.state}:${j.attempts}`);
      emitAudit(client, { type: j.kind === 'upload' ? 'file_upload' : 'file_download', result, bytes: j.state === 'done' ? j.size : j.transferred, path: j.kind === 'upload' ? j.dst : j.src });
    });
  }
  return q;
}

/** For the desktop window's 'desktop:drop': recursive upload of dropped files/folders. Resolves once everything is queued. */
export async function uploadToDevice(client: MeshClient, nodeid: string, localPaths: string[], remoteDir: string, conflict: Conflict = 'rename', o: { createDir?: boolean } = {}): Promise<BatchHandle> {
  const q = getTransferQueue(client, nodeid);
  // Drop target folders such as /tmp/rivet-transfers may not exist yet; creating an existing one is harmless (any real problem shows up in the upload itself).
  if (o.createDir) { try { await (await q.getControl()).mkdir(remoteDir); } catch { /* exists, or uploadPaths reports why not */ } }
  return q.uploadPaths(localPaths.map((p) => lfs.normLocal(p)), remoteDir, { conflict });
}

const ok = <T extends object>(v?: T) => ({ ok: true as const, ...(v || {}) });
const fail = (e: any) => ({ ok: false as const, error: String(e?.message || e) });

function ctxOf(e: IpcMainInvokeEvent): Ctx {
  const c = ctxs.get(e.sender.id);
  if (!c || e.senderFrame?.parent) throw new Error('Not a file manager window');
  return c;
}
const strArr = (v: unknown): string[] => { if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw new Error('Invalid arguments'); return v as string[]; };
const str = (v: unknown): string => { if (typeof v !== 'string') throw new Error('Invalid arguments'); return v; };
const conflictOf = (v: unknown): Conflict => (v === 'overwrite' || v === 'skip' ? v : 'rename');

export function registerFilesIpc(ipc: IpcMain): void {
  if (registered) return; registered = true;
  sweepDragRoots();
  const h = (ch: string, fn: (c: Ctx, a: any) => Promise<any> | any) =>
    ipc.handle(ch, async (e, a) => { try { return await fn(ctxOf(e), a ?? {}); } catch (err) { return fail(err); } });

  h('files:init', (c) => ok({ host: c.dev.name, remoteWindows: /windows/i.test(c.dev.os || ''), localHome: lfs.homeDir(), sep: path.sep, platform: process.platform, jobs: c.queue.list() }));
  h('files:local:ls', async (_c, a) => ok(await lfs.listLocal(a.path === '' ? '' : str(a.path))));
  h('files:local:home', async () => ok(await lfs.listLocal(lfs.homeDir())));
  h('files:local:mkdir', async (_c, a) => { await lfs.mkdirLocal(str(a.dir), str(a.name)); return ok(); });
  h('files:local:rename', async (_c, a) => { await lfs.renameLocal(str(a.dir), str(a.oldName), str(a.newName)); return ok(); });
  h('files:local:delete', async (_c, a) => { await lfs.deleteLocal(str(a.dir), strArr(a.names)); return ok(); });

  h('files:remote:ls', async (c, a) => ok(await (await c.queue.getControl()).ls(str(a.path))));
  h('files:remote:mkdir', async (c, a) => {
    if (!validName(a.name)) throw new Error('Invalid folder name');
    const p = rjoin(str(a.dir), a.name);
    try { const s = await c.queue.getControl(); await s.mkdir(p); } catch (e) { emitAudit(c.client, { type: 'file_mkdir', result: 'error', path: p }); throw e; }
    emitAudit(c.client, { type: 'file_mkdir', result: 'ok', path: p }); return ok();
  });
  h('files:remote:rename', async (c, a) => {
    const p = rjoin(str(a.dir), str(a.oldName));
    try { await (await c.queue.getControl()).rename(str(a.dir), str(a.oldName), str(a.newName)); } catch (e) { emitAudit(c.client, { type: 'file_rename', result: 'error', path: p }); throw e; }
    emitAudit(c.client, { type: 'file_rename', result: 'ok', path: p }); return ok();
  });
  h('files:remote:delete', async (c, a) => {
    const names = strArr(a.names); const p = names.length ? rjoin(str(a.dir), names[0]) : str(a.dir);
    try { await (await c.queue.getControl()).remove(str(a.dir), names); } catch (e) { emitAudit(c.client, { type: 'file_delete', result: 'error', count: names.length, path: p }); throw e; }
    emitAudit(c.client, { type: 'file_delete', result: 'ok', count: names.length, path: p }); return ok();
  });

  // Send = local -> remote, Receive = remote -> local. OS drops arrive as absolute local paths resolved by the preload.
  h('files:send', async (c, a) => { const r = await c.queue.uploadPaths(strArr(a.paths).map((p) => lfs.normLocal(p)), str(a.remoteDir), { conflict: conflictOf(a.conflict) }); return ok({ ids: r.ids, skipped: r.skipped.length }); });
  h('files:receive', async (c, a) => { const r = await c.queue.downloadPaths(strArr(a.paths), lfs.normLocal(a.localDir), { conflict: conflictOf(a.conflict) }); return ok({ ids: r.ids, skipped: r.skipped.length }); });
  // Drag out to this PC (Explorer, desktop): the selected remote items are downloaded to a private temp folder (same queue, same audit as
  // Receive), then the native drag starts from there. One preparation at a time; the folder is deleted when the window closes.
  const dragEvent = (c: Ctx, p: unknown) => { if (!c.win.isDestroyed()) c.win.webContents.send('files:dragout', p); };
  h('files:dragout:prepare', async (c, a) => {
    const paths = strArr(a.paths); if (!paths.length) throw new Error('Nothing selected');
    if (paths.length > DRAG_MAX_ITEMS) throw new Error(`Select at most ${DRAG_MAX_ITEMS} items to drag out`);
    if (c.dragIds.length && c.queue.list().some((j) => c.dragIds.includes(j.id) && (j.state === 'queued' || j.state === 'running'))) throw new Error('Still preparing the previous selection');
    c.dragReady = []; c.dragIds = [];
    if (!c.dragRoot) c.dragRoot = makeDragRoot();
    const sub = path.join(c.dragRoot, `p${++c.dragSeq}`);
    const b = await c.queue.downloadPaths(paths, sub, { conflict: 'rename' });
    c.dragIds = b.ids;
    const total = c.queue.list().filter((j) => b.ids.includes(j.id)).reduce((n, j) => n + (j.size || 0), 0);
    if (total > DRAG_MAX_BYTES) { for (const id of b.ids) c.queue.cancel(id); c.dragIds = []; throw new Error(`That is more than ${Math.round(DRAG_MAX_BYTES / 1048576)} MB. Use Receive for large items.`); }
    b.done.then((jobs) => {
      if (c.win.isDestroyed()) return;
      const bad = jobs.find((j) => j.state === 'failed' || j.state === 'cancelled');
      if (bad) { dragEvent(c, { state: 'failed', error: bad.state === 'cancelled' ? 'Cancelled' : String(bad.error || 'Download failed') }); return; }
      let names: string[] = []; try { names = fs.readdirSync(sub); } catch { /* none */ }
      c.dragReady = names.map((n) => path.join(sub, n));
      dragEvent(c, c.dragReady.length ? { state: 'ready', count: c.dragReady.length, bytes: total } : { state: 'failed', error: 'Nothing was downloaded' });
    }).catch(() => dragEvent(c, { state: 'failed', error: 'Download failed' }));
    return ok({ ids: b.ids.length });
  });
  h('files:queue:list', (c) => ok({ jobs: c.queue.list() }));
  h('files:queue:cancel', (c, a) => { if (a.id === 'all') c.queue.cancelAll(); else c.queue.cancel(Number(a.id)); return ok(); });
  h('files:queue:retry', (c, a) => { c.queue.retry(Number(a.id)); return ok(); });
  h('files:queue:clear', (c) => { c.queue.clearFinished(); return ok(); });
  h('files:close', (c) => { c.win.close(); return ok(); });
  // The native drag must start from the drag gesture itself, so this is a fire-and-forget message, not an invoke. Only paths this window staged are accepted.
  ipc.on('files:dragout:start', (e) => {
    const c = ctxs.get(e.sender.id); if (!c || e.senderFrame?.parent || !c.dragRoot || !c.dragReady.length) return;
    const files = c.dragReady.filter((p) => isDirectChild(path.dirname(p), p) && path.dirname(path.dirname(p)) === path.resolve(c.dragRoot!) && fs.existsSync(p));
    if (!files.length) { dragEvent(c, { state: 'failed', error: 'The prepared files are gone. Prepare them again.' }); return; }
    try { e.sender.startDrag({ file: files[0], files, icon: nativeImage.createFromDataURL('data:image/png;base64,' + DRAG_ICON_PNG_B64) } as any); } catch { dragEvent(c, { state: 'failed', error: 'Could not start the drag' }); }
  });
}

/** Open (or focus) the dual-pane file manager for a device. */
export function openFileManager(client: MeshClient, dev: DeviceRef, parent?: BrowserWindow): BrowserWindow {
  for (const c of ctxs.values()) if (c.client === client && c.dev.id === dev.id && !c.win.isDestroyed()) { c.win.focus(); return c.win; }
  const win = new BrowserWindow({
    width: 1240, height: 780, minWidth: 900, minHeight: 520, backgroundColor: '#14171c', title: `Files: ${dev.name}`, parent,
    webPreferences: { preload: path.join(__dirname, 'preload-files.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, spellcheck: false },
  });
  const queue = getTransferQueue(client, dev.id);
  const wcId = win.webContents.id;
  const send = (ch: string, p?: unknown) => { if (!win.isDestroyed()) win.webContents.send(ch, p); };
  const ctx: Ctx = { win, client, dev, queue, onUpdate: (j) => send('files:update', j), onCleared: () => send('files:cleared'), dragSeq: 0, dragReady: [], dragIds: [] };
  ctxs.set(wcId, ctx);
  queue.on('update', ctx.onUpdate); queue.on('cleared', ctx.onCleared);
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.setMenuBarVisibility(false);
  win.on('closed', () => {
    removeDragRoot(ctx.dragRoot);
    queue.off('update', ctx.onUpdate); queue.off('cleared', ctx.onCleared); ctxs.delete(wcId);
    // drop the tunnels once nothing is running and no window is attached (a fresh queue is created next time)
    const disposeIfUnused = () => { if (queue.active === 0 && ![...ctxs.values()].some((c) => c.queue === queue)) queue.dispose(); };
    if (queue.active === 0) disposeIfUnused(); else queue.once('idle', disposeIfUnused);
  });
  win.loadFile(path.join(__dirname, '..', '..', 'renderer', 'files', 'files.html'));
  return win;
}
