// Kumpulkan ikon Tabler (MIT, https://tabler.io/icons) yang dipakai tracker → dua berkas yang DI-COMMIT:
//   public/vendor/icons.js  (browser: icon('pin') → <svg>, dan <i data-ic="pin"></i> di HTML diisi otomatis)
//   src/icons.json          (server: src/icons.js, untuk HTML wiki buatan server)
// Jalankan: npm run build:icons   (butuh devDependency @tabler/icons; server/Docker tidak butuh)
// Tambah ikon: tulis namanya di NAMES (nama berkas di node_modules/@tabler/icons/icons/outline,
// akhiran "-fill" = versi terisi dari folder filled/), lalu jalankan ulang.
const fs = require('fs');
const path = require('path');

const NAMES = [
  // umum
  'x', 'check', 'pencil', 'trash', 'alert-triangle', 'info-circle', 'help-circle', 'external-link', 'link', 'menu-2',
  'sun', 'moon', 'eye', 'lock', 'lock-open', 'world', 'book', 'history', 'arrow-back-up', 'rotate-2',
  'search', 'arrows-sort', 'hourglass', 'sparkles', 'flare-fill', 'coin', 'dice-5', 'bolt', 'highlight', 'chevron-left', 'chevron-right',
  // giliran / combat
  'player-play', 'player-play-fill', 'player-track-prev', 'player-track-next', 'sword', 'swords', 'heart-plus', 'shield', 'meat',
  'message-circle', 'message-circle-fill',
  // wiki: panel & penanda
  'pin', 'pinned', 'pinned-fill', 'pinned-off', 'flag', 'flag-fill', 'star', 'star-fill', 'bookmark', 'bookmarks',
  'grip-vertical', 'layout-sidebar-right',
  // editor wiki: toolbar
  'bold', 'italic', 'strikethrough', 'underline', 'h-2', 'h-3', 'list', 'list-numbers', 'table', 'file-text', 'code', 'brush', 'eye-off', 'caret-down',
  // wiki: menu Data game
  'backpack', 'spiral', 'skull', 'user', 'users',
];

const ROOT = path.join(__dirname, '..', 'node_modules', '@tabler', 'icons', 'icons');
const out = {};
for (const name of NAMES) {
  const filled = name.endsWith('-fill');
  const file = path.join(ROOT, filled ? 'filled' : 'outline', `${filled ? name.slice(0, -5) : name}.svg`);
  if (!fs.existsSync(file)) throw new Error(`Ikon tidak ada: ${name} (${file})`);
  const svg = fs.readFileSync(file, 'utf8');
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')
    .replace(/<path stroke="none" d="M0 0h24v24H0z" fill="none"\s*\/>/g, '') // kotak kosong pembatas
    .replace(/\s*\n\s*/g, '').trim();
  out[name] = filled ? `F${inner}` : inner; // awalan F = ikon terisi (fill), bukan garis
}

const json = JSON.stringify(out);
fs.writeFileSync(path.join(__dirname, '..', 'src', 'icons.json'), `${json}\n`);

const browser = `/* Ikon Tabler Icons (MIT License, Copyright (c) 2020-2024 Paweł Kuna, https://tabler.io/icons).
   Dibuat oleh editor/build-icons.js — jangan diedit manual. */
(function () {
  var D = ${json};
  var NS = 'http://www.w3.org/2000/svg';
  function svgText(name, cls) {
    var d = D[name];
    if (d == null) { if (window.console) console.warn('ikon tidak ada: ' + name); d = ''; }
    var fill = d.charAt(0) === 'F';
    return '<svg xmlns="' + NS + '" class="ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false" '
      + (fill ? 'fill="currentColor" stroke="none">' : 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">')
      + (fill ? d.slice(1) : d) + '</svg>';
  }
  function icon(name, cls) {
    var t = document.createElement('template');
    t.innerHTML = svgText(name, cls);
    return t.content.firstChild;
  }
  /** Isi semua <i data-ic="nama"></i> di dalam root (bawaan: seluruh halaman). */
  function fillIcons(root) {
    var list = (root || document).querySelectorAll('[data-ic]');
    for (var i = 0; i < list.length; i++) {
      var n = list[i];
      if (n.firstChild && n.firstChild.nodeName.toLowerCase() === 'svg') continue;
      n.prepend(icon(n.getAttribute('data-ic'), n.getAttribute('data-ic-class')));
      // Jarak ke teks di sebelahnya = margin (spasi hilang di tombol flex): spasi dipindah jadi kelas ic-l / ic-r.
      var nx = n.nextSibling, pv = n.previousSibling;
      if (nx && nx.nodeType === 3 && /^\\s+\\S/.test(nx.data)) { nx.data = nx.data.replace(/^\\s+/, ''); n.classList.add('ic-l'); }
      if (pv && pv.nodeType === 3 && /\\S\\s+$/.test(pv.data)) { pv.data = pv.data.replace(/\\s+$/, ''); n.classList.add('ic-r'); }
    }
  }
  window.icon = icon;
  window.iconHTML = svgText;
  window.fillIcons = fillIcons;
  document.addEventListener('DOMContentLoaded', function () { fillIcons(); });
})();
`;
fs.writeFileSync(path.join(__dirname, '..', 'public', 'vendor', 'icons.js'), browser);
console.log(`${NAMES.length} ikon → public/vendor/icons.js (${(browser.length / 1024).toFixed(1)} KB), src/icons.json`);
