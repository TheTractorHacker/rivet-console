import * as fs from 'fs';
import * as path from 'path';

// Technician's saved terminal commands. Stored only on this PC (userData/snippets.json, owner-only); never sent to a device by themselves,
// never to the server or Core, never logged. Single-line only, so "Insert" can never run something the technician has not seen as one line.
export interface Snippet { id: string; name: string; text: string }
export const SNIP_MAX = 100, SNIP_NAME_MAX = 60, SNIP_TEXT_MAX = 2000;

/** Anything that is not a well-formed snippet is dropped; control characters (including newlines) in the command are refused, not repaired. */
export function sanitizeSnippets(raw: unknown): Snippet[] {
  if (!Array.isArray(raw)) return [];
  const out: Snippet[] = [], seen = new Set<string>();
  for (const r of raw) {
    if (out.length >= SNIP_MAX) break;
    if (!r || typeof r !== 'object') continue;
    const { id, name, text } = r as Record<string, unknown>;
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(id) || seen.has(id)) continue;
    if (typeof name !== 'string' || typeof text !== 'string') continue;
    const n = name.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, SNIP_NAME_MAX);
    if (!n || !text.trim() || text.length > SNIP_TEXT_MAX || /[\u0000-\u0008\u000a-\u001f\u007f]/.test(text)) continue;
    seen.add(id); out.push({ id, name: n, text });
  }
  return out;
}

export class Snippets {
  private list: Snippet[] = []; private loaded = false;
  constructor(private file: string) {}
  private load() { if (this.loaded) return; this.loaded = true; try { this.list = sanitizeSnippets(JSON.parse(fs.readFileSync(this.file, 'utf8'))); } catch { /* first run */ } }
  get(): Snippet[] { this.load(); return this.list.map((s) => ({ ...s })); }
  set(raw: unknown): Snippet[] {
    this.load(); this.list = sanitizeSnippets(raw);
    try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); const tmp = this.file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(this.list), { mode: 0o600 }); fs.renameSync(tmp, this.file); } catch { /* best effort */ }
    return this.get();
  }
}
