// bestiary.js — daftar musuh MILIK DUNIA (TODO 5, keputusan pemilik repo 2026-11-29):
//   - Diedit di tab Data → Bestiary (+ impor/ekspor CSV, ekspor markdown untuk ditempel ke note HackMD "Bestiary").
//   - Kolom: nama, kategori, HP, MP, AC, stat dunia (satu angka per stat), deskripsi (+ visibilitas), catatan DM,
//     link wiki, tag, skill terstruktur (nama, biaya MP/HP, deskripsi) yang bisa "Pakai" di kartu musuh.
//   - Tambah musuh dari bestiary = SALINAN (HP/MP/AC/stat/catatan disalin; DM bebas ubah per musuh) yang INGAT asalnya
//     (enemies.def_id): skill, deskripsi & link wiki selalu diambil dari bestiary terbaru.
//   - DM-ONLY, kecuali DESKRIPSI: "semua" (pemain lihat), "terkunci" (pemain lihat "???" sampai DM membuka, per karakter
//     atau seluruh campaign; tabel unlocks jenis 'enemy-descr'), "dm" (tidak pernah dikirim). Pemain hanya melihatnya
//     di daftar musuh encounter yang berjalan.
const { db, stmt } = require('./db');
const { DefError, check } = require('./defs');
const charSheet = require('./char-sheet');

const { txt, int, cleanTags, pickCols, splitList } = check;

db.exec(`
  CREATE TABLE IF NOT EXISTS enemy_defs (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    world_id         INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    name             TEXT NOT NULL,
    category         TEXT NOT NULL DEFAULT '',
    hp_max           INTEGER NOT NULL,
    mp_max           INTEGER,                    -- kosong = musuh tanpa MP
    ac               INTEGER,
    descr            TEXT NOT NULL DEFAULT '',   -- deskripsi (bisa terlihat pemain, lihat descr_visibility)
    descr_visibility TEXT NOT NULL DEFAULT 'terkunci' CHECK (descr_visibility IN ('semua', 'terkunci', 'dm')),
    dm_notes         TEXT NOT NULL DEFAULT '',   -- DM-ONLY: taktik, loot, dll. (disalin ke catatan musuh)
    wiki_url         TEXT NOT NULL DEFAULT '',   -- DM-ONLY: link note wiki (mis. HackMD Bestiary#Goblin)
    tags             TEXT NOT NULL DEFAULT '',
    UNIQUE (world_id, name COLLATE NOCASE)
  );
  CREATE TABLE IF NOT EXISTS enemy_def_stats (
    def_id  INTEGER NOT NULL REFERENCES enemy_defs(id) ON DELETE CASCADE,
    stat_id INTEGER NOT NULL REFERENCES stat_defs(id) ON DELETE CASCADE,
    value   INTEGER NOT NULL,
    PRIMARY KEY (def_id, stat_id)
  );
  CREATE TABLE IF NOT EXISTS enemy_skills (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    def_id  INTEGER NOT NULL REFERENCES enemy_defs(id) ON DELETE CASCADE,
    name    TEXT NOT NULL,
    mp      INTEGER NOT NULL DEFAULT 0,
    hp      INTEGER NOT NULL DEFAULT 0,
    passive INTEGER NOT NULL DEFAULT 0,
    descr   TEXT NOT NULL DEFAULT '',
    sort    INTEGER NOT NULL DEFAULT 0
  );
  -- Stat musuh di encounter (salinan dari bestiary saat ditambahkan; DM boleh ubah per musuh).
  CREATE TABLE IF NOT EXISTS enemy_stats (
    enemy_id INTEGER NOT NULL,
    stat_id  INTEGER NOT NULL REFERENCES stat_defs(id) ON DELETE CASCADE,
    value    INTEGER NOT NULL,
    PRIMARY KEY (enemy_id, stat_id)
  );
`);
if (!db.prepare('PRAGMA table_info(enemies)').all().some((c) => c.name === 'def_id')) db.exec('ALTER TABLE enemies ADD COLUMN def_id INTEGER');

