// char-skills.js — skill yang MENEMPEL ke karakter (tahap 3c docs/rencana-database.md).
//
// Skill milik karakter = semua skill class-nya (otomatis, kecuali yang ditandai "Bisa dipelajari")
//                      + skill yang diberikan DM / dipelajari (tabel char_skills), termasuk Extra Skill.
// Terkunci kalau: DM mengunci untuk karakter ini, atau level karakter < syarat level (DM bisa membuka lebih awal).
// Pemain hanya menerima skill miliknya sendiri (dihitung di server) — Unlockable Skill di kartu juga hanya milik sendiri (daftar lengkapnya di wiki).
const { db, stmt, worldOf } = require('./db');
const skills = require('./skills');
const skillEdit = require('./skill-edit');
const upgrades = require('./char-upgrades');

db.exec(`
  CREATE TABLE IF NOT EXISTS char_skills (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    char_id    TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    skill_id   INTEGER NOT NULL REFERENCES skill_defs(id) ON DELETE CASCADE,
    origin     TEXT NOT NULL CHECK (origin IN ('dm', 'learn')), -- diberikan DM / dipelajari dengan skill point
    cost_paid  INTEGER NOT NULL DEFAULT 0,                       -- skill point yang dibayar (untuk respec)
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (char_id, skill_id)
  );
  CREATE TABLE IF NOT EXISTS char_skill_locks (
    char_id  TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    skill_id INTEGER NOT NULL REFERENCES skill_defs(id) ON DELETE CASCADE,
    state    TEXT NOT NULL CHECK (state IN ('locked', 'open')),  -- DM mengunci / membuka (mengalahkan syarat level)
    PRIMARY KEY (char_id, skill_id)
  );
`);

// Skill point (diberikan DM; TODO(rules): poin otomatis per level) & permintaan "Pelajari skill" (pemain → DM menyetujui).
if (!db.prepare('PRAGMA table_info(characters)').all().some((c) => c.name === 'skill_points')) {
  db.exec('ALTER TABLE characters ADD COLUMN skill_points INTEGER NOT NULL DEFAULT 0');
}
// Urutan skill di kartu (JSON [skill id, ...]); diatur pemain/DM. Skill yang tidak ada di daftar → di belakang, urutan bawaan.
if (!db.prepare('PRAGMA table_info(characters)').all().some((c) => c.name === 'skill_order')) {
  db.exec("ALTER TABLE characters ADD COLUMN skill_order TEXT NOT NULL DEFAULT ''");
}
db.exec(`
  CREATE TABLE IF NOT EXISTS skill_requests (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id INTEGER NOT NULL,
    char_id     TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    skill_ids   TEXT NOT NULL,                 -- JSON [id, ...]
    names       TEXT NOT NULL DEFAULT '',      -- nama skill saat diminta (untuk riwayat walau skill dihapus)
    cost        INTEGER NOT NULL,
    note        TEXT NOT NULL DEFAULT '',
    state       TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'approved', 'rejected', 'cancelled')),
    dm_note     TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    resolved_at TEXT
  );
`);

const q = {
  setOrder: db.prepare('UPDATE characters SET skill_order = ? WHERE id = ?'),
  setPoints: db.prepare(`UPDATE characters SET skill_points = ?, updated_at = datetime('now') WHERE id = ?`),
  reqInsert: db.prepare('INSERT INTO skill_requests (campaign_id, char_id, skill_ids, names, cost, note) VALUES (?, ?, ?, ?, ?, ?)'),
  reqGet: db.prepare('SELECT * FROM skill_requests WHERE id = ?'),
  reqPendingOf: db.prepare("SELECT * FROM skill_requests WHERE char_id = ? AND state = 'pending'"),
  reqPending: db.prepare("SELECT * FROM skill_requests WHERE campaign_id = ? AND state = 'pending' ORDER BY id"),
  reqOfChar: db.prepare('SELECT * FROM skill_requests WHERE char_id = ? ORDER BY id DESC LIMIT 5'),
  reqResolve: db.prepare("UPDATE skill_requests SET state = ?, dm_note = ?, resolved_at = datetime('now') WHERE id = ?"),
  owned: db.prepare('SELECT * FROM char_skills WHERE char_id = ? ORDER BY id'),
  ownedOne: db.prepare('SELECT * FROM char_skills WHERE char_id = ? AND skill_id = ?'),
  grant: db.prepare('INSERT INTO char_skills (char_id, skill_id, origin, cost_paid) VALUES (?, ?, ?, ?)'),
  revoke: db.prepare('DELETE FROM char_skills WHERE char_id = ? AND skill_id = ?'),
  locks: db.prepare('SELECT skill_id, state FROM char_skill_locks WHERE char_id = ?'),
  lockSet: db.prepare(`INSERT INTO char_skill_locks (char_id, skill_id, state) VALUES (?, ?, ?)
    ON CONFLICT (char_id, skill_id) DO UPDATE SET state = excluded.state`),
  lockDel: db.prepare('DELETE FROM char_skill_locks WHERE char_id = ? AND skill_id = ?'),
  setLevel: db.prepare(`UPDATE characters SET level = ?, updated_at = datetime('now') WHERE id = ?`),
};

