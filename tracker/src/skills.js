// skills.js — class, skill, boost, feat & Extra Skill MILIK DUNIA, disimpan di SQLite (tahap 3 docs/rencana-database.md).
//
// Sumber isi (satu arah, ke database):
//   - source 'classlist' : note Class Lists HackMD (atau tab Class/Skill/Boost/Feat Sheet / data contoh kalau Class Lists tidak ada)
//   - source 'extra'     : tab ExtraSkill Sheet (DM-ONLY, spoiler)
//   - source 'manual'    : skill buatan DM (tahap 3b)
// Kolom isi (slot, nama, biaya, deskripsi, boost, feat) mengikuti sumbernya. Kolom milik tracker
// (level_req, learnable, learn_classes, learn_cost, tags) TIDAK PERNAH ditimpa sumber.
// Skill dikenali dari Class + Nama. Skill yang hilang dari sumber tidak dihapus: ditandai missing = 1
// (tidak dipakai di kartu; DM memutuskan di tab Data: Sambungkan / Hapus).
const { db, stmt } = require('./db');

db.exec(`
  CREATE TABLE IF NOT EXISTS class_defs (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    world_id   INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    grp        TEXT NOT NULL DEFAULT '',   -- Melee / Ranged / Extra
    hp_max     INTEGER NOT NULL,
    mp_max     INTEGER NOT NULL,
    ac         INTEGER,
    init       INTEGER,
    atk_melee  INTEGER,
    atk_ranged INTEGER,
    def        INTEGER,
    move_feet  INTEGER,
    reach      TEXT NOT NULL DEFAULT '',
    ord        INTEGER NOT NULL DEFAULT 0,
    missing    INTEGER NOT NULL DEFAULT 0, -- tidak ada lagi di sumber
    UNIQUE (world_id, name COLLATE NOCASE)
  );
  CREATE TABLE IF NOT EXISTS skill_defs (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    world_id      INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    source        TEXT NOT NULL CHECK (source IN ('classlist', 'manual', 'extra')),
    cls           TEXT NOT NULL DEFAULT '',  -- kosong = skill umum
    slot          TEXT NOT NULL DEFAULT '',  -- Passive / Cantrip 1 / Spell Tier 1 / ...
    name          TEXT NOT NULL,
    mp            INTEGER NOT NULL DEFAULT 0,
    hp            INTEGER NOT NULL DEFAULT 0,
    descr         TEXT NOT NULL DEFAULT '',
    level         INTEGER,                   -- level buka dari sumber (Extra Skill)
    ord           INTEGER NOT NULL DEFAULT 0,
    missing       INTEGER NOT NULL DEFAULT 0,
    -- Kolom milik tracker (tidak ditimpa sumber):
    level_req     INTEGER,                   -- syarat level (kosong = ikut "level" sumber / langsung terbuka)
    learnable     INTEGER NOT NULL DEFAULT 0, -- muncul di "Pelajari skill"
    learn_classes TEXT NOT NULL DEFAULT '',   -- hanya class ini yang boleh mempelajari (pisah koma; kosong = semua)
    learn_cost    INTEGER NOT NULL DEFAULT 1, -- harga skill point
    wiki_public   INTEGER NOT NULL DEFAULT 0, -- TIDAK DIPAKAI lagi (sejak 2026-12-26 semua Unlockable Skill tampil di wiki)
    tags          TEXT NOT NULL DEFAULT ''
  );
  CREATE UNIQUE INDEX IF NOT EXISTS skill_defs_key ON skill_defs (world_id, source, cls COLLATE NOCASE, name COLLATE NOCASE);
  CREATE TABLE IF NOT EXISTS boost_defs (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    skill_id   INTEGER NOT NULL REFERENCES skill_defs(id) ON DELETE CASCADE,
    ord        INTEGER NOT NULL DEFAULT 0,
    mp         INTEGER NOT NULL,
    repeatable INTEGER NOT NULL DEFAULT 0,   -- "Per N MP"
    effect     TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS feat_defs (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    skill_id INTEGER NOT NULL REFERENCES skill_defs(id) ON DELETE CASCADE,
    ord      INTEGER NOT NULL DEFAULT 0,
    level    INTEGER,
    effect   TEXT NOT NULL DEFAULT ''
  );
`);

