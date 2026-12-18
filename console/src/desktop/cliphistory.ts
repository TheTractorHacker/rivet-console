import { createHash } from 'crypto';

// In-memory history of the last clipboard texts that moved between this PC and one device. Memory only: never written to disk, never logged,
// gone when the window closes. The technician can pause or clear it. (A clipboard can hold a password: keep it short, keep it in RAM.)

export interface HistoryEntry { id: number; dir: 'send' | 'get'; chars: number; ts: number; preview: string }
export const HISTORY_MAX = 10;
export const HISTORY_MAX_CHARS = 262144;      // same cap as the clipboard itself
export const HISTORY_MAX_TOTAL = 1 << 20;     // and a total cap, so ten large texts cannot pin memory
export const PREVIEW_CHARS = 80;

/** One line, no control characters, length-limited. Pure. */
export function previewOf(text: string): string {
  const one = text.replace(/\r\n?|\n/g, ' ⏎ ').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\t]/g, ' ').replace(/\s{2,}/g, ' ').trim();
  return one.length > PREVIEW_CHARS ? one.slice(0, PREVIEW_CHARS - 1) + '…' : one;
}

export class ClipHistory {
  private items: { e: HistoryEntry; text: string; h: string }[] = [];
  private seq = 0;
  enabled = true;
  constructor(private now: () => number = Date.now) {}

  add(dir: 'send' | 'get', text: string): void {
    if (!this.enabled || typeof text !== 'string' || !text.trim() || text.length > HISTORY_MAX_CHARS) return;
    const h = createHash('sha256').update(text, 'utf8').digest('hex');
    this.items = this.items.filter((i) => i.h !== h);                   // the same text moves to the top instead of repeating
    this.items.unshift({ e: { id: ++this.seq, dir, chars: text.length, ts: this.now(), preview: previewOf(text) }, text, h });
    while (this.items.length > HISTORY_MAX) this.items.pop();
    let total = this.items.reduce((n, i) => n + i.text.length, 0);
    while (total > HISTORY_MAX_TOTAL && this.items.length > 1) total -= this.items.pop()!.text.length;
  }
  list(): HistoryEntry[] { return this.items.map((i) => ({ ...i.e })); }
  text(id: number): string | undefined { return this.items.find((i) => i.e.id === id)?.text; }
  clear(): void { this.items = []; }
  setEnabled(on: boolean): void { this.enabled = !!on; if (!on) this.clear(); }
  get size(): number { return this.items.length; }
}