// "Sambungkan" skill yang hilang → pemilikan & kunci karakter ikut pindah ke skill tujuan.
skillEdit.relinkHooks.push((from, to) => {
  db.prepare('UPDATE OR IGNORE char_skills SET skill_id = ? WHERE skill_id = ?').run(to, from);
  db.prepare('UPDATE OR IGNORE char_skill_locks SET skill_id = ? WHERE skill_id = ?').run(to, from);
});

const SLOT_ORDER = ['Passive', 'Cantrip 1', 'Cantrip 2', 'Spell Tier 1', 'Spell Tier 2', 'Spell Tier 3', 'Lainnya', 'Extra Skill'];
const slotRank = (s) => { const i = SLOT_ORDER.indexOf(s); return i < 0 ? 6 : i; };

/**
 * Versi upgrade untuk kartu pemiliknya. taken = sudah diambil; levelOk = level karakter cukup; active = bisa dipakai saat Cast.
 * (Skill dasar pasti sudah dimiliki: tanpa itu skill ini tidak ada di viewFor.)
 */
const exOut = (ex, taken, level, locked) => (ex ? { taken: !!taken, levelOk: !ex.level || level >= ex.level, active: !!taken && !locked && (!ex.level || level >= ex.level),
  name: ex.name, level: ex.level, tier: ex.tier, passive: ex.passive, hpPct: ex.hpPct, hpMin: ex.hpMin, desc: ex.desc } : null);

/**
 * Skill milik karakter ini, siap dikirim ke kartunya.
 * @returns {{ cls, skills: object[], boosts: object[], feats: object[] }}
 *   skill: { id, cls, slot, name, mp, hp, desc, source, origin: 'class'|'dm'|'learn', levelReq, locked, lockBy: 'dm'|'level'|null, lockOverride }
 */
function viewFor(ch) {
  const w = worldOf(ch.campaign_id);
  const b = skills.bundle(w);
  const meta = skills.metaOf(w); // id → { levelReq, learnable }
  const locks = new Map(q.locks.all(ch.id).map((r) => [r.skill_id, r.state]));
  const byId = new Map([...b.skills, ...b.extraSkills.map((x) => ({ ...x, slot: x.passive ? 'Passive' : 'Extra Skill', hp: 0, source: 'extra' }))].map((s) => [s.id, s]));
  const ups = upgrades.forChar(ch.id); // upgrade milik karakter ini saja
  const out = new Map();
  for (const s of b.skills) {
    if (s.cls === ch.class && !meta.get(s.id)?.learnable) out.set(s.id, { s, origin: 'class', costPaid: 0 });
  }
  for (const r of q.owned.all(ch.id)) {
    const s = byId.get(r.skill_id);
    if (s && !out.has(s.id)) out.set(s.id, { s, origin: r.origin, costPaid: r.cost_paid });
  }
  const list = [...out.values()].map(({ s, origin, costPaid }) => {
    const levelReq = meta.get(s.id)?.levelReq ?? null;
    const override = locks.get(s.id) || null;
    const byLevel = levelReq != null && ch.level < levelReq;
    const locked = override === 'locked' || (override !== 'open' && byLevel);
    return {
      id: s.id, cls: s.cls, slot: s.slot, name: s.name, tier: s.tier ?? null, mp: s.mp, hp: s.hp || 0, desc: s.desc, source: s.source, origin,
      costPaid, levelReq, locked, lockBy: !locked ? null : override === 'locked' ? 'dm' : 'level', lockOverride: override,
      hpPct: s.hpPct ?? null, hpMin: s.hpMin ?? null, ex: exOut(s.ex, ups.get(s.id)?.ex, ch.level, locked), featKey: ups.get(s.id)?.featKey ?? null, upgrades: ups.get(s.id)?.custom ?? [],
    };
  }).sort((a, c) => (a.origin === 'class' ? 0 : 1) - (c.origin === 'class' ? 0 : 1) || slotRank(a.slot) - slotRank(c.slot));
  // Urutan pilihan pemain/DM (yang tidak tercantum tetap di belakang dengan urutan bawaan).
  let order = [];
  try { order = ch.skill_order ? JSON.parse(ch.skill_order) : []; } catch { order = []; }
  if (order.length) {
    const pos = new Map(order.map((id, i) => [id, i]));
    const rank = (s) => (pos.has(s.id) ? pos.get(s.id) : order.length);
    list.sort((a, c) => rank(a) - rank(c)); // sort stabil: sisanya tetap urutan bawaan
  }
  const ids = new Set(list.map((s) => s.id));
  return {
    charge: !!b.charge, // Spell Charge (true) atau MP lama
    cls: b.classes[ch.class] || null,
    skills: list,
    boosts: b.boosts.filter((x) => ids.has(x.skill)),
    feats: b.feats.filter((x) => ids.has(x.skill)).map((x) => ({ ...x, keys: upgrades.featKeys(x.effect) })),
  };
}

