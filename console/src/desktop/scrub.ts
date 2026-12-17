// Optional clean-up of text on its way to the device (clipboard push, Type clipboard on device, history re-send).
// Pure functions: no Electron, no I/O. The text never leaves the call.

export type Eol = 'keep' | 'lf' | 'crlf';
export interface ScrubOptions {
  /** Remove leading and trailing whitespace and blank lines. */
  trim: boolean;
  /** Replace smart quotes, dashes, ellipsis and non-breaking spaces with plain ASCII. */
  ascii: boolean;
  /** Remove zero-width characters, BOM, bidi controls and C0/C1 control characters (tab and line breaks are kept). */
  invisible: boolean;
  /** Join all lines into one, separated by single spaces. */
  singleLine: boolean;
  /** Line endings: keep as copied, or force LF or CRLF. */
  eol: Eol;
}
export const SCRUB_OFF: ScrubOptions = { trim: false, ascii: false, invisible: false, singleLine: false, eol: 'keep' };
/** What the "Clean" preset switches on. */
export const SCRUB_CLEAN: ScrubOptions = { trim: true, ascii: true, invisible: true, singleLine: false, eol: 'keep' };

export function sanitizeScrub(raw: unknown): ScrubOptions {
  const r: any = raw && typeof raw === 'object' ? raw : {};
  return { trim: r.trim === true, ascii: r.ascii === true, invisible: r.invisible === true, singleLine: r.singleLine === true, eol: r.eol === 'lf' || r.eol === 'crlf' ? r.eol : 'keep' };
}
export const scrubActive = (o: ScrubOptions): boolean => o.trim || o.ascii || o.invisible || o.singleLine || o.eol !== 'keep';

const ASCII_MAP: Record<string, string> = {
  '‘': "'", '’': "'", '‚': "'", '‛': "'", '′': "'", '‵': "'",
  '“': '"', '”': '"', '„': '"', '‟': '"', '″': '"', '‶': '"',
  '–': '-', '—': '-', '―': '-', '−': '-', '‐': '-', '‑': '-', '‒': '-',
  '…': '...', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ',
};
const ASCII_RE = new RegExp('[' + Object.keys(ASCII_MAP).join('') + ']', 'g');
// zero-width space/joiners, word joiner, BOM, soft hyphen, bidi embeddings/overrides/isolates and marks
const INVISIBLE_RE = /[​-‏‪-‮⁠-⁤⁦-⁯﻿­]/g;
// C0 controls except TAB, LF, CR; DEL; C1 controls
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;

export function scrubText(text: string, o: ScrubOptions): string {
  if (!scrubActive(o)) return String(text);                  // nothing switched on: the text is returned exactly as copied
  let t = String(text);
  if (o.invisible) t = t.replace(INVISIBLE_RE, '').replace(CONTROL_RE, '');
  if (o.ascii) t = t.replace(ASCII_RE, (c) => ASCII_MAP[c] ?? c);
  t = t.replace(/\r\n?/g, '\n');                              // work on LF
  if (o.trim) t = t.replace(/^\s+|\s+$/g, '');
  if (o.singleLine) t = t.split('\n').map((l) => l.trim()).filter((l) => l.length).join(' ');
  if (o.eol === 'crlf') t = t.replace(/\n/g, '\r\n');
  else if (o.eol === 'keep' && /\r/.test(text)) {
    // Keep what was copied: if the original used CRLF, return CRLF; a lone CR becomes CRLF too (it is a line break on every target).
    t = t.replace(/\n/g, '\r\n');
  }
  return t;
}
