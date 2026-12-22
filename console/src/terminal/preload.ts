import { contextBridge, ipcRenderer } from 'electron';

// Narrow API for the terminal page only.
contextBridge.exposeInMainWorld('term', {
  info: () => ipcRenderer.invoke('term:info'),
  setProtocol: (p: number, tab = 0) => ipcRenderer.invoke('term:set-protocol', Number(p), tab),
  newTab: (p: number): Promise<{ ok: boolean; tab?: number; error?: string }> => ipcRenderer.invoke('term:tab:new', Number(p)),
  closeTab: (tab: number) => ipcRenderer.invoke('term:tab:close', tab),
  open: (cols: number, rows: number, tab = 0) => ipcRenderer.invoke('term:open', { cols, rows, tab }),
  input: (s: string, tab = 0) => ipcRenderer.send('term:input', String(s), tab),
  resize: (cols: number, rows: number, tab = 0) => ipcRenderer.send('term:resize', { cols, rows, tab }),
  ack: (n: number, tab = 0) => ipcRenderer.send('term:ack', Number(n) || 0, tab),
  clipWrite: (t: string) => ipcRenderer.send('term:clip-write', String(t)),
  clipRead: (): Promise<string> => ipcRenderer.invoke('term:clip-read'),
  snipList: (): Promise<{ ok: boolean; items: { id: string; name: string; text: string }[] }> => ipcRenderer.invoke('term:snip:list'),
  snipSave: (items: unknown) => ipcRenderer.invoke('term:snip:save', items),
  close: (tab?: number) => ipcRenderer.invoke('term:close', tab),
  onData: (cb: (b: Uint8Array, tab: number) => void) => ipcRenderer.on('term:data', (_e, b, tab) => cb(b, tab)),
  onStatus: (cb: (s: { kind: string; text: string | null; msgid?: number }, tab: number) => void) => ipcRenderer.on('term:status', (_e, s, tab) => cb(s, tab)),
  onEnded: (cb: (x: { reason: string; message?: string }, tab: number) => void) => ipcRenderer.on('term:ended', (_e, x, tab) => cb(x, tab)),
});
