 let all = [];
 const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function render() {
  const q = document.getElementById('q').value.toLowerCase(), g = document.getElementById('g').value;
  const list = all.filter((d) => (!g || d.groupName === g) && (!q || (d.name + d.os + d.ip + d.groupName).toLowerCase().includes(q)))
    .sort((a, b) => (b.online - a.online) || a.name.localeCompare(b.name));
  document.getElementById('rows').innerHTML = list.map((d) =>
   `<tr><td><span class="dot ${d.online ? 'on' : ''}"></span>${esc(d.name)}</td><td>${esc(d.groupName)}</td><td>${esc(d.os)}</td><td>${esc(d.ip)}</td>
    <td style="text-align:right">${d.online ? `<span class="split"><button data-k="desktop" data-n="${esc(d.id)}">Remote</button><button class="arrow" data-menu="${esc(d.id)}" title="More">&#9662;</button></span>` : '<span style="color:#6b7280">Offline</span>'}</td></tr>`).join('');
  document.getElementById('empty').hidden = list.length > 0;
  document.getElementById('count').textContent = `${list.filter((d) => d.online).length} online / ${all.length}`;
 }
 function load(d) {
  all = d; const sel = document.getElementById('g'), cur = sel.value;
  sel.innerHTML = '<option value="">All groups</option>' + [...new Set(d.map((x) => x.groupName))].map((n) => `<option>${esc(n)}</option>`).join('');
  sel.value = cur; render();
 }
 q.oninput = g.onchange = render;
 const menu = document.getElementById('menu'), toast = document.getElementById('toast');
 async function go(kind, node) { menu.hidden = true; const r = await window.api.openDevice(kind, node); if (r && !r.ok) { toast.textContent = r.error || 'Could not open'; toast.hidden = false; setTimeout(() => toast.hidden = true, 4000); } }
 document.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) { menu.hidden = true; return; }
  if (b.dataset.k) return go(b.dataset.k, b.dataset.n);
  if (b.dataset.menu) { const id = b.dataset.menu, r = b.getBoundingClientRect(); menu.style.top = r.bottom + 4 + 'px'; menu.style.left = Math.max(8, r.right - 200) + 'px';
   menu.innerHTML = [['desktop','Remote desktop'],['terminal','Terminal'],['terminal-ps','PowerShell (admin)'],['files','Files'],['chat','Chat']].map(([k,l]) => `<div data-k="${k}">${l}</div>`).join(''); menu.dataset.node = id; menu.hidden = false; e.stopPropagation(); }
 });
 menu.addEventListener('click', (e) => { const k = e.target.dataset && e.target.dataset.k; if (k) go(k, menu.dataset.node); });
 window.api.listDevices().then(load); window.api.onDevices(load);
