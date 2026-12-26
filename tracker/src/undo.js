// undo.js — "Batalkan" aksi DM terakhir (keputusan pemilik repo 2026-11-29: snapshot campaign, 1 tingkat).
//
// Cara kerja: sebelum aksi DM yang bisa dibatalkan, foto data campaign yang bisa berubah selama sesi
// (HP/MP/dompet/level karakter, stat, inventori, skill karakter, status aktif, musuh, encounter & giliran,
// laporan, pengajuan, lore yang dibuka). Batalkan = kembalikan foto itu + hapus log aksi tersebut.
// Ditolak kalau sesudah aksi itu ada perubahan lain (mis. pemain Cast), supaya perubahan orang lain tidak ikut hilang:
// sidik (hash) data sekarang harus sama dengan sidik tepat setelah aksi.
// Data master dunia (item, status, skill, bestiary, wiki), kode login, dan tambah/hapus karakter TIDAK termasuk.
const crypto = require('crypto');
const { db, stmt } = require('./db');
require('./turn-effects'); // tabel turn_effects ikut difoto (harus ada sebelum PARTS disiapkan)

db.exec(`
  CREATE TABLE IF NOT EXISTS undo_stack (
    campaign_id INTEGER PRIMARY KEY,
    label       TEXT NOT NULL,
    time        TEXT NOT NULL DEFAULT (datetime('now')),
    snapshot    TEXT NOT NULL,   -- JSON foto data campaign SEBELUM aksi
    after_hash  TEXT NOT NULL,   -- sidik data tepat SETELAH aksi
    log_from    INTEGER NOT NULL, -- log aksi itu: id > log_from dan <= log_to
    log_to      INTEGER NOT NULL
  );
`);

/** Aksi DM yang bisa dibatalkan (event socket). */
const UNDOABLE = new Set([
  'cast', 'adjust', 'useItem', 'setItemQty',
  'enemyAdd', 'enemyAdjust', 'enemyEdit', 'enemyHide', 'enemyRemove', 'enemyStatSet', 'enemySkillUse', 'enemyDescUnlock', 'enemyMove',
  'statusAdd', 'statusUpdate', 'statusRemove', 'statusBulk',
  'charArchive', 'charRename', 'charClass', 'reportResolve',
  'encCreate', 'encEdit', 'encDelete', 'encAddChar', 'encAddEnemy', 'encRemovePart', 'encSetInitiative', 'encStart', 'encNext', 'encPrev', 'encEnd', 'encAction', 'turnEffectResolve',
  'skillGrant', 'skillRevoke', 'skillLock', 'charLevel', 'skillPoints', 'skillRequestResolve', 'skillRespec',
  'loreUnlock', 'itemEvolve', 'statSet', 'rest', 'skillUpgrade', 'walletAdjust', 'walletRequestResolve',
]);

/** Nama aksi kalau aksi itu tidak menulis log. */
const LABEL = {
  enemyEdit: 'Ubah musuh', enemyAdd: 'Tambah musuh', enemyRemove: 'Hapus musuh', enemyStatSet: 'Ubah stat musuh', enemyAdjust: 'Ubah HP/MP musuh',
  enemyMove: 'Pindahkan musuh', statusAdd: 'Pasang status', statusUpdate: 'Ubah status', statusRemove: 'Lepas status', statusBulk: 'Status massal',
  encCreate: 'Buat encounter', encEdit: 'Ubah encounter', encDelete: 'Hapus encounter', encAddChar: 'Tambah ke giliran', encAddEnemy: 'Tambah ke giliran',
  encRemovePart: 'Keluarkan dari giliran', encSetInitiative: 'Ubah inisiatif', encStart: 'Mulai giliran', encNext: 'Giliran berikutnya',
  encPrev: 'Giliran sebelumnya', encEnd: 'Selesai / jeda giliran', encAction: 'Aksi cepat', turnEffectResolve: 'Efek status', reportResolve: 'Laporan pemain',
  skillLock: 'Kunci/buka skill', skillGrant: 'Beri skill', skillRevoke: 'Cabut skill', charLevel: 'Ubah level', skillPoints: 'Ubah skill point',
  skillRequestResolve: 'Permintaan skill', skillRespec: 'Respec skill', statSet: 'Ubah stat', walletAdjust: 'Ubah dompet',
  walletRequestResolve: 'Pengajuan uang', setItemQty: 'Ubah inventori', loreUnlock: 'Buka/kunci lore', itemEvolve: 'Evolusi item',
  charArchive: 'Arsip karakter', charRename: 'Ubah nama', charClass: 'Ganti class', adjust: 'Ubah angka karakter', rest: 'Istirahat', skillUpgrade: 'Upgrade skill', cast: 'Cast', useItem: 'Pakai item', enemySkillUse: 'Skill musuh', enemyDescUnlock: 'Info musuh',
};

