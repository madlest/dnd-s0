// defs.js — data master MILIK DUNIA: item & status (tahap 2 docs/rencana-database.md).
// Diedit di tab "Data" dashboard DM (+ impor/ekspor CSV). Google Sheet hanya salinan satu arah.
// Semua campaign di dunia yang sama memakai daftar yang sama. Isi sesi (inventori, status aktif) tetap per campaign.
const { db, stmt, worldOf } = require('./db');
const rules = require('./rules');

db.exec(`
  CREATE TABLE IF NOT EXISTS item_defs (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    world_id        INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    category        TEXT NOT NULL DEFAULT '',
    effect          TEXT NOT NULL DEFAULT '',
    heal_hp         INTEGER NOT NULL DEFAULT 0,
    usable          INTEGER NOT NULL DEFAULT 1,  -- bisa ditekan "Pakai"
    consumable      INTEGER NOT NULL DEFAULT 1,  -- habis dipakai (jumlah −1)
    price           INTEGER,                     -- harga dalam mata uang campaign (kosong = tidak dijual)
    lore            TEXT NOT NULL DEFAULT '',    -- kutipan/keterangan tambahan (bisa dilipat)
    lore_visibility TEXT NOT NULL DEFAULT 'semua' CHECK (lore_visibility IN ('semua', 'dm', 'terkunci')),
    contributor     TEXT NOT NULL DEFAULT '',    -- kontributor/asal item (developer/viewer); DM-ONLY, tidak tampil ke pemain
    evolves_to      TEXT NOT NULL DEFAULT '',    -- item evolving: berubah jadi item ini saat DM memicu (nama item)
    evolve_note     TEXT NOT NULL DEFAULT '',    -- DM-ONLY: syarat/pemicu evolusi
    tags            TEXT NOT NULL DEFAULT '',
    UNIQUE (world_id, name COLLATE NOCASE)
  );
  CREATE TABLE IF NOT EXISTS status_defs (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    world_id  INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    name      TEXT NOT NULL,
    category  TEXT NOT NULL DEFAULT '',   -- Buff / Kondisi / Debuff / DoT / Mekanik Class / lainnya
    descr     TEXT NOT NULL DEFAULT '',
    max_stack INTEGER,                    -- kosong = tidak bertumpuk
    classes   TEXT NOT NULL DEFAULT '',   -- status khusus class (pisah koma); kosong = semua
    UNIQUE (world_id, name COLLATE NOCASE)
  );
  CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);
// Lore yang dibuka DM (lore item "terkunci" → terlihat). char_id kosong = untuk seluruh campaign.
db.exec(`
  CREATE TABLE IF NOT EXISTS unlocks (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id INTEGER NOT NULL,
    char_id     TEXT,
    kind        TEXT NOT NULL CHECK (kind IN ('item-lore', 'enemy-descr')),
    ref_id      INTEGER NOT NULL,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);
// Migrasi TODO 5 (Bestiary): jenis 'enemy-descr' (deskripsi musuh yang dibuka DM). CHECK tidak bisa diubah → tabel dibangun ulang.
if (!db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'unlocks'").get().sql.includes('enemy-descr')) {
  db.transaction(() => {
    db.exec(`
      ALTER TABLE unlocks RENAME TO unlocks_old;
      DROP INDEX IF EXISTS unlocks_one;
      CREATE TABLE unlocks (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        campaign_id INTEGER NOT NULL,
        char_id     TEXT,
        kind        TEXT NOT NULL CHECK (kind IN ('item-lore', 'enemy-descr')),
        ref_id      INTEGER NOT NULL,
        created_at  TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO unlocks (id, campaign_id, char_id, kind, ref_id, created_at) SELECT id, campaign_id, char_id, kind, ref_id, created_at FROM unlocks_old;
      DROP TABLE unlocks_old;
    `);
  })();
}
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS unlocks_one ON unlocks (campaign_id, IFNULL(char_id, ''), kind, ref_id)");

// Efek Pakai (2026-11-29): teks efek otomatis saat item dipakai, mis. "+15 HP; +10 MP; +Regen 2t; -Racun".
// Menggantikan "Pulih HP" (heal_hp lama → "+N HP"; heal_hp tetap diisi jumlah HP untuk penanda wiki lama).
if (!db.prepare('PRAGMA table_info(item_defs)').all().some((c) => c.name === 'use_effect')) {
  db.exec("ALTER TABLE item_defs ADD COLUMN use_effect TEXT NOT NULL DEFAULT ''");
  db.exec("UPDATE item_defs SET use_effect = '+' || heal_hp || ' HP' WHERE heal_hp > 0");
}

// Efek status per turn (2026-11-30, keputusan pemilik repo: semi-otomatis — tracker mengusulkan, DM menekan Terapkan):
// turn_effect = "+5 HP; -2 MP; +1d4 HP" (kosong = tidak ada), turn_timing = 'awal' / 'akhir' giliran pemilik status.
for (const [col, def] of [['turn_effect', "TEXT NOT NULL DEFAULT ''"], ['turn_timing', "TEXT NOT NULL DEFAULT 'awal'"]]) {
  if (!db.prepare('PRAGMA table_info(status_defs)').all().some((c) => c.name === col)) db.exec(`ALTER TABLE status_defs ADD COLUMN ${col} ${def}`);
}

// Item box (2026-12-26): jenis tumpukan item. '' = otomatis (item habis pakai = consumable, selain itu unstackable).
// stack_max hanya untuk 'unique' (isi per slot ditentukan per item).
for (const [col, def] of [['stack_type', "TEXT NOT NULL DEFAULT ''"], ['stack_max', 'INTEGER']]) {
  if (!db.prepare('PRAGMA table_info(item_defs)').all().some((c) => c.name === col)) db.exec(`ALTER TABLE item_defs ADD COLUMN ${col} ${def}`);
}

const q = {
  items: db.prepare('SELECT * FROM item_defs WHERE world_id = ? ORDER BY name COLLATE NOCASE'),
  item: db.prepare('SELECT * FROM item_defs WHERE id = ?'),
  itemByName: db.prepare('SELECT * FROM item_defs WHERE world_id = ? AND name = ? COLLATE NOCASE'),
  itemInsert: db.prepare(`INSERT INTO item_defs (world_id, name, category, effect, use_effect, heal_hp, usable, consumable, price, lore, lore_visibility, contributor, evolves_to, evolve_note, tags, stack_type, stack_max)
    VALUES (@world_id, @name, @category, @effect, @use_effect, @heal_hp, @usable, @consumable, @price, @lore, @lore_visibility, @contributor, @evolves_to, @evolve_note, @tags, @stack_type, @stack_max)`),
  itemUpdate: db.prepare(`UPDATE item_defs SET name = @name, category = @category, effect = @effect, use_effect = @use_effect, heal_hp = @heal_hp, usable = @usable,
    consumable = @consumable, price = @price, lore = @lore, lore_visibility = @lore_visibility, contributor = @contributor,
    evolves_to = @evolves_to, evolve_note = @evolve_note, tags = @tags, stack_type = @stack_type, stack_max = @stack_max WHERE id = @id`),
  itemDelete: db.prepare('DELETE FROM item_defs WHERE id = ?'),
  statuses: db.prepare('SELECT * FROM status_defs WHERE world_id = ? ORDER BY name COLLATE NOCASE'),
  status: db.prepare('SELECT * FROM status_defs WHERE id = ?'),
  statusByName: db.prepare('SELECT * FROM status_defs WHERE world_id = ? AND name = ? COLLATE NOCASE'),
  statusInsert: db.prepare(`INSERT INTO status_defs (world_id, name, category, descr, max_stack, classes, turn_effect, turn_timing)
    VALUES (@world_id, @name, @category, @descr, @max_stack, @classes, @turn_effect, @turn_timing)`),
  statusUpdate: db.prepare(`UPDATE status_defs SET name = @name, category = @category, descr = @descr, max_stack = @max_stack,
    classes = @classes, turn_effect = @turn_effect, turn_timing = @turn_timing WHERE id = @id`),
  statusDelete: db.prepare('DELETE FROM status_defs WHERE id = ?'),
  unlockAdd: db.prepare('INSERT OR IGNORE INTO unlocks (campaign_id, char_id, kind, ref_id) VALUES (?, ?, ?, ?)'),
  unlockDel: db.prepare("DELETE FROM unlocks WHERE campaign_id = ? AND IFNULL(char_id, '') = IFNULL(?, '') AND kind = ? AND ref_id = ?"),
  unlocksOf: db.prepare("SELECT * FROM unlocks WHERE campaign_id = ? AND kind = 'item-lore' ORDER BY id"),
  // Lore yang terbuka untuk karakter ini (miliknya sendiri atau untuk seluruh campaign); paling awal dibuka.
  unlockedFor: db.prepare(`SELECT ref_id, MIN(created_at) AS at FROM unlocks WHERE campaign_id = ? AND kind = 'item-lore'
    AND (char_id IS NULL OR char_id = ?) GROUP BY ref_id`),
  kvGet: db.prepare('SELECT value FROM kv WHERE key = ?'),
  kvSet: db.prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value'),
  // Ganti nama → isi sesi semua campaign di dunia itu ikut diganti.
  invRename: db.prepare(`UPDATE OR REPLACE inventory SET item = ? WHERE item = ? AND char_id IN
    (SELECT c.id FROM characters c JOIN campaigns k ON k.id = c.campaign_id WHERE k.world_id = ?)`),
  statusRenameChar: db.prepare(`UPDATE OR IGNORE status_active SET status = ? WHERE status = ? AND target_type = 'char' AND target_id IN
    (SELECT c.id FROM characters c JOIN campaigns k ON k.id = c.campaign_id WHERE k.world_id = ?)`),
  statusRenameEnemy: db.prepare(`UPDATE OR IGNORE status_active SET status = ? WHERE status = ? AND target_type = 'enemy' AND target_id IN
    (SELECT CAST(e.id AS TEXT) FROM enemies e JOIN campaigns k ON k.id = e.campaign_id WHERE k.world_id = ?)`),
};

class DefError extends Error {}

// ===== Efek Pakai =====
// Bagian dipisah ";" (atau baris baru). Bentuk yang dikenal:
//   +15 HP / -5 HP / +10 MP / -3 MP   → ubah HP/MP pemakai (dibatasi 0..maks)
//   +1 Charge T1 / -1 Charge T2       → Spell Charge pemakai (tier wajib)
//   +2 Saturation                     → Saturation pemakai (untuk "membeli" Rest)
//   +5 Temp HP                        → Temp HP pemakai (bertumpuk)
//   +Regen 2t / +Regen                → pasang status (turn opsional; status harus ada di daftar dunia)
//   -Racun                            → lepas status
//   +5 Gold / -3 G / +5 uang          → dompet pemakai (mata uang campaign; nama/singkatan mata uang campaign dunia ini, atau "uang")
// TODO(rules): dadu (mis. "+1d6 HP") belum dihitung otomatis — tulis di Deskripsi, ubah HP manual.
const RES_RE = /^([+-])\s*(\d{1,4})\s*(HP|MP)$/i;
const CHARGE_RE = /^([+-])\s*(\d{1,2})\s*(?:spell\s*)?charge\s*(?:t|tier)?\s*([1-3])$/i; // +1 Charge T1
const SAT_RE = /^([+-])\s*(\d{1,3})\s*sat(?:uration|urasi)?$/i;
const TEMP_RE = /^([+-])\s*(\d{1,4})\s*temp(?:orary)?\s*hp$/i;
const ST_ADD_RE = /^\+\s*(.+?)(?:\s+(\d{1,2})\s*t(?:urn)?)?$/i;
const ST_DEL_RE = /^-\s*(.+)$/;
const MONEY_RE = /^([+-])\s*(\d{1,7})\s*([A-Za-z\u00C0-\u024F]+)$/;

/** Urai teks Efek Pakai (tanpa memeriksa nama status). */
function parseEffects(text) {
  const out = [];
  for (const raw of String(text || '').split(/[;\n]+/)) {
    const part = raw.trim();
    if (!part) continue;
    let m = RES_RE.exec(part);
    if (m) { out.push({ type: m[3].toLowerCase(), amount: Number(m[2]) * (m[1] === '-' ? -1 : 1) }); continue; }
    m = CHARGE_RE.exec(part);
    if (m) { out.push({ type: 'charge', tier: Number(m[3]), amount: Number(m[2]) * (m[1] === '-' ? -1 : 1) }); continue; }
    m = SAT_RE.exec(part) || TEMP_RE.exec(part);
    if (m) { out.push({ type: SAT_RE.test(part) ? 'sat' : 'temp', amount: Number(m[2]) * (m[1] === '-' ? -1 : 1) }); continue; }
    // Angka + satu kata lain = mata uang (diperiksa saat disimpan: cleanUseEffect). Dadu ("+1d6 HP") belum didukung.
    m = MONEY_RE.exec(part);
    if (m) { out.push({ type: 'money', amount: Number(m[2]) * (m[1] === '-' ? -1 : 1), unit: m[3] }); continue; }
    if (/^[+-]\s*\d/.test(part)) { out.push({ type: 'bad', text: part }); continue; }
    m = ST_ADD_RE.exec(part);
    if (m) { out.push({ type: 'status+', status: m[1].trim(), turns: m[2] ? Number(m[2]) : null }); continue; }
    m = ST_DEL_RE.exec(part);
    if (m) { out.push({ type: 'status-', status: m[1].trim() }); continue; }
    out.push({ type: 'bad', text: part });
  }
  return out;
}

// ===== Efek status per turn =====
// Bagian dipisah ";": "+5 HP", "-3 HP", "+2 MP", "+1d4 HP", "-2d6+1 HP" (dadu = DM mengisi hasil lemparan saat Terapkan).
// TODO(rules): stack belum dihitung (Regen ×2 tetap satu kali efek) — keputusan pemilik repo 2026-11-30: "nanti".
const TURN_RE = /^([+-])\s*(?:(\d{1,2})\s*d\s*(\d{1,3})(?:\s*([+-])\s*(\d{1,3}))?|(\d{1,4}))\s*(HP|MP)$/i;
function parseTurnEffect(text) {
  const out = [];
  for (const raw of String(text || '').split(/[;\n]+/)) {
    const part = raw.trim();
    if (!part) continue;
    const m = TURN_RE.exec(part.replace(/\s+/g, ' '));
    if (!m) { out.push({ bad: part }); continue; }
    const sign = m[1] === '-' ? -1 : 1;
    const stat = m[7].toLowerCase();
    if (m[6]) out.push({ stat, sign, amount: Number(m[6]) });
    else out.push({ stat, sign, dice: { n: Number(m[2]), d: Number(m[3]), mod: m[5] ? Number(m[5]) * (m[4] === '-' ? -1 : 1) : 0 } });
  }
  return out;
}
const diceText = (x) => `${x.n}d${x.d}${x.mod ? `${x.mod > 0 ? '+' : ''}${x.mod}` : ''}`;
function turnEffectText(list) {
  return list.map((e) => `${e.sign < 0 ? '-' : '+'}${e.dice ? diceText(e.dice) : e.amount} ${e.stat.toUpperCase()}`).join('; ');
}
function cleanTurnEffect(text) {
  const list = parseTurnEffect(txt(text, 120, 'Efek per turn'));
  const bad = list.find((e) => e.bad);
  if (bad) throw new DefError(`Efek per turn "${bad.bad}" tidak dikenal. Contoh: +5 HP; -3 HP; +2 MP; +1d4 HP`);
  return turnEffectText(list);
}
function cleanTiming(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s || s.startsWith('awal')) return 'awal';
  if (s.startsWith('akhir')) return 'akhir';
  throw new DefError('Waktu efek harus "awal" atau "akhir" giliran.');
}