// Markdown asli dari sumber (2026-11-30, untuk halaman wiki dari database): kolom teks polos lama tetap dipakai
// kartu Cast/Sheet; kolom *_md hanya untuk tampilan berformat. Class: alias ("// Petarung"), pengantar, bagian lain (Senjata, Item awal).
function addCol(table, column, def) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
}
addCol('class_defs', 'alias', "TEXT NOT NULL DEFAULT ''");
addCol('class_defs', 'intro_md', "TEXT NOT NULL DEFAULT ''");
addCol('class_defs', 'more_md', "TEXT NOT NULL DEFAULT ''");
addCol('class_defs', 'roles', "TEXT NOT NULL DEFAULT ''"); // kategori class, dipisah koma (CLASS_ROLES); milik tracker, tidak ditulis di Class Lists
addCol('skill_defs', 'descr_md', "TEXT NOT NULL DEFAULT ''");
addCol('boost_defs', 'effect_md', "TEXT NOT NULL DEFAULT ''");
addCol('skill_defs', 'tier', 'INTEGER'); // Unlockable Skill: tier Charge dari note (kosong = dari slot)
addCol('skill_defs', 'hp_pct', 'INTEGER'); // Unlockable Skill: biaya % HP maksimum
addCol('skill_defs', 'hp_min', 'INTEGER');
addCol('skill_defs', 'ex_json', "TEXT NOT NULL DEFAULT ''"); // Unlockable Skill: versi upgrade-nya ("… Ex") dari note
addCol('boost_defs', 'tier', 'INTEGER'); // Uptier (Spell Charge): tier Charge yang dipakai; kosong = Boost lama ber-MP
addCol('feat_defs', 'effect_md', "TEXT NOT NULL DEFAULT ''");

/** Kategori class (keputusan pemilik repo 2026-12-26): boleh lebih dari satu per class. Urutan = urutan tampil. */
const CLASS_ROLES = ['DPS', 'Defend', 'Balanced', 'Debuff', 'Buffer', 'Healer'];
const rolesOf = (c) => { const have = String((c && c.roles) || '').split(','); return CLASS_ROLES.filter((r) => have.includes(r)); };
/** Simpan kategori satu class → daftar rapi; null = class tidak ada. Nama kategori di luar daftar dibuang. */
function setClassRoles(worldId, name, roles) {
  const next = CLASS_ROLES.filter((r) => Array.isArray(roles) && roles.includes(r));
  const done = db.prepare('UPDATE class_defs SET roles = ? WHERE world_id = ? AND name = ? AND missing = 0').run(next.join(','), ruleWorld(worldId) ?? -1, name).changes;
  return done ? next : null;
}

