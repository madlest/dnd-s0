// char-sheet.js — lembar karakter (tahap 4 docs/rencana-database.md):
//   - Stat (atribut & substat) MILIK DUNIA: daftar di tab Data (isi awal STR–CHA), nilai per karakter.
//     Hanya DM yang mengubah nilai. Ditampilkan sebagai angka saja (fungsi modifier disiapkan, belum dipakai).
//   - Deskripsi karakter (pemain & DM) + catatan DM (DM-ONLY, tidak pernah dikirim ke pemain).
//   - Dompet dalam mata uang campaign (boleh minus = utang). DM mengubah langsung; pemain mengajukan
//     Bayar / Kirim ke teman → DM menyetujui.
const { db, stmt, worldOf } = require('./db');
const { DefError, check } = require('./defs');

const { txt, int, pickCols } = check;

db.exec(`
  CREATE TABLE IF NOT EXISTS stat_defs (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    world_id   INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    short      TEXT NOT NULL DEFAULT '',          -- singkatan di kartu (mis. STR); kosong = nama
    grp        TEXT NOT NULL DEFAULT 'Atribut',   -- kelompok: Atribut / Substat / lainnya
    base       INTEGER NOT NULL DEFAULT 0,        -- nilai awal karakter baru / yang belum diisi
    min_value  INTEGER,                           -- kosong = tanpa batas
    max_value  INTEGER,
    sort       INTEGER NOT NULL DEFAULT 0,        -- urutan di kartu (kecil dulu)
    descr      TEXT NOT NULL DEFAULT '',
    UNIQUE (world_id, name COLLATE NOCASE)
  );
  CREATE TABLE IF NOT EXISTS char_stats (
    char_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    stat_id INTEGER NOT NULL REFERENCES stat_defs(id) ON DELETE CASCADE,
    value   INTEGER NOT NULL,
    PRIMARY KEY (char_id, stat_id)
  );
  CREATE TABLE IF NOT EXISTS wallet_requests (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id INTEGER NOT NULL,
    char_id     TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    kind        TEXT NOT NULL CHECK (kind IN ('bayar', 'kirim')),
    to_char     TEXT,                              -- kirim: penerima (karakter campaign yang sama)
    amount      INTEGER NOT NULL CHECK (amount > 0),
    note        TEXT NOT NULL DEFAULT '',
    state       TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'approved', 'rejected', 'cancelled')),
    dm_note     TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    resolved_at TEXT
  );
`);
for (const [col, def] of [['wiki_hidden', 'INTEGER NOT NULL DEFAULT 0'], ['descr', "TEXT NOT NULL DEFAULT ''"], ['dm_notes', "TEXT NOT NULL DEFAULT ''"], ['wallet', 'INTEGER NOT NULL DEFAULT 0']]) {
  if (!db.prepare('PRAGMA table_info(characters)').all().some((c) => c.name === col)) db.exec(`ALTER TABLE characters ADD COLUMN ${col} ${def}`);
}

const q = {
  stats: db.prepare('SELECT * FROM stat_defs WHERE world_id = ? ORDER BY sort, id'),
  stat: db.prepare('SELECT * FROM stat_defs WHERE id = ?'),
  statByName: db.prepare('SELECT * FROM stat_defs WHERE world_id = ? AND name = ? COLLATE NOCASE'),
  statInsert: db.prepare(`INSERT INTO stat_defs (world_id, name, short, grp, base, min_value, max_value, sort, descr)
    VALUES (@world_id, @name, @short, @grp, @base, @min_value, @max_value, @sort, @descr)`),
  statUpdate: db.prepare(`UPDATE stat_defs SET name = @name, short = @short, grp = @grp, base = @base, min_value = @min_value,
    max_value = @max_value, sort = @sort, descr = @descr WHERE id = @id`),
  statDelete: db.prepare('DELETE FROM stat_defs WHERE id = ?'),
  maxSort: db.prepare('SELECT COALESCE(MAX(sort), 0) AS n FROM stat_defs WHERE world_id = ?'),
  valuesOf: db.prepare('SELECT stat_id, value FROM char_stats WHERE char_id = ?'),
  valueSet: db.prepare('INSERT INTO char_stats (char_id, stat_id, value) VALUES (?, ?, ?) ON CONFLICT (char_id, stat_id) DO UPDATE SET value = excluded.value'),
  kvGet: db.prepare('SELECT value FROM kv WHERE key = ?'),
  kvSet: db.prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value'),
  setDescr: db.prepare(`UPDATE characters SET descr = ?, updated_at = datetime('now') WHERE id = ?`),
  setDmNotes: db.prepare(`UPDATE characters SET dm_notes = ?, updated_at = datetime('now') WHERE id = ?`),
  setWikiHidden: db.prepare(`UPDATE characters SET wiki_hidden = ? WHERE id = ?`),
  wikiChars: db.prepare(`SELECT c.*, k.name AS campaign_name FROM characters c JOIN campaigns k ON k.id = c.campaign_id
    WHERE k.world_id = ? AND k.archived = 0 AND c.archived = 0 AND c.wiki_hidden = 0 ORDER BY k.id, c.id`),
  setWallet: db.prepare(`UPDATE characters SET wallet = ?, updated_at = datetime('now') WHERE id = ?`),
  reqInsert: db.prepare('INSERT INTO wallet_requests (campaign_id, char_id, kind, to_char, amount, note) VALUES (?, ?, ?, ?, ?, ?)'),
  reqGet: db.prepare('SELECT * FROM wallet_requests WHERE id = ?'),
  reqPendingOf: db.prepare("SELECT * FROM wallet_requests WHERE char_id = ? AND state = 'pending' ORDER BY id"),
  reqPending: db.prepare("SELECT * FROM wallet_requests WHERE campaign_id = ? AND state = 'pending' ORDER BY id"),
  reqOfChar: db.prepare('SELECT * FROM wallet_requests WHERE char_id = ? ORDER BY id DESC LIMIT 5'),
  reqResolve: db.prepare("UPDATE wallet_requests SET state = ?, dm_note = ?, resolved_at = datetime('now') WHERE id = ?"),
};

