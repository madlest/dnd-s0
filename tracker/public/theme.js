// Tema terang / gelap. Dimuat di <head> SEBELUM halaman tampil (supaya tidak berkedip gelap→terang).
// Pilihan disimpan di localStorage 'theme' ('light' / 'dark'); bawaan = gelap.
// Tombol matahari/bulan (ikon Tabler, vendor/icons.js) dipasang otomatis di .top-actions (sebelum Keluar); halaman tanpa header (login) → tombol di pojok.
(function () {
  const KEY = 'theme';
  const root = document.documentElement;
  const read = () => { try { return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'; } catch { return 'dark'; } };
  const apply = (t) => { root.dataset.theme = t; };
  apply(read());

  function label(btn) {
    const light = root.dataset.theme === 'light';
    btn.replaceChildren(window.icon ? window.icon(light ? 'moon' : 'sun') : (light ? 'Gelap' : 'Terang'));
    btn.title = light ? 'Ganti ke tema gelap' : 'Ganti ke tema terang';
    btn.setAttribute('aria-label', btn.title);
  }

  document.addEventListener('DOMContentLoaded', () => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ghost theme-toggle';
    label(btn);
    btn.addEventListener('click', () => {
      const next = root.dataset.theme === 'light' ? 'dark' : 'light';
      apply(next);
      try { localStorage.setItem(KEY, next); } catch { /* mode privat: cukup untuk halaman ini */ }
      label(btn);
    });
    const bar = document.querySelector('header.top .top-actions');
    if (bar) bar.insertBefore(btn, bar.querySelector('[data-logout]'));
    else { btn.classList.add('theme-float'); document.body.append(btn); }
  });
  // Tab lain mengganti tema → ikut.
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    apply(read());
    const btn = document.querySelector('.theme-toggle');
    if (btn) label(btn);
  });
})();