const q = {
  classes: db.prepare('SELECT * FROM class_defs WHERE world_id = ? ORDER BY ord, id'),
  classCount: db.prepare('SELECT COUNT(*) AS n FROM class_defs WHERE world_id = ? AND missing = 0'),
  classInsert: db.prepare(`INSERT INTO class_defs (world_id, name, grp, hp_max, mp_max, ac, init, atk_melee, atk_ranged, def, move_feet, reach, ord, alias, intro_md, more_md)
    VALUES (@world_id, @name, @grp, @hp_max, @mp_max, @ac, @init, @atk_melee, @atk_ranged, @def, @move_feet, @reach, @ord, @alias, @intro_md, @more_md)`),
  classUpdate: db.prepare(`UPDATE class_defs SET name = @name, grp = @grp, hp_max = @hp_max, mp_max = @mp_max, ac = @ac, init = @init,
    atk_melee = @atk_melee, atk_ranged = @atk_ranged, def = @def, move_feet = @move_feet, reach = @reach, ord = @ord,
    alias = @alias, intro_md = @intro_md, more_md = @more_md, missing = 0 WHERE id = @id`),
  classMissing: db.prepare('UPDATE class_defs SET missing = 1 WHERE id = ?'),
  skills: db.prepare('SELECT * FROM skill_defs WHERE world_id = ? ORDER BY ord, id'),
  skillsOf: db.prepare('SELECT * FROM skill_defs WHERE world_id = ? AND source = ? ORDER BY ord, id'),
  skillCount: db.prepare("SELECT COUNT(*) AS n FROM skill_defs WHERE world_id = ? AND source = 'classlist'"),
  skill: db.prepare('SELECT * FROM skill_defs WHERE id = ?'),
  skillInsert: db.prepare(`INSERT INTO skill_defs (world_id, source, cls, slot, name, mp, hp, descr, level, ord, descr_md)
    VALUES (@world_id, @source, @cls, @slot, @name, @mp, @hp, @descr, @level, @ord, @descr_md)`),
  skillContent: db.prepare(`UPDATE skill_defs SET cls = @cls, slot = @slot, name = @name, mp = @mp, hp = @hp, descr = @descr, level = @level,
    ord = @ord, descr_md = @descr_md, missing = 0 WHERE id = @id`),
  extraCost: db.prepare('UPDATE skill_defs SET tier = ?, hp_pct = ?, hp_min = ?, ex_json = ? WHERE id = ?'),
  skillMissing: db.prepare('UPDATE skill_defs SET missing = 1 WHERE id = ?'),
  boosts: db.prepare('SELECT b.* FROM boost_defs b JOIN skill_defs s ON s.id = b.skill_id WHERE s.world_id = ? ORDER BY b.skill_id, b.ord, b.id'),
  boostsOf: db.prepare('SELECT * FROM boost_defs WHERE skill_id = ? ORDER BY ord, id'),
  boost: db.prepare('SELECT * FROM boost_defs WHERE id = ?'),
  boostInsert: db.prepare('INSERT INTO boost_defs (skill_id, ord, mp, repeatable, effect, effect_md, tier) VALUES (?, ?, ?, ?, ?, ?, ?)'),
  boostClear: db.prepare('DELETE FROM boost_defs WHERE skill_id = ?'),
  feats: db.prepare('SELECT f.* FROM feat_defs f JOIN skill_defs s ON s.id = f.skill_id WHERE s.world_id = ? ORDER BY f.skill_id, f.ord, f.id'),
  featsOf: db.prepare('SELECT * FROM feat_defs WHERE skill_id = ? ORDER BY ord, id'),
  featInsert: db.prepare('INSERT INTO feat_defs (skill_id, ord, level, effect, effect_md) VALUES (?, ?, ?, ?, ?)'),
  featClear: db.prepare('DELETE FROM feat_defs WHERE skill_id = ?'),
};

const lc = (s) => String(s ?? '').trim().toLowerCase();
const skillKey = (cls, name) => `${lc(cls)}/${lc(name)}`;
const numOrNull = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.trunc(Number(v)) : null);

// ===== Bentuk data untuk aplikasi (sama dengan bentuk lama rules.js) =====

function classOut(r) {
  return {
    name: r.name, group: r.grp, hpMax: r.hp_max, mpMax: r.mp_max, ac: r.ac, init: r.init,
    atkMelee: r.atk_melee, atkRanged: r.atk_ranged, def: r.def, moveFeet: r.move_feet, reach: r.reach,
  };
}
function skillOut(r) {
  return { tier: null, id: r.id, cls: r.cls, slot: r.slot, name: r.name, mp: r.mp, hp: r.hp, desc: r.descr, source: r.source };
}
/** Versi upgrade ("… Ex") sebuah Unlockable Skill: { name, level, tier, passive, hpPct, hpMin, desc, descMd } atau null. */
function exOf(r) {
  if (!r.ex_json) return null;
  try { return JSON.parse(r.ex_json); } catch { return null; }
}
function extraOut(r) {
  return { id: r.id, cls: r.cls, level: r.level_req ?? r.level, name: r.name, mp: r.mp, desc: r.descr, tier: null, rawTier: r.tier, passive: r.slot === 'Passive', hpPct: r.hp_pct, hpMin: r.hp_min, ex: exOf(r) };
}
const boostOut = (b) => ({ id: b.id, skill: b.skill_id, tier: b.tier, mp: b.mp, repeatable: !!b.repeatable, effect: b.effect });
const featOut = (f) => ({ skill: f.skill_id, level: f.level, effect: f.effect });