const q = {
  all: db.prepare('SELECT * FROM enemy_defs WHERE world_id = ? ORDER BY name COLLATE NOCASE'),
  one: db.prepare('SELECT * FROM enemy_defs WHERE id = ?'),
  byName: db.prepare('SELECT * FROM enemy_defs WHERE world_id = ? AND name = ? COLLATE NOCASE'),
  insert: db.prepare(`INSERT INTO enemy_defs (world_id, name, category, hp_max, mp_max, ac, descr, descr_visibility, dm_notes, wiki_url, tags)
    VALUES (@world_id, @name, @category, @hp_max, @mp_max, @ac, @descr, @descr_visibility, @dm_notes, @wiki_url, @tags)`),
  update: db.prepare(`UPDATE enemy_defs SET name = @name, category = @category, hp_max = @hp_max, mp_max = @mp_max, ac = @ac, descr = @descr,
    descr_visibility = @descr_visibility, dm_notes = @dm_notes, wiki_url = @wiki_url, tags = @tags WHERE id = @id`),
  del: db.prepare('DELETE FROM enemy_defs WHERE id = ?'),
  statsOf: db.prepare('SELECT stat_id, value FROM enemy_def_stats WHERE def_id = ?'),
  statSet: db.prepare('INSERT INTO enemy_def_stats (def_id, stat_id, value) VALUES (?, ?, ?) ON CONFLICT (def_id, stat_id) DO UPDATE SET value = excluded.value'),
  statDel: db.prepare('DELETE FROM enemy_def_stats WHERE def_id = ? AND stat_id = ?'),
  skillsOf: db.prepare('SELECT * FROM enemy_skills WHERE def_id = ? ORDER BY sort, id'),
  skillInsert: db.prepare('INSERT INTO enemy_skills (def_id, name, mp, hp, passive, descr, sort) VALUES (?, ?, ?, ?, ?, ?, ?)'),
  skillUpdate: db.prepare('UPDATE enemy_skills SET name = ?, mp = ?, hp = ?, passive = ?, descr = ?, sort = ? WHERE id = ?'),
  skillDel: db.prepare('DELETE FROM enemy_skills WHERE id = ?'),
  skill: db.prepare('SELECT * FROM enemy_skills WHERE id = ?'),
  // Musuh di encounter
  enemyStats: db.prepare('SELECT stat_id, value FROM enemy_stats WHERE enemy_id = ?'),
  enemyStatSet: db.prepare('INSERT INTO enemy_stats (enemy_id, stat_id, value) VALUES (?, ?, ?) ON CONFLICT (enemy_id, stat_id) DO UPDATE SET value = excluded.value'),
  enemyStatsDel: db.prepare('DELETE FROM enemy_stats WHERE enemy_id = ?'),
  enemySetDef: db.prepare('UPDATE enemies SET def_id = ?, notes = ? WHERE id = ?'),
  enemiesOfDef: db.prepare('UPDATE enemies SET def_id = NULL WHERE def_id = ?'),
  // Deskripsi yang dibuka DM
  unlockAdd: db.prepare("INSERT OR IGNORE INTO unlocks (campaign_id, char_id, kind, ref_id) VALUES (?, ?, 'enemy-descr', ?)"),
  unlockDel: db.prepare("DELETE FROM unlocks WHERE campaign_id = ? AND IFNULL(char_id, '') = IFNULL(?, '') AND kind = 'enemy-descr' AND ref_id = ?"),
  unlocksOf: db.prepare("SELECT * FROM unlocks WHERE campaign_id = ? AND kind = 'enemy-descr' ORDER BY id"),
  openFor: db.prepare("SELECT 1 FROM unlocks WHERE campaign_id = ? AND kind = 'enemy-descr' AND ref_id = ? AND (char_id IS NULL OR char_id = ?)"),
};

// ===== Skill musuh: ditulis sebagai teks, satu per baris =====
//   Tusuk (5 MP): Serangan cepat.      Gigit (3 MP + 2 HP): …      Kulit Batu (Passive): …      Cakar: … (= 0 MP)
const SKILL_RE = /^(.+?)\s*(?:\(([^)]*)\))?\s*(?::\s*(.*))?$/;

