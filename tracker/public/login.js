// login.js — skrip halaman index.html (dipisah dari HTML supaya CSP bisa melarang skrip inline).
const go = (role) => location.replace(role === 'Admin' ? '/admin' : role === 'DM' ? '/dm' : '/pemain');

// Sudah login? Langsung ke halaman yang sesuai.
fetch('/api/me').then((r) => (r.ok ? r.json() : null)).then((me) => me && go(me.role));

document.getElementById('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = document.getElementById('err');
  err.textContent = '';
  const res = await fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: document.getElementById('code').value }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { err.textContent = data.error || 'Gagal masuk.'; return; }
  go(data.role);
});
