import { contextBridge, ipcRenderer, webUtils } from 'electron';

// Preload for remote-desktop windows only. Narrow API: no raw ipcRenderer, no Node.
// File drops are handled HERE (preload runs in the isolated world and may call webUtils.getPathForFile, which needs a
// File object); the page only learns how many files were dropped, never the paths.
const cb = <T>(ch: string, f: (v: T) => void) => { ipcRenderer.on(ch, (_e, v) => f(v)); };

window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
window.addEventListener('drop', (e) => {
  e.preventDefault();
  const files = Array.from(e.dataTransfer?.files || []);
  const paths: string[] = [];
  for (const f of files) { try { const p = webUtils.getPathForFile(f); if (p) paths.push(p); } catch { /* not a disk file */ } }
  if (paths.length) ipcRenderer.send('desktop:drop', paths);
});

// "Paste files / image": main asks Chromium to paste (webContents.paste()), which fires a paste event carrying the OS clipboard's files
// (copied in Explorer / the file manager: real paths via webUtils) or an image (a screenshot: bytes, no path). Only an armed paste is
// handled, so no other paste event can start a transfer. Paths go through the same 'desktop:drop' policy path as a dropped file.
let pasteArmedUntil = 0;
const MAX_PASTE_IMAGE = 25 * 1024 * 1024;
window.addEventListener('paste', (e) => {
  if (Date.now() > pasteArmedUntil) return;
  pasteArmedUntil = 0; e.preventDefault();
  const files = Array.from(e.clipboardData?.files || []);
  const paths: string[] = []; const images: File[] = [];
  for (const f of files) {
    let p = ''; try { p = webUtils.getPathForFile(f); } catch { /* not a disk file */ }
    if (p) paths.push(p); else if (/^image\//.test(f.type) && f.size > 0 && f.size <= MAX_PASTE_IMAGE) images.push(f);
  }
  if (!paths.length && !images.length) { ipcRenderer.send('desktop:pasteNone', files.length ? 'unsupported' : 'empty'); return; }
  if (paths.length) ipcRenderer.send('desktop:drop', paths);
  for (const f of images.slice(0, 5)) f.arrayBuffer().then((b) => ipcRenderer.send('desktop:pasteImage', new Uint8Array(b))).catch(() => ipcRenderer.send('desktop:pasteNone', 'unsupported'));
}, true);

contextBridge.exposeInMainWorld('desktopApi', {
  pasteFiles: () => { pasteArmedUntil = Date.now() + 2000; return ipcRenderer.invoke('desktop:pasteFiles'); },
  clipHistory: (): Promise<{ enabled: boolean; items: unknown[] }> => ipcRenderer.invoke('desktop:clip:history'),
  clipHistOp: (a: { op: 'send' | 'copy' | 'clear' | 'pause'; id?: number; on?: boolean }) => ipcRenderer.invoke('desktop:clip:histOp', a),
  setNotes: (t: string) => ipcRenderer.send('desktop:notes:set', t),
  exportNotes: (t: string) => ipcRenderer.invoke('desktop:notes:export', t),
  setScrub: (o: unknown) => ipcRenderer.send('desktop:clip:scrub', o),
  ready: () => ipcRenderer.invoke('desktop:ready'),
  onEvent: (f: (ev: any) => void) => cb('desktop:ev', f),
  reconnect: () => ipcRenderer.send('desktop:reconnect'),
  mouse: (m: { kind: string; x: number; y: number; button?: string; delta?: number }) => ipcRenderer.send('desktop:mouse', m),
  key: (k: { code: string; key: string; down: boolean; ctrl: boolean; alt: boolean; meta: boolean; altGr?: boolean }) => ipcRenderer.send('desktop:key', k),
  tileAck: (n: number) => ipcRenderer.send('desktop:tileAck', n),
  releaseKeys: () => ipcRenderer.send('desktop:releaseKeys'),
  ctrlAltDel: () => ipcRenderer.send('desktop:cad'),
  combo: (id: string) => ipcRenderer.send('desktop:combo', id),
  saveView: (v: unknown) => ipcRenderer.send('desktop:saveView', v),
  screenshot: (png: ArrayBuffer): Promise<{ ok: boolean; canceled?: boolean; error?: string; name?: string }> => ipcRenderer.invoke('desktop:screenshot', png),
  refresh: () => ipcRenderer.send('desktop:refresh'),
  setDisplay: (n: number) => ipcRenderer.send('desktop:setDisplay', n),
  setViewOnly: (v: boolean) => ipcRenderer.send('desktop:viewOnly', v),
  setInputLock: (v: boolean) => ipcRenderer.send('desktop:lock', v),
  typeText: (s: string) => ipcRenderer.send('desktop:typeText', s),
  setSettings: (s: { type?: number; quality: number; scalePct: number; timer: number }) => ipcRenderer.send('desktop:settings', s),
  setFullscreen: (on: boolean) => ipcRenderer.send('desktop:fullscreen', on),
  cancelTransfers: () => ipcRenderer.send('desktop:xfer:cancel', 'all'),
  pasteType: () => ipcRenderer.send('desktop:pasteType'),
  disconnect: () => ipcRenderer.send('desktop:disconnect'),
  clipAuto: (on: boolean) => ipcRenderer.send('desktop:clip:auto', on),
  clipSend: () => ipcRenderer.invoke('desktop:clip:send'),
  clipGet: () => ipcRenderer.invoke('desktop:clip:get'),
});
