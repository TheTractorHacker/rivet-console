import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// Drag-out staging: remote files are downloaded into a private temp folder first (an OS drag needs real local files), then handed to the
// native drag. The folder is 0700, belongs to one file-manager window and is deleted when that window closes. Nothing here touches the device.
export const DRAG_MAX_BYTES = 1024 * 1024 * 1024; // 1 GiB per preparation
export const DRAG_MAX_ITEMS = 200;
export const DRAG_PREFIX = 'rivet-dragout-';

export function makeDragRoot(base: string = os.tmpdir()): string { return fs.mkdtempSync(path.join(base, DRAG_PREFIX)); }
export function removeDragRoot(root: string | undefined): void { if (root && path.basename(root).startsWith(DRAG_PREFIX)) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } } }
/** Leftovers from a crash or a kill. Anything older than a day goes. */
export function sweepDragRoots(base: string = os.tmpdir(), maxAgeMs = 24 * 3600_000, now = Date.now()): number {
  let n = 0;
  try { for (const f of fs.readdirSync(base)) { if (!f.startsWith(DRAG_PREFIX)) continue; const p = path.join(base, f); try { if (now - fs.statSync(p).mtimeMs > maxAgeMs) { fs.rmSync(p, { recursive: true, force: true }); n++; } } catch { /* skip */ } } } catch { /* skip */ }
  return n;
}
/** Is `p` a direct child of `dir` (no escaping)? Used to accept only paths this module staged. */
export function isDirectChild(dir: string, p: string): boolean { const r = path.resolve(p), d = path.resolve(dir); return path.dirname(r) === d && r !== d; }

/** A tiny solid icon for the drag cursor (Electron requires one). 32x32 PNG, generated once. */
export const DRAG_ICON_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAL0lEQVR4nO3OIQEAAAgDMHrRjtBYiHEzMb/q2UsqAQEBAQEBAQEBAQEBAQGBdOABJ/TIl2pRVaoAAAAASUVORK5CYII=';
