 let trustHash;
 f.onsubmit = async (e) => { e.preventDefault(); err.textContent = '';
  const r = await window.api.login({server:server.value.trim(),user:user.value.trim(),pass:pass.value,
    token: tokwrap.value.trim()||undefined, remember:remember.checked, trustHash});
  if (r.ok) return;
  err.textContent = r.error;
  if (r.untrustedHash) { trustHash = r.untrustedHash; hash.textContent = r.untrustedHash; trust.style.display = 'block'; err.textContent = ''; }
  if (r.needToken) { tokwrap.style.display = 'block'; tokwrap.focus(); } };
