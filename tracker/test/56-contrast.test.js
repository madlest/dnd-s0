// Kontras warna teks (WCAG AA 4,5 : 1) dari variabel di app.css, tema gelap & terang, juga di atas sorotan ==…==.
const fs = require('fs');
const path = require('path');
module.exports = async ({ check }) => {
  const css = fs.readFileSync(path.join(__dirname, '../public/app.css'), 'utf8');
  const vars = (sel) => Object.fromEntries([...css.slice(css.indexOf(`${sel} {`)).split('}')[0].matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1].slice(2), m[2]]));
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const lum = (c) => { const [r, g, b] = c.map((x) => { const v = x / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const over = (fg, a, bg) => fg.map((x, i) => x * a + bg[i] * (1 - a));
  const dark = vars(':root'); const light = { ...dark, ...vars(':root[data-theme="light"]') };
  const INK = ['hp-ink', 'mp-ink', 'ok-ink', 'kondisi', 'dot', 'extra-ink', 'accent'];
  for (const [name, t, onMark] of [['gelap', dark, { ...dark, ...vars(':root:not([data-theme="light"]) mark') }], ['terang', light, light]]) {
    const bad = [];
    const need = (key, color, bg, where) => { const r = ratio(hex(color), bg); if (r < 4.5) bad.push(`${key} di ${where} ${r.toFixed(2)}`); };
    for (const k of [...INK, 'danger', 'muted', 'text']) for (const p of ['panel', 'panel-2', 'panel-3']) need(k, t[k], hex(t[p]), p);
    for (const p of ['panel', 'panel-2']) need('faint', t.faint, hex(t[p]), p);
    // Sorotan paling terang yang dipakai: bawaan tracker & Gaya dunia Project:S0 (255, 193, 7, .22).
    for (const k of INK) need(k, onMark[k], over([255, 193, 7], 0.22, hex(t['panel-2'])), 'sorotan');
    check(`kontras teks tema ${name} >= 4,5 : 1`, bad.length === 0, bad.join('; '));
  }
  check('teks memakai warna -ink, bukan warna isian', !/(?<![-\w])color:\s*var\(--(?:hp|mp|ok)\)/.test(css));
};