// ===== Spell Charge (pengganti MP) =====

/** Dunia ini memakai Spell Charge? = Class Lists-nya format baru: tidak ada class yang punya MP. */
function usesCharge(worldId) {
  const rows = q.classes.all(ruleWorld(worldId) ?? -1).filter((c) => !c.missing);
  return rows.length > 0 && rows.every((c) => !c.mp_max);
}
/**
 * Tier Charge yang dipakai skill, dari slot-nya: Passive/Cantrip = 0 (gratis), "Spell Tier N" = N, lainnya = 1 ("Default").
 * TODO(rules): menunggu Vnan — apakah spell "Tier 2" memakai Charge Tier 2, dan tier 26 spell yang belum ditulis.
 */
function tierOf(slot) {
  if (/^\s*(passive|cantrip)/i.test(slot || '')) return 0;
  const m = /^\s*spell\s*tier\s*([1-3])\b/i.exec(slot || '');
  return m ? Number(m[1]) : 1;
}
/** Tier Charge yang dipakai Uptier. Boost lama tanpa tier = satu tier di atas skill-nya. */
const upTierOf = (boost, skillTier) => boost.tier ?? Math.min(3, (skillTier || 0) + 1);

// ===== Baca (dengan cache per dunia; dikosongkan setiap kali isi berubah) =====

const cache = new Map();
function clearCache() { cache.clear(); metaCache.clear(); }

/** Dunia pertama (data lama, Class Lists). */
function firstWorldId() {
  return stmt.worldAll.all()[0]?.id ?? null;
}

/**
 * Dunia yang class/skill-nya dipakai dunia ini. Dunia tanpa class sendiri (belum punya Class Lists)
 * sementara memakai class dunia pertama, seperti sebelum tahap 3.
 */
function ruleWorld(worldId) {
  if (worldId != null && q.classCount.get(worldId).n > 0) return worldId;
  return firstWorldId();
}

/**
 * Semua class/skill/boost/feat/Extra Skill untuk dunia ini (data lengkap, DM-ONLY karena ada Extra Skill).
 * Skill yang hilang dari sumber (missing) tidak ikut.
 */
function bundle(worldId) {
  const w = ruleWorld(worldId);
  if (w == null) return { classes: {}, skills: [], boosts: [], feats: [], extraSkills: [] };
  const own = worldId ?? w;
  if (cache.has(own)) return cache.get(own);
  const rows = rowsFor(own).filter((s) => !s.missing);
  const live = new Set(rows.filter((s) => s.source !== 'extra').map((s) => s.id));
  const boosts = own === w ? q.boosts.all(w) : [...q.boosts.all(w), ...q.boosts.all(own)];
  const feats = own === w ? q.feats.all(w) : [...q.feats.all(w), ...q.feats.all(own)];
  const b = {
    classes: Object.fromEntries(q.classes.all(w).filter((c) => !c.missing).map((c) => [c.name, classOut(c)])),
    skills: rows.filter((s) => s.source !== 'extra').map(skillOut),
    boosts: boosts.filter((x) => live.has(x.skill_id)).map(boostOut),
    feats: feats.filter((x) => live.has(x.skill_id)).map(featOut),
    extraSkills: rows.filter((s) => s.source === 'extra').map(extraOut), // DM-ONLY
  };
  b.charge = usesCharge(w);
  if (b.charge) { // tier terisi = tampilan & Cast memakai Charge; MP lama tidak dipakai
    const tiers = new Map(b.skills.map((s) => [s.id, tierOf(s.slot)]));
    b.skills = b.skills.map((s) => ({ ...s, tier: tiers.get(s.id), mp: 0 }));
    b.boosts = b.boosts.map((x) => ({ ...x, tier: upTierOf(x, tiers.get(x.skill)), mp: 0, repeatable: false }));
    b.extraSkills = b.extraSkills.map((x) => ({ ...x, tier: x.rawTier ?? (x.passive ? 0 : 1), mp: 0 }));
  }
  cache.set(own, b);
  return b;
}