/** Teks rapi dari efek: "+15 HP; +Regen 2t". */
function effectsText(list) {
  return list.map((e) => (e.type === 'hp' || e.type === 'mp' ? `${e.amount > 0 ? '+' : ''}${e.amount} ${e.type.toUpperCase()}`
    : e.type === 'charge' ? `${e.amount > 0 ? '+' : ''}${e.amount} Charge T${e.tier}`
    : e.type === 'sat' || e.type === 'temp' ? `${e.amount > 0 ? '+' : ''}${e.amount} ${e.type === 'sat' ? 'Saturation' : 'Temp HP'}`
    : e.type === 'money' ? `${e.amount > 0 ? '+' : ''}${e.amount} ${e.unit}`
    : e.type === 'status+' ? `+${e.status}${e.turns ? ` ${e.turns}t` : ''}` : `-${e.status}`)).join('; ');
}

/** Periksa & rapikan Efek Pakai untuk disimpan. Nama status diganti ke nama di daftar dunia. */
function cleanUseEffect(worldId, text) {
  const list = parseEffects(txt(text, 300, 'Efek pakai'));
  for (const e of list) {
    if (e.type === 'bad') throw new DefError(`Efek pakai "${e.text}" tidak dikenal (dadu belum didukung). Contoh: +15 HP; +5 Temp HP; +1 Charge T1; +2 Saturation; +5 Gold; +Regen 2t; -Racun`);
    if (e.type === 'money' && /^charge$/i.test(e.unit)) throw new DefError('Tulis tier Charge-nya, mis. +1 Charge T1.');
    if (e.type === 'money') {
      const words = currencyWords(worldId);
      const hit = words.find((w) => w.toLowerCase() === e.unit.toLowerCase());
      if (!hit) throw new DefError(`Efek pakai "${e.amount > 0 ? '+' : ''}${e.amount} ${e.unit}": satuan tidak dikenal. Pakai HP, Temp HP, MP, Charge T1–T3, Saturation, atau mata uang (${words.join(' / ')}).`);
      e.unit = hit;
    }
    if (e.type === 'status+' || e.type === 'status-') {
      const st = q.statusByName.get(worldId, e.status);
      if (!st) throw new DefError(`Status "${e.status}" di efek pakai tidak ada di daftar status dunia ini.`);
      e.status = st.name;
    }
  }
  return { text: effectsText(list), hp: list.filter((e) => e.type === 'hp').reduce((a, e) => a + e.amount, 0) };
}

