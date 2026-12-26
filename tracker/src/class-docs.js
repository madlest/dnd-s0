// class-docs.js — Class Lists = kumpulan DOKUMEN (keputusan pemilik repo 2026-12-26): satu dokumen per class + satu "Aturan umum".
// Teks Class Lists utuh (kv classlist_raw: dibaca parser, ekspor, link lama) selalu DIRAKIT dari dokumen-dokumen ini.
// Bentuk dokumen: { id, group, title, body }; id tetap walau judul berubah ('aturan', 'c1', 'c2', …);
// title = "Warrior // Petarung"; body = isi di bawah judul class (### Stats, ### Base Skills, …).
// Modul ini hanya mengolah teks; penyimpanan & pemeriksaan di classlist-source.js.
const { isSpoilerHead, isUpgradeHead } = require('./spoiler-head');
const RULES_ID = 'aturan';
const GROUPS = ['Melee', 'Ranged', 'Extra'];
const groupOf = (t) => GROUPS.find((g) => g.toLowerCase() === String(t).trim().toLowerCase()) || null;
/** Nama class dari judul dokumen (sebelum "//", tanpa tanda tebal/miring). */
const nameOf = (title) => String(title || '').split('//')[0].replace(/[*_]/g, '').replace(/\s+/g, ' ').trim();
const cleanTitle = (t) => String(t || '').replace(/[\r\n]+/g, ' ').replace(/^\s*#+\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 80);
/** Isi dirapikan di ujungnya: baris kosong & garis "---" pemisah antar-class dibuang. */
const trimBody = (t) => String(t || '').replace(/^\s*\n/, '').replace(/(?:\s*\n[ \t]*-{3,}[ \t]*)*\s*$/, '');

/** Judul # / ## di luar blok kode dan komentar: [{ line, level, title }]. */
function heads(text) {
  const out = [];
  let fence = null;
  let comment = false;
  String(text).split('\n').forEach((line, i) => {
    const f = !comment && /^\s*(`{3,}|~{3,})/.exec(line);
    if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; return; }
    if (fence) return;
    const was = comment;
    const open = line.lastIndexOf('<!--');
    const end = line.lastIndexOf('-->');
    if (end > open) comment = false; else if (open >= 0) comment = true;
    if (was) return;
    const m = /^(#{1,2})\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) out.push({ line: i, level: m[1].length, title: m[2] });
  });
  return out;
}

/** Teks Class Lists utuh → dokumen (id lama dipakai lagi kalau nama class-nya sama). prev = dokumen sekarang. */
function split(text, prev = []) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const parts = [{ id: RULES_ID, group: '', title: 'Aturan umum', from: 0 }];
  const loose = []; // teks di antara "# Melee" dan class pertamanya: tidak dibuang, masuk Aturan umum
  let group = '';
  let cur = parts[0];
  const close = (at) => { if (cur) cur.body = lines.slice(cur.from, at).join('\n'); cur = null; };
  let looseFrom = -1;
  const endLoose = (at) => { if (looseFrom >= 0) { const t = trimBody(lines.slice(looseFrom, at).join('\n')); if (t.trim()) loose.push(t); looseFrom = -1; } };
  for (const h of heads(lines.join('\n'))) {
    if (h.level === 1) {
      const g = groupOf(h.title);
      if (!g && !group) continue; // judul biasa di aturan umum
      close(h.line); endLoose(h.line);
      if (g) group = g;
      looseFrom = g ? h.line + 1 : h.line;
    } else if (group) {
      close(h.line); endLoose(h.line);
      cur = { id: '', group, title: cleanTitle(h.title), from: h.line + 1 };
      parts.push(cur);
    }
  }
  close(lines.length); endLoose(lines.length);
  let next = Math.max(0, ...prev.map((d) => Number(/^c(\d+)$/.exec(d.id)?.[1] || 0)));
  const used = new Set();
  return parts.map((p) => {
    let body = trimBody(p.body);
    if (p.id === RULES_ID) body = trimBody([dropIndex(body), ...loose].join('\n\n'));
    const old = p.id ? prev.find((d) => d.id === p.id) : prev.find((d) => d.id !== RULES_ID && !used.has(d.id) && nameOf(d.title).toLowerCase() === nameOf(p.title).toLowerCase());
    if (old) used.add(old.id);
    return { id: p.id || (old ? old.id : `c${++next}`), group: p.group, title: p.title, body: old && trimBody(old.body) === body ? old.body : body };
  });
}
/** Daftar link tulisan tangan "## Melee / - [Warrior](#Warrior)" di aturan umum dibuang: halaman Class sudah membuat daftarnya sendiri. */
function dropIndex(body) {
  const lines = body.split('\n');
  const hs = heads(body);
  const drop = new Set();
  hs.forEach((h, i) => {
    if (h.level !== 2 || !groupOf(h.title)) return;
    const end = hs[i + 1] ? hs[i + 1].line : lines.length;
    const inner = lines.slice(h.line + 1, end);
    if (inner.every((l) => /^\s*$|^\s*[-*]\s+\[[^\]]*\]\(#[^)]*\)\s*$|^\s*-{3,}\s*$/.test(l))) for (let n = h.line; n < end; n++) drop.add(n);
  });
  return lines.filter((_, n) => !drop.has(n)).join('\n');
}

/** Dokumen → teks Class Lists utuh + letak isi tiap dokumen (nomor baris pertama, mulai 1) untuk peringatan pembaca. */
function compose(docs) {
  const out = [];
  const at = new Map();
  const put = (d) => { const body = String(d.body ?? '').replace(/\s+$/, ''); at.set(d.id, { first: out.length + 1, lines: body.split('\n').length }); out.push(...body.split('\n')); };
  const rules = docs.find((d) => d.id === RULES_ID);
  if (rules && rules.body.trim()) { put(rules); out.push(''); } else at.set(RULES_ID, { first: 1, lines: 0 });
  for (const g of GROUPS) {
    const list = docs.filter((d) => d.id !== RULES_ID && d.group === g);
    if (!list.length) continue;
    out.push(`# ${g}`, '');
    for (const d of list) { out.push(`## ${d.title}`); put(d); out.push(''); }
  }
  return { text: `${out.join('\n').replace(/\s+$/, '')}\n`, at };
}

/** Isi yang akan memecah / menggabung dokumen saat dirakit → pesan, atau null. */
function problem(doc) {
  const hs = heads(doc.body);
  if (doc.id === RULES_ID) {
    return hs.some((h) => h.level === 1 && groupOf(h.title)) ? 'Judul "# Melee", "# Ranged", "# Extra" tidak bisa dipakai di Aturan umum; class ditulis di halamannya masing-masing.' : null;
  }
  if (hs.length) return `Judul "${'#'.repeat(hs[0].level)} ${hs[0].title}" terlalu besar untuk halaman class; pakai ### atau ####. Class baru dibuat dari halaman Class.`;
  if ((String(doc.body).match(/<!--/g) || []).length > (String(doc.body).match(/-->/g) || []).length) return 'Ada komentar <!-- yang belum ditutup -->.';
  if ((String(doc.body).match(/^\s*(```|~~~)/gm) || []).length % 2) return 'Ada blok kode ``` yang belum ditutup.';
  return null;
}

const KIT = /^(senjata|item)(?:\s+awal)?$/i;
/**
 * "### Senjata" & "### Item" dipindah ke tepat di bawah Stats dan ditulis "Senjata Awal" / "Item Awal" (permintaan pemilik repo:
 * dulu di paling bawah, sesudah semua skill, jadi sulit ditemukan editor). Isi bagian lain tidak berubah.
 */
function kitFirst(body) {
  const lines = String(body ?? '').split('\n');
  const masked = maskHidden(lines);
  const parts = [{ title: null, rows: [] }];
  lines.forEach((line, i) => {
    const m = !masked[i] && /^###\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) parts.push({ title: m[1], rows: [] });
    parts[parts.length - 1].rows.push(line);
  });
  const kit = parts.filter((p) => p.title && KIT.test(p.title));
  const stats = parts.findIndex((p) => p.title && /^stats$/i.test(p.title));
  if (!kit.length || stats < 0) return body;
  const text = (p) => trimBody(p.rows.join('\n'));
  const moved = kit.map((p) => text(p).replace(/^###.*/, `### ${/^senjata/i.test(p.title) ? 'Senjata' : 'Item'} Awal`));
  const rest = parts.slice(stats + 1).filter((p) => !kit.includes(p)).map((p) => p.rows.join('\n')).join('\n');
  const head = [...parts.slice(0, stats).filter((p) => !kit.includes(p)).map((p) => p.rows.join('\n')), text(parts[stats])].join('\n');
  return trimBody([head, ...moved, rest.replace(/^\s*\n/, '')].join('\n\n'));
}
const isExLine = (line) => {
  const m = /^\s*[*-]\s+(.+?)\s*\([^()]*\)\s*[*_]*\s*:/.exec(line);
  return !!m && /\sEx$/i.test(m[1].replace(/\\/g, ' ').replace(/[*_=+~]/g, '').trim());
};
/**
 * Versi upgrade ("… Ex") di "### Unlockable Skill" dipindah ke bagian sendiri "### Upgraded Skill" tepat di bawahnya, tetap per level.
 * Kotak level yang jadi kosong dibuang. Sudah ada bagian Upgraded Skill = ditambahkan ke situ.
 */
function upgradesApart(body) {
  const lines = String(body ?? '').split('\n');
  const masked = maskHidden(lines);
  const head = (i) => (masked[i] ? null : /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(lines[i]));
  const levels = new Map(); // judul kotak → baris yang dipindah
  const drop = new Set();
  let on = false; let box = null; let last = -1; let upAt = -1;
  const closeBox = (at) => { // kotak yang isinya habis dipindah ikut dibuang
    if (box && box.moved && !lines.slice(box.at + 1, at).some((l, k) => l.trim() && !drop.has(box.at + 1 + k))) for (let n = box.at; n <= at; n++) drop.add(n);
    box = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const h = head(i);
    if (h && h[1].length <= 3) {
      const mine = isSpoilerHead(h[2]);
      if (mine && isUpgradeHead(h[2])) upAt = i;
      on = mine && !isUpgradeHead(h[2]); box = null;
      if (on) last = i;
      continue;
    }
    if (!on || masked[i]) continue;
    const open = /^:::\s*spoiler\s*(.*)$/i.exec(lines[i].trim());
    if (open) box = { at: i, title: open[1].trim(), moved: false };
    else if (/^:::\s*$/.test(lines[i].trim())) closeBox(i);
    else if (isExLine(lines[i])) {
      const t = box ? box.title : '';
      if (!levels.has(t)) levels.set(t, []);
      do { levels.get(t).push(lines[i]); drop.add(i); i++; } while (i < lines.length && /^\s+\S/.test(lines[i])); // + baris lanjutannya
      i--;
      if (box) box.moved = true;
    }
    if (lines[i].trim()) last = i;
  }
  if (!levels.size) return body;
  const rows = [...levels].flatMap(([t, l]) => (t ? [`:::spoiler ${t}`, ...l, ':::'] : l));
  const out = [];
  const end = upAt >= 0 ? upAt : endOf(lines, head, last);
  lines.forEach((line, i) => {
    if (!drop.has(i)) out.push(line);
    if (i !== end) return;
    if (upAt < 0) { while (out.length && /^\s*(-{3,})?\s*$/.test(out[out.length - 1])) out.pop(); out.push('', '### Upgraded Skill'); }
    out.push('', ...rows, '');
  });
  return trimBody(out.join('\n').replace(/\n{4,}/g, '\n\n\n'));
}
/** Baris terakhir sebuah bagian: sampai sebelum judul #–### berikutnya (termasuk komentar di ujungnya). */
function endOf(lines, head, from) {
  for (let i = from + 1; i < lines.length; i++) { const h = head(i); if (h && h[1].length <= 3) return i - 1; }
  return lines.length - 1;
}
/** Baris di dalam blok kode atau komentar → true (judul di sana bukan judul). */
function maskHidden(lines) {
  let fence = false; let comment = false;
  return lines.map((line) => {
    if (!comment && /^\s*(```|~~~)/.test(line)) { fence = !fence; return true; }
    if (fence) return true;
    const was = comment;
    const open = line.lastIndexOf('<!--'); const end = line.lastIndexOf('-->');
    if (end > open) comment = false; else if (open >= 0) comment = true;
    return was;
  });
}

const TEMPLATE = `### Stats
| Stats | Nilai |
| - | - |
| HP | 40/40 |
| AC | 12 |
| INIT | +2 |
| ATK | +5 (*Melee*), +5 (*Ranged*) |
| DEF | +2 |
| Gerakan | +4 (*20 Feet*) |
| Jangkauan | 3x3 area (*Melee*) |

### Senjata Awal

<!-- Contoh (otomatis masuk inventory karakter baru; samakan namanya dengan tab Data → Item):
* Pedang — Melee, 1d10 damage.
-->

### Item Awal

<!-- Contoh:
* 5x Healing Herb (+15 HP)
* 20 Gold
-->

### Base Skills

<!-- Contoh penulisan skill (hapus tanda komentar ini setelah diisi):
#### Cantrip 1: Nama Skill (Gratis)
Keterangan skill.

#### Spell Tier 1: Nama Skill
Keterangan skill.
-->

<!-- Skill tambahan & versi upgrade-nya (hapus tanda komentar ini setelah diisi):
### Unlockable Skill
:::spoiler Level 3
* Nama Skill (Tier 1) : efek
:::

### Upgraded Skill
:::spoiler Level 6
* Nama Skill Ex (Tier 2) : efek yang lebih kuat
:::
-->
`;

module.exports = { RULES_ID, GROUPS, groupOf, nameOf, cleanTitle, trimBody, split, compose, problem, kitFirst, upgradesApart, TEMPLATE };
