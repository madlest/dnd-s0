// wiki-images.js — gambar yang diunggah DM/Admin, disimpan di database (pilihan pemilik repo 2026-12-26: ikut cadangan mingguan).
// Sekarang hanya logo class (kind 'class', name = nama class) di kartu Kompendium → Class; kolom kind disiapkan untuk jenis lain.
//
// Browser mengecilkan gambar dulu (wiki-page.js), server memeriksa isi berkasnya: hanya PNG/JPEG/WebP (SVG ditolak: bisa berisi skrip).
// Gambar milik dunia; dunia yang memakai class dari dunia lain (skills.ruleWorld) dan belum punya logo sendiri memakai logo dunia itu.
const crypto = require('crypto');
const express = require('express');
const { db, stmt } = require('./db');
const skills = require('./skills');

db.exec(`
  CREATE TABLE IF NOT EXISTS wiki_images (
    world_id   INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    kind       TEXT NOT NULL,            -- class
    name       TEXT NOT NULL,            -- nama class
    mime       TEXT NOT NULL,
    data       BLOB NOT NULL,
    hash       TEXT NOT NULL,            -- ganti gambar = alamat baru (browser tidak memakai yang lama)
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_by TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (world_id, kind, name)
  );
`);
const q = {
  list: db.prepare('SELECT name, hash FROM wiki_images WHERE world_id = ? AND kind = ?'),
  one: db.prepare('SELECT mime, data, hash FROM wiki_images WHERE world_id = ? AND kind = ? AND name = ?'),
  set: db.prepare(`INSERT INTO wiki_images (world_id, kind, name, mime, data, hash, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (world_id, kind, name) DO UPDATE SET mime = excluded.mime, data = excluded.data, hash = excluded.hash, updated_by = excluded.updated_by, updated_at = datetime('now')`),
  del: db.prepare('DELETE FROM wiki_images WHERE world_id = ? AND kind = ? AND name = ?'),
};
const MAX = 400 * 1024;

/** Jenis gambar dari isi berkasnya (bukan dari nama / Content-Type), atau null. */
function mimeOf(b) {
  if (b.length > 24 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 24 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 24 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** Logo class untuk dunia ini: Map nama → { url, own } (own = milik dunia ini sendiri, bukan warisan). */
function classLogos(worldId) {
  const m = new Map();
  if (worldId == null) return m;
  const base = skills.ruleWorld(worldId);
  for (const w of base != null && base !== worldId ? [base, worldId] : [worldId]) {
    for (const r of q.list.all(w, 'class')) m.set(r.name, { url: `/api/class-logo?cls=${encodeURIComponent(r.name)}&v=${r.hash}`, own: w === worldId });
  }
  return m;
}

/** @param {{ app, viewerOf: (req, res) => object|null, editorOf: (req, res) => object|null, changed: () => void }} deps */
function mount({ app, viewerOf, editorOf, changed }) {
  app.get('/api/class-logo', (req, res) => {
    const viewer = viewerOf(req, res);
    if (!viewer) return;
    const cls = String(req.query.cls || '');
    if (!viewer.dm && skills.hiddenClasses(viewer.worldId).has(cls)) return res.status(404).json({ error: 'Class ini belum punya logo.' });
    const r = q.one.get(viewer.worldId, 'class', cls) || q.one.get(skills.ruleWorld(viewer.worldId), 'class', cls);
    if (!r) return res.status(404).json({ error: 'Class ini belum punya logo.' });
    res.setHeader('Content-Type', r.mime);
    res.setHeader('Cache-Control', req.query.v === r.hash ? 'private, max-age=31536000, immutable' : 'private, no-cache');
    res.end(r.data);
  });

  /** Class yang ada di dunia penyunting ini, atau null (sudah dibalas). */
  const target = (req, res) => {
    const e = editorOf(req, res);
    if (!e) return null;
    const cls = String(req.query.cls || '');
    const w = skills.ruleWorld(e.viewer.worldId);
    if (w == null || !skills.q.classes.all(w).some((c) => !c.missing && c.name === cls)) { res.status(404).json({ error: 'Class tidak ditemukan.' }); return null; }
    return { ...e, cls };
  };
  const log = (t, action) => { if (t.viewer.campaignId != null) stmt.insertLog.run(t.viewer.campaignId, null, t.author, action, t.cls); changed(); };

  // Hak akses diperiksa SEBELUM isi berkas dibaca.
  app.post('/api/class-logo', (req, res, next) => { const t = target(req, res); if (t) { req.logo = t; next(); } },
    express.raw({ type: () => true, limit: MAX }), (req, res) => {
      const t = req.logo;
      const mime = Buffer.isBuffer(req.body) ? mimeOf(req.body) : null;
      if (!mime) return res.status(400).json({ error: 'Berkas ini bukan gambar PNG, JPG, atau WebP.' });
      q.set.run(t.viewer.worldId, 'class', t.cls, mime, req.body, crypto.createHash('sha256').update(req.body).digest('hex').slice(0, 16), t.author);
      log(t, 'Logo class diganti');
      res.json({ ok: true });
    }, (err, req, res, next) => (err.type === 'entity.too.large' ? res.status(413).json({ error: `Gambar terlalu besar (maks. ${MAX / 1024} KB).` }) : next(err)));

  app.post('/api/class-logo-remove', (req, res) => {
    const t = target(req, res);
    if (!t) return;
    if (!q.del.run(t.viewer.worldId, 'class', t.cls).changes) return res.status(404).json({ error: 'Class ini belum punya logo sendiri.' });
    log(t, 'Logo class dihapus');
    res.json({ ok: true });
  });
}

module.exports = { mount, classLogos };
