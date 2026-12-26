// class-sections.js — bagian-bagian Class Lists: "Aturan umum" (sebelum "# Melee") + satu per class ("## Nama // Alias").
// Dipakai editor (/wiki-edit#classlist/<Nama class>) supaya Edit di halaman class hanya menampilkan class itu, dan oleh uji (Node).
const CLASS_RULES_KEY = '~aturan';
/** → [{ key, name, group, from, to }] ; from = awal baris judul, to = akhir baris terakhir bagian (tanpa baris baru sesudahnya). */
function classSections(text) {
  const src = String(text);
  const out = [];
  let group = '';
  let cur = null;
  let fence = null;
  let comment = false;
  let pos = 0;
  const close = (at) => { if (cur) { cur.to = Math.max(cur.from, at); out.push(cur); cur = null; } };
  cur = { key: CLASS_RULES_KEY, name: 'Aturan umum', group: '', from: 0, to: 0 };
  for (const line of src.split('\n')) {
    const start = pos;
    pos += line.length + 1;
    const f = !comment && /^\s*(`{3,}|~{3,})/.exec(line);
    if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; continue; }
    if (fence) continue;
    const wasComment = comment;
    // Komentar <!-- … --> bisa beberapa baris; judul di dalamnya bukan bagian.
    const last = Math.max(line.lastIndexOf('<!--'), -1);
    if (line.lastIndexOf('-->') > last) comment = false; else if (last >= 0) comment = true;
    if (wasComment) continue;
    const m = /^(#{1,2})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    const name = m[2].split('//')[0].replace(/[*_]/g, '').trim();
    if (m[1] === '#') {
      if (/^(melee|ranged|extra)$/i.test(name)) { close(start - 1); group = name; } else if (group) close(start - 1);
    } else if (group) {
      close(start - 1);
      cur = { key: name, name, group, from: start, to: 0 };
    }
  }
  close(src.length);
  return out;
}
const classSection = (text, key) => classSections(text).find((s) => s.key.toLowerCase() === String(key).trim().toLowerCase()) || null;
if (typeof module !== 'undefined') module.exports = { classSections, classSection, CLASS_RULES_KEY };