/**
 * Baris skill untuk dunia ini: skill Class Lists & Extra Skill dari dunia aturannya (ruleWorld)
 * + skill buatan DM milik dunia ini sendiri. Termasuk yang hilang (missing). Urut: class, sumber, urutan note.
 */
function rowsFor(worldId) {
  const w = ruleWorld(worldId);
  if (w == null) return [];
  const own = worldId ?? w;
  const clsOrd = new Map(q.classes.all(w).map((c, i) => [lc(c.name), i]));
  const srcOrd = { classlist: 0, manual: 1, extra: 2 };
  const rows = [...q.skills.all(w).filter((s) => s.source !== 'manual'), ...q.skillsOf.all(own, 'manual')];
  const co = (s) => (s.cls ? clsOrd.get(lc(s.cls)) ?? 999 : 1000);
  return rows.sort((a, b) => co(a) - co(b) || srcOrd[a.source] - srcOrd[b.source] || a.ord - b.ord || a.id - b.id);
}

/**
 * Kolom milik tracker per skill (id → { levelReq, learnable, learnClasses, learnCost }) untuk dunia ini.
 * levelReq = syarat level dari tracker, atau "Level Buka" sumbernya (Extra Skill).
 */
const metaCache = new Map();
function metaOf(worldId) {
  const own = worldId ?? ruleWorld(worldId);
  if (metaCache.has(own)) return metaCache.get(own);
  const m = new Map(rowsFor(own).filter((r) => !r.missing).map((r) => [r.id, {
    levelReq: r.level_req ?? r.level ?? null, learnable: !!r.learnable,
    learnClasses: String(r.learn_classes || '').split(',').map((x) => x.trim()).filter(Boolean), learnCost: r.learn_cost,
  }]));
  metaCache.set(own, m);
  return m;
}

/** Skill ini boleh dipakai/diedit dari dunia ini? */
function skillInWorld(row, worldId) {
  if (!row) return false;
  return row.source === 'manual' ? row.world_id === (worldId ?? ruleWorld(worldId)) : row.world_id === ruleWorld(worldId);
}

/** Skill (bukan Extra Skill, bukan yang hilang) menurut id. */
function getSkill(id) {
  const r = q.skill.get(Number(id));
  return r && !r.missing && r.source !== 'extra' ? { ...skillOut(r), worldId: r.world_id } : null;
}

function getBoost(id) {
  const b = q.boost.get(Number(id));
  return b ? boostOut(b) : null;
}

/** Cari skill menurut class + nama (untuk uji & penanda wiki). */
function findSkill(worldId, cls, name) {
  return bundle(worldId).skills.find((s) => lc(s.cls) === lc(cls) && lc(s.name) === lc(name)) || null;
}

// ===== Tulis: isi dari sumber =====

/** Ringkasan perubahan untuk log DM (per dunia → setiap campaign di dunia itu). */
function logChanges(worldId, actor, lines) {
  if (!lines.length) return;
  const text = lines.length > 12 ? `${lines.slice(0, 12).join('; ')}; … (+${lines.length - 12} lagi)` : lines.join('; ');
  for (const c of stmt.campOfWorld.all(worldId)) stmt.insertLog.run(c.id, null, actor, 'Skill diperbarui', text.slice(0, 1500));
}