/** Kata mata uang yang dikenal di dunia ini: nama & singkatan mata uang tiap campaign + "uang". */
function currencyWords(worldId) {
  const out = [];
  for (const c of stmt.campOfWorld.all(worldId)) out.push(c.currency_name, c.currency_short);
  out.push('uang');
  return [...new Set(out.filter(Boolean))];
}

// ===== Bentuk data untuk aplikasi (sama dengan bentuk lama di rules.js, plus kolom baru) =====

const splitList = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

// ===== Item box: jenis tumpukan =====
// Angka isi per slot (keputusan pemilik repo 2026-12-26) hanya di sini. null = di luar item box (tempat simpan sendiri).
const STACKS = {
  resource: { label: 'Resource', max: 20 }, consumable: { label: 'Consumable', max: 5 }, unstackable: { label: 'Unstackable', max: 1 },
  unique: { label: 'Unique', max: 1 }, quest: { label: 'Quest item', max: null }, collectible: { label: 'Collectible', max: null },
};
/** Jenis tumpukan yang berlaku untuk item (itemOut); item khusus tanpa data = consumable (sama dengan aturan Pakai). */
const stackTypeOf = (it) => (it && it.stackType) || (!it || it.consumable ? 'consumable' : 'unstackable');
/** Isi per slot; null = tidak masuk item box. */
const stackOf = (it) => {
  const t = stackTypeOf(it);
  return t === 'unique' ? it.stackMax || 1 : STACKS[t].max;
};
/** Isian form/CSV → kunci jenis tumpukan ('' = otomatis). */
function cleanStackType(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s || s === 'otomatis' || s === 'auto') return '';
  const hit = Object.keys(STACKS).find((k) => k === s || STACKS[k].label.toLowerCase() === s);
  if (!hit) throw new DefError(`Tipe slot "${v}" tidak dikenal. Pakai Otomatis, ${Object.values(STACKS).map((x) => x.label).join(', ')}.`);
  return hit;
}