/** Urai teks skill → [{ name, mp, hp, passive, desc }]. Melempar DefError kalau ada baris yang salah. */
function parseSkills(text) {
  const out = [];
  const seen = new Set();
  String(text || '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/^\s*[-*]\s+/, '').trim();
    if (!line) return;
    const m = SKILL_RE.exec(line);
    const name = m && m[1].trim();
    if (!name) throw new DefError(`Skill baris ${i + 1}: nama kosong.`);
    if (name.length > 60) throw new DefError(`Skill "${name.slice(0, 20)}…": nama terlalu panjang (maks. 60).`);
    if (seen.has(name.toLowerCase())) throw new DefError(`Skill "${name}" dobel.`);
    seen.add(name.toLowerCase());
    let mp = 0; let hp = 0; let passive = false;
    const cost = (m[2] || '').trim();
    if (/^(passive|pasif)$/i.test(cost)) passive = true;
    else if (cost) {
      for (const part of cost.split('+').map((x) => x.trim())) {
        const c = /^(\d{1,4})\s*(MP|HP)$/i.exec(part);
        if (!c) throw new DefError(`Skill "${name}": biaya "${cost}" tidak dikenal. Contoh: (5 MP), (5 MP + 2 HP), (Passive).`);
        if (c[2].toUpperCase() === 'MP') mp = Number(c[1]); else hp = Number(c[1]);
      }
    }
    const desc = (m[3] || '').trim();
    if (desc.length > 1000) throw new DefError(`Skill "${name}": deskripsi terlalu panjang (maks. 1000).`);
    out.push({ name, mp, hp, passive, desc });
  });
  if (out.length > 30) throw new DefError('Maks. 30 skill per musuh.');
  return out;
}

/** Biaya skill sebagai teks: "5 MP + 2 HP", "Passive", "" (gratis). */
const costText = (s) => (s.passive ? 'Passive' : [s.mp && `${s.mp} MP`, s.hp && `${s.hp} HP`].filter(Boolean).join(' + '));

/** Satu baris teks skill (kebalikan parseSkills). */
const skillLine = (s) => `${s.name}${costText(s) ? ` (${costText(s)})` : ''}${s.desc ? `: ${s.desc}` : ''}`;

// ===== Bentuk data =====

function skillOut(r) {
  return { id: r.id, name: r.name, mp: r.mp, hp: r.hp, passive: !!r.passive, desc: r.descr };
}

/** Kolom stat CSV/Sheet: singkatan (atau nama kalau bentrok dengan kolom lain). */
const BASE_HEADERS = ['Nama', 'Kategori', 'HP', 'MP', 'AC'];
const TAIL_HEADERS = ['Deskripsi', 'Visibilitas Deskripsi', 'Skill', 'Catatan DM', 'Link Wiki', 'Tag'];
function statCols(worldId) {
  const seen = new Set([...BASE_HEADERS, ...TAIL_HEADERS]);
  return charSheet.stats(worldId).map((s) => {
    let h = s.short || s.name;
    if (seen.has(h)) h = s.name;
    seen.add(h);
    return { id: s.id, h, name: s.name, short: s.short };
  });
}

function defOut(r, cols) {
  const vals = new Map(q.statsOf.all(r.id).map((x) => [x.stat_id, x.value]));
  const skills = q.skillsOf.all(r.id).map(skillOut);
  return {
    id: r.id, name: r.name, category: r.category, hpMax: r.hp_max, mpMax: r.mp_max, ac: r.ac,
    desc: r.descr, descVisibility: r.descr_visibility, dmNotes: r.dm_notes, wiki: r.wiki_url, tags: splitList(r.tags),
    // Hanya stat yang diisi (kosong = tidak dipakai musuh ini).
    stats: cols.filter((c) => vals.has(c.id)).map((c) => ({ id: c.id, short: c.short, name: c.name, col: c.h, value: vals.get(c.id) })),
    skills, skillsText: skills.map(skillLine).join('\n'),
  };
}

