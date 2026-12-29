'use strict';
// Pure helpers for the desktop window (no DOM, no Electron). Loaded as a plain script by desktop.html and required by the unit tests.
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.DesktopLogic = api; })(typeof self !== 'undefined' ? self : this, function () {
  const pad = (n) => String(n).padStart(2, '0');

  function fmtBytes(n) {
    n = Math.max(0, Number(n) || 0);
    return n >= 1073741824 ? (n / 1073741824).toFixed(2) + ' GB' : n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : Math.round(n) + ' B';
  }
  /** Bits per second, the way network people read it. */
  function fmtRate(bytesPerSec) {
    const bits = Math.max(0, Number(bytesPerSec) || 0) * 8;
    return bits >= 1e6 ? (bits / 1e6).toFixed(1) + ' Mbit/s' : bits >= 1e3 ? Math.round(bits / 1e3) + ' kbit/s' : Math.round(bits) + ' bit/s';
  }
  function fmtDuration(secs) {
    secs = Math.max(0, Math.floor(Number(secs) || 0));
    const h = Math.floor(secs / 3600), m = Math.floor(secs / 60) % 60, s = secs % 60;
    return (h ? pad(h) + ':' : '') + pad(m) + ':' + pad(s);
  }

  /** Bytes per second over the last `windowMs` of (time, cumulative bytes) samples. */
  class RateMeter {
    constructor(windowMs) { this.windowMs = windowMs || 5000; this.s = []; }
    push(t, total) {
      this.s.push([t, total]);
      while (this.s.length > 2 && t - this.s[1][0] >= this.windowMs) this.s.shift();
    }
    rate() {
      if (this.s.length < 2) return 0;
      const a = this.s[0], b = this.s[this.s.length - 1], dt = (b[0] - a[0]) / 1000;
      return dt > 0 ? Math.max(0, (b[1] - a[1]) / dt) : 0;
    }
  }

  /**
   * Size of the remote canvas on screen. mode: 'fit' (scale to the stage, never zero), 'actual' (100 percent) or a percentage string/number.
   * Returns {w, h, scroll}: scroll is true when the canvas is larger than the stage (the stage then scrolls instead of centring).
   */
  function zoomSize(mode, rw, rh, sw, sh) {
    if (!(rw > 0 && rh > 0)) return { w: 1, h: 1, scroll: false };
    if (mode === 'fit' || mode === undefined || mode === null) {
      const k = Math.min(sw / rw, sh / rh);
      return { w: Math.max(1, Math.floor(rw * k)), h: Math.max(1, Math.floor(rh * k)), scroll: false };
    }
    const pct = mode === 'actual' ? 100 : Math.max(10, Math.min(400, Number(mode) || 100));
    const w = Math.max(1, Math.round(rw * pct / 100)), h = Math.max(1, Math.round(rh * pct / 100));
    return { w, h, scroll: w > sw || h > sh };
  }

  /** "Display 2 (1920x1080)" when the agent told us the geometry. */
  function displayLabel(id, geometry) {
    if (id === 65535) return 'All displays';
    const g = (geometry || []).find((x) => x && x.id === id);
    return 'Display ' + id + (g && g.w && g.h ? ' (' + g.w + 'x' + g.h + ')' : '');
  }

  const swapButton = (b, swap) => (!swap ? b : b === 'left' ? 'right' : b === 'right' ? 'left' : b);
  const wheelDelta = (d, reverse) => (reverse ? -d : d);

  /** One line for the overlay when a session ends. Counts only; never names of files, paths or clipboard text. */
  function summarizeSession(s) {
    const parts = ['Session lasted ' + fmtDuration(s.secs)];
    parts.push('received ' + fmtBytes(s.bytes));
    if (s.filesSent) parts.push(s.filesSent + ' file' + (s.filesSent === 1 ? '' : 's') + ' sent');
    if (s.filesFailed) parts.push(s.filesFailed + ' failed');
    if (s.reconnects) parts.push(s.reconnects + ' reconnect' + (s.reconnects === 1 ? '' : 's'));
    return parts.join(', ') + '.';
  }

  const MAX_SIDE = 16384;
  /** Width and height from a PNG, JPEG or WebP header, without decoding. null when they cannot be read. */
  function imageSize(b) {
    const u16 = (i) => (b[i] << 8) | b[i + 1], le = (i, n) => { let v = 0; for (let k = n - 1; k >= 0; k--) v = v * 256 + b[i + k]; return v; };
    if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50) return { w: u16(16) * 65536 + u16(18), h: u16(20) * 65536 + u16(22) };
    if (b.length >= 30 && b[0] === 0x52 && b[8] === 0x57) {
      if (b[15] === 0x58) return { w: le(24, 3) + 1, h: le(27, 3) + 1 };                                   // VP8X
      if (b[15] === 0x4c) { const v = le(21, 4); return { w: (v & 0x3fff) + 1, h: ((v >>> 14) & 0x3fff) + 1 }; } // VP8L
      return { w: le(26, 2) & 0x3fff, h: le(28, 2) & 0x3fff };
    }
    if (b[0] !== 0xff || b[1] !== 0xd8) return null;
    for (let i = 2; i + 8 < b.length;) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: u16(i + 7), h: u16(i + 5) };
      i += 2 + u16(i + 2);
    }
    return null;
  }
  /** A tile whose header claims more than any real screen is dropped before it is decoded. */
  const oversizedImage = (b) => { const s = imageSize(b); return !!s && (s.w > MAX_SIDE || s.h > MAX_SIDE); };

  return { imageSize, oversizedImage, fmtBytes, fmtRate, fmtDuration, RateMeter, zoomSize, displayLabel, swapButton, wheelDelta, summarizeSession };
});