function itemOut(r) {
  const out = itemBase(r);
  return { ...out, stack: stackOf(out), stackKind: stackTypeOf(out) }; // yang berlaku (sesudah "otomatis")
}
function itemBase(r) {
  return {
    id: r.id, name: r.name, category: r.category, effect: r.effect,
    useEffect: r.use_effect, effects: parseEffects(r.use_effect).filter((e) => e.type !== 'bad'),
    healHp: Math.max(0, r.heal_hp), // jumlah HP dari Efek Pakai (penanda wiki {{Item.X.PulihHP}})
    usable: !!r.usable, notUsable: !r.usable, consumable: !!r.consumable, price: r.price,
    lore: r.lore, loreVisibility: r.lore_visibility, contributor: r.contributor,
    evolvesTo: r.evolves_to, evolveNote: r.evolve_note, tags: splitList(r.tags),
    stackType: r.stack_type, stackMax: r.stack_max,
  };
}

/** Kelompok status dari kolom Kategori (sama dengan statusGroupOf di common.js). */
function statusGroup(category) {
  const c = String(category || '').toLowerCase();
  if (/\bdot\b|damage over time/.test(c)) return 'dot';
  if (/debuff/.test(c)) return 'debuff';
  if (/mekanik/.test(c)) return 'class';
  if (/buff/.test(c) || !c) return 'buff';
  if (/kondisi/.test(c)) return 'kondisi';
  return 'other';
}

