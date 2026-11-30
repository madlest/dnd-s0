// wiki-edit-api.js — API editor wiki di tracker (TODO 9 tahap B): isi halaman di database + riwayat versi.
//
//   GET  /api/wiki-src/:id            isi markdown halaman untuk editor
//   POST /api/wiki-save               { id, title, body, base }  → versi baru (base ≠ versi sekarang = 409 bentrok)
//   POST /api/wiki-preview            { id?, body }               → HTML seperti halaman wiki (tampilan DM)
//   GET  /api/wiki-history/:id        daftar versi;  /api/wiki-history/:id/:version = isi satu versi
//   POST /api/wiki-restore            { id, version, base }       → kembalikan ke versi lama (jadi versi baru)
//   POST /api/wiki-move               { id } | { all: true }       → pindahkan isi note HackMD ke tracker (sekali)
//   POST /api/wiki-new                { title, folder }            → halaman tracker baru (kosong)
//   GET  /api/wiki-links              tujuan link [[…]] untuk saran di editor
//   POST /api/wiki-draft              { id, title, body, base }   → simpan draf (belum terbit);  POST /api/wiki-draft-delete { id }
//   GET  /api/wiki-style/:id          gaya (CSS) halaman + gaya dunia;  POST /api/wiki-style { id, page, world } = simpan
//
// Hanya penyunting (DM; Admin di tahap B4) — dicek di setiap request lewat editorOf().
// id = id alamat halaman (/wiki#<id>), sama seperti /api/wiki/:id.
const express = require('express');
const wiki = require('./wiki');
const wikiDb = require('./wiki-db');
const { DefError } = require('./defs');
const { noteWithoutExtra } = require('./classlist-export');
const { ClassListError } = require('./classlist-source');
const skills = require('./skills');
const wikiStyle = require('./wiki-style');
const { db } = require('./db');

