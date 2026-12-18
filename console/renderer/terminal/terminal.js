(async () => {
  const $ = (id) => document.getElementById(id);
  const setStatus = (text, cls) => { $('status').textContent = text; $('state').className = cls || ''; }; // textContent: remote text never becomes HTML
  const T = window.TermLogic;
  const store = { get() { try { return localStorage.getItem('rivet.term.font'); } catch { return null; } }, set(v) { try { localStorage.setItem('rivet.term.font', String(v)); } catch { /* private mode etc.: not remembered */ } } };
  const term = new Terminal({
    cursorBlink: true, fontSize: store.get() ? T.clampFont(store.get()) : T.DEFAULT, scrollback: 5000, allowProposedApi: false,
    fontFamily: 'ui-monospace, "DejaVu Sans Mono", Menlo, Consolas, monospace',
    theme: { background: '#14171c', foreground: '#e6e8eb', cursor: '#e6e8eb', selectionBackground: '#3b4a63' },
  });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open($('term'));
  const doFit = () => { try { fit.fit(); } catch {} };
  const setFont = (n) => { term.options.fontSize = n; $('fs').textContent = n; store.set(n); doFit(); };
  $('fs').textContent = term.options.fontSize;
  doFit();

  const info = await window.term.info();
  if (info) document.title = info.title;
  if (info && [1, 6, 8, 9].includes(info.protocol)) $('shell').value = String(info.protocol);
  let live = false, waiting = false;

  term.onData((d) => { if (live) window.term.input(d); });
  term.onResize(({ cols, rows }) => { if (live) window.term.resize(cols, rows); });
  new ResizeObserver(doFit).observe($('wrap'));

  // Copy on select; Ctrl+Shift+C / Ctrl+Shift+V.
  const paste = () => window.term.clipRead().then((t) => { if (t && live) term.paste(t); }).catch(() => {});
  const copy = () => { const s = term.getSelection(); if (s) window.term.clipWrite(s); };
  let copyTimer = 0; // debounce: don't write the clipboard on every mouse-move of a drag
  term.onSelectionChange(() => { clearTimeout(copyTimer); copyTimer = setTimeout(copy, 200); });
  term.attachCustomKeyEventHandler((e) => {
    if (e.type === 'keydown' && e.ctrlKey && e.shiftKey) {
      if (e.code === 'KeyC') { copy(); return false; }
      if (e.code === 'KeyV') { e.preventDefault(); paste(); return false; }
      if (e.code === 'KeyA') { e.preventDefault(); term.selectAll(); return false; }
      if (e.code === 'KeyK') { e.preventDefault(); term.clear(); return false; }
    }
    if (e.type === 'keydown' && e.ctrlKey && !e.shiftKey && !e.altKey) { // font size, as in other terminals
      if (e.key === '+' || e.key === '=') { e.preventDefault(); setFont(T.stepFont(term.options.fontSize, 1)); return false; }
      if (e.key === '-' || e.key === '_') { e.preventDefault(); setFont(T.stepFont(term.options.fontSize, -1)); return false; }
      if (e.key === '0') { e.preventDefault(); setFont(T.stepFont(term.options.fontSize, 0)); return false; }
    }
    return true;
  });

  $('bCopy').onclick = () => { copy(); term.focus(); };
  $('bPaste').onclick = () => { paste(); term.focus(); };
  $('bAll').onclick = () => { term.selectAll(); term.focus(); };
  $('bClear').onclick = () => { term.clear(); term.focus(); };
  $('bSmall').onclick = () => { setFont(T.stepFont(term.options.fontSize, -1)); term.focus(); };
  $('bBig').onclick = () => { setFont(T.stepFont(term.options.fontSize, 1)); term.focus(); };

  // ---- saved commands (snippets) ----
  let snips = [];
  const hideSnip = () => { $('pSnip').hidden = true; $('bSnip').setAttribute('aria-expanded', 'false'); };
  function paintSnips() {
    const box = $('snips'); box.replaceChildren();
    if (!snips.length) { const n = document.createElement('div'); n.className = 'none'; n.textContent = 'No snippets yet. Add one below.'; box.append(n); return; }
    for (const s of snips) {
      const row = document.createElement('div'); row.className = 's'; row.setAttribute('role', 'listitem');
      const n = document.createElement('div'); n.className = 'n'; const b = document.createElement('b'); b.textContent = s.name; const c = document.createElement('code'); c.textContent = s.text; c.title = s.text; n.append(b, c);
      const mk = (label, title, fn) => { const x = document.createElement('button'); x.className = 'g'; x.textContent = label; x.title = title; x.onclick = fn; return x; };
      const use = (enter) => { if (!live) { setStatus('Not connected', ''); return; } if (enter) window.term.input(s.text + '\r'); else term.paste(s.text); hideSnip(); term.focus(); };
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
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('pSnip').hidden) { hideSnip(); term.focus(); } });

  window.term.onData((b) => { const n = b.length; term.write(b, () => window.term.ack(n)); });
  window.term.onStatus((s) => {
    waiting = !!s.text; if (s.text) setStatus(s.text, 'wait'); else setStatus('Connected', 'on');
  });
  window.term.onEnded((x) => {
    live = false; $('re').hidden = false;
    setStatus(x.reason === 'user' ? 'Closed' : 'Session ended' + (x.message ? ': ' + x.message : ''), '');
    term.write('\r\n\x1b[90m[session ended]\x1b[0m\r\n');
  });

  async function connect() {
    waiting = false; $('re').hidden = true; setStatus('Connecting...', 'wait');
    doFit();
    const r = await window.term.open(term.cols, term.rows);
    if (!r.ok) { setStatus('Could not connect: ' + r.error, ''); $('re').hidden = false; return; }
    live = true; if (!waiting) setStatus('Connected', 'on'); term.focus();
  }
  // Switching shell type ends this session and opens a new one on the device with the chosen shell.
  $('shell').addEventListener('change', async () => {
    const want = Number($('shell').value);
    const r = await window.term.setProtocol(want);
    if (!r || !r.ok) return;
    live = false; term.reset(); connect();
  });
  $('re').addEventListener('click', () => { term.reset(); connect(); });
  window.addEventListener('beforeunload', () => { window.term.close(); });
  connect();
})();
