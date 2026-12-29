import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { randomBytes } from 'crypto';

// Pasting an IMAGE (a screenshot on the clipboard has no file on disk) into a device: the bytes are staged as a real file in a private
// temp folder, then sent through the same transfer queue as a dropped file. MeshAgent's clipboard channel is text only, so an image
// cannot be placed on the device clipboard; it arrives as a file.

export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const PREFIX = 'rivet-paste-';

/** The image type from its first bytes (never from a name or a MIME string the page supplied). */
export function sniffImage(b: Uint8Array): 'png' | 'jpg' | 'gif' | 'bmp' | 'webp' | null {
  if (b.length < 12) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'gif';
  if (b[0] === 0x42 && b[1] === 0x4d) return 'bmp';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
  return null;
}
const pad = (n: number) => String(n).padStart(2, '0');
export function pasteName(ext: string, d: Date = new Date()): string {
  return `Rivet-paste-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.${ext}`;
}

/** Write the image into a fresh private folder. Returns the file path, or an error text for the technician. */
export function stageImage(data: unknown, base: string = os.tmpdir(), now: Date = new Date()): { ok: true; file: string; dir: string } | { ok: false; error: string } {
  if (!(data instanceof Uint8Array) || data.length === 0) return { ok: false, error: 'The pasted image was empty.' };
  if (data.length > MAX_IMAGE_BYTES) return { ok: false, error: `The image is ${(data.length / 1048576).toFixed(1)} MB; the limit is ${MAX_IMAGE_BYTES / 1048576} MB.` };
  const kind = sniffImage(data);
  if (!kind) return { ok: false, error: 'The clipboard content is not a supported image (PNG, JPEG, GIF, BMP or WebP).' };
  try {
    const dir = path.join(base, PREFIX + randomBytes(8).toString('hex'));
    fs.mkdirSync(dir, { mode: 0o700 });
    staged.set(dir, base);
    const file = path.join(dir, pasteName(kind, now));
    fs.writeFileSync(file, data, { mode: 0o600, flag: 'wx' });
    return { ok: true, file, dir };
  } catch { return { ok: false, error: 'Could not prepare the image for sending.' }; }
}
/** Remove one staging folder (only ones this module made). */
export function unstage(dir: string, base: string = os.tmpdir()): void {
  try { if (path.dirname(dir) === base && path.basename(dir).startsWith(PREFIX)) fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
}
const staged = new Map<string, string>(); // folders made by this run -> their base
/** Quit: nothing can still be uploading, so a pasted screenshot does not stay behind. */
export function unstageAll(): void { for (const [dir, base] of staged) unstage(dir, base); staged.clear(); }
process.on('exit', unstageAll);
/** Startup sweep: staging folders older than maxAgeMs (a crash may have left one behind). */
export function sweepStaged(base: string = os.tmpdir(), maxAgeMs = 3600_000, now = Date.now()): number {
  let n = 0;
  try { for (const f of fs.readdirSync(base)) { if (!f.startsWith(PREFIX)) continue; const p = path.join(base, f); try { if (now - fs.statSync(p).mtimeMs > maxAgeMs) { fs.rmSync(p, { recursive: true, force: true }); n++; } } catch { /* skip */ } } } catch { /* skip */ }
  return n;
}