// ===== Stat =====

// Isi awal setiap dunia (sekali): enam atribut D&D. TODO(rules): nilai awal & batas belum ada aturannya.
const STARTER = [
  ['Strength', 'STR'], ['Dexterity', 'DEX'], ['Constitution', 'CON'], ['Intelligence', 'INT'], ['Wisdom', 'WIS'], ['Charisma', 'CHA'],
];
function ensureStarter(worldId) {
  if (worldId == null) return;
  const key = `stats:seeded:${worldId}`;
  if (q.kvGet.get(key)) return;
  db.transaction(() => {
    q.kvSet.run(key, new Date().toISOString());
    if (q.stats.all(worldId).length) return;
    STARTER.forEach(([name, short], i) => q.statInsert.run({ world_id: worldId, name, short, grp: 'Atribut', base: 10, min_value: 0, max_value: 99, sort: (i + 1) * 10, descr: '' }));
  })();
}

/**
 * Modifier ala D&D dari skor (14 → +2). BELUM ditampilkan (keputusan pemilik repo 2026-11-29: angka saja dulu).
 * TODO(rules): pakai kalau aturan DnD S0 memakai modifier. Salinan di common.js (statModifier).
 */
const modifierOf = (score) => Math.floor((Number(score) - 10) / 2);

function statOut(r) {
  return { id: r.id, name: r.name, short: r.short, group: r.grp, base: r.base, min: r.min_value, max: r.max_value, sort: r.sort, desc: r.descr };
}

/** Daftar stat dunia (urut). */
function stats(worldId) {
  ensureStarter(worldId);
  return q.stats.all(worldId).map(statOut);
}

/** Nilai stat karakter: [{ id, name, short, group, value, min, max, desc }] (yang belum diisi = nilai awal). */
function statsOf(ch) {
  const vals = new Map(q.valuesOf.all(ch.id).map((r) => [r.stat_id, r.value]));
  return stats(worldOf(ch.campaign_id)).map((s) => ({ id: s.id, name: s.name, short: s.short, group: s.group, desc: s.desc, min: s.min, max: s.max,
    value: vals.has(s.id) ? vals.get(s.id) : s.base }));
}

const clampStat = (s, v) => Math.max(s.min ?? -9999, Math.min(s.max ?? 9999, v));

/** Ubah nilai stat karakter. Hasil { stat, before, after } (after dibatasi min..maks). */
function setStat(ch, statId, value, mode) {
  const s = statsOf(ch).find((x) => x.id === Number(statId));
  if (!s) throw new DefError('Stat tidak ditemukan.');
  const n = Number.parseInt(value, 10);
  if (!Number.isInteger(n) || Math.abs(n) > 9999) throw new DefError('Angka tidak valid.');
  const after = clampStat(s, mode === 'set' ? n : s.value + n);
  if (after !== s.value) q.valueSet.run(ch.id, s.id, after);
  return { stat: s, before: s.value, after };
}

