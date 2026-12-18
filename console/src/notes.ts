import * as fs from 'fs';
import * as path from 'path';

// Technician's private session notes, one text per device. Stored only on this PC (userData/notes.json, owner-only),
// never sent to the device, the server or Core, and never written to a log or audit event.
export const NOTES_MAX_CHARS = 20000;
export const NOTES_MAX_DEVICES = 200;

/** Notes are plain text: drop control characters (keep tab and newlines), normalise line ends, cap the length. */
export function cleanNote(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, NOTES_MAX_CHARS);
}

export class Notes {
  private data = new Map<string, string>();
  private loaded = false;
  constructor(private file: string) {}
  private load() {
    if (this.loaded) return; this.loaded = true;
    try { const j = JSON.parse(fs.readFileSync(this.file, 'utf8')); if (j && typeof j === 'object') for (const [k, v] of Object.entries(j)) if (typeof v === 'string') this.data.set(k, cleanNote(v)); } catch { /* first run */ }
  }
  private save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.data)), { mode: 0o600 }); fs.renameSync(tmp, this.file);
    } catch { /* best effort */ }
  }
  get(key: string): string { this.load(); return this.data.get(key) ?? ''; }
  set(key: string, text: unknown): string {
    this.load(); const t = cleanNote(text);
    this.data.delete(key);
    if (t.trim()) { this.data.set(key, t); const ks = [...this.data.keys()]; for (const k of ks.slice(0, Math.max(0, ks.length - NOTES_MAX_DEVICES))) this.data.delete(k); }
    this.save(); return t;
  }
}
