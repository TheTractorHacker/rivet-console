(async () => {
  const $ = (id) => document.getElementById(id);
  const T = window.TermLogic;
  const store = { get() { try { return localStorage.getItem('rivet.term.font'); } catch { return null; } }, set(v) { try { localStorage.setItem('rivet.term.font', String(v)); } catch { /* private mode */ } } };
  const SHELLS = { 1: 'Command shell (admin)', 6: 'PowerShell (admin)', 8: 'Command shell (as user)', 9: 'PowerShell (as user)' };
  const info = await window.term.info();
  if (info) document.title = info.title;
  const maxTabs = (info && info.maxTabs) || 8;

  // ---- tabs: each has its own xterm and its own shell session on the device; hidden tabs keep receiving output ----
  const tabs = new Map(); let active = null, counter = 0, fontSize = store.get() ? T.clampFont(store.get()) : T.DEFAULT;
  const setStatus = (text, cls) => { $('status').textContent = text; $('state').className = cls || ''; }; // textContent: remote text never becomes HTML
  const tabStatus = (t) => setStatus(t.statusText, t.statusCls);

  function makeTab(id, protocol) {
    const el = document.createElement('div'); el.className = 'term'; el.hidden = true; $('wrap').append(el);
    const term = new Terminal({
      cursorBlink: true, fontSize, scrollback: 5000, allowProposedApi: false,
      fontFamily: 'ui-monospace, "DejaVu Sans Mono", Menlo, Consolas, monospace',
      theme: { background: '#14171c', foreground: '#e6e8eb', cursor: '#e6e8eb', selectionBackground: '#3b4a63' },
    });
    const fit = new FitAddon.FitAddon(); term.loadAddon(fit); term.open(el);
    const t = { id, protocol, el, term, fit, live: false, waiting: false, statusText: 'Connecting...', statusCls: 'wait', ended: false, unread: false, n: ++counter, copyTimer: 0 };
    const bar = document.createElement('div'); bar.className = 't'; bar.setAttribute('role', 'tab');
    const l = document.createElement('span'); l.className = 'l'; const x = document.createElement('button'); x.className = 'x'; x.textContent = 'x'; x.title = 'Close this tab'; x.setAttribute('aria-label', 'Close tab');
    bar.append(l, x); $('tabs').insertBefore(bar, $('bNew')); t.bar = bar; t.label = l;
    bar.addEventListener('click', (e) => { if (e.target !== x) select(t); });
    x.addEventListener('click', (e) => { e.stopPropagation(); closeTab(t); });
    term.onData((d) => { if (t.live) window.term.input(d, t.id); });
    term.onResize(({ cols, rows }) => { if (t.live) window.term.resize(cols, rows, t.id); });
    term.onSelectionChange(() => { clearTimeout(t.copyTimer); t.copyTimer = setTimeout(() => { if (active === t) copy(); }, 200); }); // debounce: not on every mouse-move of a drag
    term.attachCustomKeyEventHandler((e) => keyHandler(t, e));
    tabs.set(id, t); paintLabel(t); return t;
  }
  function paintLabel(t) {
    t.label.textContent = `${t.n}: ${SHELLS[t.protocol] || 'Shell'}${t.ended ? ' (ended)' : ''}`; t.bar.title = t.label.textContent;
    t.bar.classList.toggle('on', active === t); t.bar.classList.toggle('end', t.ended); t.bar.classList.toggle('new', t.unread && active !== t);
    t.bar.setAttribute('aria-selected', String(active === t));
    if (t.unread && active !== t && !t.bar.querySelector('.dot')) { const d = document.createElement('span'); d.className = 'dot'; d.setAttribute('aria-label', 'new output'); t.bar.insertBefore(d, t.label); }
    if ((!t.unread || active === t) && t.bar.querySelector('.dot')) t.bar.querySelector('.dot').remove();
  }
  const doFit = () => { if (active) { try { active.fit.fit(); } catch { /* hidden */ } } };
  function select(t) {
    if (!t) return;
    const prev = active; active = t; t.unread = false;
    for (const x of tabs.values()) { x.el.hidden = x !== t; paintLabel(x); }
    if (prev !== t) { $('shell').value = String(t.protocol); tabStatus(t); }
    doFit(); t.term.focus();
  }
  async function connect(t) {
    t.waiting = false; t.ended = false; if (active === t) $('re').hidden = true; t.statusText = 'Connecting...'; t.statusCls = 'wait'; paintLabel(t); if (active === t) tabStatus(t);
    try { t.fit.fit(); } catch { /* not visible yet */ }
    const r = await window.term.open(t.term.cols, t.term.rows, t.id);
    if (!tabs.has(t.id)) return;
    if (!r.ok) { t.statusText = 'Could not connect: ' + r.error; t.statusCls = ''; t.ended = true; paintLabel(t); if (active === t) { tabStatus(t); $('re').hidden = false; } return; }
    t.live = true; if (!t.waiting) { t.statusText = 'Connected'; t.statusCls = 'on'; }
    if (active === t) { tabStatus(t); t.term.focus(); }
  }
  async function newTab() {
    const p = Number($('shell').value);
    if (tabs.size >= maxTabs) { setStatus(`At most ${maxTabs} tabs`, ''); return; }
    const r = await window.term.newTab(p); if (!r.ok) { setStatus(r.error || 'Could not open a tab', ''); return; }
    const t = makeTab(r.tab, p); select(t); connect(t);
  }
  async function closeTab(t) {
    t.live = false; clearTimeout(t.copyTimer); await window.term.closeTab(t.id); tabs.delete(t.id);
    const order = [...tabs.values()];
    t.bar.remove(); t.term.dispose(); t.el.remove();
    if (!order.length) { window.close(); return; }
    if (active === t) select(order[order.length - 1]); // the neighbour on the left would need the old index; the last tab is a fine, predictable choice
  }
  const cycle = (d) => { const o = [...tabs.values()]; if (o.length > 1) select(o[(o.indexOf(active) + d + o.length) % o.length]); };

  // ---- fonts, copy and paste (apply to the active tab) ----
  const setFont = (n) => { fontSize = n; for (const t of tabs.values()) t.term.options.fontSize = n; $('fs').textContent = n; store.set(n); doFit(); };
  const paste = () => { const t = active; window.term.clipRead().then((x) => { if (x && t && t.live) t.term.paste(x); }).catch(() => {}); };
  const copy = () => { const s = active && active.term.getSelection(); if (s) window.term.clipWrite(s); };
  function keyHandler(t, e) {
    if (e.type === 'keydown' && e.ctrlKey && e.shiftKey) {
      if (e.code === 'KeyC') { copy(); return false; }
      if (e.code === 'KeyV') { e.preventDefault(); paste(); return false; }
      if (e.code === 'KeyA') { e.preventDefault(); t.term.selectAll(); return false; }
      if (e.code === 'KeyK') { e.preventDefault(); t.term.clear(); return false; }
      if (e.code === 'KeyT') { e.preventDefault(); newTab(); return false; }
      if (e.code === 'KeyW') { e.preventDefault(); closeTab(t); return false; }
    }
    if (e.type === 'keydown' && e.ctrlKey && !e.altKey && (e.key === 'PageDown' || e.key === 'PageUp')) { e.preventDefault(); cycle(e.key === 'PageDown' ? 1 : -1); return false; }
    if (e.type === 'keydown' && e.ctrlKey && !e.shiftKey && !e.altKey) { // font size, as in other terminals
      if (e.key === '+' || e.key === '=') { e.preventDefault(); setFont(T.stepFont(fontSize, 1)); return false; }
      if (e.key === '-' || e.key === '_') { e.preventDefault(); setFont(T.stepFont(fontSize, -1)); return false; }
      if (e.key === '0') { e.preventDefault(); setFont(T.stepFont(fontSize, 0)); return false; }
    }
    return true;
  }
  const A = () => active && active.term;
  $('bCopy').onclick = () => { copy(); A().focus(); };
  $('bPaste').onclick = () => { paste(); A().focus(); };
  $('bAll').onclick = () => { A().selectAll(); A().focus(); };
  $('bClear').onclick = () => { A().clear(); A().focus(); };
  $('bSmall').onclick = () => { setFont(T.stepFont(fontSize, -1)); A().focus(); };
  $('bBig').onclick = () => { setFont(T.stepFont(fontSize, 1)); A().focus(); };
  $('bNew').onclick = () => newTab();
  $('fs').textContent = fontSize;
  new ResizeObserver(doFit).observe($('wrap'));

  // ---- saved commands (snippets): go to the active tab ----
  let snips = [];
  const hideSnip = () => { $('pSnip').hidden = true; $('bSnip').setAttribute('aria-expanded', 'false'); };
  function paintSnips() {
    const box = $('snips'); box.replaceChildren();
    if (!snips.length) { const n = document.createElement('div'); n.className = 'none'; n.textContent = 'No snippets yet. Add one below.'; box.append(n); return; }
    for (const s of snips) {
      const row = document.createElement('div'); row.className = 's'; row.setAttribute('role', 'listitem');
      const n = document.createElement('div'); n.className = 'n'; const b = document.createElement('b'); b.textContent = s.name; const c = document.createElement('code'); c.textContent = s.text; c.title = s.text; n.append(b, c);
      const mk = (label, title, fn) => { const x = document.createElement('button'); x.className = 'g'; x.textContent = label; x.title = title; x.onclick = fn; return x; };
      const use = (enter) => { const t = active; if (!t || !t.live) { setStatus('Not connected', ''); return; } if (enter) window.term.input(s.text + '\r', t.id); else t.term.paste(s.text); hideSnip(); t.term.focus(); };
      row.append(n, mk('Insert', 'Put it at the prompt without running it', () => use(false)), mk('Run', 'Put it at the prompt and press Enter', () => use(true)),
        mk('x', 'Delete this snippet', async () => { const r = await window.term.snipSave(snips.filter((x) => x.id !== s.id)); if (r.ok) { snips = r.items; paintSnips(); } }));
      row.lastChild.setAttribute('aria-label', 'Delete ' + s.name);
      box.append(row);
    }
  }
  $('bSnip').onclick = async (e) => {
    e.stopPropagation(); const open = $('pSnip').hidden; if (!open) { hideSnip(); return; }
    const r = await window.term.snipList(); snips = r.items || []; paintSnips(); $('pSnip').hidden = false; $('bSnip').setAttribute('aria-expanded', 'true'); $('snName').focus();
  };
  $('snAdd').onclick = async () => {
    const name = $('snName').value.trim(), text = $('snText').value;
    if (!name || !text.trim()) { setStatus('Give the snippet a name and a command', ''); return; }
    if (/[\r\n]/.test(text)) { setStatus('A snippet is one line. Paste each command separately.', ''); return; }
    const id = 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const r = await window.term.snipSave([...snips, { id, name, text }]);
    if (!r.ok || r.items.length === snips.length) { setStatus('Could not save the snippet (limit 100, 2000 characters)', ''); return; }
    snips = r.items; $('snName').value = ''; $('snText').value = ''; paintSnips();
  };
  document.addEventListener('click', (e) => { if (!e.target.closest('.menu')) hideSnip(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('pSnip').hidden) { hideSnip(); A().focus(); } });

  // ---- session events (each carries the tab it belongs to; none means the first tab) ----
  window.term.onData((b, id) => {
    const t = tabs.get(id || 0); if (!t) return; const n = b.length;
    t.term.write(b, () => window.term.ack(n, t.id));
    if (active !== t && !t.unread) { t.unread = true; paintLabel(t); }
  });
  window.term.onStatus((s, id) => {
    const t = tabs.get(id || 0); if (!t) return;
    t.waiting = !!s.text; t.statusText = s.text || 'Connected'; t.statusCls = s.text ? 'wait' : 'on'; if (active === t) tabStatus(t);
  });
  window.term.onEnded((x, id) => {
    const t = tabs.get(id || 0); if (!t) return;
    t.live = false; t.ended = true; t.statusText = x.reason === 'user' ? 'Closed' : 'Session ended' + (x.message ? ': ' + x.message : ''); t.statusCls = '';
    t.term.write('\r\n\x1b[90m[session ended]\x1b[0m\r\n'); paintLabel(t);
    if (active === t) { tabStatus(t); $('re').hidden = false; }
  });

  // Switching shell type ends the active tab's session and opens a new one with the chosen shell. The "+" button uses the same choice for new tabs.
  $('shell').addEventListener('change', async () => {
    const t = active; if (!t) return; const want = Number($('shell').value);
    const r = await window.term.setProtocol(want, t.id);
    if (!r || !r.ok) return;
    t.protocol = want; t.live = false; t.term.reset(); paintLabel(t); connect(t);
  });
  $('re').addEventListener('click', () => { const t = active; if (!t) return; $('re').hidden = true; t.term.reset(); connect(t); });
  window.addEventListener('beforeunload', () => { window.term.close(); });

  const first = makeTab(0, info && [1, 6, 8, 9].includes(info.protocol) ? info.protocol : 1);
  if (info && [1, 6, 8, 9].includes(info.protocol)) $('shell').value = String(info.protocol);
  select(first); connect(first);
})();