/** Semua entri bestiary dunia (DM-ONLY). */
function list(worldId) {
  const cols = statCols(worldId);
  return q.all.all(worldId).map((r) => defOut(r, cols));
}

/** Satu entri (cek dunia). */
function get(worldId, id) {
  const r = q.one.get(Number(id));
  if (!r || r.world_id !== worldId) return null;
  return defOut(r, statCols(worldId));
}

// ===== Pemeriksaan isian (form Data / impor CSV) =====

const COLS = {
  name: ['name', 'Nama'], category: ['category', 'Kategori'], hpMax: ['hpMax', 'HP'], mpMax: ['mpMax', 'MP'], ac: ['ac', 'AC'],
  desc: ['desc', 'Deskripsi'], descVisibility: ['descVisibility', 'Visibilitas Deskripsi'], skills: ['skillsText', 'Skill'],
  dmNotes: ['dmNotes', 'Catatan DM'], wiki: ['wiki', 'Link Wiki'], tags: ['tags', 'Tag'],
};
const VIS = { semua: 'semua', terkunci: 'terkunci', kunci: 'terkunci', locked: 'terkunci', dm: 'dm', 'dm saja': 'dm' };

function row(worldId, values, cur) {
  const v = pickCols(values, COLS);
  const has = (k) => k in v;
  let vis = cur?.descr_visibility ?? 'terkunci';
  if (has('descVisibility') && String(v.descVisibility).trim() !== '') {
    vis = VIS[String(v.descVisibility).trim().toLowerCase()];
    if (!vis) throw new DefError('Visibilitas deskripsi harus Semua, Terkunci, atau DM.');
  }
  let wiki = cur?.wiki_url ?? '';
  if (has('wiki')) {
    wiki = txt(v.wiki, 300, 'Link wiki');
    if (wiki && !/^https?:\/\/\S+$/i.test(wiki)) throw new DefError('Link wiki harus alamat http(s)://… (atau kosong).');
  }
  const tagIn = Array.isArray(v.tags) ? v.tags.join(', ') : v.tags;
  const out = {
    world_id: worldId,
    name: has('name') || !cur ? txt(v.name, 40, 'Nama musuh', true) : cur.name,
    category: has('category') ? txt(v.category, 40, 'Kategori') : cur?.category ?? '',
    hp_max: has('hpMax') || !cur ? int(v.hpMax, 1, 99999, 'HP', undefined) : cur.hp_max,
    mp_max: has('mpMax') ? int(v.mpMax, 0, 99999, 'MP', null) : cur?.mp_max ?? null,
    ac: has('ac') ? int(v.ac, 0, 99, 'AC', null) : cur?.ac ?? null,
    descr: has('desc') ? txt(v.desc, 2000, 'Deskripsi') : cur?.descr ?? '',
    descr_visibility: vis,
    dm_notes: has('dmNotes') ? txt(v.dmNotes, 2000, 'Catatan DM') : cur?.dm_notes ?? '',
    wiki_url: wiki,
    tags: has('tags') ? cleanTags(tagIn) : cur?.tags ?? '',
  };
  if (out.hp_max === undefined) throw new DefError('HP wajib diisi.');
  return { out, skills: has('skills') ? parseSkills(txt(v.skills, 20000, 'Skill')) : null };
}

/**
 * Nilai stat dari isian: kunci "stat:<id>" (form) atau judul kolom stat (CSV: singkatan / nama).
 * @returns Map(statId → angka | null (kosong = hapus)) — hanya stat yang ada di isian.
 */
function statValues(worldId, values) {
  const res = new Map();
  for (const c of statCols(worldId)) {
    const keys = [`stat:${c.id}`, c.h, c.short, c.name].filter(Boolean);
    const k = keys.find((x) => values && Object.prototype.hasOwnProperty.call(values, x));
    if (k === undefined) continue;
    const s = charSheet.stats(worldId).find((x) => x.id === c.id);
    const n = int(values[k], s.min ?? -999, s.max ?? 9999, c.h, null);
    res.set(c.id, n);
  }
  return res;
}