const CHARS = 'SELECT id FROM characters WHERE campaign_id = ?';
// Tabel anak: [nama, kolom kunci untuk menghapus, SQL baca (? = campaign), urutan]
// Kunci himpunan: c = karakter campaign, e = musuh, n = encounter. Hapus memakai gabungan id sekarang + id di foto.
const PARTS = [
  ['char_stats', `SELECT * FROM char_stats WHERE char_id IN (${CHARS}) ORDER BY char_id, stat_id`, 'char_id', 'c'],
  ['inventory', `SELECT * FROM inventory WHERE char_id IN (${CHARS}) ORDER BY char_id, item`, 'char_id', 'c'],
  ['char_skills', `SELECT * FROM char_skills WHERE char_id IN (${CHARS}) ORDER BY id`, 'char_id', 'c'],
  ['char_skill_locks', `SELECT * FROM char_skill_locks WHERE char_id IN (${CHARS}) ORDER BY char_id, skill_id`, 'char_id', 'c'],
  ['char_upgrades', `SELECT * FROM char_upgrades WHERE char_id IN (${CHARS}) ORDER BY id`, 'char_id', 'c'],
  ['skill_requests', 'SELECT * FROM skill_requests WHERE campaign_id = ? ORDER BY id', 'campaign_id', '#'],
  ['wallet_requests', 'SELECT * FROM wallet_requests WHERE campaign_id = ? ORDER BY id', 'campaign_id', '#'],
  ['unlocks', 'SELECT * FROM unlocks WHERE campaign_id = ? ORDER BY id', 'campaign_id', '#'],
  ['turn_effects', 'SELECT * FROM turn_effects WHERE campaign_id = ? ORDER BY id', 'campaign_id', '#'],
  ['enemies', 'SELECT * FROM enemies WHERE campaign_id = ? ORDER BY id', 'id', 'e'],
  ['enemy_stats', 'SELECT * FROM enemy_stats WHERE enemy_id IN (SELECT id FROM enemies WHERE campaign_id = ?) ORDER BY enemy_id, stat_id', 'enemy_id', 'e'],
  ['encounters', 'SELECT * FROM encounters WHERE campaign_id = ? ORDER BY id', 'id', 'n'],
  ['encounter_participants', 'SELECT * FROM encounter_participants WHERE encounter_id IN (SELECT id FROM encounters WHERE campaign_id = ?) ORDER BY id', 'encounter_id', 'n'],
  ['action_reports', 'SELECT * FROM action_reports WHERE encounter_id IN (SELECT id FROM encounters WHERE campaign_id = ?) ORDER BY id', 'encounter_id', 'n'],
];
const STATUS_SQL = `SELECT * FROM status_active WHERE (target_type = 'char' AND target_id IN (${CHARS}))
  OR (target_type = 'enemy' AND target_id IN (SELECT CAST(id AS TEXT) FROM enemies WHERE campaign_id = ?)) ORDER BY id`;

const q = {
  chars: db.prepare('SELECT * FROM characters WHERE campaign_id = ? ORDER BY id'),
  parts: PARTS.map(([, sql]) => db.prepare(sql)),
  status: db.prepare(STATUS_SQL),
  logMax: db.prepare('SELECT IFNULL(MAX(id), 0) AS n FROM log'),
  logRange: db.prepare('SELECT action, change FROM log WHERE campaign_id = ? AND id > ? AND id <= ? ORDER BY id'),
  logDelete: db.prepare('DELETE FROM log WHERE campaign_id = ? AND id > ? AND id <= ?'),
  get: db.prepare('SELECT * FROM undo_stack WHERE campaign_id = ?'),
  put: db.prepare(`INSERT INTO undo_stack (campaign_id, label, snapshot, after_hash, log_from, log_to) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (campaign_id) DO UPDATE SET label = excluded.label, time = datetime('now'), snapshot = excluded.snapshot,
      after_hash = excluded.after_hash, log_from = excluded.log_from, log_to = excluded.log_to`),
  clear: db.prepare('DELETE FROM undo_stack WHERE campaign_id = ?'),
};