/**
 * Tulis class/skill/boost/feat dari sumber 'classlist' ke dunia ini.
 * data = { classes, skills: [{cls, slot, name, mp, hp, desc}], boosts: [{skill: "Cls/Nama", mp, repeatable, effect}], feats: [{skill, level, effect}] }
 * @returns {string[]} daftar perubahan (kosong kalau sama)
 */
function importClassList(worldId, data, { actor = 'Class Lists' } = {}) {
  if (worldId == null || !data) return [];
  const changes = [];
  db.transaction(() => {
    const first = q.skillCount.get(worldId).n === 0 && q.classCount.get(worldId).n === 0; // isi awal: tidak dicatat
    // Class
    const oldCls = new Map(q.classes.all(worldId).map((c) => [lc(c.name), c]));
    const seenCls = new Set();
    (data.classes || []).forEach((c, ord) => {
      const row = {
        world_id: worldId, name: c.name, grp: c.group || '', hp_max: c.hpMax, mp_max: c.mpMax, ac: numOrNull(c.ac), init: numOrNull(c.init),
        atk_melee: numOrNull(c.atkMelee), atk_ranged: numOrNull(c.atkRanged), def: numOrNull(c.def), move_feet: numOrNull(c.moveFeet),
        reach: c.reach || '', ord, alias: c.alias || '', intro_md: c.introMd || '', more_md: c.moreMd || '',
      };
      const cur = oldCls.get(lc(c.name));
      seenCls.add(lc(c.name));
      if (!cur) { q.classInsert.run(row); if (!first) changes.push(`Class baru: ${c.name}`); return; }
      const same = cur.name === row.name && cur.grp === row.grp && cur.hp_max === row.hp_max && cur.mp_max === row.mp_max && cur.ac === row.ac &&
        cur.init === row.init && cur.atk_melee === row.atk_melee && cur.atk_ranged === row.atk_ranged && cur.def === row.def &&
        cur.move_feet === row.move_feet && cur.reach === row.reach && cur.ord === row.ord && !cur.missing &&
        cur.alias === row.alias && cur.intro_md === row.intro_md && cur.more_md === row.more_md;
      if (same) return;
      if (cur.hp_max !== row.hp_max || cur.mp_max !== row.mp_max) changes.push(`${c.name}: HP/MP max ${cur.hp_max}/${cur.mp_max} → ${row.hp_max}/${row.mp_max}`);
      else if (cur.missing) changes.push(`Class kembali: ${c.name}`);
      q.classUpdate.run({ ...row, id: cur.id });
    });
    for (const [k, cur] of oldCls) if (!seenCls.has(k) && !cur.missing) { q.classMissing.run(cur.id); changes.push(`Class hilang: ${cur.name}`); }

    // Skill + boost + feat
    const boostsBy = groupBy(data.boosts || [], (b) => lc(b.skill));
    const featsBy = groupBy(data.feats || [], (f) => lc(f.skill));
    const oldSk = new Map(q.skillsOf.all(worldId, 'classlist').map((s) => [skillKey(s.cls, s.name), s]));
    const seen = new Set();
    (data.skills || []).forEach((s, ord) => {
      const key = skillKey(s.cls, s.name);
      if (seen.has(key)) return; // nama kembar di class yang sama: yang pertama dipakai
      seen.add(key);
      const row = { world_id: worldId, source: 'classlist', cls: s.cls, slot: s.slot || '', name: s.name, mp: s.mp || 0, hp: s.hp || 0, descr: s.desc || '', level: null, ord,
        descr_md: s.descMd || '' };
      const bs = (boostsBy.get(key) || []).map((b) => ({ mp: b.mp, repeatable: b.repeatable ? 1 : 0, effect: b.effect || '', effect_md: b.effectMd || '', tier: b.tier ?? null }));
      const fs = (featsBy.get(key) || []).map((f) => ({ level: numOrNull(f.level), effect: f.effect || '', effect_md: f.effectMd || '' }));
      let cur = oldSk.get(key);
      if (!cur) {
        const id = q.skillInsert.run(row).lastInsertRowid;
        writeBoostsFeats(id, bs, fs);
        if (!first) changes.push(`Skill baru: ${s.cls}/${s.name}`);
        return;
      }
      const label = `${s.cls}/${s.name}`;
      if (cur.missing) changes.push(`Skill kembali: ${label}`);
      else {
        if (cur.mp !== row.mp || cur.hp !== row.hp) changes.push(`${label}: ${costText(cur)} → ${costText(row)}`);
        if (cur.slot !== row.slot) changes.push(`${label}: slot ${cur.slot} → ${row.slot}`);
        if (cur.descr !== row.descr) changes.push(`${label}: deskripsi diubah`);
      }
      if (cur.missing || cur.cls !== row.cls || cur.name !== row.name || cur.slot !== row.slot || cur.mp !== row.mp || cur.hp !== row.hp ||
        cur.descr !== row.descr || cur.ord !== row.ord || cur.descr_md !== row.descr_md) q.skillContent.run({ ...row, id: cur.id });
      const oldB = q.boostsOf.all(cur.id).map((b) => ({ mp: b.mp, repeatable: b.repeatable, effect: b.effect, effect_md: b.effect_md, tier: b.tier }));
      const oldF = q.featsOf.all(cur.id).map((f) => ({ level: f.level, effect: f.effect, effect_md: f.effect_md }));
      const bChanged = JSON.stringify(oldB) !== JSON.stringify(bs);
      const fChanged = JSON.stringify(oldF) !== JSON.stringify(fs);
      if (bChanged || fChanged) {
        // Boost diganti hanya kalau berubah, supaya id Boost tetap sama selama isi note tidak berubah.
        if (bChanged) { q.boostClear.run(cur.id); bs.forEach((b, i) => q.boostInsert.run(cur.id, i, b.mp, b.repeatable, b.effect, b.effect_md, b.tier)); }
        if (fChanged) { q.featClear.run(cur.id); fs.forEach((f, i) => q.featInsert.run(cur.id, i, f.level, f.effect, f.effect_md)); }
        // Hanya format (markdown) yang berubah → tidak dicatat di log DM.
        const plainSame = (a, b) => JSON.stringify(a.map(({ effect_md: _, ...x }) => x)) === JSON.stringify(b.map(({ effect_md: _, ...x }) => x));
        if (!cur.missing && plainSame(oldB, bs) && plainSame(oldF, fs)) return;
        if (!cur.missing) changes.push(`${label}: ${[bChanged && 'boost', fChanged && 'feat'].filter(Boolean).join(' & ')} diubah`);
      }
    });
    for (const [k, cur] of oldSk) if (!seen.has(k) && !cur.missing) { q.skillMissing.run(cur.id); changes.push(`Skill hilang: ${cur.cls}/${cur.name}`); }
    logChanges(worldId, actor, changes);
  })();
  clearCache();
  return changes;
}

