 // All remote-derived text goes in with textContent, never innerHTML.
 const msgs = document.getElementById('msgs');
 function add(m) { const d = document.createElement('div'); d.className = 'm ' + (m.level === 'error' ? 'error' : ''); d.textContent = String(m.text); msgs.prepend(d); while (msgs.children.length > 3) msgs.lastChild.remove(); }
 window.api.getStatus().then((s) => { document.getElementById('ver').textContent = 'Version ' + s.version; if (!s.directMode) document.getElementById('admin').hidden = false; (s.messages || []).forEach(add); });
 window.api.onStatus(add);
 document.getElementById('upd').onclick = async (e) => { const b = e.target; b.disabled = true; document.getElementById('updmsg').textContent = 'Checking...'; try { const r = await window.api.checkForUpdates(); document.getElementById('updmsg').textContent = r.message || ''; } catch { document.getElementById('updmsg').textContent = 'The check could not run.'; } b.disabled = false; };