// Tumpukan per kelompok (keputusan pemilik repo 2026-12-26; angkanya hanya di sini):
// Buff tanpa batas (kecuali "Maks stack" diisi), Kondisi / Debuff / DoT selalu 1. DoT yang sama masuk sebagai entri sendiri,
// paling banyak DOT_MAX per target (actions.statusAdd). Mekanik Class & lainnya memakai "Maks stack" miliknya.
const NO_LIMIT = 999;
const DOT_MAX = 4;
function maxStackFor(category, own) {
  if (!String(category || '').trim()) return own;
  const g = statusGroup(category);
  if (g === 'buff') return own ?? NO_LIMIT;
  return ['kondisi', 'debuff', 'dot'].includes(g) ? null : own;
}

function statusOut(r) {
  return { id: r.id, name: r.name, category: r.category, desc: r.descr, maxStack: maxStackFor(r.category, r.max_stack), ownMax: r.max_stack, classes: splitList(r.classes),
    turnEffect: r.turn_effect || '', turnTiming: r.turn_timing === 'akhir' ? 'akhir' : 'awal' };
}

/** Semua item dunia (untuk DM: lengkap, termasuk lore DM-only & syarat evolusi). */
function items(worldId) {
  importLegacy(worldId);
  return q.items.all(worldId).map(itemOut);
}

/**
 * Item untuk PEMAIN. Lore "dm" tidak dikirim; lore "terkunci" diganti tanda terkunci (tampil "???"),
 * kecuali sudah dibuka DM untuk karakter ini / seluruh campaign (loreUnlockedAt = kapan dibuka, untuk tanda "Baru").
 * Syarat evolusi, tujuan evolusi & kontributor (DM-ONLY) tidak pernah dikirim.
 */
function playerItems(worldId, campaignId, charId) {
  const open = new Map(q.unlockedFor.all(campaignId, charId).map((r) => [r.ref_id, r.at]));
  return items(worldId).map(({ evolveNote, evolvesTo, contributor, ...it }) => {
    if (it.loreVisibility === 'dm') return { ...it, lore: '', loreVisibility: 'semua' };
    if (it.loreVisibility === 'terkunci') {
      if (open.has(it.id)) return { ...it, loreVisibility: 'semua', loreUnlockedAt: open.get(it.id) };
      return { ...it, lore: '', loreLocked: true, loreVisibility: 'semua' };
    }
    return it;
  });
}

/** Buka / kunci lagi lore item untuk satu karakter atau (charId null) seluruh campaign. */
function setLoreUnlocked(campaignId, charId, itemId, on) {
  if (on) q.unlockAdd.run(campaignId, charId ?? null, 'item-lore', itemId);
  else q.unlockDel.run(campaignId, charId ?? null, 'item-lore', itemId);
}

/** Lore yang sudah dibuka di campaign ini (untuk DM): [{ itemId, charId|null, at }]. */
function unlocksOf(campaignId) {
  return q.unlocksOf.all(campaignId).map((r) => ({ itemId: r.ref_id, charId: r.char_id, at: r.created_at }));
}

function statuses(worldId) {
  importLegacy(worldId);
  return q.statuses.all(worldId).map(statusOut);
}

function getItem(worldId, name) {
  importLegacy(worldId);
  const r = q.itemByName.get(worldId, String(name ?? '').trim());
  return r ? itemOut(r) : null;
}

function getStatus(worldId, name) {
  importLegacy(worldId);
  const r = q.statusByName.get(worldId, String(name ?? '').trim());
  return r ? statusOut(r) : null;
}

/** Dunia dari campaign. */
const worldOfCampaign = (campaignId) => worldOf(campaignId);

// Buff & Kondisi dipisah (keputusan pemilik repo 2026-11-30). Hanya status dengan kategori gabungan lama yang diubah;
// status lain yang masih "Buff & Kondisi" tetap (DM ganti sendiri di tab Data). Aman dijalankan berkali-kali.
const SPLIT_BUFF = ['Stealth', 'Temporary HP', 'Lifesteal', 'Guaranteed Hit'];
const SPLIT_KONDISI = ['Advantage', 'Disadvantage', 'Critical'];
function splitBuffKondisi() {
  const up = db.prepare("UPDATE status_defs SET category = ? WHERE category = 'Buff & Kondisi' AND name = ? COLLATE NOCASE");
  db.transaction(() => {
    for (const n of SPLIT_BUFF) up.run('Buff', n);
    for (const n of SPLIT_KONDISI) up.run('Kondisi', n);
  })();
}
splitBuffKondisi();

