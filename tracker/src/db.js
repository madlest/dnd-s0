// db.js — database SQLite untuk data sesi (HP, MP, log, akses, login).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Database = require('better-sqlite3');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(path.join(DATA_DIR, 'tracker.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS characters (
    id          TEXT PRIMARY KEY,
    player_name TEXT NOT NULL DEFAULT '',
    char_name   TEXT NOT NULL DEFAULT '',
    class       TEXT NOT NULL,
    level       INTEGER NOT NULL DEFAULT 1,
    hp          INTEGER NOT NULL,
    hp_max      INTEGER NOT NULL,
    mp          INTEGER NOT NULL,
    mp_max      INTEGER NOT NULL,
    updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Nanti diisi dari tab "Akses" di Google Sheets.
  -- Kontributor = kode khusus untuk mengedit wiki (tanpa karakter, tidak bisa membuka tracker).
  CREATE TABLE IF NOT EXISTS access (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    code    TEXT NOT NULL UNIQUE,
    role    TEXT NOT NULL CHECK (role IN ('DM', 'Pemain', 'Kontributor')),
    char_id TEXT,
    name    TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token      TEXT PRIMARY KEY,
    code       TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS inventory (
    char_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    item    TEXT NOT NULL,
    qty     INTEGER NOT NULL CHECK (qty >= 0),
    PRIMARY KEY (char_id, item)
  );

  -- DM-ONLY. Tidak boleh pernah dikirim ke pemain.
  CREATE TABLE IF NOT EXISTS enemies (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    hp         INTEGER NOT NULL,
    hp_max     INTEGER NOT NULL,
    ac         INTEGER,
    notes      TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Status aktif di karakter atau musuh.
  -- turns NULL = tanpa batas waktu. Status musuh = DM-only.
  CREATE TABLE IF NOT EXISTS status_active (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    target_type TEXT NOT NULL CHECK (target_type IN ('char', 'enemy')),
    target_id   TEXT NOT NULL,
    status      TEXT NOT NULL,
    stack       INTEGER NOT NULL DEFAULT 1,
    turns       INTEGER,
    note        TEXT NOT NULL DEFAULT '',
    UNIQUE (target_type, target_id, status)
  );

  CREATE TABLE IF NOT EXISTS log (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    time    TEXT NOT NULL DEFAULT (datetime('now')),
    char_id TEXT,
    actor   TEXT NOT NULL,
    action  TEXT NOT NULL,
    change  TEXT NOT NULL DEFAULT ''
  );
`);

// ===== Migrasi kecil: tambah kolom baru ke tabel lama tanpa menghapus data =====
function addColumnIfMissing(table, column, def) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
}
// MP musuh opsional: NULL = musuh ini tidak punya MP.
addColumnIfMissing('enemies', 'mp', 'INTEGER');
addColumnIfMissing('enemies', 'mp_max', 'INTEGER');
// archived = 1: karakter diarsipkan (tersembunyi, keluar dari giliran, kode loginnya tidak bisa dipakai; bisa dipulihkan).
// dm_played = 1: karakter dimainkan DM (anggota party tanpa pemain; tidak punya kode login sendiri).
addColumnIfMissing('characters', 'archived', 'INTEGER NOT NULL DEFAULT 0');
addColumnIfMissing('characters', 'dm_played', 'INTEGER NOT NULL DEFAULT 0');

// ===== Encounter (DM-ONLY, kecuali urutan giliran yang sedang berjalan) =====
// state: 'persiapan' (belum mulai) | 'berjalan' | 'selesai'.
// current_participant: peserta yang sedang mendapat giliran (NULL = belum mulai).
db.exec(`
  CREATE TABLE IF NOT EXISTS encounters (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    name                TEXT NOT NULL,
    notes               TEXT NOT NULL DEFAULT '',
    state               TEXT NOT NULL DEFAULT 'persiapan' CHECK (state IN ('persiapan', 'berjalan', 'selesai')),
    round               INTEGER NOT NULL DEFAULT 0,
    current_participant INTEGER,
    created_at          TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Peserta encounter: karakter pemain atau musuh, dengan nilai inisiatif (urutan giliran).
  CREATE TABLE IF NOT EXISTS encounter_participants (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    encounter_id INTEGER NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
    kind         TEXT NOT NULL CHECK (kind IN ('char', 'enemy')),
    ref_id       TEXT NOT NULL,
    initiative   INTEGER,
    UNIQUE (encounter_id, kind, ref_id)
  );
`);
// Laporan aksi dari pemain (setelah Cast / Serang) yang menunggu persetujuan DM.
db.exec(`
  CREATE TABLE IF NOT EXISTS action_reports (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    encounter_id INTEGER NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
    char_id      TEXT NOT NULL,
    skill        TEXT NOT NULL,
    target_part  INTEGER NOT NULL,
    hit          INTEGER NOT NULL DEFAULT 1,
    kind         TEXT NOT NULL CHECK (kind IN ('damage', 'heal')),
    amount       INTEGER NOT NULL DEFAULT 0,
    status       TEXT NOT NULL DEFAULT '',
    turns        INTEGER,
    note         TEXT NOT NULL DEFAULT '',
    state        TEXT NOT NULL DEFAULT 'menunggu' CHECK (state IN ('menunggu', 'diterapkan', 'ditolak')),
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);
// Musuh milik encounter. NULL = musuh lama tanpa encounter.
addColumnIfMissing('enemies', 'encounter_id', 'INTEGER');
// Encounter tetap "Penjelajahan": tiap orang tetap punya giliran (aksi & jalan) di luar combat.
addColumnIfMissing('encounters', 'is_default', 'INTEGER NOT NULL DEFAULT 0');
// Nama lama "Di luar combat" → "Penjelajahan" (padanan exploring, 2026-11-21).
db.prepare("UPDATE encounters SET name = 'Penjelajahan' WHERE is_default = 1 AND name = 'Di luar combat'").run();

// Tabel akses lama (tanpa peran Kontributor): buat ulang, data kode lama tetap.
if (!db.prepare("SELECT sql FROM sqlite_master WHERE name = 'access'").get().sql.includes('Kontributor')) {
  db.transaction(() => {
    db.exec(`
      ALTER TABLE access RENAME TO access_old;
      CREATE TABLE access (
        id      INTEGER PRIMARY KEY AUTOINCREMENT,
        code    TEXT NOT NULL UNIQUE,
        role    TEXT NOT NULL CHECK (role IN ('DM', 'Pemain', 'Kontributor')),
        char_id TEXT,
        name    TEXT NOT NULL DEFAULT ''
      );
      INSERT INTO access (code, role, char_id) SELECT code, role, char_id FROM access_old ORDER BY rowid;
      DROP TABLE access_old;
    `);
  })();
}

// ===== Karakter =====
const stmt = {
  allChars: db.prepare('SELECT * FROM characters ORDER BY id'),
  getChar: db.prepare('SELECT * FROM characters WHERE id = ?'),
  activeChars: db.prepare('SELECT * FROM characters WHERE archived = 0 ORDER BY id'),
  setArchived: db.prepare(`UPDATE characters SET archived = ?, updated_at = datetime('now') WHERE id = ?`),
  setDmPlayed: db.prepare(`UPDATE characters SET dm_played = ?, updated_at = datetime('now') WHERE id = ?`),
  setHpMp: db.prepare(`UPDATE characters SET hp = @hp, mp = @mp, updated_at = datetime('now') WHERE id = @id`),
  insertChar: db.prepare(`INSERT INTO characters (id, player_name, char_name, class, level, hp, hp_max, mp, mp_max, dm_played)
                          VALUES (@id, @player_name, @char_name, @class, @level, @hp, @hp_max, @mp, @mp_max, @dm_played)`),
  getAccess: db.prepare('SELECT * FROM access WHERE code = ?'),
  countAccess: db.prepare('SELECT COUNT(*) AS n FROM access'),
  insertAccess: db.prepare('INSERT INTO access (code, role, char_id) VALUES (?, ?, ?)'),
  // Kode khusus wiki (Kontributor). DM-ONLY.
  wikiUsers: db.prepare("SELECT id, name, code FROM access WHERE role = 'Kontributor' ORDER BY id"),
  wikiUserByName: db.prepare("SELECT id FROM access WHERE role = 'Kontributor' AND name = ? COLLATE NOCASE"),
  wikiUserInsert: db.prepare("INSERT INTO access (code, role, name) VALUES (?, 'Kontributor', ?)"),
  wikiUserDelete: db.prepare("DELETE FROM access WHERE id = ? AND role = 'Kontributor'"),
  deleteOrphanSessions: db.prepare('DELETE FROM sessions WHERE code NOT IN (SELECT code FROM access)'),
  insertSession: db.prepare('INSERT INTO sessions (token, code) VALUES (?, ?)'),
  getSession: db.prepare('SELECT * FROM sessions WHERE token = ?'),
  deleteSession: db.prepare('DELETE FROM sessions WHERE token = ?'),
  // Inventory
  invFor: db.prepare('SELECT item, qty FROM inventory WHERE char_id = ? ORDER BY item'),
  invAll: db.prepare('SELECT char_id, item, qty FROM inventory ORDER BY char_id, item'),
  invGet: db.prepare('SELECT qty FROM inventory WHERE char_id = ? AND item = ?'),
  invSet: db.prepare(`INSERT INTO inventory (char_id, item, qty) VALUES (?, ?, ?)
                      ON CONFLICT (char_id, item) DO UPDATE SET qty = excluded.qty`),
  invDelete: db.prepare('DELETE FROM inventory WHERE char_id = ? AND item = ?'),
  invCount: db.prepare('SELECT COUNT(*) AS n FROM inventory'),
  // Musuh (DM-only)
  enemyAll: db.prepare('SELECT * FROM enemies ORDER BY id'),
  enemyGet: db.prepare('SELECT * FROM enemies WHERE id = ?'),
  enemyInsert: db.prepare('INSERT INTO enemies (name, hp, hp_max, mp, mp_max, ac, encounter_id) VALUES (?, ?, ?, ?, ?, ?, ?)'),
  enemiesOf: db.prepare('SELECT id FROM enemies WHERE encounter_id = ?'),
  enemiesLoose: db.prepare('SELECT id FROM enemies WHERE encounter_id IS NULL'),
  enemySetEnc: db.prepare('UPDATE enemies SET encounter_id = ? WHERE id = ?'),
  // Encounter
  encAll: db.prepare('SELECT * FROM encounters ORDER BY id'),
  encGet: db.prepare('SELECT * FROM encounters WHERE id = ?'),
  encRunning: db.prepare("SELECT * FROM encounters WHERE state = 'berjalan' ORDER BY id DESC LIMIT 1"),
  encInsert: db.prepare('INSERT INTO encounters (name) VALUES (?)'),
  encSetInfo: db.prepare('UPDATE encounters SET name = @name, notes = @notes WHERE id = @id'),
  encSetTurn: db.prepare('UPDATE encounters SET state = @state, round = @round, current_participant = @current WHERE id = @id'),
  encDelete: db.prepare('DELETE FROM encounters WHERE id = ?'),
  encDefault: db.prepare('SELECT * FROM encounters WHERE is_default = 1 ORDER BY id LIMIT 1'),
  // Urutan giliran: inisiatif terbesar dulu; yang belum diisi di belakang; seri → yang ditambah lebih dulu.
  partOf: db.prepare('SELECT * FROM encounter_participants WHERE encounter_id = ? ORDER BY initiative IS NULL, initiative DESC, id'),
  partGet: db.prepare('SELECT * FROM encounter_participants WHERE id = ?'),
  partAdd: db.prepare('INSERT OR IGNORE INTO encounter_participants (encounter_id, kind, ref_id, initiative) VALUES (?, ?, ?, ?)'),
  partSetInit: db.prepare('UPDATE encounter_participants SET initiative = ? WHERE id = ?'),
  partDelete: db.prepare('DELETE FROM encounter_participants WHERE id = ?'),
  partDeleteRef: db.prepare('DELETE FROM encounter_participants WHERE kind = ? AND ref_id = ?'),
  // Laporan aksi pemain
  repInsert: db.prepare(`INSERT INTO action_reports (encounter_id, char_id, skill, target_part, hit, kind, amount, status, turns, note)
                         VALUES (@encounter_id, @char_id, @skill, @target_part, @hit, @kind, @amount, @status, @turns, @note)`),
  repGet: db.prepare('SELECT * FROM action_reports WHERE id = ?'),
  repPending: db.prepare("SELECT * FROM action_reports WHERE state = 'menunggu' ORDER BY id"),
  repSetState: db.prepare('UPDATE action_reports SET state = ? WHERE id = ?'),
  repOfChar: db.prepare('SELECT * FROM action_reports WHERE char_id = ? ORDER BY id DESC LIMIT 5'),
  // Akses: kode login pemain (DM-ONLY)
  playerCodes: db.prepare("SELECT char_id, code FROM access WHERE role = 'Pemain' AND char_id IS NOT NULL"),
  charIds: db.prepare('SELECT id FROM characters'),
  enemySetHp: db.prepare('UPDATE enemies SET hp = ? WHERE id = ?'),
  enemySetMp: db.prepare('UPDATE enemies SET mp = ? WHERE id = ?'),
  enemySetInfo: db.prepare(`UPDATE enemies SET name = @name, hp_max = @hpMax, hp = MIN(hp, @hpMax),
                            mp_max = @mpMax, mp = CASE WHEN @mpMax IS NULL THEN NULL ELSE MIN(COALESCE(mp, @mpMax), @mpMax) END,
                            ac = @ac, notes = @notes WHERE id = @id`),
  enemyDelete: db.prepare('DELETE FROM enemies WHERE id = ?'),
  enemyClear: db.prepare('DELETE FROM enemies'),
  // Status aktif
  statusFor: db.prepare('SELECT id, status, stack, turns, note FROM status_active WHERE target_type = ? AND target_id = ? ORDER BY id'),
  statusAllOf: db.prepare('SELECT * FROM status_active WHERE target_type = ? ORDER BY id'),
  statusGet: db.prepare('SELECT * FROM status_active WHERE id = ?'),
  statusFind: db.prepare('SELECT * FROM status_active WHERE target_type = ? AND target_id = ? AND status = ?'),
  statusInsert: db.prepare('INSERT INTO status_active (target_type, target_id, status, stack, turns) VALUES (?, ?, ?, ?, ?)'),
  statusSet: db.prepare('UPDATE status_active SET stack = ?, turns = ? WHERE id = ?'),
  statusDelete: db.prepare('DELETE FROM status_active WHERE id = ?'),
  statusDeleteTarget: db.prepare('DELETE FROM status_active WHERE target_type = ? AND target_id = ?'),
  statusDeleteAllOf: db.prepare('DELETE FROM status_active WHERE target_type = ?'),
  insertLog: db.prepare('INSERT INTO log (char_id, actor, action, change) VALUES (?, ?, ?, ?)'),
  recentLog: db.prepare('SELECT * FROM log ORDER BY id DESC LIMIT ?'),
  logDelete: db.prepare('DELETE FROM log WHERE id = ?'),
  logClear: db.prepare('DELETE FROM log'),
  recentLogFor: db.prepare('SELECT * FROM log WHERE char_id = ? ORDER BY id DESC LIMIT ?'),
};

/**
 * Pastikan encounter tetap "Penjelajahan" ada; musuh tanpa encounter & semua karakter ikut gilirannya.
 * Dipanggil saat start dan setelah data berubah dari luar (mis. Sheet).
 * @returns {number} id encounter "Penjelajahan"
 */
function ensureDefaultEncounter() {
  return db.transaction(() => {
    let enc = stmt.encDefault.get();
    if (!enc) {
      const id = db.prepare("INSERT INTO encounters (name, is_default) VALUES ('Penjelajahan', 1)").run().lastInsertRowid;
      enc = stmt.encGet.get(id);
    }
    for (const { id } of stmt.enemiesLoose.all()) {
      stmt.enemySetEnc.run(enc.id, id);
      stmt.partAdd.run(enc.id, 'enemy', String(id), null);
    }
    for (const c of stmt.activeChars.all()) stmt.partAdd.run(enc.id, 'char', c.id, null);
    return enc.id;
  })();
}

/** ID karakter baru: K1, K2, ... (lanjut dari angka terbesar). */
function nextCharId() {
  let max = 0;
  for (const { id } of stmt.charIds.all()) {
    const m = /^K(\d+)$/i.exec(id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `K${max + 1}`;
}

/** Kode acak 8 karakter, tanpa huruf yang mirip (0/O, 1/I). */
function randomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

/** Siapkan login: kode → session token. Mengembalikan null kalau kode salah. */
/** Cari data akses dari kode (huruf besar/kecil & spasi diabaikan). */
function findAccess(code) {
  return stmt.getAccess.get(String(code || '').trim().toUpperCase()) || null;
}

/** Kode acak yang belum dipakai. */
function newUniqueCode() {
  let code;
  do code = randomCode(); while (stmt.getAccess.get(code));
  return code;
}

function login(code) {
  const acc = findAccess(code);
  if (!acc || !usable(acc)) return null;
  const token = crypto.randomBytes(24).toString('hex');
  stmt.insertSession.run(token, acc.code);
  return { token, access: acc };
}

/**
 * Cari siapa pemilik token. Akses dibaca ulang dari tabel setiap kali,
 * jadi kalau DM menghapus/mengganti kode, sesi lama otomatis tidak berlaku.
 */
function whoIs(token) {
  if (!token) return null;
  const s = stmt.getSession.get(token);
  if (!s) return null;
  const acc = stmt.getAccess.get(s.code);
  if (!acc || !usable(acc)) return null;
  return acc;
}

/** Kode milik karakter yang diarsipkan, dimainkan DM, atau sudah dihapus tidak bisa dipakai. */
function usable(acc) {
  if (acc.role !== 'Pemain') return true;
  const c = acc.char_id ? stmt.getChar.get(acc.char_id) : null;
  return !!c && !c.archived && !c.dm_played;
}

function logout(token) {
  if (token) stmt.deleteSession.run(token);
}

/**
 * DATA CONTOH untuk uji coba di laptop. Hanya dibuat kalau tabel akses masih kosong.
 * Nanti diganti data dari Google Sheets.
 */
function seedIfEmpty(rules) {
  if (stmt.countAccess.get().n > 0) return null;
  const sample = [
    { id: 'K1', player_name: 'Pemain A', char_name: 'Aldric', class: 'Warrior' },
    { id: 'K2', player_name: 'Pemain B', char_name: 'Brakka', class: 'Barbarian' },
    { id: 'K3', player_name: 'Pemain C', char_name: 'Cyra', class: 'Magician' },
  ];
  const codes = { DM: randomCode() };
  db.transaction(() => {
    stmt.insertAccess.run(codes.DM, 'DM', null);
    for (const c of sample) {
      const cls = rules.getClass(c.class);
      stmt.insertChar.run({ ...c, level: 1, hp: cls.hpMax, hp_max: cls.hpMax, mp: cls.mpMax, mp_max: cls.mpMax, dm_played: 0 });
      codes[c.id] = randomCode();
      stmt.insertAccess.run(codes[c.id], 'Pemain', c.id);
    }
  })();
  return codes;
}

/** DATA CONTOH inventory (isi awal per class dari HackMD Class Lists, contoh saja). */
function seedInventoryIfEmpty() {
  if (stmt.invCount.get().n > 0) return;
  const sample = {
    K1: [['Healing Herb', 5], ['Batu Asah', 1]],
    K2: [['Healing Herb', 3], ['Adrenalin', 1]],
    K3: [['Healing Herb', 2], ['Purified Herb', 1], ['Gold', 10]],
  };
  db.transaction(() => {
    for (const [charId, items] of Object.entries(sample)) {
      if (!stmt.getChar.get(charId)) continue;
      for (const [item, qty] of items) stmt.invSet.run(charId, item, qty);
    }
  })();
}

module.exports = { db, stmt, login, whoIs, logout, findAccess, newUniqueCode, nextCharId, ensureDefaultEncounter, seedIfEmpty, seedInventoryIfEmpty };
