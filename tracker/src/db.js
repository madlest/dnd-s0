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
  setHpMp: db.prepare(`UPDATE characters SET hp = @hp, mp = @mp, updated_at = datetime('now') WHERE id = @id`),
  insertChar: db.prepare(`INSERT INTO characters (id, player_name, char_name, class, level, hp, hp_max, mp, mp_max)
                          VALUES (@id, @player_name, @char_name, @class, @level, @hp, @hp_max, @mp, @mp_max)`),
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
  enemyInsert: db.prepare('INSERT INTO enemies (name, hp, hp_max, mp, mp_max, ac) VALUES (?, ?, ?, ?, ?, ?)'),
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
  recentLogFor: db.prepare('SELECT * FROM log WHERE char_id = ? ORDER BY id DESC LIMIT ?'),
};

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
  if (!acc) return null;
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
  return stmt.getAccess.get(s.code) || null;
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
      stmt.insertChar.run({ ...c, level: 1, hp: cls.hpMax, hp_max: cls.hpMax, mp: cls.mpMax, mp_max: cls.mpMax });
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

module.exports = { db, stmt, login, whoIs, logout, findAccess, newUniqueCode, seedIfEmpty, seedInventoryIfEmpty };
