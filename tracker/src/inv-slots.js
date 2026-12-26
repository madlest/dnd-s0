// inv-slots.js — item box: inventori bersistem slot (keputusan pemilik repo 2026-12-26).
// Slot DIHITUNG dari jumlah item: tiap jenis item memakai ceil(jumlah / isi per slot) slot. Tidak ada tabel slot.
// Isi per slot mengikuti jenis tumpukan item (item_defs.stack_type); quest item & collectible punya tempat sendiri (di luar item box);
// uang ada di dompet. Kapasitas = slot dasar campaign (inv_slots, 0 = tanpa batas) + slot tambahan karakter (inv_extra; nanti dari backpack/pouch).
const { stmt } = require('./db');
const defs = require('./defs');

/** Kapasitas slot karakter; null = tanpa batas. */
function capOf(ch) {
  const camp = stmt.campGet.get(ch.campaign_id);
  return camp && camp.inv_slots > 0 ? camp.inv_slots + (ch.inv_extra || 0) : null;
}

/** Slot yang terpakai dari daftar [{ item, qty }]. */
function usedOf(worldId, rows) {
  const by = new Map(defs.items(worldId).map((i) => [i.name.toLowerCase(), i]));
  return rows.reduce((n, r) => {
    const stack = defs.stackOf(by.get(r.item.toLowerCase()));
    return n + (stack ? Math.ceil(r.qty / stack) : 0); // stack null = di luar item box
  }, 0);
}

/**
 * Boleh menyimpan isi inventori ini? changes = { namaItem: jumlah baru }.
 * Isi yang sudah terlanjur lebih dari kapasitas dibiarkan; yang ditolak hanya perubahan yang MENAMBAH slot terpakai.
 * @returns {null | { used, cap }} null = boleh; selain itu slot yang dibutuhkan & kapasitasnya
 */
function overflow(ch, changes) {
  const cap = capOf(ch);
  if (cap == null) return null;
  const w = defs.worldOfCampaign(ch.campaign_id);
  const now = stmt.invFor.all(ch.id);
  const next = new Map(now.map((r) => [r.item, r.qty]));
  for (const [item, qty] of Object.entries(changes)) next.set(item, qty);
  const used = usedOf(w, [...next].map(([item, qty]) => ({ item, qty })));
  return used > cap && used > usedOf(w, now) ? { used, cap } : null;
}

module.exports = { capOf, usedOf, overflow };