/**
 * Tulis Extra Skill (DM-ONLY) dari tab ExtraSkill Sheet. list = [{cls, level, name, mp, desc}]
 * Level Buka dari Sheet = isi sumber (kolom "level"); syarat level milik tracker (level_req) tidak ditimpa.
 */
function importExtra(worldId, list, actor = 'Sheet ExtraSkill') {
  if (worldId == null || !Array.isArray(list)) return [];
  const changes = [];
  db.transaction(() => {
    const first = q.skillsOf.all(worldId, 'extra').length === 0;
    const old = new Map(q.skillsOf.all(worldId, 'extra').map((s) => [skillKey(s.cls, s.name), s]));
    const seen = new Set();
    list.forEach((x, ord) => {
      const key = skillKey(x.cls, x.name);
      if (seen.has(key)) return;
      seen.add(key);
      const row = { world_id: worldId, source: 'extra', cls: x.cls, slot: x.passive ? 'Passive' : 'Extra Skill', name: x.name, mp: x.mp || 0, hp: 0, descr: x.desc || '', level: numOrNull(x.level), ord, descr_md: x.descMd || '' };
      const cost = [x.tier ?? null, x.hpPct ?? null, x.hpMin ?? null, x.ex ? JSON.stringify(x.ex) : ''];
      const cur = old.get(key);
      if (!cur) { q.extraCost.run(...cost, q.skillInsert.run(row).lastInsertRowid); if (!first) changes.push(`Unlockable Skill baru: ${x.cls}/${x.name}`); return; }
      q.extraCost.run(...cost, cur.id);
      if (cur.missing || cur.cls !== row.cls || cur.name !== row.name || cur.slot !== row.slot || cur.mp !== row.mp || cur.descr !== row.descr || cur.descr_md !== row.descr_md || cur.level !== row.level || cur.ord !== row.ord) {
        if (!cur.missing && cur.mp !== row.mp) changes.push(`Unlockable Skill ${x.cls}/${x.name}: ${cur.mp} → ${row.mp} MP`);
        q.skillContent.run({ ...row, id: cur.id });
      }
    });
    for (const [k, cur] of old) if (!seen.has(k) && !cur.missing) { q.skillMissing.run(cur.id); changes.push(`Unlockable Skill hilang: ${cur.cls}/${cur.name}`); }
    logChanges(worldId, actor, changes);
  })();
  clearCache();
  return changes;
}