// Draf (2026-11-30): tulisan yang disimpan tapi BELUM terbit — pemain tetap melihat versi terakhir; Class Lists: class/skill
// belum berubah. Satu draf per dokumen (doc = page:<id> / classlist:<dunia>, sama dengan riwayat). Terbit (Simpan) = draf dihapus.
db.exec(`
  CREATE TABLE IF NOT EXISTS wiki_drafts (
    doc        TEXT PRIMARY KEY,
    title      TEXT NOT NULL DEFAULT '',
    body       TEXT NOT NULL,
    base       INTEGER NOT NULL DEFAULT 0,  -- versi terbit saat draf dibuat (beda = halaman sudah berubah sesudahnya)
    author     TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);
const qd = {
  get: db.prepare('SELECT * FROM wiki_drafts WHERE doc = ?'),
  put: db.prepare(`INSERT INTO wiki_drafts (doc, title, body, base, author) VALUES (@doc, @title, @body, @base, @author)
    ON CONFLICT (doc) DO UPDATE SET title = excluded.title, body = excluded.body, base = excluded.base, author = excluded.author, updated_at = datetime('now')`),
  del: db.prepare('DELETE FROM wiki_drafts WHERE doc = ?'),
};
const draftOut = (r) => (r ? { title: r.title, body: r.body, base: r.base, author: r.author, at: r.updated_at } : null);

/**
 * @param {object} deps
 * @param {import('express').Express} deps.app
 * @param {(req, res) => ({ user, viewer, author } | null)} deps.editorOf penyunting + penonton wiki-nya, atau null (sudah dibalas)
 * @param {(worldId: number) => void} deps.changed dipanggil setelah isi berubah (kirim ulang state DM)
 */
function mount({ app, editorOf, changed, classList = () => null }) {
  const big = express.json({ limit: '1mb' }); // isi halaman bisa panjang (Class Lists ± 100 KB)

  // ===== Class Lists (tahap B2): id "classlist", atau note di daftar wiki yang link-nya = note Class Lists =====
  // Class Lists = aturan dunia pertama; hanya penyunting dunia itu (Admin: semua) yang boleh.
  const clOf = (viewer, id) => {
    const src = classList();
    if (!src) return null;
    const meta = id === 'classlist' ? null : wikiDb.list(viewer.worldId).find((x) => x.noteId === String(id));
    if (id !== 'classlist' && !wiki.isClassListNote(meta)) return null;
    if (!viewer.admin && viewer.worldId !== skills.firstWorldId()) throw new DefError('Class Lists milik dunia pertama; edit dari campaign dunia itu.');
    return src;
  };
  const clFail = (err) => (err instanceof ClassListError ? new DefError(err.message) : err);

  const pageOf = (viewer, id) => {
    const p = wikiDb.list(viewer.worldId).find((x) => x.noteId === String(id) && (viewer.admin || x.campaignId == null || x.campaignId === viewer.campaignId));
    if (!p) throw new DefError('Catatan ini tidak ada di daftar wiki (atau bukan halaman yang bisa diedit).');
    return p;
  };
  const fail = (res, err) => {
    if (err instanceof wikiDb.ConflictError) return res.status(409).json({ error: err.message, current: err.current });
    if (err instanceof DefError) return res.status(400).json({ error: err.message });
    console.error(err);
    return res.status(500).json({ error: 'Terjadi kesalahan di server.' });
  };
  /** Bungkus handler: cek penyunting, tanpa cache, galat → JSON. */
  const route = (fn) => async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ed = editorOf(req, res);
    if (!ed) return;
    try { await fn(req, res, ed); } catch (err) { fail(res, err); }
  };

  app.get('/api/wiki-src/:id', route((req, res, { viewer }) => {
    const cl = clOf(viewer, req.params.id);
    if (cl) {
      const d = cl.doc();
      return res.json({ id: 'classlist', kind: 'classlist', title: 'Class Lists', body: d.owned ? d.text : '', stored: d.owned, version: d.version,
        updatedBy: d.updatedBy || '', updatedAt: d.updatedAt || null, hackmd: d.url.replace(/\/download$/, ''), counts: cl.status().counts, warnings: cl.status().warnings,
        draft: d.owned ? draftOut(qd.get.get(cl.docKey())) : null });
    }
    const p = pageOf(viewer, req.params.id);
    const src = wikiDb.source(viewer.worldId, p.id);
    res.json({ id: p.noteId, title: src.title, body: src.body ?? '', stored: src.stored, version: src.version,
      folder: src.folder, visibility: src.visibility, campaign: src.campaign || null, updatedBy: src.updatedBy, updatedAt: src.updatedAt, hackmd: src.links[0] || null,
      draft: src.stored ? draftOut(qd.get.get(wikiDb.pageDoc(p.id))) : null });
  }));

  // ===== Draf =====
  app.post('/api/wiki-draft', big, route((req, res, { viewer, author }) => {
    const b = req.body || {};
    const id = String(b.id || '');
    const cl = clOf(viewer, id);
    if (cl ? !cl.owned() : !pageOf(viewer, id).stored) throw new DefError('Note ini masih di HackMD. Tekan "Pindahkan ke tracker" dulu.');
    const body = String(b.body ?? '');
    if (body.length > 500000) throw new DefError('Isi terlalu panjang.');
    const title = String(b.title ?? '').trim().slice(0, 80);
    qd.put.run({ doc: docOf(viewer, id), title, body, base: Number.parseInt(b.base, 10) || 0, author });
    res.json({ ok: true, draft: draftOut(qd.get.get(docOf(viewer, id))) });
  }));
  app.post('/api/wiki-draft-delete', route((req, res, { viewer }) => {
    qd.del.run(docOf(viewer, String((req.body || {}).id || '')));
    res.json({ ok: true });
  }));

  app.post('/api/wiki-save', big, route((req, res, { viewer, author }) => {
    const b = req.body || {};
    const cl = clOf(viewer, b.id);
    if (cl) {
      if (!cl.owned()) throw new DefError('Class Lists masih di HackMD. Tekan "Pindahkan ke tracker" dulu.');
      let r;
      try { r = cl.saveText(b.body, { base: b.base, author, force: !!b.force }); } catch (err) { throw clFail(err); }
      qd.del.run(cl.docKey()); // terbit → draf tidak diperlukan lagi
      res.json({ ok: true, ...r, warnings: r.warnings.slice(0, 50) });
      if (!r.unchanged) changed(viewer.worldId);
      return;
    }
    const p = pageOf(viewer, b.id);
    if (!p.stored) throw new DefError('Note ini masih di HackMD. Tekan "Pindahkan ke tracker" dulu.');
    const r = wikiDb.saveBody(viewer.worldId, p.id, { title: b.title, body: b.body, base: b.base }, author);
    qd.del.run(wikiDb.pageDoc(p.id)); // terbit → draf tidak diperlukan lagi
    res.json({ ok: true, ...r });
    if (!r.unchanged) changed(viewer.worldId);
  }));

  app.post('/api/wiki-preview', big, route((req, res, { viewer }) => {
    const b = req.body || {};
    const body = String(b.body ?? '');
    if (body.length > 500000) throw new DefError('Isi terlalu panjang.');
    const map = new Map();
    for (const p of wikiDb.pagesFor(viewer)) for (const a of p.aliases || []) map.set(a, p.noteId);
    const out = wiki.render(body, { map, self: b.id ? String(b.id) : null }, wiki.renderView(viewer));
    const result = { html: out.html, toc: out.toc, unresolved: out.unresolved, tags: wiki.parseTags(body) };
    const cl = b.id ? clOf(viewer, String(b.id)) : null;
    // Gaya: yang sedang diketik di panel Gaya (b.style = { page, world }, diperiksa, tidak disimpan) atau yang tersimpan.
    if (b.style && typeof b.style === 'object') {
      try { result.css = [wikiStyle.clean(b.style.world, 'Gaya dunia'), wikiStyle.clean(b.style.page, 'Gaya halaman')].filter(Boolean).map((c) => wikiStyle.scope(c)).join('\n'); } catch (err) { result.cssError = err.message; result.css = ''; }
    } else if (b.id) result.css = wikiStyle.cssFor(viewer.worldId, styleOf(viewer, String(b.id)));
    if (cl) { // hasil baca class/skill (tanpa menyimpan) supaya salah format terlihat sebelum Simpan
      try { const { data, warnings } = cl.check(body, { force: true }); result.parse = { counts: { classes: data.classes.length, skills: data.skills.length, boosts: data.boosts.length, feats: data.feats.length }, warnings: warnings.slice(0, 50) }; } catch (err) { result.parse = { error: err.message }; }
    }
    res.json(result);
  }));

  /** Gaya halaman tersimpan (Class Lists: kv; halaman tracker: kolom style_css). */
  function styleOf(viewer, id) {
    if (clOf(viewer, id)) return wikiStyle.getClassList();
    const p = wikiDb.list(viewer.worldId).find((x) => x.noteId === id);
    return p ? wikiStyle.getPage(viewer.worldId, p.noteId) : '';
  }
  app.get('/api/wiki-style/:id', route((req, res, { viewer }) => {
    const id = String(req.params.id);
    if (!clOf(viewer, id)) pageOf(viewer, id);
    res.json({ page: styleOf(viewer, id), world: wikiStyle.getWorld(viewer.worldId) });
  }));
  app.post('/api/wiki-style', route((req, res, { viewer }) => {
    const b = req.body || {};
    const id = String(b.id || '');
    const cl = clOf(viewer, id);
    // Periksa keduanya dulu (galat = tidak ada yang tersimpan).
    const page = wikiStyle.clean(b.page, 'Gaya halaman');
    const world = b.world === undefined ? null : wikiStyle.clean(b.world, 'Gaya dunia');
    if (cl) wikiStyle.setClassList(page);
    else wikiStyle.setPage(viewer.worldId, pageOf(viewer, id).noteId, page);
    if (world !== null) wikiStyle.setWorld(viewer.worldId, world);
    res.json({ ok: true, css: wikiStyle.cssFor(viewer.worldId, page) });
    changed(viewer.worldId);
  }));
  /** Class Lists baru dipindah: blok <style> di dalamnya → kolom Gaya (versi baru tanpa <style>). */
  function moveClassListStyle(cl, author) {
    const { body, css } = wikiStyle.splitStyle(cl.doc().text);
    if (!css) return;
    try { wikiStyle.setClassList(css); } catch { return; } // CSS tidak lolos pemeriksaan → biarkan di isi (tetap tidak tampil)
    cl.saveText(body, { base: cl.version(), author, note: 'Gaya <style> dipindah ke kolom Gaya', force: true });
  }

  const docOf = (viewer, id) => { const cl = clOf(viewer, id); return cl ? cl.docKey() : wikiDb.pageDoc(pageOf(viewer, id).id); };
  app.get('/api/wiki-history/:id', route((req, res, { viewer }) => {
    res.json({ versions: wikiDb.history(docOf(viewer, req.params.id)) });
  }));
  app.get('/api/wiki-history/:id/:version', route((req, res, { viewer }) => {
    const r = wikiDb.revision(docOf(viewer, req.params.id), req.params.version);
    if (!r) throw new DefError('Versi itu tidak ada.');
    res.json({ version: r.version, title: r.title, body: r.body, author: r.author, note: r.note, at: r.created_at });
  }));
  app.post('/api/wiki-restore', route((req, res, { viewer, author }) => {
    const b = req.body || {};
    const cl = clOf(viewer, b.id);
    if (cl) {
      const rev = wikiDb.revision(cl.docKey(), b.version);
      if (!rev) throw new DefError('Versi itu tidak ada.');
      let r;
      try { r = cl.saveText(rev.body, { base: b.base, author, note: `Dikembalikan ke versi ${rev.version}`, force: true }); } catch (err) { throw clFail(err); }
      res.json({ ok: true, ...r });
      changed(viewer.worldId);
      return;
    }
    const p = pageOf(viewer, b.id);
    const r = wikiDb.restore(viewer.worldId, p.id, b.version, b.base, author);
    res.json({ ok: true, ...r });
    changed(viewer.worldId);
  }));

  // Pindahkan isi note HackMD ke tracker: diambil sekali (versi terbaru), bagian Extra Skill dibuang (spoiler, tidak
  // boleh ada di wiki), lalu jadi versi 1. Link HackMD-nya tetap disimpan sebagai alias (link lama tetap mengarah ke sini).
  app.post('/api/wiki-move', route(async (req, res, { viewer, author }) => {
    const b = req.body || {};
    const cl = !b.all && clOf(viewer, String(b.id));
    if (cl) {
      try { await cl.moveToTracker(author); moveClassListStyle(cl, author); } catch (err) { throw clFail(err); }
      changed(viewer.worldId);
      return res.json({ ok: true, moved: ['Class Lists'], errors: [], message: 'Class Lists dipindah ke tracker.' });
    }
    const list = b.all ? wikiDb.list(viewer.worldId).filter((p) => !p.stored && p.src && (viewer.admin || p.campaignId == null || p.campaignId === viewer.campaignId)) : [pageOf(viewer, b.id)];
    const done = [];
    const errors = [];
    for (const p of list) {
      if (p.stored) { errors.push(`${p.title}: sudah di tracker.`); continue; }
      if (wiki.isClassListNote(p)) { // note Class Lists → pindahkan Class Lists (aturan), bukan sebagai halaman biasa
        const src = classList();
        if (src.owned()) continue;
        try { clOf(viewer, p.noteId); await src.moveToTracker(author); moveClassListStyle(src, author); done.push(p.title); } catch (err) { errors.push(`${p.title}: ${err.message}`); }
        continue;
      }
      try {
        // Blok <style> di note → kolom Gaya halaman (kalau lolos pemeriksaan), isi markdown tanpa <style>.
        let { body: text, css } = wikiStyle.splitStyle(noteWithoutExtra(await wiki.fetchFresh(p)));
        if (css) { try { wikiStyle.clean(css); } catch { text = noteWithoutExtra(await wiki.fetchFresh(p)); css = ''; } }
        wikiDb.saveBody(viewer.worldId, p.id, { title: p.title, body: text, base: p.version, note: 'Dipindah dari HackMD' }, author);
        if (css) wikiStyle.setPage(viewer.worldId, p.noteId, css);
        done.push(p.title);
      } catch (err) {
        if (err instanceof wikiDb.ConflictError) errors.push(`${p.title}: sedang diubah, coba lagi.`);
        else errors.push(`${p.title}: ${err.message}`);
      }
    }
    if (done.length) changed(viewer.worldId);
    if (!b.all && errors.length) return res.status(400).json({ error: errors[0] });
    res.json({ ok: true, moved: done, errors, message: done.length ? `Dipindah ke tracker: ${done.join(', ')}.` : 'Tidak ada note yang dipindah.' });
  }));

  // Kembali membaca Class Lists dari HackMD (darurat; riwayat di tracker tetap ada).
  app.post('/api/classlist-hackmd', route(async (req, res, { viewer }) => {
    const cl = clOf(viewer, 'classlist');
    if (!cl) throw new DefError('Class Lists tidak dipakai di server ini.');
    try { await cl.backToHackmd(); } catch (err) { throw clFail(err); }
    changed(viewer.worldId);
    res.json({ ok: true, message: 'Class Lists dibaca lagi dari HackMD.' });
  }));

  app.post('/api/wiki-new', route((req, res, { viewer }) => {
    const b = req.body || {};
    const r = wikiDb.save(viewer.worldId, { title: b.title, folder: b.folder || '', linksText: '', campaignId: '', visibility: 'semua' }, null);
    const p = wikiDb.list(viewer.worldId).find((x) => x.id === r.id);
    res.json({ ok: true, id: p.noteId });
    changed(viewer.worldId);
  }));

  app.get('/api/wiki-links', route((req, res, { viewer }) => {
    // Nama yang sama di dua jenis: tulis jenisnya ([[status:Stun]]); skill kembar antar-class: "Nama (Class)".
    const all = wiki.linkTargets(viewer);
    const count = new Map();
    for (const t of all) count.set(t.name.toLowerCase(), (count.get(t.name.toLowerCase()) || 0) + 1);
    const skillCount = new Map();
    for (const t of all) if (t.kind === 'skill') skillCount.set(t.name.toLowerCase(), (skillCount.get(t.name.toLowerCase()) || 0) + 1);
    res.json({ links: all.map((t) => {
      const name = t.kind === 'skill' && skillCount.get(t.name.toLowerCase()) > 1 ? `${t.name} (${t.detail})` : t.name;
      const ref = count.get(t.name.toLowerCase()) > 1 || t.kind !== 'halaman' && /[:#|]/.test(t.name) ? `${t.kind}:${name}` : name;
      return { label: name, kind: t.kind === 'skill' && t.detail ? `skill · ${t.detail}` : t.kind, ref };
    }) });
  }));
}

module.exports = { mount };
