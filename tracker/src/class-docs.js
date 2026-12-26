// class-docs.js — Class Lists = kumpulan DOKUMEN (keputusan pemilik repo 2026-12-26): satu dokumen per class + satu "Aturan umum".
// Teks Class Lists utuh (kv classlist_raw: dibaca parser, ekspor, link lama) selalu DIRAKIT dari dokumen-dokumen ini.
// Bentuk dokumen: { id, group, title, body }; id tetap walau judul berubah ('aturan', 'c1', 'c2', …);
// title = "Warrior // Petarung"; body = isi di bawah judul class (### Stats, ### Base Skills, …).
// Modul ini hanya mengolah teks; penyimpanan & pemeriksaan di classlist-source.js.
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

### Base Skills

<!-- Contoh penulisan skill (hapus tanda komentar ini setelah diisi):
#### Cantrip 1: Nama Skill (Gratis)
Keterangan skill.

#### Spell Tier 1: Nama Skill
Keterangan skill.
-->
`;

module.exports = { RULES_ID, GROUPS, groupOf, nameOf, cleanTitle, trimBody, split, compose, problem, TEMPLATE };
