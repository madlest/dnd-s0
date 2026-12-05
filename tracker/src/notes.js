// notes.js — kotak "Catatan" (2026-12-05, keputusan pemilik repo): catatan PRIBADI (pemain: per karakter; DM: per campaign)
// + satu catatan BERSAMA per campaign (semua pemain & DM membaca dan menulis). Realtime lewat Yjs (collab.js, namespace "/notes"),
// tersimpan otomatis. Tidak ikut "Batalkan aksi DM" (bukan aksi game) dan tidak disalin ke Sheet.
//
// Tabel notes: owner = 'shared' (bersama) | 'dm' (DM campaign itu) | 'c:<id karakter>' (pemain karakter itu).
// Dokumen Yjs = 'note:<campaign>:<owner>' (status Yjs di tabel wiki_ydocs bersama editor wiki).
// Catatan pribadi pemain TIDAK terlihat DM (juga di "Lihat sebagai pemain"); karakter "Dimainkan DM" = DM pemiliknya.
const { db, stmt } = require('./db');
require('./collab'); // tabel wiki_ydocs

db.exec(`
  CREATE TABLE IF NOT EXISTS notes (
    campaign_id INTEGER NOT NULL,
    owner       TEXT NOT NULL,
    body        TEXT NOT NULL DEFAULT '',
    updated_at  TEXT,
    updated_by  TEXT,
    PRIMARY KEY (campaign_id, owner)
  );
`);

const MAX = 20000; // huruf per catatan

const q = {
  get: db.prepare('SELECT * FROM notes WHERE campaign_id = ? AND owner = ?'),
  put: db.prepare(`INSERT INTO notes (campaign_id, owner, body, updated_at, updated_by) VALUES (?, ?, ?, datetime('now'), ?)
    ON CONFLICT (campaign_id, owner) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at, updated_by = excluded.updated_by`),
  delChar: db.prepare("DELETE FROM notes WHERE owner = 'c:' || ?"),
  delYdoc: db.prepare('DELETE FROM wiki_ydocs WHERE doc = ?'),
};

/**
 * Siapa yang membuka catatan (dari socket /notes). user = login; as = karakter yang dimainkan/dilihat DM (?as=K5).
 * Hasil: { campaignId, mine: owner pribadi | null, readOnly, author } atau null (tidak boleh).
 */
function who(user, as, viewOnly) {
  if (!user || user.campaign_id == null) return null;
  if (user.role === 'Pemain') {
    const ch = stmt.getChar.get(user.char_id);
    if (!ch || ch.archived) return null;
    return { campaignId: ch.campaign_id, mine: `c:${ch.id}`, readOnly: false, author: ch.char_name || ch.id };
  }
  if (user.role !== 'DM') return null;
  if (as) {
    const ch = stmt.getChar.get(String(as));
    if (!ch || ch.campaign_id !== user.campaign_id) return null;
    // "Lihat sebagai pemain": hanya membaca catatan bersama; catatan pribadi pemain tetap rahasia.
    if (viewOnly) return { campaignId: ch.campaign_id, mine: null, readOnly: true, author: 'DM' };
    // Memainkan karakter: catatan pribadi karakter hanya kalau karakter itu memang "Dimainkan DM".
    return { campaignId: ch.campaign_id, mine: ch.dm_played ? `c:${ch.id}` : null, readOnly: false, author: 'DM' };
  }
  return { campaignId: user.campaign_id, mine: 'dm', readOnly: false, author: 'DM' };
}

/** Dokumen untuk id dari browser: 'shared' (bersama) atau 'mine' (pribadi). Galat = tidak boleh. */
function resolve(w, id) {
  let owner;
  if (id === 'shared') owner = 'shared';
  else if (id === 'mine' && w.mine) owner = w.mine;
  else throw new Error('Catatan ini tidak bisa dibuka.');
  const cid = w.campaignId;
  return {
    key: `note:${cid}:${owner}`,
    adapter: {
      text: () => (q.get.get(cid, owner) || { body: '' }).body,
      publish(text, author) {
        q.put.run(cid, owner, text.slice(0, MAX), author || '');
        return text.length > MAX ? { error: `Catatan terlalu panjang (maks. ${MAX.toLocaleString('id-ID')} huruf). Bagian akhirnya tidak tersimpan.` } : {};
      },
    },
  };
}

/** Karakter dihapus permanen → catatan pribadinya ikut dihapus. */
function charDeleted(charId, campaignId) {
  q.delChar.run(charId);
  q.delYdoc.run(`note:${campaignId}:c:${charId}`);
}

/** Untuk uji. */
const get = (campaignId, owner) => q.get.get(campaignId, owner) || null;

module.exports = { who, resolve, charDeleted, get, MAX };