/** Foto data campaign yang bisa berubah selama sesi. */
function snapshot(cid) {
  const snap = { characters: q.chars.all(cid), status_active: q.status.all(cid, cid) };
  PARTS.forEach(([name], i) => { snap[name] = q.parts[i].all(cid); });
  return snap;
}
const hashOf = (json) => crypto.createHash('sha1').update(json).digest('hex');

/** Dipanggil SEBELUM aksi DM yang bisa dibatalkan. */
function begin(cid) {
  const json = JSON.stringify(snapshot(cid));
  return { cid, json, hash: hashOf(json), logFrom: q.logMax.get().n };
}

/** Dipanggil SETELAH aksi berhasil. Aksi yang tidak mengubah apa pun tidak menggeser "Batalkan". */
function commit(b, ev) {
  const after = hashOf(JSON.stringify(snapshot(b.cid)));
  const logTo = q.logMax.get().n;
  if (after === b.hash && logTo === b.logFrom) return;
  const logs = q.logRange.all(b.cid, b.logFrom, logTo);
  let label = LABEL[ev] || ev;
  if (logs.length) {
    const first = logs[0];
    label = first.action + (first.change ? ` (${first.change})` : '');
    if (logs.length > 1) label += ` +${logs.length - 1} log`;
  }
  q.put.run(b.cid, label.slice(0, 200), b.json, after, b.logFrom, logTo);
}

/** Info untuk dashboard DM: { label, time, ok } atau null. ok = false kalau sudah ada perubahan sesudahnya. */
function info(cid) {
  const row = q.get.get(cid);
  if (!row) return null;
  return { label: row.label, time: row.time, ok: hashOf(JSON.stringify(snapshot(cid))) === row.after_hash };
}

/** Hapus baris tabel `name` dengan kolom `col` dalam himpunan id. */
function deleteIn(name, col, ids) {
  if (!ids.length) return;
  db.prepare(`DELETE FROM ${name} WHERE ${col} IN (${ids.map(() => '?').join(',')})`).run(...ids);
}
function insertRows(name, rows) {
  for (const r of rows) {
    const cols = Object.keys(r);
    db.prepare(`INSERT OR REPLACE INTO ${name} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map((c) => r[c]));
  }
}

/**
 * Batalkan aksi terakhir campaign ini. Melempar Error berisi pesan untuk DM kalau tidak bisa.
 * @returns {string} label aksi yang dibatalkan
 */
function undo(cid) {
  return db.transaction(() => {
    const row = q.get.get(cid);
    if (!row) throw new Error('Tidak ada aksi yang bisa dibatalkan.');
    const now = snapshot(cid);
    if (hashOf(JSON.stringify(now)) !== row.after_hash) {
      throw new Error('Tidak bisa dibatalkan: sudah ada perubahan lain sesudah aksi itu (mis. dari pemain). Ubah manual saja.');
    }
    const old = JSON.parse(row.snapshot);
    const union = (a, b) => [...new Set([...a, ...b])];
    const sets = {
      c: old.characters.map((r) => r.id),
      e: union(now.enemies.map((r) => r.id), old.enemies.map((r) => r.id)),
      n: union(now.encounters.map((r) => r.id), old.encounters.map((r) => r.id)),
      '#': [cid],
    };
    // Status aktif: hapus milik karakter & musuh (sekarang + di foto), lalu isi ulang.
    for (const r of [...now.status_active, ...old.status_active]) db.prepare('DELETE FROM status_active WHERE id = ?').run(r.id);
    // Anak dulu (urutan terbalik), baru induk; lalu isi ulang induk dulu.
    for (const [name, , col, set] of [...PARTS].reverse()) deleteIn(name, col, sets[set]);
    // Karakter tidak dihapus (ON DELETE CASCADE akan ikut menghapus kode dll.), cukup kembalikan nilai kolomnya.
    for (const ch of old.characters) {
      const cols = Object.keys(ch).filter((c) => c !== 'id');
      db.prepare(`UPDATE characters SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((c) => ch[c]), ch.id);
    }
    for (const [name] of PARTS) insertRows(name, old[name]);
    insertRows('status_active', old.status_active);
    q.logDelete.run(cid, row.log_from, row.log_to);
    q.clear.run(cid);
    stmt.insertLog.run(cid, null, 'DM', 'Dibatalkan', row.label); // DM-only (tanpa karakter)
    return row.label;
  })();
}

module.exports = { UNDOABLE, begin, commit, info, undo, snapshot };