// ===== Isi awal: daftar lama (Sheet tab Item/Status atau data contoh) → dunia, SEKALI per dunia =====

function importLegacy(worldId) {
  if (worldId == null) return;
  const key = `defs:imported:${worldId}`;
  if (q.kvGet.get(key)) return;
  // Hanya dunia pertama yang mewarisi daftar lama; dunia baru mulai kosong (diisi DM / impor CSV).
  const first = stmt.worldAll.all()[0];
  db.transaction(() => {
    q.kvSet.run(key, new Date().toISOString());
    if (!first || first.id !== worldId) return;
    const raw = rules.getRaw() || {};
    for (const it of raw.items || []) {
      if (q.itemByName.get(worldId, it.name)) continue;
      q.itemInsert.run({
        world_id: worldId, name: it.name, category: '', effect: it.effect || '', use_effect: it.healHp ? `+${it.healHp} HP` : '', heal_hp: it.healHp || 0,
        usable: it.notUsable ? 0 : 1, consumable: it.notUsable ? 0 : 1, price: null, lore: '', lore_visibility: 'semua',
        contributor: '', evolves_to: '', evolve_note: '', tags: '', stack_type: '', stack_max: null,
      });
    }
    for (const st of raw.statuses || []) {
      if (q.statusByName.get(worldId, st.name)) continue;
      q.statusInsert.run({
        world_id: worldId, name: st.name, category: st.category || '', descr: st.desc || '',
        max_stack: st.maxStack && st.maxStack > 1 ? st.maxStack : null, classes: (st.classes || []).join(', '),
        turn_effect: '', turn_timing: 'awal',
      });
    }
  })();
  splitBuffKondisi(); // daftar lama dari Sheet bisa masih memakai kategori gabungan
}

// ===== Pemeriksaan isian (dipakai form Data, impor CSV) =====

const isYes = (s) => /^(ya|y|true|1|iya|yes)$/i.test(s);
const isNo = (s) => /^(tidak|no|n|false|0|t)$/i.test(s);