const STAT_COLS = {
  name: ['name', 'Nama'], short: ['short', 'Singkatan'], group: ['group', 'Kelompok'], base: ['base', 'Nilai Awal'],
  min: ['min', 'Min'], max: ['max', 'Maks'], sort: ['sort', 'Urutan'], desc: ['desc', 'Deskripsi'],
};
const STAT_HEADERS = ['Nama', 'Singkatan', 'Kelompok', 'Nilai Awal', 'Min', 'Maks', 'Urutan', 'Deskripsi'];

function statRow(worldId, values, cur) {
  const v = pickCols(values, STAT_COLS);
  const has = (k) => k in v;
  const row = {
    world_id: worldId,
    name: has('name') || !cur ? txt(v.name, 40, 'Nama stat', true) : cur.name,
    short: has('short') ? txt(v.short, 6, 'Singkatan') : cur?.short ?? '',
    grp: has('group') ? txt(v.group, 30, 'Kelompok') || 'Atribut' : cur?.grp ?? 'Atribut',
    base: has('base') ? int(v.base, -999, 9999, 'Nilai awal', 0) : cur?.base ?? 0,
    min_value: has('min') ? int(v.min, -999, 9999, 'Min', null) : cur?.min_value ?? null,
    max_value: has('max') ? int(v.max, -999, 9999, 'Maks', null) : cur?.max_value ?? null,
    sort: has('sort') ? int(v.sort, 0, 99999, 'Urutan', null) : cur?.sort ?? null,
    descr: has('desc') ? txt(v.desc, 500, 'Deskripsi') : cur?.descr ?? '',
  };
  if (row.sort == null) row.sort = q.maxSort.get(worldId).n + 10; // baru tanpa urutan = paling akhir
  if (row.min_value != null && row.max_value != null && row.min_value > row.max_value) throw new DefError('Min tidak boleh lebih besar dari Maks.');
  if ((row.min_value != null && row.base < row.min_value) || (row.max_value != null && row.base > row.max_value)) throw new DefError('Nilai awal harus di antara Min dan Maks.');
  return row;
}

/** Simpan satu stat (baru kalau id kosong). @returns {{ id, created, name }} */
function saveStat(worldId, values, id) {
  ensureStarter(worldId);
  const cur = id != null && id !== '' ? q.stat.get(Number(id)) : null;
  if (id != null && id !== '' && (!cur || cur.world_id !== worldId)) throw new DefError('Stat tidak ditemukan.');
  const row = statRow(worldId, values, cur);
  const dup = q.statByName.get(worldId, row.name);
  if (dup && dup.id !== cur?.id) throw new DefError(`Stat "${row.name}" sudah ada.`);
  return db.transaction(() => {
    if (cur) {
      q.statUpdate.run({ ...row, id: cur.id });
      // Batas baru → nilai karakter yang keluar batas ikut dirapikan.
      if (row.min_value != null) db.prepare('UPDATE char_stats SET value = ? WHERE stat_id = ? AND value < ?').run(row.min_value, cur.id, row.min_value);
      if (row.max_value != null) db.prepare('UPDATE char_stats SET value = ? WHERE stat_id = ? AND value > ?').run(row.max_value, cur.id, row.max_value);
      return { id: cur.id, created: false, name: row.name };
    }
    return { id: q.statInsert.run(row).lastInsertRowid, created: true, name: row.name };
  })();
}

/** Hapus stat dunia (nilai semua karakter untuk stat itu ikut hilang). */
function removeStat(worldId, id) {
  const cur = q.stat.get(Number(id));
  if (!cur || cur.world_id !== worldId) throw new DefError('Stat tidak ditemukan.');
  q.statDelete.run(cur.id);
  return cur.name;
}

/** Impor CSV (dicocokkan dengan Nama; sel kosong = tidak diubah). */
function importStats(worldId, rows) {
  ensureStarter(worldId);
  if (!Array.isArray(rows) || !rows.length) throw new DefError('Tidak ada baris untuk diimpor.');
  if (rows.length > 500) throw new DefError('Terlalu banyak baris (maks. 500 sekali impor).');
  const res = { added: 0, updated: 0, errors: [] };
  const seen = new Set();
  db.transaction(() => {
    rows.forEach((values, i) => {
      try {
        const name = String(pickCols(values, { n: ['name', 'Nama'] }).n ?? '').trim();
        if (!name) throw new DefError('Nama kosong.');
        if (seen.has(name.toLowerCase())) throw new DefError(`"${name}" dobel di file.`);
        seen.add(name.toLowerCase());
        const cur = q.statByName.get(worldId, name);
        const vals = cur ? Object.fromEntries(Object.entries(values).filter(([, v]) => String(v ?? '').trim() !== '')) : values;
        const r = saveStat(worldId, vals, cur ? cur.id : null);
        if (r.created) res.added += 1; else res.updated += 1;
      } catch (err) {
        if (!(err instanceof DefError)) throw err;
        res.errors.push(`baris ${i + 2}: ${err.message}`);
      }
    });
  })();
  return res;
}

