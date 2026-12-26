// turn-effects.js — efek status per turn, SEMI-OTOMATIS (keputusan pemilik repo 2026-11-30):
// saat giliran pindah, status yang punya "Efek per turn" (status_defs.turn_effect, mis. "+5 HP; +1d4 HP") dan waktunya cocok
// (turn_timing 'awal' = saat giliran pemilik status mulai, 'akhir' = saat selesai) dicatat sebagai EFEK MENUNGGU di sini.
// DM menekan Terapkan (dadu: DM mengisi hasil lemparan) atau Lewati di panel Giliran. Semua DM-ONLY sampai diterapkan (log).
// TODO(rules): stack belum dihitung; efek di luar giliran (mis. rest) belum ada.
const { db, stmt } = require('./db');
const defs = require('./defs');

db.exec(`
  CREATE TABLE IF NOT EXISTS turn_effects (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id  INTEGER NOT NULL,
    encounter_id INTEGER,
    target_type  TEXT NOT NULL CHECK (target_type IN ('char', 'enemy')),
    target_id    TEXT NOT NULL,
    status       TEXT NOT NULL,
    effect       TEXT NOT NULL,   -- teks efek saat dicatat (mis. "+5 HP; +1d4 HP")
    timing       TEXT NOT NULL,   -- 'awal' / 'akhir'
    round        INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS turn_effects_camp ON turn_effects (campaign_id, id);
`);

const q = {
  add: db.prepare(`INSERT INTO turn_effects (campaign_id, encounter_id, target_type, target_id, status, effect, timing, round)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
  dup: db.prepare(`SELECT COUNT(*) AS n FROM turn_effects WHERE campaign_id = ? AND IFNULL(encounter_id, 0) = IFNULL(?, 0) AND target_type = ? AND target_id = ?
    AND status = ? AND timing = ? AND round = ?`),
  list: db.prepare('SELECT * FROM turn_effects WHERE campaign_id = ? ORDER BY id'),
  one: db.prepare('SELECT * FROM turn_effects WHERE id = ? AND campaign_id = ?'),
  del: db.prepare('DELETE FROM turn_effects WHERE id = ?'),
  delAll: db.prepare('DELETE FROM turn_effects WHERE campaign_id = ?'),
  enemy: db.prepare('SELECT * FROM enemies WHERE id = ?'),
};

/**
 * Catat efek menunggu untuk satu peserta giliran (dipanggil di encStart/encNext di dalam transaksi).
 * @param {object} enc encounter (campaign_id, id, round)
 * @param {object} part peserta { kind, ref_id }
 * @param {'awal'|'akhir'} timing
 * @param {number} round ronde saat efek terjadi
 */
function queue(enc, part, timing, round) {
  const worldId = defs.worldOfCampaign(enc.campaign_id);
  if (worldId == null) return 0;
  let n = 0;
  const seen = new Map(); // nama → berapa entri sudah dilihat (DoT yang sama bisa lebih dari satu, tiap entri punya efek sendiri)
  for (const st of stmt.statusFor.all(part.kind, String(part.ref_id))) {
    const def = defs.getStatus(worldId, st.status);
    if (!def || !def.turnEffect || def.turnTiming !== timing) continue;
    const key = [enc.campaign_id, enc.id, part.kind, String(part.ref_id), def.name, timing, round];
    if (!seen.has(def.name)) seen.set(def.name, { have: q.dup.get(...key).n, i: 0 });
    const s = seen.get(def.name);
    if (s.i++ < s.have) continue; // bolak-balik Sebelumnya/Berikutnya di ronde yang sama: tidak dobel
    q.add.run(enc.campaign_id, enc.id, part.kind, String(part.ref_id), def.name, def.turnEffect, timing, round);
    n++;
  }
  return n;
}

/** Nama & HP/MP target (null = target sudah tidak ada / diarsipkan). */
function targetOf(row) {
  if (row.target_type === 'char') {
    const c = stmt.getChar.get(row.target_id);
    if (!c || c.archived || c.campaign_id !== row.campaign_id) return null;
    return { name: c.char_name || c.id, hp: c.hp, hpMax: c.hp_max, mp: c.mp, mpMax: c.mp_max, char: c };
  }
  const e = q.enemy.get(Number(row.target_id));
  if (!e || e.campaign_id !== row.campaign_id) return null;
  return { name: e.name, hp: e.hp, hpMax: e.hp_max, mp: e.mp, mpMax: e.mp_max, enemy: e };
}

/** DM-ONLY: efek menunggu campaign ini (target yang sudah hilang dibuang). */
function pending(campaignId) {
  const out = [];
  for (const r of q.list.all(campaignId)) {
    const t = targetOf(r);
    if (!t) { q.del.run(r.id); continue; }
    const parts = defs.parseTurnEffect(r.effect).filter((p) => !p.bad);
    out.push({
      id: r.id, targetType: r.target_type, targetId: r.target_id, targetName: t.name, status: r.status, effect: r.effect,
      timing: r.timing, round: r.round, encounterId: r.encounter_id,
      // Masih terpasang? (status bisa sudah dilepas / habis — efek 'akhir' tetap boleh diterapkan)
      active: stmt.statusFor.all(r.target_type, r.target_id).some((s) => s.status.toLowerCase() === r.status.toLowerCase()),
      parts: parts.map((p) => ({ stat: p.stat, sign: p.sign, amount: p.amount ?? null, dice: p.dice || null })),
    });
  }
  return out;
}

module.exports = { queue, pending, targetOf, q };