/** Simpan satu entri (baru kalau id kosong). Skill dicocokkan dengan nama (id skill lama tetap). */
function save(worldId, values, id) {
  const cur = id != null && id !== '' ? q.one.get(Number(id)) : null;
  if (id != null && id !== '' && (!cur || cur.world_id !== worldId)) throw new DefError('Musuh bestiary tidak ditemukan.');
  const { out, skills } = row(worldId, values || {}, cur);
  const stats = statValues(worldId, values || {});
  const dup = q.byName.get(worldId, out.name);
  if (dup && dup.id !== cur?.id) throw new DefError(`Musuh "${out.name}" sudah ada di bestiary.`);
  return db.transaction(() => {
    let defId;
    if (cur) { q.update.run({ ...out, id: cur.id }); defId = cur.id; } else defId = q.insert.run(out).lastInsertRowid;
    for (const [statId, n] of stats) { if (n == null) q.statDel.run(defId, statId); else q.statSet.run(defId, statId, n); }
    if (skills) {
      const old = new Map(q.skillsOf.all(defId).map((s) => [s.name.toLowerCase(), s]));
      skills.forEach((s, i) => {
        const prev = old.get(s.name.toLowerCase());
        if (prev) { q.skillUpdate.run(s.name, s.mp, s.hp, s.passive ? 1 : 0, s.desc, i, prev.id); old.delete(s.name.toLowerCase()); } else q.skillInsert.run(defId, s.name, s.mp, s.hp, s.passive ? 1 : 0, s.desc, i);
      });
      for (const s of old.values()) q.skillDel.run(s.id);
    }
    return { id: defId, created: !cur, name: out.name };
  })();
}

/** Hapus entri. Musuh yang sudah ada di encounter tetap ada (lepas dari bestiary). */
function remove(worldId, id) {
  const cur = q.one.get(Number(id));
  if (!cur || cur.world_id !== worldId) throw new DefError('Musuh bestiary tidak ditemukan.');
  db.transaction(() => {
    q.enemiesOfDef.run(cur.id);
    db.prepare("DELETE FROM unlocks WHERE kind = 'enemy-descr' AND ref_id = ?").run(cur.id);
    q.del.run(cur.id);
  })();
  return cur.name;
}

/** Impor CSV (dicocokkan dengan Nama; sel kosong = tidak diubah untuk entri yang sudah ada). */
function importRows(worldId, rows) {
  if (!Array.isArray(rows) || !rows.length) throw new DefError('Tidak ada baris untuk diimpor.');
  if (rows.length > 1000) throw new DefError('Terlalu banyak baris (maks. 1000 sekali impor).');
  const res = { added: 0, updated: 0, errors: [] };
  const seen = new Set();
  db.transaction(() => {
    rows.forEach((values, i) => {
      try {
        const name = String(pickCols(values, { n: ['name', 'Nama'] }).n ?? '').trim();
        if (!name) throw new DefError('Nama kosong.');
        if (seen.has(name.toLowerCase())) throw new DefError(`"${name}" dobel di file.`);
        seen.add(name.toLowerCase());
        const cur = q.byName.get(worldId, name);
        const vals = cur ? Object.fromEntries(Object.entries(values).filter(([, x]) => String(x ?? '').trim() !== '')) : values;
        const r = save(worldId, vals, cur ? cur.id : null);
        if (r.created) res.added += 1; else res.updated += 1;
      } catch (err) {
        if (!(err instanceof DefError)) throw err;
        res.errors.push(`baris ${i + 2}: ${err.message}`);
      }
    });
  })();
  return res;
}

// ===== Salinan ke Google Sheet (tab Bestiary) =====

const VIS_OUT = { semua: 'Semua', terkunci: 'Terkunci', dm: 'DM' };
const headers = (worldId) => [...BASE_HEADERS, ...statCols(worldId).map((c) => c.h), ...TAIL_HEADERS];
function exportRows(worldId) {
  const cols = statCols(worldId);
  return list(worldId).map((d) => {
    const vals = new Map(d.stats.map((s) => [s.id, s.value]));
    return [d.name, d.category, d.hpMax, d.mpMax ?? '', d.ac ?? '', ...cols.map((c) => (vals.has(c.id) ? vals.get(c.id) : '')),
      d.desc, VIS_OUT[d.descVisibility], d.skillsText, d.dmNotes, d.wiki, d.tags.join(', ')];
  });
}

