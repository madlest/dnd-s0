// extra-spoiler.js — Extra Skill di halaman class wiki, di balik konfirmasi spoiler (keputusan pemilik repo/DM 2026-12-05).
//
// Pemain melihat kotak "Extra Skill (spoiler)" di halaman class. Setelah ia menekan "Ya, tampilkan", server mencatat
// (karakter, class) di extra_spoiler_acks. Sejak itu Extra Skill class itu SELALU terbuka untuk karakter tersebut
// (ia sudah menerima konsekuensinya); class lain tetap tertutup. Sebelum konfirmasi, nama & isi Extra Skill
// TIDAK PERNAH dikirim (HTML, daftar isi, indeks pencarian semuanya dibangun dari halaman versi penonton).
// DM/Admin melihat semua + siapa saja yang sudah membuka. Extra Skill yang DM centang "Tampilkan di wiki" (wiki_public)
// tetap terbuka untuk semua tanpa konfirmasi. Tamu wiki (tanpa login): konfirmasi hanya di cookie browsernya (server.js).
const { db, stmt } = require('./db');
const skills = require('./skills');

db.exec(`
  CREATE TABLE IF NOT EXISTS extra_spoiler_acks (
    char_id    TEXT NOT NULL,
    cls        TEXT NOT NULL,            -- nama class (Warrior, …)
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (char_id, cls)
  );
`);

const q = {
  has: db.prepare('SELECT 1 FROM extra_spoiler_acks WHERE char_id = ? AND cls = ?'),
  add: db.prepare('INSERT OR IGNORE INTO extra_spoiler_acks (char_id, cls) VALUES (?, ?)'),
  ofClass: db.prepare(`SELECT a.char_id, c.char_name FROM extra_spoiler_acks a JOIN characters c ON c.id = a.char_id
    WHERE a.cls = ? AND c.campaign_id = ? ORDER BY a.created_at`),
  delChar: db.prepare('DELETE FROM extra_spoiler_acks WHERE char_id = ?'),
};

class SpoilerError extends Error {}

/** Extra Skill satu class di dunia ini (tanpa yang hilang dari sumber). */
function extrasOf(worldId, cls) {
  const w = skills.ruleWorld(worldId);
  if (w == null) return [];
  const charge = skills.usesCharge(w);
  return skills.q.skillsOf.all(w, 'extra').filter((r) => !r.missing && r.cls === cls)
    .map((r) => ({ id: r.id, name: r.name, mp: charge ? 0 : r.mp, tier: charge && !r.hp_pct ? r.tier ?? (r.slot === 'Passive' ? 0 : 1) : null, hpPct: r.hp_pct, hp: r.hp, level: r.level_req ?? r.level, desc: r.descr, descMd: r.descr_md, pub: !!r.wiki_public, ex: skills.exOf(r) }));
}

/** Penonton ini sudah membuka spoiler Extra Skill class itu? (DM/Admin selalu.) */
const opened = (viewer, cls) => !!viewer.dm || (viewer.guest ? !!viewer.spoilers && viewer.spoilers.has(cls)
  : viewer.charId != null && !!q.has.get(viewer.charId, cls));

/** Karakter campaign DM ini yang sudah membuka (untuk catatan DM di halaman class). */
const openedBy = (campaignId, cls) => (campaignId == null ? [] : q.ofClass.all(cls, campaignId).map((r) => r.char_name || r.char_id));

/**
 * Pemain mengonfirmasi spoiler. Hanya karakter sendiri, class harus punya Extra Skill di dunianya.
 * @returns {{ added: boolean }} added = baru dicatat (false = sudah pernah)
 */
function confirm(viewer, cls, charName) {
  if (viewer.dm || viewer.viewAs || viewer.charId == null) throw new SpoilerError('Hanya pemain yang perlu mengonfirmasi spoiler.');
  const name = String(cls || '').trim();
  if (!extrasOf(viewer.worldId, name).length) throw new SpoilerError('Class ini tidak punya Extra Skill.');
  const added = q.add.run(viewer.charId, name).changes > 0;
  if (added) stmt.insertLog.run(viewer.campaignId, null, charName || viewer.charId, 'Buka spoiler Extra Skill', name); // log DM saja
  return { added };
}

module.exports = { q, extrasOf, opened, openedBy, confirm, SpoilerError };