/** Salin daftar stat dari dunia lain: yang namanya belum ada ditambahkan (yang sudah ada tidak diubah). */
function copyStatsFrom(worldId, fromWorldId) {
  if (fromWorldId === worldId) throw new DefError('Pilih dunia lain.');
  if (!stmt.worldGet.get(fromWorldId)) throw new DefError('Dunia tidak ditemukan.');
  ensureStarter(worldId);
  const res = { added: 0, skipped: 0 };
  db.transaction(() => {
    for (const s of stats(fromWorldId)) {
      if (q.statByName.get(worldId, s.name)) { res.skipped += 1; continue; }
      q.statInsert.run({ world_id: worldId, name: s.name, short: s.short, grp: s.group, base: s.base, min_value: s.min, max_value: s.max,
        sort: q.maxSort.get(worldId).n + 10, descr: s.desc });
      res.added += 1;
    }
  })();
  return res;
}

// ===== Dompet: permintaan pemain (Bayar / Kirim) =====

function walletReqOut(r) {
  const to = r.to_char ? stmt.getChar.get(r.to_char) : null;
  return { id: r.id, charId: r.char_id, kind: r.kind, toChar: r.to_char, toName: to ? to.char_name || to.id : r.to_char, amount: r.amount,
    note: r.note, state: r.state, dmNote: r.dm_note, createdAt: r.created_at };
}

/** Karakter untuk PEMAIN: tanpa catatan DM. */
function playerChar(ch) {
  const { dm_notes: _hidden, ...rest } = ch;
  return rest;
}

/**
 * Anggota party untuk tab "Party" pemain: nama, class, level, deskripsi, HP, MP, status.
 * TANPA skill, inventori, stat, dompet, catatan DM, kode login (keputusan pemilik repo 2026-11-29).
 */
function partyOf(ch) {
  return stmt.activeChars.all(ch.campaign_id).filter((c) => c.id !== ch.id).map((c) => ({
    id: c.id, name: c.char_name || c.id, player: c.dm_played ? '' : c.player_name, dmPlayed: !!c.dm_played, class: c.class, level: c.level, descr: c.descr,
    wiki: !c.wiki_hidden, // punya halaman di wiki dunia (kalau campaign ini punya wiki)
    hp: c.hp, hpMax: c.hp_max, mp: c.mp, mpMax: c.mp_max, charges: [1, 2, 3].map((t) => [c[`charge${t}`], c[`charge${t}_max`]]),
    statuses: stmt.statusFor.all('char', c.id).map((s) => ({ status: s.status, stack: s.stack, turns: s.turns })),
  }));
}

/**
 * Karakter untuk wiki dunia ini (halaman buatan tracker, terlihat SEMUA campaign di dunia itu — keputusan 2026-11-29).
 * Isi: profil (nama, class, level, pemain / dimainkan DM, campaign, deskripsi) + skill yang dimiliki & TERBUKA.
 * TIDAK: stat, dompet, HP/MP, inventori, catatan DM, kode login. Extra Skill hanya yang DM tandai "Tampilkan di wiki".
 */
function wikiCharacters(worldId) {
  const charSkills = require('./char-skills');
  const skills = require('./skills');
  const publicExtra = new Set(skills.publicExtras(worldId).map((x) => x.id));
  return q.wikiChars.all(worldId).map((c) => ({
    id: c.id, name: c.char_name || c.id, class: c.class, level: c.level, campaign: c.campaign_name,
    player: c.dm_played ? '' : c.player_name, dmPlayed: !!c.dm_played, descr: c.descr,
    skills: charSkills.viewFor(c).skills.filter((s) => !s.locked && (s.source !== 'extra' || publicExtra.has(s.id)))
      .map((s) => ({ id: s.id, source: s.source, name: s.name, slot: s.source === 'extra' ? 'Extra Skill' : s.slot, tier: s.tier, mp: s.mp, hp: s.hp, desc: s.desc, cls: s.cls, exName: s.ex ? s.ex.name : null })),
  }));
}

module.exports = {
  wikiCharacters,
  q, stats, statsOf, setStat, saveStat, removeStat, importStats, copyStatsFrom, modifierOf, STAT_HEADERS,
  walletReqOut, playerChar, partyOf,
};
