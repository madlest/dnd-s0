// char-skills.js — skill yang MENEMPEL ke karakter (tahap 3c docs/rencana-database.md).
//
// Skill milik karakter = semua skill class-nya (otomatis, kecuali yang ditandai "Bisa dipelajari")
//                      + skill yang diberikan DM / dipelajari (tabel char_skills), termasuk Extra Skill.
// Terkunci kalau: DM mengunci untuk karakter ini, atau level karakter < syarat level (DM bisa membuka lebih awal).
// Pemain hanya menerima skill miliknya sendiri (dihitung di server) — Extra Skill hanya terkirim ke pemiliknya.
const { db, stmt, worldOf } = require('./db');
const skills = require('./skills');
const skillEdit = require('./skill-edit');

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

const q = {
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
 * Skill milik karakter ini, siap dikirim ke kartunya.
 * @returns {{ cls, skills: object[], boosts: object[], feats: object[] }}
 *   skill: { id, cls, slot, name, mp, hp, desc, source, origin: 'class'|'dm'|'learn', levelReq, locked, lockBy: 'dm'|'level'|null, lockOverride }
 */
function viewFor(ch) {
  const w = worldOf(ch.campaign_id);
  const b = skills.bundle(w);
  const meta = skills.metaOf(w); // id → { levelReq, learnable }
  const locks = new Map(q.locks.all(ch.id).map((r) => [r.skill_id, r.state]));
  const byId = new Map([...b.skills, ...b.extraSkills.map((x) => ({ ...x, slot: 'Extra Skill', hp: 0, source: 'extra' }))].map((s) => [s.id, s]));
  const out = new Map();
  for (const s of b.skills) {
    if (s.cls === ch.class && !meta.get(s.id)?.learnable) out.set(s.id, { s, origin: 'class' });
  }
  for (const r of q.owned.all(ch.id)) {
    const s = byId.get(r.skill_id);
    if (s && !out.has(s.id)) out.set(s.id, { s, origin: r.origin });
  }
  const list = [...out.values()].map(({ s, origin }) => {
    const levelReq = meta.get(s.id)?.levelReq ?? null;
    const override = locks.get(s.id) || null;
    const byLevel = levelReq != null && ch.level < levelReq;
    const locked = override === 'locked' || (override !== 'open' && byLevel);
    return {
      id: s.id, cls: s.cls, slot: s.slot, name: s.name, mp: s.mp, hp: s.hp || 0, desc: s.desc, source: s.source, origin,
      levelReq, locked, lockBy: !locked ? null : override === 'locked' ? 'dm' : 'level', lockOverride: override,
    };
  }).sort((a, c) => (a.origin === 'class' ? 0 : 1) - (c.origin === 'class' ? 0 : 1) || slotRank(a.slot) - slotRank(c.slot));
  const ids = new Set(list.map((s) => s.id));
  return {
    cls: b.classes[ch.class] || null,
    skills: list,
    boosts: b.boosts.filter((x) => ids.has(x.skill)),
    feats: b.feats.filter((x) => ids.has(x.skill)),
  };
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

module.exports = { q, viewFor, ownedSkill, worldSkill, stmt };