/**
 * Skill yang BISA DIPELAJARI karakter ini (mode "Pelajari skill"): ditandai DM "bisa dipelajari", belum dimiliki,
 * class pelajar kosong / berisi class karakter.
 * Bisa dikirim ke pemain (bukan rahasia: DM sendiri yang menandainya).
 */
function learnableFor(ch) {
  const w = worldOf(ch.campaign_id);
  const b = skills.bundle(w);
  const meta = skills.metaOf(w);
  const owned = new Set(viewFor(ch).skills.map((s) => s.id));
  const hidden = skills.hiddenClasses(w); // class "DM saja": skill-nya belum boleh terlihat
  const list = b.skills.filter((s) => {
    const m = meta.get(s.id);
    return m && m.learnable && !hidden.has(s.cls) && !owned.has(s.id) && (!m.learnClasses.length || m.learnClasses.includes(ch.class));
  });
  // Extra/Unlockable Skill: hanya yang DM centang "bisa dipelajari", untuk class-nya sendiri (atau class pelajar yang diisi DM).
  for (const x of b.extraSkills) {
    const m = meta.get(x.id);
    if (m && m.learnable && !hidden.has(x.cls) && !owned.has(x.id) && (m.learnClasses.length ? m.learnClasses.includes(ch.class) : x.cls === ch.class)) list.push({ ...x, slot: x.passive ? 'Passive' : 'Extra Skill', hp: 0 });
  }
  return list.map((s) => {
    const m = meta.get(s.id);
    return {
      id: s.id, cls: s.cls, slot: s.slot, name: s.name, tier: s.tier ?? null, mp: s.mp, hp: s.hp, hpPct: s.hpPct ?? null, hpMin: s.hpMin ?? null, ex: s.ex ? { ...exOut(s.ex, false, ch.level, false), taken: undefined } : null, desc: s.desc, cost: m.learnCost, levelReq: m.levelReq, // ex.taken tidak dikirim = skill dasarnya belum dimiliki
      levelOk: m.levelReq == null || ch.level >= m.levelReq,
      boosts: b.boosts.filter((x) => x.skill === s.id).map((x) => (x.tier ? `(Tier ${x.tier}) ${x.effect}` : `(${x.repeatable ? 'Per ' : '+'}${x.mp} MP) ${x.effect}`)),
      feats: b.feats.filter((x) => x.skill === s.id).map((x) => `${x.level ? `Level ${x.level}: ` : ''}${x.effect}`),
    };
  });
}

/** Permintaan skill → bentuk untuk tampilan. */
function requestOut(r) {
  return { id: r.id, charId: r.char_id, skillIds: JSON.parse(r.skill_ids), names: r.names, cost: r.cost, note: r.note, state: r.state, dmNote: r.dm_note, createdAt: r.created_at };
}

/** Skill milik karakter (atau null). */
function ownedSkill(ch, skillId) {
  return viewFor(ch).skills.find((s) => s.id === Number(skillId)) || null;
}

/** Skill yang ada di dunia karakter ini (termasuk Extra Skill), atau null. */
function worldSkill(ch, skillId) {
  const w = worldOf(ch.campaign_id);
  const b = skills.bundle(w);
  const id = Number(skillId);
  const s = b.skills.find((x) => x.id === id);
  if (s) return { ...s, levelReq: skills.metaOf(w).get(id)?.levelReq ?? null };
  const x = b.extraSkills.find((e) => e.id === id);
  return x ? { ...x, source: 'extra', slot: 'Extra Skill', levelReq: skills.metaOf(w).get(id)?.levelReq ?? null } : null;
}

module.exports = { q, viewFor, ownedSkill, worldSkill, learnableFor, requestOut, stmt };
