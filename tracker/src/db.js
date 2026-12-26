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
    note        TEXT NOT NULL DEFAULT ''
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
// Spell Charge (2026-12-21, pengganti MP): sisa & maks per tier. Angka awal dari note Class Lists "Aturan Spell Charge".
// Kolom mp/mp_max dibiarkan (dipakai selama Class Lists dunia itu masih format MP; lihat skills.usesCharge).
const CHARGE_MAX = { 1: 5, 2: 3, 3: 2 }; // Charge maksimal per tier (Tier 3: 3 → 2, keputusan pemilik repo 2026-12-26)
for (const tier of [1, 2, 3]) {
  addColumnIfMissing('characters', `charge${tier}`, `INTEGER NOT NULL DEFAULT ${CHARGE_MAX[tier]}`);
  addColumnIfMissing('characters', `charge${tier}_max`, `INTEGER NOT NULL DEFAULT ${CHARGE_MAX[tier]}`);
}
// Sekali: karakter lama yang Tier 3-nya masih 3 → 2 (sisa ikut dibatasi). Karakter baru: insertChar.
db.exec('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
if (!db.prepare("SELECT 1 FROM kv WHERE key = 'charge3_max_2'").get()) {
  db.transaction(() => {
    db.exec('UPDATE characters SET charge3_max = 2, charge3 = MIN(charge3, 2) WHERE charge3_max = 3');
    db.exec("INSERT INTO kv (key, value) VALUES ('charge3_max_2', '1')");
  })();
}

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
// Laporan "interaksi" (pemain berinteraksi dengan musuh/target: catatan + angka dadu) + kolom angka dadu (2026-11-29).
// CHECK lama hanya damage/heal → tabel dibuat ulang (data lama tetap).
if (!db.prepare("SELECT sql FROM sqlite_master WHERE name = 'action_reports'").get().sql.includes('interaksi')) {
  db.transaction(() => {
    db.exec(`
      ALTER TABLE action_reports RENAME TO action_reports_old;
      CREATE TABLE action_reports (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        encounter_id INTEGER NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
        char_id      TEXT NOT NULL,
        skill        TEXT NOT NULL,
        target_part  INTEGER NOT NULL,
        hit          INTEGER NOT NULL DEFAULT 1,
        kind         TEXT NOT NULL CHECK (kind IN ('damage', 'heal', 'interaksi')),
        amount       INTEGER NOT NULL DEFAULT 0,
        status       TEXT NOT NULL DEFAULT '',
        turns        INTEGER,
        note         TEXT NOT NULL DEFAULT '',
        roll         INTEGER,
        state        TEXT NOT NULL DEFAULT 'menunggu' CHECK (state IN ('menunggu', 'diterapkan', 'ditolak')),
        created_at   TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO action_reports (id, encounter_id, char_id, skill, target_part, hit, kind, amount, status, turns, note, state, created_at)
        SELECT id, encounter_id, char_id, skill, target_part, hit, kind, amount, status, turns, note, state, created_at FROM action_reports_old;
      DROP TABLE action_reports_old;
    `);
  })();
}

// Musuh milik encounter. NULL = musuh lama tanpa encounter.
addColumnIfMissing('enemies', 'encounter_id', 'INTEGER');
// Musuh tersembunyi (2026-12-05): tetap bergiliran, tapi pemain tidak melihatnya sama sekali (playerEncounter di server.js).
addColumnIfMissing('enemies', 'hidden', 'INTEGER NOT NULL DEFAULT 0');
// Encounter tetap "Penjelajahan": tiap orang tetap punya giliran (aksi & jalan) di luar combat.
addColumnIfMissing('encounters', 'is_default', 'INTEGER NOT NULL DEFAULT 0');
// Nama lama "Di luar combat" → "Penjelajahan" (padanan exploring, 2026-11-21).
db.prepare("UPDATE encounters SET name = 'Penjelajahan' WHERE is_default = 1 AND name = 'Di luar combat'").run();

// ===== Campaign (2026-11-29) =====
// Satu tracker, banyak campaign. Data campaign ditandai campaign_id; server selalu menyaring per campaign
// dari kode login. Status aktif, inventori, laporan & peserta encounter ikut campaign target/karakter/encounter-nya.
db.exec(`
  CREATE TABLE IF NOT EXISTS campaigns (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    name           TEXT NOT NULL,
    currency_name  TEXT NOT NULL DEFAULT 'Gold',
    currency_short TEXT NOT NULL DEFAULT 'G',
    archived       INTEGER NOT NULL DEFAULT 0,
    created_at     TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);
for (const t of ['characters', 'enemies', 'encounters', 'log']) addColumnIfMissing(t, 'campaign_id', 'INTEGER');

// Kode login: huruf peran + 5 huruf/angka (A = Admin, D = DM, P = Pemain), tanpa huruf mirip (I/L/O/0/1).
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const ROLE_PREFIX = { Admin: 'A', DM: 'D', Pemain: 'P' };
const CODE_RE = { Admin: /^A[A-Z0-9]{5}$/, DM: /^D[A-Z0-9]{5}$/, Pemain: /^P[A-Z0-9]{5}$/ };

/** Kode acak untuk peran itu, mis. "P3XH9A". */
function randomCode(role) {
  const bytes = crypto.randomBytes(5);
  return ROLE_PREFIX[role] + Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}
/** Kode cocok dengan format perannya? */
const codeFitsRole = (code, role) => !!CODE_RE[role] && CODE_RE[role].test(code);

// Migrasi sekali: tabel akses baru (peran Admin, kolom campaign_id, tanpa Kontributor) + campaign pertama
// "DnD S0" untuk semua data lama + SEMUA kode diganti ke format baru (sesi lama ikut tidak berlaku).
let adminCodeCreated = null;
if (!db.prepare("SELECT sql FROM sqlite_master WHERE name = 'access'").get().sql.includes("'Admin'")) {
  db.transaction(() => {
    let first = db.prepare('SELECT id FROM campaigns ORDER BY id LIMIT 1').get();
    if (!first) first = { id: db.prepare("INSERT INTO campaigns (name) VALUES ('DnD S0')").run().lastInsertRowid }; // dunia: lihat bagian Dunia
    for (const t of ['characters', 'enemies', 'encounters', 'log']) db.prepare(`UPDATE ${t} SET campaign_id = ? WHERE campaign_id IS NULL`).run(first.id);
    db.exec(`
      ALTER TABLE access RENAME TO access_old;
      CREATE TABLE access (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        code        TEXT NOT NULL UNIQUE,
        role        TEXT NOT NULL CHECK (role IN ('Admin', 'DM', 'Pemain')),
        campaign_id INTEGER,
        char_id     TEXT,
        name        TEXT NOT NULL DEFAULT ''
      );
    `);
    const used = new Set();
    const fresh = (role) => { let c; do c = randomCode(role); while (used.has(c)); used.add(c); return c; };
    const ins = db.prepare('INSERT INTO access (id, code, role, campaign_id, char_id, name) VALUES (?, ?, ?, ?, ?, ?)');
    for (const a of db.prepare("SELECT * FROM access_old WHERE role IN ('DM', 'Pemain') ORDER BY id").all()) {
      ins.run(a.id, fresh(a.role), a.role, first.id, a.role === 'Pemain' ? a.char_id : null, a.name || '');
    }
    db.exec('DROP TABLE access_old; DELETE FROM sessions;');
    adminCodeCreated = fresh('Admin');
    db.prepare("INSERT INTO access (code, role, name) VALUES (?, 'Admin', 'Admin')").run(adminCodeCreated);
  })();
}

// ===== Dunia (2026-11-29) =====
// Campaign milik satu dunia. Data master (item, status, nanti bestiary/class/wiki) milik dunia dan dipakai
// bersama semua campaign di dunia itu. Campaign lama tanpa dunia → dunia pertama "DnD S0".
db.exec(`
  CREATE TABLE IF NOT EXISTS worlds (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);
addColumnIfMissing('campaigns', 'world_id', 'INTEGER');
// Tumpukan status (2026-12-26): DoT yang sama boleh aktif lebih dari satu (turn sendiri-sendiri) → aturan UNIQUE lama dilepas.
// SQLite tidak bisa menghapus UNIQUE, jadi tabelnya dibangun ulang (isi & id tetap).
if (/UNIQUE/i.test(db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'status_active'").get().sql)) {
  db.transaction(() => {
    db.exec(`
      CREATE TABLE status_active_new (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        target_type TEXT NOT NULL CHECK (target_type IN ('char', 'enemy')),
        target_id   TEXT NOT NULL,
        status      TEXT NOT NULL,
        stack       INTEGER NOT NULL DEFAULT 1,
        turns       INTEGER,
        note        TEXT NOT NULL DEFAULT ''
      );
      INSERT INTO status_active_new (id, target_type, target_id, status, stack, turns, note) SELECT id, target_type, target_id, status, stack, turns, note FROM status_active;
      DROP TABLE status_active;
      ALTER TABLE status_active_new RENAME TO status_active;
    `);
  })();
}
// Item box, Saturation, Temp HP (2026-12-26, keputusan pemilik repo; angka campaign bisa diubah DM).
addColumnIfMissing('campaigns', 'inv_slots', 'INTEGER NOT NULL DEFAULT 10'); // slot dasar tiap karakter; 0 = tanpa batas
addColumnIfMissing('campaigns', 'rest_cost', 'INTEGER NOT NULL DEFAULT 1'); // harga Rest dalam Saturation; 0 = gratis
addColumnIfMissing('campaigns', 'long_rest_cost', 'INTEGER NOT NULL DEFAULT 5');
addColumnIfMissing('characters', 'inv_extra', 'INTEGER NOT NULL DEFAULT 0'); // slot tambahan (backpack / pouch)
addColumnIfMissing('characters', 'saturation', 'INTEGER NOT NULL DEFAULT 0'); // tanpa batas atas
addColumnIfMissing('characters', 'temp_hp', 'INTEGER NOT NULL DEFAULT 0'); // bertumpuk; hilang saat encounter selesai
// Kategori campaign (2026-12-05): Homebrew / Official / One-shot / teks sendiri ('' = belum diisi). Tampil sebagai chip.
// Pertama kali kolom dibuat: campaign pertama (DnD S0 / Project:S0) = Homebrew (keputusan pemilik repo).
if (!db.prepare('PRAGMA table_info(campaigns)').all().some((c) => c.name === 'category')) {
  db.exec("ALTER TABLE campaigns ADD COLUMN category TEXT NOT NULL DEFAULT ''");
  db.prepare("UPDATE campaigns SET category = 'Homebrew' WHERE id = (SELECT MIN(id) FROM campaigns)").run();
}
// Wiki tamu (2026-12-05): alamat /tamu/<guest_slug> membuka wiki dunia ini tanpa login (hanya baca). NULL = mati.
addColumnIfMissing('worlds', 'guest_slug', 'TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS worlds_guest_slug ON worlds (guest_slug) WHERE guest_slug IS NOT NULL');
db.transaction(() => {
  if (!db.prepare('SELECT 1 FROM campaigns WHERE world_id IS NULL').get()) return;
  let w = db.prepare('SELECT id FROM worlds ORDER BY id LIMIT 1').get();
  if (!w) {
    const firstName = db.prepare('SELECT name FROM campaigns ORDER BY id LIMIT 1').get()?.name || 'Dunia 1';
    w = { id: db.prepare('INSERT INTO worlds (name) VALUES (?)').run(firstName).lastInsertRowid };
  }
  db.prepare('UPDATE campaigns SET world_id = ? WHERE world_id IS NULL').run(w.id);
})();

// ===== Karakter =====
const stmt = {
  allChars: db.prepare('SELECT * FROM characters WHERE campaign_id = ? ORDER BY id'),
  getChar: db.prepare('SELECT * FROM characters WHERE id = ?'),
  activeChars: db.prepare('SELECT * FROM characters WHERE campaign_id = ? AND archived = 0 ORDER BY id'),
  setArchived: db.prepare(`UPDATE characters SET archived = ?, updated_at = datetime('now') WHERE id = ?`),
  setClass: db.prepare(`UPDATE characters SET class = @cls, hp = @hp, hp_max = @hpMax, mp = @mp, mp_max = @mpMax, updated_at = datetime('now') WHERE id = @id`),
  setNames: db.prepare(`UPDATE characters SET char_name = ?, player_name = ?, updated_at = datetime('now') WHERE id = ?`),
  setDmPlayed: db.prepare(`UPDATE characters SET dm_played = ?, updated_at = datetime('now') WHERE id = ?`),
  setHpMp: db.prepare(`UPDATE characters SET hp = @hp, mp = @mp, updated_at = datetime('now') WHERE id = @id`),
  setTempHp: db.prepare(`UPDATE characters SET temp_hp = ?, updated_at = datetime('now') WHERE id = ?`),
  setSaturation: db.prepare(`UPDATE characters SET saturation = ?, updated_at = datetime('now') WHERE id = ?`),
  setInvExtra: db.prepare(`UPDATE characters SET inv_extra = ?, updated_at = datetime('now') WHERE id = ?`),
  setCharges: db.prepare(`UPDATE characters SET charge1 = @charge1, charge2 = @charge2, charge3 = @charge3, updated_at = datetime('now') WHERE id = @id`),
  insertChar: db.prepare(`INSERT INTO characters (id, campaign_id, player_name, char_name, class, level, hp, hp_max, mp, mp_max, dm_played, charge1, charge1_max, charge2, charge2_max, charge3, charge3_max)
                          VALUES (@id, @campaign_id, @player_name, @char_name, @class, @level, @hp, @hp_max, @mp, @mp_max, @dm_played, ${[1, 2, 3].map((t) => `${CHARGE_MAX[t]}, ${CHARGE_MAX[t]}`).join(', ')})`),
  getAccess: db.prepare('SELECT * FROM access WHERE code = ?'),
  countAccess: db.prepare("SELECT COUNT(*) AS n FROM access WHERE role <> 'Admin'"),
  // insertAccess(code, role, campaign_id, char_id)
  insertAccess: db.prepare('INSERT INTO access (code, role, campaign_id, char_id) VALUES (?, ?, ?, ?)'),
  dmCodes: db.prepare("SELECT code, name FROM access WHERE role = 'DM' AND campaign_id = ? ORDER BY id"),
  // Campaign
  campAll: db.prepare('SELECT * FROM campaigns ORDER BY id'),
  campGet: db.prepare('SELECT * FROM campaigns WHERE id = ?'),
  campInsert: db.prepare('INSERT INTO campaigns (name, world_id) VALUES (?, ?)'),
  campOfWorld: db.prepare('SELECT * FROM campaigns WHERE world_id = ? ORDER BY id'),
  worldAll: db.prepare('SELECT * FROM worlds ORDER BY id'),
  worldByGuest: db.prepare('SELECT * FROM worlds WHERE guest_slug = ?'),
  worldSetGuest: db.prepare('UPDATE worlds SET guest_slug = ? WHERE id = ?'),
  worldGet: db.prepare('SELECT * FROM worlds WHERE id = ?'),
  worldInsert: db.prepare('INSERT INTO worlds (name) VALUES (?)'),
  worldRename: db.prepare('UPDATE worlds SET name = ? WHERE id = ?'),
  campSet: db.prepare('UPDATE campaigns SET name = @name, currency_name = @currency_name, currency_short = @currency_short, category = @category, archived = @archived, inv_slots = @inv_slots, rest_cost = @rest_cost, long_rest_cost = @long_rest_cost WHERE id = @id'),
  deleteOrphanSessions: db.prepare('DELETE FROM sessions WHERE code NOT IN (SELECT code FROM access)'),
  insertSession: db.prepare('INSERT INTO sessions (token, code) VALUES (?, ?)'),
  // Sesi berlaku SESSION_DAYS hari sejak login (sama dengan umur cookie); sesudahnya harus login ulang.
  getSession: db.prepare("SELECT * FROM sessions WHERE token = ? AND created_at > datetime('now', ?)"),
  deleteSession: db.prepare('DELETE FROM sessions WHERE token = ?'),
  deleteExpiredSessions: db.prepare("DELETE FROM sessions WHERE created_at <= datetime('now', ?)"),
  deleteSessionsOfCode: db.prepare('DELETE FROM sessions WHERE code = ?'),
  // Inventory
  invFor: db.prepare('SELECT item, qty FROM inventory WHERE char_id = ? ORDER BY item'),
  invAll: db.prepare('SELECT i.char_id, i.item, i.qty FROM inventory i JOIN characters c ON c.id = i.char_id WHERE c.campaign_id = ? ORDER BY i.char_id, i.item'),
  invGet: db.prepare('SELECT qty FROM inventory WHERE char_id = ? AND item = ?'),
  invSet: db.prepare(`INSERT INTO inventory (char_id, item, qty) VALUES (?, ?, ?)
                      ON CONFLICT (char_id, item) DO UPDATE SET qty = excluded.qty`),
  invDelete: db.prepare('DELETE FROM inventory WHERE char_id = ? AND item = ?'),
  invCount: db.prepare('SELECT COUNT(*) AS n FROM inventory'),
  // Musuh (DM-only)
  enemyAll: db.prepare('SELECT * FROM enemies WHERE campaign_id = ? ORDER BY id'),
  enemyGet: db.prepare('SELECT * FROM enemies WHERE id = ?'),
  // enemyInsert(campaign_id, name, hp, hp_max, mp, mp_max, ac, encounter_id)
  enemyInsert: db.prepare('INSERT INTO enemies (campaign_id, name, hp, hp_max, mp, mp_max, ac, encounter_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
  enemiesOf: db.prepare('SELECT id FROM enemies WHERE encounter_id = ?'),
  enemiesLoose: db.prepare('SELECT id FROM enemies WHERE campaign_id = ? AND encounter_id IS NULL'),
  enemySetEnc: db.prepare('UPDATE enemies SET encounter_id = ? WHERE id = ?'),
  // Encounter
  encAll: db.prepare('SELECT * FROM encounters WHERE campaign_id = ? ORDER BY id'),
  encGet: db.prepare('SELECT * FROM encounters WHERE id = ?'),
  encRunning: db.prepare("SELECT * FROM encounters WHERE campaign_id = ? AND state = 'berjalan' ORDER BY id DESC LIMIT 1"),
  encInsert: db.prepare('INSERT INTO encounters (campaign_id, name) VALUES (?, ?)'),
  encSetInfo: db.prepare('UPDATE encounters SET name = @name, notes = @notes WHERE id = @id'),
  encSetTurn: db.prepare('UPDATE encounters SET state = @state, round = @round, current_participant = @current WHERE id = @id'),
  encDelete: db.prepare('DELETE FROM encounters WHERE id = ?'),
  encDefault: db.prepare('SELECT * FROM encounters WHERE campaign_id = ? AND is_default = 1 ORDER BY id LIMIT 1'),
  // Urutan giliran: inisiatif terbesar dulu; yang belum diisi di belakang; seri → yang ditambah lebih dulu.
  partOf: db.prepare('SELECT * FROM encounter_participants WHERE encounter_id = ? ORDER BY initiative IS NULL, initiative DESC, id'),
  partGet: db.prepare('SELECT * FROM encounter_participants WHERE id = ?'),
  partAdd: db.prepare('INSERT OR IGNORE INTO encounter_participants (encounter_id, kind, ref_id, initiative) VALUES (?, ?, ?, ?)'),
  partSetInit: db.prepare('UPDATE encounter_participants SET initiative = ? WHERE id = ?'),
  partDelete: db.prepare('DELETE FROM encounter_participants WHERE id = ?'),
  partDeleteRef: db.prepare('DELETE FROM encounter_participants WHERE kind = ? AND ref_id = ?'),
  // Laporan aksi pemain
  repInsert: db.prepare(`INSERT INTO action_reports (encounter_id, char_id, skill, target_part, hit, kind, amount, status, turns, note, roll)
                         VALUES (@encounter_id, @char_id, @skill, @target_part, @hit, @kind, @amount, @status, @turns, @note, @roll)`),
  repGet: db.prepare('SELECT * FROM action_reports WHERE id = ?'),
  repPending: db.prepare("SELECT r.* FROM action_reports r JOIN encounters e ON e.id = r.encounter_id WHERE e.campaign_id = ? AND r.state = 'menunggu' ORDER BY r.id"),
  repSetState: db.prepare('UPDATE action_reports SET state = ? WHERE id = ?'),
  repOfChar: db.prepare('SELECT * FROM action_reports WHERE char_id = ? ORDER BY id DESC LIMIT 5'),
  // Akses: kode login pemain (DM-ONLY)
  playerCodes: db.prepare("SELECT char_id, code FROM access WHERE role = 'Pemain' AND campaign_id = ? AND char_id IS NOT NULL"),
  charIds: db.prepare('SELECT id FROM characters'),
  enemySetHp: db.prepare('UPDATE enemies SET hp = ? WHERE id = ?'),
  enemySetMp: db.prepare('UPDATE enemies SET mp = ? WHERE id = ?'),
  enemySetInfo: db.prepare(`UPDATE enemies SET name = @name, hp_max = @hpMax, hp = MIN(hp, @hpMax),
                            mp_max = @mpMax, mp = CASE WHEN @mpMax IS NULL THEN NULL ELSE MIN(COALESCE(mp, @mpMax), @mpMax) END,
                            ac = @ac, notes = @notes WHERE id = @id`),
  enemyDelete: db.prepare('DELETE FROM enemies WHERE id = ?'),
  // Status aktif
  statusFor: db.prepare('SELECT id, status, stack, turns, note FROM status_active WHERE target_type = ? AND target_id = ? ORDER BY id'),
  // Status aktif satu campaign (karakter / musuh campaign itu).
  statusCharsOf: db.prepare("SELECT s.* FROM status_active s JOIN characters c ON c.id = s.target_id WHERE s.target_type = 'char' AND c.campaign_id = ? ORDER BY s.id"),
  statusEnemiesOf: db.prepare("SELECT s.* FROM status_active s JOIN enemies e ON CAST(e.id AS TEXT) = s.target_id WHERE s.target_type = 'enemy' AND e.campaign_id = ? ORDER BY s.id"),
  statusGet: db.prepare('SELECT * FROM status_active WHERE id = ?'),
  statusFind: db.prepare('SELECT * FROM status_active WHERE target_type = ? AND target_id = ? AND status = ?'),
  statusInsert: db.prepare('INSERT INTO status_active (target_type, target_id, status, stack, turns) VALUES (?, ?, ?, ?, ?)'),
  statusSet: db.prepare('UPDATE status_active SET stack = ?, turns = ? WHERE id = ?'),
  statusDelete: db.prepare('DELETE FROM status_active WHERE id = ?'),
  statusDeleteTarget: db.prepare('DELETE FROM status_active WHERE target_type = ? AND target_id = ?'),
  // insertLog(campaign_id, char_id, actor, action, change). char_id kosong = hanya terlihat DM.
  insertLog: db.prepare('INSERT INTO log (campaign_id, char_id, actor, action, change) VALUES (?, ?, ?, ?, ?)'),
  recentLog: db.prepare('SELECT * FROM log WHERE campaign_id = ? ORDER BY id DESC LIMIT ?'),
  logDelete: db.prepare('DELETE FROM log WHERE id = ? AND campaign_id = ?'),
  logClear: db.prepare('DELETE FROM log WHERE campaign_id = ?'),
  recentLogFor: db.prepare('SELECT * FROM log WHERE char_id = ? ORDER BY id DESC LIMIT ?'),
  // Riwayat lebih lama (halaman berikutnya): sebelum id tertentu.
  logBeforeChar: db.prepare('SELECT * FROM log WHERE char_id = ? AND id < ? ORDER BY id DESC LIMIT ?'),
  logBeforeCamp: db.prepare('SELECT * FROM log WHERE campaign_id = ? AND id < ? ORDER BY id DESC LIMIT ?'),
};

/**
 * Pastikan encounter tetap "Penjelajahan" ada; musuh tanpa encounter & semua karakter ikut gilirannya.
 * Dipanggil saat start dan setelah data berubah dari luar (mis. Sheet).
 * @returns {number} id encounter "Penjelajahan"
 */
function ensureDefaultEncounter(campaignId) {
  if (campaignId == null) throw new Error('ensureDefaultEncounter: campaign wajib diisi');
  return db.transaction(() => {
    let enc = stmt.encDefault.get(campaignId);
    if (!enc) {
      const id = db.prepare("INSERT INTO encounters (campaign_id, name, is_default) VALUES (?, 'Penjelajahan', 1)").run(campaignId).lastInsertRowid;
      enc = stmt.encGet.get(id);
    }
    for (const { id } of stmt.enemiesLoose.all(campaignId)) {
      stmt.enemySetEnc.run(enc.id, id);
      stmt.partAdd.run(enc.id, 'enemy', String(id), null);
    }
    for (const c of stmt.activeChars.all(campaignId)) stmt.partAdd.run(enc.id, 'char', c.id, null);
    return enc.id;
  })();
}

/** Campaign pertama (data lama, sinkron Sheet sekarang). */
function firstCampaignId() {
  return stmt.campAll.all()[0]?.id ?? null;
}

/** Dunia milik campaign (null kalau campaign tidak ada). */
function worldOf(campaignId) {
  return stmt.campGet.get(campaignId)?.world_id ?? null;
}

/** ID karakter baru: K1, K2, ... (lanjut dari angka terbesar). */
function nextCharId() {
  let max = 0;
  for (const { id } of stmt.charIds.all()) { // semua campaign: ID karakter unik di seluruh tracker
    const m = /^K(\d+)$/i.exec(id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `K${max + 1}`;
}

/** Cari data akses dari kode (huruf besar/kecil, spasi & tanda hubung diabaikan). */
function findAccess(code) {
  return stmt.getAccess.get(String(code || '').replace(/[\s-]+/g, '').toUpperCase()) || null;
}

/** Kode acak yang belum dipakai, untuk peran itu. */
function newUniqueCode(role) {
  if (!ROLE_PREFIX[role]) throw new Error(`newUniqueCode: peran ${role} tidak dikenal`);
  let code;
  do code = randomCode(role); while (stmt.getAccess.get(code));
  return code;
}

// Umur sesi login (hari). Cookie di browser memakai angka yang sama (server.js).
const SESSION_DAYS = Math.max(1, Number(process.env.SESSION_DAYS || 30));
const SESSION_AGE = `-${SESSION_DAYS} days`;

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
  const s = stmt.getSession.get(token, SESSION_AGE);
  if (!s) return null;
  const acc = stmt.getAccess.get(s.code);
  if (!acc || !usable(acc)) return null;
  return acc;
}

/**
 * Kode yang tidak bisa dipakai: campaign diarsipkan/hilang, atau karakter pemain diarsipkan,
 * dimainkan DM, sudah dihapus, atau ada di campaign lain.
 */
function usable(acc) {
  if (acc.role === 'Admin') return true;
  const camp = acc.campaign_id != null ? stmt.campGet.get(acc.campaign_id) : null;
  if (!camp || camp.archived) return false;
  if (acc.role !== 'Pemain') return true;
  const c = acc.char_id ? stmt.getChar.get(acc.char_id) : null;
  return !!c && c.campaign_id === acc.campaign_id && !c.archived && !c.dm_played;
}

function logout(token) {
  if (token) stmt.deleteSession.run(token);
}

/** Hapus sesi yang sudah kedaluwarsa (dipanggil saat mulai + berkala di server.js). */
function pruneSessions() {
  return stmt.deleteExpiredSessions.run(SESSION_AGE).changes;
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
  const cid = firstCampaignId();
  const codes = {};
  db.transaction(() => {
    codes.DM = newUniqueCode('DM');
    stmt.insertAccess.run(codes.DM, 'DM', cid, null);
    for (const c of sample) {
      const cls = rules.getClass(c.class);
      stmt.insertChar.run({ ...c, campaign_id: cid, level: 1, hp: cls.hpMax, hp_max: cls.hpMax, mp: cls.mpMax, mp_max: cls.mpMax, dm_played: 0 });
      codes[c.id] = newUniqueCode('Pemain');
      stmt.insertAccess.run(codes[c.id], 'Pemain', cid, c.id);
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

/** Kode Admin baru yang dibuat migrasi ini (untuk ditampilkan sekali di log server), atau null. */
const adminCodeJustCreated = () => adminCodeCreated;

module.exports = {
  DATA_DIR, db, stmt, login, whoIs, logout, pruneSessions, SESSION_DAYS, findAccess, newUniqueCode, codeFitsRole, nextCharId,
  ensureDefaultEncounter, firstCampaignId, worldOf, seedIfEmpty, seedInventoryIfEmpty, adminCodeJustCreated,
};