// ===== Musuh di encounter yang berasal dari bestiary =====

/** Setelah musuh baru dibuat dari bestiary: catat asal, salin catatan DM & stat. */
function linkEnemy(enemyId, def) {
  q.enemySetDef.run(def.id, def.dmNotes, enemyId);
  for (const s of def.stats) q.enemyStatSet.run(enemyId, s.id, s.value);
}

/** Stat musuh di encounter: [{ id, name, short, group, value, min, max }] (hanya yang tersalin / diisi DM). */
function enemyStatsOf(enemy, worldId) {
  const vals = new Map(q.enemyStats.all(enemy.id).map((r) => [r.stat_id, r.value]));
  if (!vals.size) return [];
  return charSheet.stats(worldId).filter((s) => vals.has(s.id))
    .map((s) => ({ id: s.id, name: s.name, short: s.short, group: s.group, desc: s.desc, min: s.min, max: s.max, value: vals.get(s.id) }));
}

/** Ubah stat musuh (DM). Stat yang belum dimiliki musuh mulai dari nilai awal stat. */
function setEnemyStat(enemy, worldId, statId, value, mode) {
  const s = charSheet.stats(worldId).find((x) => x.id === Number(statId));
  if (!s) throw new DefError('Stat tidak ditemukan.');
  const n = Number.parseInt(value, 10);
  if (!Number.isInteger(n) || Math.abs(n) > 9999) throw new DefError('Angka tidak valid.');
  const cur = q.enemyStats.all(enemy.id).find((r) => r.stat_id === s.id);
  const before = cur ? cur.value : s.base;
  const after = Math.max(s.min ?? -9999, Math.min(s.max ?? 9999, mode === 'set' ? n : before + n));
  q.enemyStatSet.run(enemy.id, s.id, after);
  return { stat: s, before, after };
}

/** Data bestiary yang menempel ke kartu musuh (DM-ONLY). null kalau musuh bukan dari bestiary / entrinya sudah dihapus. */
function enemyDef(enemy, worldId) {
  if (enemy.def_id == null) return null;
  const d = get(worldId, enemy.def_id);
  if (!d) return null;
  return { id: d.id, name: d.name, category: d.category, desc: d.desc, descVisibility: d.descVisibility, wiki: d.wiki, skills: d.skills };
}

/** Bersihkan data ikutan musuh yang dihapus. */
function enemyRemoved(enemyId) {
  q.enemyStatsDel.run(enemyId);
}

// ===== Deskripsi untuk pemain =====

/**
 * Info musuh untuk PEMAIN di daftar musuh encounter: { desc } (terlihat), { descLocked: true } ("???"), atau null.
 * Hanya deskripsi — HP/AC/stat/skill/catatan/link wiki tidak pernah dikirim.
 */
function playerInfo(enemy, campaignId, charId) {
  if (enemy.def_id == null) return null;
  const r = q.one.get(enemy.def_id);
  if (!r || !r.descr || r.descr_visibility === 'dm') return null;
  if (r.descr_visibility === 'semua' || q.openFor.get(campaignId, r.id, charId)) return { desc: r.descr };
  return { descLocked: true };
}

function setDescUnlocked(campaignId, charId, defId, on) {
  if (on) q.unlockAdd.run(campaignId, charId ?? null, defId);
  else q.unlockDel.run(campaignId, charId ?? null, defId);
}

/** Deskripsi yang sudah dibuka di campaign ini (DM): [{ defId, charId|null }]. */
const unlocksOf = (campaignId) => q.unlocksOf.all(campaignId).map((r) => ({ defId: r.ref_id, charId: r.char_id }));

module.exports = {
  q, list, get, save, remove, importRows, headers, exportRows, parseSkills, costText, skillLine,
  linkEnemy, enemyStatsOf, setEnemyStat, enemyDef, enemyRemoved, playerInfo, setDescUnlocked, unlocksOf,
};