function txt(v, max, what, required = false) {
  const s = String(v ?? '').replace(/\r\n?/g, '\n').trim();
  if (required && !s) throw new DefError(`${what} wajib diisi.`);
  if (s.length > max) throw new DefError(`${what} terlalu panjang (maks. ${max} karakter).`);
  return s;
}
function int(v, min, max, what, blank) {
  const s = String(v ?? '').trim();
  if (s === '') return blank;
  if (!/^-?\d+$/.test(s)) throw new DefError(`${what} harus angka bulat.`);
  const n = Number(s);
  if (n < min || n > max) throw new DefError(`${what} harus ${min}–${max}.`);
  return n;
}
function bool(v, what, blank) {
  if (typeof v === 'boolean') return v;
  const s = String(v ?? '').trim();
  if (s === '') return blank;
  if (isYes(s)) return true;
  if (isNo(s)) return false;
  throw new DefError(`${what} harus Ya atau Tidak.`);
}
const VIS = { semua: 'semua', '': 'semua', dm: 'dm', 'dm saja': 'dm', terkunci: 'terkunci', kunci: 'terkunci', locked: 'terkunci' };
function visibility(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!(s in VIS)) throw new DefError('Visibilitas lore harus semua, DM, atau terkunci.');
  return VIS[s];
}
const cleanTags = (v) => splitList(txt(v, 200, 'Tag')).map((t) => t.replace(/^#/, '').toLowerCase()).filter((t, i, a) => a.indexOf(t) === i).join(', ');

/**
 * Nilai item dari form/CSV. Kunci boleh nama kolom (CSV: "Nama", "Efek Pakai", …) atau nama field (name, useEffect, …).
 * Kolom lama "Pulih HP" (angka) masih diterima → "+N HP".
 * Kolom yang tidak ada → nilai lama (cur) atau bawaan.
 */
// "Efek" = nama lama kolom Deskripsi (CSV/Sheet lama tetap terbaca).
const ITEM_COLS = {
  name: ['name', 'Nama'], category: ['category', 'Kategori'], effect: ['effect', 'Deskripsi', 'Efek'], useEffect: ['useEffect', 'Efek Pakai'], healHp: ['healHp', 'Pulih HP'],
  usable: ['usable', 'Bisa Dipakai'], consumable: ['consumable', 'Habis Dipakai'], price: ['price', 'Harga'],
  lore: ['lore', 'Lore'], loreVisibility: ['loreVisibility', 'Visibilitas Lore'], contributor: ['contributor', 'Kontributor', 'Dititipkan Oleh'],
  evolvesTo: ['evolvesTo', 'Berevolusi Jadi'], evolveNote: ['evolveNote', 'Syarat Evolusi'], tags: ['tags', 'Tag'],
  stackType: ['stackType', 'Tipe Slot'], stackMax: ['stackMax', 'Isi per Slot'],
};
const STATUS_COLS = {
  name: ['name', 'Nama'], category: ['category', 'Kategori'], desc: ['desc', 'Deskripsi'], maxStack: ['maxStack', 'Maks Stack'], classes: ['classes', 'Class'],
  turnEffect: ['turnEffect', 'Efek per Turn'], turnTiming: ['turnTiming', 'Waktu Efek'],
};
function pickCols(values, cols) {
  const out = {};
  for (const [k, names] of Object.entries(cols)) {
    for (const n of names) if (values && Object.prototype.hasOwnProperty.call(values, n)) { out[k] = values[n]; break; }
  }
  return out;
}

function itemRow(worldId, values, cur) {
  const v = pickCols(values, ITEM_COLS);
  const has = (k) => k in v;
  const tagIn = Array.isArray(v.tags) ? v.tags.join(', ') : v.tags;
  const stackType = has('stackType') ? cleanStackType(v.stackType) : cur?.stack_type ?? '';
  return {
    stack_type: stackType,
    // Hanya "unique" yang isi per slot-nya ditulis sendiri; jenis lain mengikuti STACKS.
    stack_max: stackType !== 'unique' ? null : has('stackMax') ? int(v.stackMax, 1, 999, 'Isi per slot', null) : cur?.stack_max ?? null,
    world_id: worldId,
    name: has('name') || !cur ? txt(v.name, 60, 'Nama item', true) : cur.name,
    category: has('category') ? txt(v.category, 40, 'Kategori') : cur?.category ?? '',
    effect: has('effect') ? txt(v.effect, 300, 'Deskripsi') : cur?.effect ?? '',
    ...(() => {
      let text;
      if (has('useEffect')) text = v.useEffect;
      else if (has('healHp')) { const n = int(v.healHp, 0, 9999, 'Pulih HP', 0); text = n ? `+${n} HP` : ''; }
      else return { use_effect: cur?.use_effect ?? '', heal_hp: cur?.heal_hp ?? 0 };
      const c = cleanUseEffect(worldId, text);
      return { use_effect: c.text, heal_hp: c.hp };
    })(),
    usable: (has('usable') ? bool(v.usable, 'Bisa Dipakai', true) : cur ? !!cur.usable : true) ? 1 : 0,
    consumable: (has('consumable') ? bool(v.consumable, 'Habis Dipakai', true) : cur ? !!cur.consumable : true) ? 1 : 0,
    price: has('price') ? int(v.price, 0, 9999999, 'Harga', null) : cur?.price ?? null,
    lore: has('lore') ? txt(v.lore, 2000, 'Lore') : cur?.lore ?? '',
    lore_visibility: has('loreVisibility') ? visibility(v.loreVisibility) : cur?.lore_visibility ?? 'semua',
    contributor: has('contributor') ? txt(v.contributor, 60, 'Kontributor') : cur?.contributor ?? '',
    evolves_to: has('evolvesTo') ? txt(v.evolvesTo, 60, 'Berevolusi jadi') : cur?.evolves_to ?? '',
    evolve_note: has('evolveNote') ? txt(v.evolveNote, 300, 'Syarat evolusi') : cur?.evolve_note ?? '',
    tags: has('tags') ? cleanTags(tagIn) : cur?.tags ?? '',
  };
}

function statusRow(worldId, values, cur) {
  const v = pickCols(values, STATUS_COLS);
  const has = (k) => k in v;
  let classes = cur?.classes ?? '';
  if (has('classes')) {
    const list = Array.isArray(v.classes) ? v.classes : splitList(txt(v.classes, 200, 'Class'));
    const known = Object.keys(rules.dmRules(worldId).classes);
    const fixed = list.map((c) => known.find((k) => k.toLowerCase() === String(c).trim().toLowerCase()) || null);
    const bad = list.filter((c, i) => !fixed[i]);
    if (bad.length) throw new DefError(`Class tidak dikenal: ${bad.join(', ')}.`);
    classes = [...new Set(fixed)].join(', ');
  }
  const max = has('maxStack') ? int(v.maxStack, 1, 999, 'Maks stack', null) : cur?.max_stack ?? null;
  return {
    world_id: worldId,
    name: has('name') || !cur ? txt(v.name, 40, 'Nama status', true) : cur.name,
    category: has('category') ? txt(v.category, 40, 'Kategori') : cur?.category ?? '',
    descr: has('desc') ? txt(v.desc, 500, 'Deskripsi') : cur?.descr ?? '',
    max_stack: max && max > 1 ? max : null,
    classes,
    turn_effect: has('turnEffect') ? cleanTurnEffect(v.turnEffect) : cur?.turn_effect ?? '',
    turn_timing: has('turnTiming') ? cleanTiming(v.turnTiming) : cur?.turn_timing ?? 'awal',
  };
}

const KIND = {
  item: { one: q.item, byName: q.itemByName, insert: q.itemInsert, update: q.itemUpdate, del: q.itemDelete, row: itemRow, label: 'Item' },
  status: { one: q.status, byName: q.statusByName, insert: q.statusInsert, update: q.statusUpdate, del: q.statusDelete, row: statusRow, label: 'Status' },
};

function kindOf(kind) {
  const k = KIND[kind];
  if (!k) throw new DefError('Jenis data tidak dikenal.');
  return k;
}

/** Ganti nama di isi sesi semua campaign dunia itu (inventori / status aktif). */
function renameUses(kind, worldId, from, to) {
  if (from === to) return;
  if (kind === 'item') q.invRename.run(to, from, worldId);
  else { q.statusRenameChar.run(to, from, worldId); q.statusRenameEnemy.run(to, from, worldId); }
}

/**
 * Simpan satu data (baru kalau id kosong). Nama tidak boleh dobel (huruf besar/kecil diabaikan).
 * @returns {{ id, created: boolean, name }}
 */
function save(kind, worldId, values, id) {
  importLegacy(worldId);
  const k = kindOf(kind);
  const cur = id != null && id !== '' ? k.one.get(Number(id)) : null;
  if (id != null && id !== '' && (!cur || cur.world_id !== worldId)) throw new DefError(`${k.label} tidak ditemukan.`);
  const row = k.row(worldId, values, cur);
  const dup = k.byName.get(worldId, row.name);
  if (dup && dup.id !== cur?.id) throw new DefError(`${k.label} "${row.name}" sudah ada.`);
  return db.transaction(() => {
    if (cur) {
      k.update.run({ ...row, id: cur.id });
      renameUses(kind, worldId, cur.name, row.name);
      return { id: cur.id, created: false, name: row.name };
    }
    return { id: k.insert.run(row).lastInsertRowid, created: true, name: row.name };
  })();
}

/** Hapus satu data. Isi sesi (item di inventori, status aktif) tetap ada sebagai "item/status khusus". */
function remove(kind, worldId, id) {
  const k = kindOf(kind);
  const cur = k.one.get(Number(id));
  if (!cur || cur.world_id !== worldId) throw new DefError(`${k.label} tidak ditemukan.`);
  k.del.run(cur.id);
  return cur.name;
}

/**
 * Impor banyak baris (CSV). Baris dicocokkan dengan NAMA: sudah ada → diperbarui (kolom yang ada & terisi saja;
 * sel kosong = tidak diubah), belum ada → ditambah. Baris yang salah dilewati dan dilaporkan; baris lain tetap masuk.
 * @returns {{ added, updated, errors: string[] }}
 */
function importRows(kind, worldId, rows) {
  importLegacy(worldId);
  const k = kindOf(kind);
  if (!Array.isArray(rows) || !rows.length) throw new DefError('Tidak ada baris untuk diimpor.');
  if (rows.length > 2000) throw new DefError('Terlalu banyak baris (maks. 2000 sekali impor).');
  const res = { added: 0, updated: 0, errors: [] };
  const seen = new Set();
  db.transaction(() => {
    rows.forEach((values, i) => {
      const line = i + 2; // baris 1 = judul kolom
      try {
        const name = String(pickCols(values, { n: ['name', 'Nama'] }).n ?? '').trim();
        if (!name) throw new DefError('Nama kosong.');
        if (seen.has(name.toLowerCase())) throw new DefError(`"${name}" dobel di file.`);
        seen.add(name.toLowerCase());
        const cur = k.byName.get(worldId, name);
        // Data yang sudah ada: sel KOSONG = tidak diubah (supaya file sebagian tidak menghapus isi lama).
        const vals = cur ? Object.fromEntries(Object.entries(values).filter(([, v]) => String(v ?? '').trim() !== '')) : values;
        const r = save(kind, worldId, vals, cur ? cur.id : null);
        if (r.created) res.added += 1; else res.updated += 1;
      } catch (err) {
        if (!(err instanceof DefError)) throw err;
        res.errors.push(`baris ${line}: ${err.message}`);
      }
    });
  })();
  return res;
}

// ===== Salinan ke Google Sheet / CSV: judul kolom & baris =====

const ITEM_HEADERS = ['Nama', 'Kategori', 'Deskripsi', 'Efek Pakai', 'Bisa Dipakai', 'Habis Dipakai', 'Harga', 'Lore', 'Visibilitas Lore', 'Kontributor', 'Berevolusi Jadi', 'Syarat Evolusi', 'Tag', 'Tipe Slot', 'Isi per Slot'];
const STATUS_HEADERS = ['Nama', 'Kategori', 'Deskripsi', 'Maks Stack', 'Class', 'Efek per Turn', 'Waktu Efek'];
const yaTidak = (b) => (b ? 'Ya' : 'Tidak');
const VIS_OUT = { semua: 'Semua', dm: 'DM', terkunci: 'Terkunci' };

function exportRows(kind, worldId) {
  if (kind === 'item') {
    return items(worldId).map((i) => [i.name, i.category, i.effect, i.useEffect, yaTidak(i.usable), yaTidak(i.consumable),
      i.price ?? '', i.lore, VIS_OUT[i.loreVisibility], i.contributor, i.evolvesTo, i.evolveNote, i.tags.join(', '),
      i.stackType ? STACKS[i.stackType].label : 'Otomatis', i.stackMax ?? '']);
  }
  return statuses(worldId).map((s) => [s.name, s.category, s.desc, s.ownMax ?? '', s.classes.join(', '), s.turnEffect, s.turnEffect ? (s.turnTiming === 'akhir' ? 'Akhir' : 'Awal') : '']);
}

module.exports = {
  items, playerItems, setLoreUnlocked, unlocksOf, statuses, getItem, getStatus, worldOfCampaign, importLegacy,
  save, remove, importRows, exportRows, currencyWords, parseEffects, parseTurnEffect, ITEM_HEADERS, STATUS_HEADERS, DefError, statusGroup, NO_LIMIT, DOT_MAX, STACKS, stackOf, stackTypeOf,
  // Pemeriksa isian, dipakai juga oleh skill-edit.js
  check: { txt, int, bool, cleanTags, pickCols, splitList, visibility },
};