function writeBoostsFeats(skillId, bs, fs) {
  bs.forEach((b, i) => q.boostInsert.run(skillId, i, b.mp, b.repeatable, b.effect, b.effect_md || '', b.tier ?? null));
  fs.forEach((f, i) => q.featInsert.run(skillId, i, f.level, f.effect, f.effect_md || ''));
}

const costText = (s) => [s.mp && `${s.mp} MP`, s.hp && `${s.hp} HP`].filter(Boolean).join(' + ') || '0 MP';

function groupBy(list, keyOf) {
  const m = new Map();
  for (const x of list) { const k = keyOf(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  return m;
}

/** Unlockable Skill satu class di dunia ini, untuk wiki (tanpa yang hilang dari sumber). Terbuka untuk semua orang (keputusan DM 2026-12-26). */
function extrasOf(worldId, cls) {
  const w = ruleWorld(worldId);
  if (w == null) return [];
  const charge = usesCharge(w);
  return q.skillsOf.all(w, 'extra').filter((r) => !r.missing && r.cls === cls)
    .map((r) => ({ id: r.id, name: r.name, passive: r.slot === 'Passive', mp: charge ? 0 : r.mp, tier: charge && !r.hp_pct ? r.tier ?? (r.slot === 'Passive' ? 0 : 1) : null, hpPct: r.hp_pct, hp: r.hp, level: r.level_req ?? r.level, desc: r.descr, descMd: r.descr_md, ex: exOf(r) }));
}

/**
 * Class yang "Tampil untuk: DM saja" (kv classlist_hidden = { <id dokumen>: nama }, ditulis classlist-source.js): Set nama.
 * Pemain & tamu tidak menerima apa pun tentang class ini (wiki, skill, logo, daftar pelajari).
 */
function hiddenClasses(worldId) {
  if (ruleWorld(worldId) !== firstWorldId()) return new Set(); // Class Lists = dunia pertama
  return new Set(Object.values(JSON.parse(kvHidden.get()?.value || '{}')));
}
const kvHidden = db.prepare("SELECT value FROM kv WHERE key = 'classlist_hidden'");

/** Dunia ini sudah punya class/skill dari sumber? */
function hasClassData(worldId) {
  return worldId != null && (q.classCount.get(worldId).n > 0 || q.skillCount.get(worldId).n > 0);
}

module.exports = {
  CLASS_ROLES, rolesOf, setClassRoles, exOf, usesCharge, tierOf, upTierOf,
  q, rowsFor, skillInWorld, lc, metaOf,
  bundle, getSkill, getBoost, findSkill, ruleWorld, firstWorldId, hasClassData,
  importClassList, importExtra, clearCache, extrasOf, hiddenClasses,
};
