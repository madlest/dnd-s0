// recap.js — "Ringkasan sesi": log satu sesi → markdown untuk ditempel ke note Session di HackMD.
//
// Sesi = rentang waktu (DM bisa mengubah). Bawaan: sesi terakhir = log terbaru mundur sampai ada jeda ≥ 4 jam.
// Versi pemain (bawaan): hanya log yang terlihat pemain (punya karakter) — tanpa catatan/HP musuh, tanpa aksi DM-only.
// Note HackMD bisa dibaca siapa pun yang tahu link-nya, jadi versi DM hanya untuk arsip DM sendiri.
const { db, stmt } = require('./db');

const TZ = process.env.SHEET_TZ || 'Asia/Makassar';
const GAP_MS = 4 * 60 * 60 * 1000;
const MAX_ROWS = 3000;

const q = {
  recent: db.prepare('SELECT id, time FROM log WHERE campaign_id = ? ORDER BY id DESC LIMIT ?'),
  // Paling banyak MAX_ROWS log TERBARU di rentang itu (lalu diurutkan lama → baru).
  range: db.prepare('SELECT * FROM (SELECT * FROM log WHERE campaign_id = ? AND time >= ? AND time <= ? ORDER BY id DESC LIMIT ?) ORDER BY id'),
};

// Log tracker memakai datetime('now') SQLite = UTC "YYYY-MM-DD HH:MM:SS".
const fromSql = (s) => new Date(`${s.replace(' ', 'T')}Z`);
const toSql = (d) => d.toISOString().slice(0, 19).replace('T', ' ');

// Bukan kejadian di meja: perubahan data master, permintaan (yang dicatat = hasilnya), urusan teknis.
const SKIP = [/^Data /, /^Impor /, /^Skill diperbarui$/, /^Skill disambungkan$/, /^Campaign /, /^Dibatalkan$/, /^Deskripsi diubah$/,
  /^Lapor aksi$/, /^Minta pelajari skill$/, /^Ajukan pemakaian uang$/, /^Permintaan skill dibatalkan$/,
  /^Disembunyikan dari wiki$/, /^Ditampilkan di wiki$/, /^Dimainkan (DM|pemain)$/];

/** Sesi terakhir: { from, to } (Date) atau null kalau log kosong. */
function lastSession(cid) {
  const rows = q.recent.all(cid, MAX_ROWS);
  if (!rows.length) return null;
  const to = fromSql(rows[0].time);
  let from = to;
  for (const r of rows) {
    const t = fromSql(r.time);
    if (from - t >= GAP_MS) break;
    from = t;
  }
  return { from, to };
}

