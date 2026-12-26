// char-upgrades.js — upgrade skill yang MENEMPEL ke satu karakter (2026-12-21, opsi A pilihan pemilik repo).
//   feat   : Key Feat yang aktif ('A' / 'B' / …); teksnya selalu dari Class Lists. Satu Key per skill (TODO(rules): menunggu Vnan).
//   custom : upgrade bebas dari DM (teks), mis. hadiah quest.
//   ex     : versi upgrade ("… Ex") Unlockable Skill sudah diambil karakter ini. Syarat (keputusan pemilik repo 2026-12-26): skill dasarnya
//            sudah dimiliki + level cukup (actions.skillUpgrade). Skill dasar dicabut → ex ikut lepas (delEx).
// Uptier per karakter menyusul (aturan bukanya belum lengkap): tinggal menambah kind 'uptier' — sekarang semua Uptier terbuka.
// Isi skill aslinya tidak disalin, jadi tetap mengikuti Class Lists. Hanya DM yang mengubah; pemain melihat miliknya sendiri.
const { db } = require('./db');
const skillEdit = require('./skill-edit');

db.exec(`
  CREATE TABLE IF NOT EXISTS char_upgrades (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    char_id    TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    skill_id   INTEGER NOT NULL REFERENCES skill_defs(id) ON DELETE CASCADE,
    kind       TEXT NOT NULL,              -- feat / custom / ex
    key        TEXT NOT NULL DEFAULT '',   -- feat: huruf Key
    text       TEXT NOT NULL DEFAULT '',   -- custom: isi upgrade
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS char_upgrades_feat ON char_upgrades (char_id, skill_id) WHERE kind = 'feat';
`);
const q = {
  of: db.prepare('SELECT id, skill_id, kind, key, text FROM char_upgrades WHERE char_id = ? ORDER BY id'),
  one: db.prepare('SELECT * FROM char_upgrades WHERE id = ? AND char_id = ?'),
  count: db.prepare("SELECT COUNT(*) AS n FROM char_upgrades WHERE char_id = ? AND skill_id = ? AND kind = 'custom'"),
  add: db.prepare('INSERT INTO char_upgrades (char_id, skill_id, kind, key, text) VALUES (?, ?, ?, ?, ?)'),
  del: db.prepare('DELETE FROM char_upgrades WHERE id = ?'),
  delEx: db.prepare("DELETE FROM char_upgrades WHERE char_id = ? AND skill_id = ? AND kind = 'ex'"),
  delFeat: db.prepare("DELETE FROM char_upgrades WHERE char_id = ? AND skill_id = ? AND kind = 'feat'"),
};
// "Sambungkan" skill yang hilang (mis. ganti nama) → upgrade ikut pindah.
skillEdit.relinkHooks.push((from, to) => db.prepare('UPDATE OR IGNORE char_upgrades SET skill_id = ? WHERE skill_id = ?').run(to, from));

/** "- Key A (Nama): efek - Key B (Nama): efek" → [{ key, text }]; tanpa Key → []. */
function featKeys(effect) {
  return [...String(effect).matchAll(/Key\s+([A-Z])\b\s*([\s\S]*?)(?=\s*(?:[-*]\s*)?Key\s+[A-Z]\b\s*[(:]|$)/g)]
    .map((m) => ({ key: m[1], text: m[2].replace(/^\s*:\s*/, '').trim() }));
}

/** skill id → { featKey, custom: [{ id, text }] } untuk satu karakter. */
function forChar(charId) {
  const m = new Map();
  for (const r of q.of.all(charId)) {
    if (!m.has(r.skill_id)) m.set(r.skill_id, { featKey: null, custom: [], ex: false });
    if (r.kind === 'feat') m.get(r.skill_id).featKey = r.key;
    else if (r.kind === 'ex') m.get(r.skill_id).ex = true;
    else if (r.kind === 'custom') m.get(r.skill_id).custom.push({ id: r.id, text: r.text });
  }
  return m;
}
module.exports = { q, featKeys, forChar };