const fmt = (d, opts) => new Intl.DateTimeFormat('id-ID', { timeZone: TZ, ...opts }).format(d);
const clock = (d) => fmt(d, { hour: '2-digit', minute: '2-digit' });
const day = (d) => fmt(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
/** Teks markdown polos (nama karakter/catatan dari pemain tidak boleh jadi format). */
const md = (s) => String(s ?? '').replace(/([\\`*_[\]<>|#])/g, '\\$1').replace(/\s+/g, ' ').trim();
const num = (s) => { const m = /^([+\-−])\s*(\d+)/.exec(String(s)); return m ? (m[1] === '+' ? 1 : -1) * Number(m[2]) : 0; };

/**
 * @param {number} cid campaign
 * @param {{ from?: string|Date, to?: string|Date, forPlayers?: boolean }} o
 * @returns {{ markdown: string, from: string, to: string, count: number }}
 */
function build(cid, o = {}) {
  const camp = stmt.campGet.get(cid);
  const auto = lastSession(cid);
  const from = o.from ? new Date(o.from) : auto ? auto.from : new Date();
  const to = o.to ? new Date(o.to) : auto ? auto.to : new Date();
  if (Number.isNaN(+from) || Number.isNaN(+to)) throw new Error('Waktu tidak valid.');
  if (from > to) throw new Error('Waktu mulai harus sebelum waktu selesai.');
  const forPlayers = o.forPlayers !== false;
  const money = camp.currency_short || camp.currency_name || 'G';

  const names = Object.fromEntries(stmt.allChars.all(cid).map((c) => [c.id, c.char_name || c.id]));
  let rows = q.range.all(cid, toSql(from), toSql(to), MAX_ROWS).filter((r) => !SKIP.some((re) => re.test(r.action)));
  // Log tanpa karakter = DM-only (musuh, status massal, dst.). Pengecualian versi pemain: serangan party ke musuh
  // ("Damage → Goblin" oleh karakter) tetap tampil, tetapi tanpa HP musuh (sebelum → sesudah).
  const charNames = new Set(Object.values(names));
  if (forPlayers) {
    rows = rows.filter((r) => r.char_id || (/^(Damage|Heal) → /.test(r.action) && charNames.has(r.actor)))
      .map((r) => (r.char_id ? r : { ...r, change: r.change.replace(/\s*\(\d+ → \d+\)/, '') }));
  }

  // Log "untuk semua" ditulis per karakter → satu baris saja di kronologi.
  const seen = new Map();
  const timeline = [];
  for (const r of rows) {
    const key = `${r.time}|${r.actor}|${r.action}|${r.change}`;
    const same = seen.get(key);
    if (same && r.char_id) { same.chars.push(r.char_id); continue; }
    const item = { ...r, chars: r.char_id ? [r.char_id] : [] };
    seen.set(key, item);
    timeline.push(item);
  }

  // Sorotan per karakter.
  const hi = new Map();
  const H = (id) => { if (!hi.has(id)) hi.set(id, { level: [], skills: [], got: [], used: [], gold: 0, casts: 0, interact: 0 }); return hi.get(id); };
  for (const r of rows) {
    if (!r.char_id) continue;
    const h = H(r.char_id);
    let m;
    if (r.action === 'Naik level' || r.action === 'Turun level') h.level.push(r.change);
    else if (r.action === 'Skill baru') h.skills.push(r.change);
    else if (r.action === 'Mempelajari skill') h.skills.push(r.change.replace(/\s*\(.*$/, ''));
    else if ((m = /^Inventory (.+)$/.exec(r.action)) && num(r.change) > 0) h.got.push(`${m[1]} ×${num(r.change)}`);
    else if ((m = /^Pakai (.+)$/.exec(r.action))) h.used.push(m[1]);
    else if ((m = /^Evolusi: (.+)$/.exec(r.action))) h.got.push(`${m[1]} (evolusi)`);
    else if (r.action === 'Dompet') h.gold += num(r.change);
    else if (r.action === 'Uang masuk') h.gold += num(r.change.replace(/^.*?:\s*/, ''));
    else if (r.action === 'Uang keluar') h.gold += num(r.change.replace(/^.*?:\s*/, ''));
    else if (/^Cast /.test(r.action)) h.casts++;
    else if (r.action === 'Interaksi' || r.action === 'Interaksi diterima') h.interact++;
  }
  const count = (list) => {
    const c = new Map();
    for (const x of list) c.set(x, (c.get(x) || 0) + 1);
    return [...c].map(([x, n]) => (n > 1 ? `${md(x)} ×${n}` : md(x))).join(', ');
  };

  const out = [];
  out.push(`# Ringkasan sesi — ${md(camp.name)}`, '');
  out.push(`**${day(from)}** · ${clock(from)}–${clock(to)} (${TZ === 'Asia/Makassar' ? 'WITA' : TZ})${day(from) !== day(to) ? ` sampai ${day(to)}` : ''}`, '');
  if (!forPlayers) out.push('> **Perhatian — Versi DM:** berisi info DM-only (musuh, HP musuh). Jangan ditempel ke note yang dibaca pemain.', '');

  if (hi.size) {
    out.push('## Sorotan', '');
    for (const [id, h] of hi) {
      const parts = [];
      if (h.level.length) parts.push(`Level: ${md(h.level.at(-1))}`);
      if (h.skills.length) parts.push(`Skill baru: ${h.skills.map(md).join(', ')}`);
      if (h.got.length) parts.push(`Dapat: ${h.got.map(md).join(', ')}`);
      if (h.used.length) parts.push(`Pakai: ${count(h.used)}`);
      if (h.gold) parts.push(`Uang: ${h.gold > 0 ? '+' : '−'}${Math.abs(h.gold)} ${md(money)}`);
      if (h.casts) parts.push(`${h.casts}× Cast`);
      if (h.interact) parts.push(`${h.interact}× Interaksi`);
      if (parts.length) out.push(`- **${md(names[id] || id)}** — ${parts.join(' · ')}`);
    }
    out.push('');
  }

  out.push('## Kronologi', '');
  if (!timeline.length) out.push('_Tidak ada kejadian tercatat di rentang waktu ini._');
  const active = stmt.activeChars.all(cid).length;
  for (const r of timeline) {
    // Log tanpa karakter (mis. serangan ke musuh): pelakunya yang ditulis di depan.
    const who = r.chars.length > 1 && r.chars.length >= active ? 'Semua'
      : r.chars.length ? r.chars.map((c) => names[c] || c).join(', ') : r.actor !== 'DM' ? r.actor : '';
    const change = r.change;
    const head = who ? `**${md(who)}** · ${md(r.action)}` : md(r.action);
    const by = r.actor && r.actor !== who && r.actor !== 'DM' ? ` (oleh ${md(r.actor)})` : '';
    out.push(`- ${clock(fromSql(r.time))} · ${head}${change ? ` — ${md(change)}` : ''}${by}`);
  }
  out.push('', `<!-- Dibuat tracker DnD S0, ${rows.length} log. -->`);
  return { markdown: out.join('\n'), from: from.toISOString(), to: to.toISOString(), count: rows.length };
}

module.exports = { build, lastSession };
