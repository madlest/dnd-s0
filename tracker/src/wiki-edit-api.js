// wiki-edit-api.js — API editor wiki di tracker (TODO 9 tahap B): isi halaman di database + riwayat versi.
//
//   GET  /api/wiki-src/:id            isi markdown halaman untuk editor
//   POST /api/wiki-save               { id, title, body, base }  → versi baru (base ≠ versi sekarang = 409 bentrok)
//   POST /api/wiki-preview            { id?, body }               → HTML seperti halaman wiki (tampilan DM)
//   GET  /api/wiki-history/:id        daftar versi;  /api/wiki-history/:id/:version = isi satu versi
//   POST /api/wiki-restore            { id, version, base }       → kembalikan ke versi lama (jadi versi baru)
//   POST /api/wiki-move               { id } | { all: true }       → pindahkan isi note HackMD ke tracker (sekali)
//   POST /api/wiki-new                { title, folder, template? }  → halaman tracker baru (kosong / dari template)
//   GET  /api/wiki-templates          template halaman baru (bawaan + catatan di folder Template)
//   GET  /api/wiki-links              tujuan link [[…]] untuk saran di editor
//   GET  /api/wiki-tokens             saran {{…}} di editor: lore, daftar, keterangan item/status
//   POST /api/wiki-title              { id, title }               → ganti judul halaman tracker
//   POST /api/collab-apply            { id }                      → Class Lists: terapkan isi editor walau skill turun drastis ("Saya yakin")
//   POST /api/wiki-snapshot           { name }                    → "Simpan versi" seluruh wiki;  GET /api/wiki-snapshots[?id=halaman]
//   GET  /api/wiki-snapshot/:sid/:id  isi satu halaman di versi itu;  POST /api/wiki-snapshot-restore { sid, id? } (tanpa id = semua)
//   GET  /api/wiki-style/:id          gaya (CSS) halaman + gaya dunia;  POST /api/wiki-style { id, page, world } = simpan
//
// Hanya penyunting (DM; Admin di tahap B4) — dicek di setiap request lewat editorOf().
// id = id alamat halaman (/wiki#<id>), sama seperti /api/wiki/:id.
const express = require('express');
const wiki = require('./wiki');
const wikiDb = require('./wiki-db');
const { DefError } = require('./defs');
const { ClassListError } = require('./classlist-source');
const skills = require('./skills');
const wikiStyle = require('./wiki-style');
const { db } = require('./db');
const collab = require('./collab');
const templates = require('./wiki-templates');

// "Simpan versi" seluruh wiki (2026-11-30, kolaborasi realtime): isi terbit otomatis; versi = foto SEMUA halaman tracker,
// Class Lists, dan gaya dunia pada satu waktu, bernama. Bisa dilihat & dikembalikan per halaman atau seluruhnya.
db.exec(`
  CREATE TABLE IF NOT EXISTS wiki_snapshots (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    world_id   INTEGER NOT NULL,
    name       TEXT NOT NULL,
    author     TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS wiki_snapshot_items (
    snapshot_id INTEGER NOT NULL REFERENCES wiki_snapshots(id) ON DELETE CASCADE,
    doc         TEXT NOT NULL,      -- page:<id> / classlist:<dunia> / style:world
    title       TEXT NOT NULL DEFAULT '',
    body        TEXT NOT NULL DEFAULT '',
    css         TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (snapshot_id, doc)
  );
`);
const qs = {
  add: db.prepare('INSERT INTO wiki_snapshots (world_id, name, author) VALUES (?, ?, ?)'),
  item: db.prepare('INSERT INTO wiki_snapshot_items (snapshot_id, doc, title, body, css) VALUES (?, ?, ?, ?, ?)'),
  list: db.prepare(`SELECT s.id, s.name, s.author, s.created_at AS at, COUNT(i.doc) AS n FROM wiki_snapshots s
    LEFT JOIN wiki_snapshot_items i ON i.snapshot_id = s.id WHERE s.world_id = ? GROUP BY s.id ORDER BY s.id DESC LIMIT 200`),
  listDoc: db.prepare(`SELECT s.id, s.name, s.author, s.created_at AS at, length(i.body) AS size FROM wiki_snapshots s
    JOIN wiki_snapshot_items i ON i.snapshot_id = s.id AND i.doc = ? WHERE s.world_id = ? ORDER BY s.id DESC LIMIT 200`),
  one: db.prepare('SELECT * FROM wiki_snapshots WHERE id = ? AND world_id = ?'),
  items: db.prepare('SELECT * FROM wiki_snapshot_items WHERE snapshot_id = ?'),
  itemOne: db.prepare('SELECT * FROM wiki_snapshot_items WHERE snapshot_id = ? AND doc = ?'),
};

/**
 * @param {object} deps
 * @param {import('express').Express} deps.app
 * @param {(req, res) => ({ user, viewer, author } | null)} deps.editorOf penyunting + penonton wiki-nya, atau null (sudah dibalas)
 * @param {(worldId: number) => void} deps.changed dipanggil setelah isi berubah (kirim ulang state DM)
 */
function mount({ app, editorOf, changed, classList = () => null }) {
  let collabDocRef = null;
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

  app.get('/api/wiki-src/:id', route((req, res, { viewer, author }) => {
    const cl = clOf(viewer, req.params.id);
    if (cl) {
      const d = cl.doc();
      return res.json({ me: author, id: 'classlist', kind: 'classlist', title: 'Class Lists', body: d.owned ? d.text : '', stored: d.owned, version: d.version,
        updatedBy: d.updatedBy || '', updatedAt: d.updatedAt || null, hackmd: d.url.replace(/\/download$/, ''), counts: cl.status().counts, warnings: cl.status().warnings });
    }
    const p = pageOf(viewer, req.params.id);
    const src = wikiDb.source(viewer.worldId, p.id);
    res.json({ me: author, id: p.noteId, title: src.title, body: src.body ?? '', stored: src.stored, version: src.version,
      folder: src.folder, visibility: src.visibility, campaign: src.campaign || null, updatedBy: src.updatedBy, updatedAt: src.updatedAt, hackmd: src.links[0] || null });
  }));

  app.post('/api/wiki-save', big, route((req, res, { viewer, author }) => {
    const b = req.body || {};
    const cl = clOf(viewer, b.id);
    if (cl) {
      if (!cl.owned()) throw new DefError('Class Lists masih di HackMD. Tekan "Pindahkan ke tracker" dulu.');
      let r;
      try { r = cl.saveText(b.body, { base: b.base, author, force: !!b.force }); } catch (err) { throw clFail(err); }
      collab.external(cl.docKey(), String(b.body ?? '')); // editor yang terbuka ikut berubah
      res.json({ ok: true, ...r, warnings: r.warnings.slice(0, 50) });
      if (!r.unchanged) changed(viewer.worldId);
      return;
    }
    const p = pageOf(viewer, b.id);
    if (!p.stored) throw new DefError('Note ini masih di HackMD. Tekan "Pindahkan ke tracker" dulu.');
    const r = wikiDb.saveBody(viewer.worldId, p.id, { title: b.title, body: b.body, base: b.base }, author);
    collab.external(wikiDb.pageDoc(p.id), String(b.body ?? ''));
    res.json({ ok: true, ...r });
    if (!r.unchanged) changed(viewer.worldId);
  }));

  /** Hasil baca untuk satu class: jumlah skill class itu + peringatan di barisnya (nomor baris dihitung dari awal bagian). */
  function sectionParse(body, sec, data, extra, warnings) {
    const key = String(sec.key || '').toLowerCase();
    const mine = (x) => String(x.cls || x.class || '').toLowerCase() === key;
    const cls = data.classes.find((c) => c.name.toLowerCase() === key);
    const first = body.slice(0, sec.from).split('\n').length;
    const last = first + body.slice(sec.from, sec.to).split('\n').length - 1;
    const own = [];
    for (const w of warnings) {
      const m = /^baris (\d+): ([\s\S]*)$/.exec(w);
      if (m) { if (+m[1] >= first && +m[1] <= last) own.push(`baris ${+m[1] - first + 1}: ${m[2]}`); } else if (cls && w.toLowerCase().startsWith(key)) own.push(w);
    }
    return { section: true, found: !!cls, counts: { classes: cls ? 1 : 0, skills: data.skills.filter(mine).length, boosts: data.boosts.filter(mine).length, feats: data.feats.filter(mine).length, unlockables: extra.filter(mine).length }, warnings: own.slice(0, 50) };
  }
  app.post('/api/wiki-preview', big, route((req, res, { viewer }) => {
    const b = req.body || {};
    const body = String(b.body ?? '');
    if (body.length > 500000) throw new DefError('Isi terlalu panjang.');
    const map = wiki.aliasMap(wikiDb.pagesFor(viewer), viewer);
    // section { from, to, key }: editor sedang membuka satu bagian (satu class) → hanya bagian itu yang digambar & dilaporkan.
    const sec = b.section && Number.isInteger(b.section.from) && Number.isInteger(b.section.to) && b.section.from >= 0 && b.section.to >= b.section.from ? b.section : null;
    const shown = sec ? body.slice(sec.from, sec.to) : body;
    const out = wiki.render(shown, { map, self: b.id ? String(b.id) : null }, wiki.renderView(viewer));
    out.html = require('./wiki-data').markStatuses(out.html, viewer.worldId); // sama dengan halaman wiki
    const result = { html: out.html, toc: out.toc, unresolved: out.unresolved, tags: wiki.parseTags(shown) };
    const cl = b.id ? clOf(viewer, String(b.id)) : null;
    // Gaya: yang sedang diketik di panel Gaya (b.style = { page, world }, diperiksa, tidak disimpan) atau yang tersimpan.
    if (b.style && typeof b.style === 'object') {
      try { result.css = [wikiStyle.clean(b.style.world, 'Gaya dunia'), wikiStyle.clean(b.style.page, 'Gaya halaman')].filter(Boolean).map((c) => wikiStyle.scope(c)).join('\n'); } catch (err) { result.cssError = err.message; result.css = ''; }
    } else if (b.id) result.css = wikiStyle.cssFor(viewer.worldId, styleOf(viewer, String(b.id)));
    if (cl) { // hasil baca class/skill (tanpa menyimpan) supaya salah format terlihat sebelum Simpan
      try {
        const { data, extra, warnings } = cl.check(body, { force: true });
        if (sec) result.parse = sectionParse(body, sec, data, extra || [], warnings);
        else result.parse = { counts: { unlockables: extra ? extra.length : 0, classes: data.classes.length, skills: data.skills.length, boosts: data.boosts.length, feats: data.feats.length }, warnings: warnings.slice(0, 50) };
      } catch (err) { result.parse = { error: err.message }; }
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
    collab.external(cl.docKey(), body);
  }

  /** Komentar & bookmark note Class Lists → halaman class di Kompendium. */
  const merged = (viewer) => require('./wiki-notes').adoptMerged(viewer.worldId);

  // ===== Kolaborasi realtime (collab.js) =====
  /** Dokumen kolaborasi untuk id halaman: kunci + cara membaca & menerbitkan isinya. */
  function collabDoc(viewer, id) {
    const cl = clOf(viewer, id);
    if (cl) {
      if (!cl.owned()) throw new DefError('Class Lists masih di HackMD. Tekan "Pindahkan ke tracker" dulu.');
      return { key: cl.docKey(), adapter: { text: () => cl.doc().text, publish: (t, by, o = {}) => cl.saveLive(t, { author: by, force: !!o.force }) } };
    }
    const p = pageOf(viewer, id);
    if (!p.stored) throw new DefError('Note ini masih di HackMD. Tekan "Pindahkan ke tracker" dulu.');
    return { key: wikiDb.pageDoc(p.id), adapter: { text: () => wikiDb.source(viewer.worldId, p.id).body ?? '', publish: (t, by) => wikiDb.setLive(p.id, t, by) } };
  }
  collabDocRef = collabDoc;
  app.post('/api/wiki-title', route((req, res, { viewer }) => {
    const b = req.body || {};
    if (clOf(viewer, String(b.id))) throw new DefError('Judul Class Lists tetap.');
    const p = pageOf(viewer, String(b.id));
    const title = wikiDb.setTitle(viewer.worldId, p.id, b.title);
    res.json({ ok: true, title });
    changed(viewer.worldId);
  }));
  app.post('/api/collab-apply', route((req, res, { viewer }) => {
    const { key } = collabDoc(viewer, String((req.body || {}).id));
    const r = collab.flush(key, { force: true });
    if (!r) throw new DefError('Editor halaman ini tidak sedang terbuka.');
    if (r.error) throw new DefError(r.error);
    res.json({ ok: true });
  }));

  // ===== Simpan versi seluruh wiki =====
  /** Semua isi dunia ini sekarang: halaman tracker, Class Lists (kalau milik dunia ini & di tracker), gaya dunia. */
  function wikiItems(viewer) {
    const out = [];
    for (const p of wikiDb.list(viewer.worldId).filter((x) => x.stored)) {
      const src = wikiDb.source(viewer.worldId, p.id);
      out.push({ doc: wikiDb.pageDoc(p.id), title: src.title, body: src.body ?? '', css: wikiStyle.getPage(viewer.worldId, p.noteId) });
    }
    const cl = classList();
    if (cl && cl.owned() && viewer.worldId === skills.firstWorldId()) {
      out.push({ doc: cl.docKey(), title: 'Class Lists', body: cl.doc().text, css: wikiStyle.getClassList() });
    }
    out.push({ doc: 'style:world', title: 'Gaya dunia', body: '', css: wikiStyle.getWorld(viewer.worldId) });
    return out;
  }
  app.post('/api/wiki-snapshot', route((req, res, { viewer, author }) => {
    const name = String((req.body || {}).name || '').trim().slice(0, 80) || `Versi ${new Date().toLocaleString('id-ID', { timeZone: 'Asia/Makassar' })}`;
    collab.flushAll(); // ketikan terakhir ikut masuk
    const items = wikiItems(viewer);
    const id = db.transaction(() => {
      const sid = qs.add.run(viewer.worldId, name, String(author).slice(0, 60)).lastInsertRowid;
      for (const it of items) qs.item.run(sid, it.doc, it.title, it.body, it.css);
      return sid;
    })();
    res.json({ ok: true, id, name, count: items.length - 1, message: `Versi "${name}" disimpan (${items.length - 1} halaman).` });
  }));
  app.get('/api/wiki-snapshots', route((req, res, { viewer }) => {
    if (req.query.id) {
      const key = collabDoc(viewer, String(req.query.id)).key;
      return res.json({ versions: qs.listDoc.all(key, viewer.worldId) });
    }
    res.json({ versions: qs.list.all(viewer.worldId).map((v) => ({ ...v, n: Math.max(0, v.n - 1) })) });
  }));
  app.get('/api/wiki-snapshot/:sid/:id', route((req, res, { viewer }) => {
    if (!qs.one.get(Number(req.params.sid), viewer.worldId)) throw new DefError('Versi itu tidak ada.');
    const it = qs.itemOne.get(Number(req.params.sid), collabDoc(viewer, String(req.params.id)).key);
    if (!it) throw new DefError('Halaman ini belum ada di versi itu.');
    res.json({ title: it.title, body: it.body, css: it.css });
  }));
  /** Kembalikan satu item versi ke isi terbit sekarang (+ editor yang terbuka ikut berubah). */
  function restoreItem(viewer, it, author, label) {
    if (it.doc === 'style:world') { wikiStyle.setWorld(viewer.worldId, it.css); return true; }
    const cl = classList();
    if (cl && it.doc === cl.docKey()) {
      if (!cl.owned()) return false;
      cl.saveText(it.body, { base: cl.version(), author, note: `Dikembalikan ke versi wiki "${label}"`, force: true });
      wikiStyle.setClassList(it.css);
      collab.external(it.doc, it.body);
      return true;
    }
    const m = /^page:(\d+)$/.exec(it.doc);
    const p = m && wikiDb.list(viewer.worldId).find((x) => x.id === Number(m[1]));
    if (!p || !p.stored) return false; // halaman sudah dihapus / bukan milik dunia ini
    wikiDb.setLive(p.id, it.body, author);
    if (it.title) wikiDb.setTitle(viewer.worldId, p.id, it.title);
    wikiStyle.setPage(viewer.worldId, p.noteId, it.css);
    collab.external(it.doc, it.body);
    return true;
  }
  app.post('/api/wiki-snapshot-restore', route((req, res, { viewer, author }) => {
    const b = req.body || {};
    const snap = qs.one.get(Number(b.sid), viewer.worldId);
    if (!snap) throw new DefError('Versi itu tidak ada.');
    collab.flushAll();
    let items = qs.items.all(snap.id);
    if (b.id) {
      const key = collabDoc(viewer, String(b.id)).key;
      items = items.filter((x) => x.doc === key);
      if (!items.length) throw new DefError('Halaman ini belum ada di versi itu.');
    }
    let n = 0;
    for (const it of items) { try { if (restoreItem(viewer, it, author, snap.name) && it.doc !== 'style:world') n++; } catch (err) { throw clFail(err); } }
    changed(viewer.worldId);
    res.json({ ok: true, message: b.id ? `Halaman dikembalikan ke versi "${snap.name}".` : `${n} halaman dikembalikan ke versi "${snap.name}".` });
  }));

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
      collab.external(cl.docKey(), rev.body);
      res.json({ ok: true, ...r });
      changed(viewer.worldId);
      return;
    }
    const p = pageOf(viewer, b.id);
    const r = wikiDb.restore(viewer.worldId, p.id, b.version, b.base, author);
    collab.external(wikiDb.pageDoc(p.id), (wikiDb.revision(wikiDb.pageDoc(p.id), b.version) || {}).body);
    res.json({ ok: true, ...r });
    changed(viewer.worldId);
  }));

  // Pindahkan isi note HackMD ke tracker: diambil sekali (versi terbaru), lalu jadi versi 1
  // (Class Lists: lalu dilebur ke Kompendium → Class). Link HackMD-nya tetap disimpan sebagai alias (link lama tetap mengarah ke sini).
  app.post('/api/wiki-move', route(async (req, res, { viewer, author }) => {
    const b = req.body || {};
    const cl = !b.all && clOf(viewer, String(b.id));
    if (cl) {
      try { await cl.moveToTracker(author); moveClassListStyle(cl, author); merged(viewer); } catch (err) { throw clFail(err); }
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
        try { clOf(viewer, p.noteId); await src.moveToTracker(author); moveClassListStyle(src, author); merged(viewer); done.push(p.title); } catch (err) { errors.push(`${p.title}: ${err.message}`); }
        continue;
      }
      try {
        // Blok <style> di note → kolom Gaya halaman (kalau lolos pemeriksaan), isi markdown tanpa <style>.
        let { body: text, css } = wikiStyle.splitStyle(await wiki.fetchFresh(p));
        if (css) { try { wikiStyle.clean(css); } catch { text = await wiki.fetchFresh(p); css = ''; } }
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
    collab.external(cl.docKey(), cl.doc().text);
    res.json({ ok: true, message: 'Class Lists dibaca lagi dari HackMD.' });
  }));

  app.get('/api/wiki-templates', route((req, res, { viewer }) => { res.json({ templates: templates.list(viewer) }); }));
  app.post('/api/wiki-new', route((req, res, { viewer, author }) => {
    const b = req.body || {};
    // Template dicek dulu (judul dipakai untuk {{judul}}); halaman di folder Template otomatis "DM saja".
    const body = b.template ? templates.fill(viewer, b.template, String(b.title || '').trim()) : null;
    const visibility = templates.isTemplateFolder(b.folder) ? 'dm' : 'semua';
    const r = wikiDb.save(viewer.worldId, { title: b.title, folder: b.folder || '', linksText: '', campaignId: '', visibility }, null);
    const p = wikiDb.list(viewer.worldId).find((x) => x.id === r.id);
    if (body) wikiDb.saveBody(viewer.worldId, r.id, { title: p.title, body, base: 0, note: 'Dari template' }, author);
    res.json({ ok: true, id: p.noteId });
    changed(viewer.worldId);
  }));

  app.get('/api/wiki-links', route((req, res, { viewer }) => {
    // Nama yang sama di dua jenis: tulis jenisnya ([[status:Stun]]); skill kembar antar-class: "Nama (Class)".
    const all = wiki.linkTargets(viewer).filter((t) => !t.alias); // alias (judul lama) tidak ditawarkan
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
  app.get('/api/wiki-tokens', route((req, res, { viewer }) => {
    const defs = require('./defs');
    const items = defs.items(viewer.worldId);
    const statuses = defs.statuses(viewer.worldId);
    const ok = (name) => !/[.{}:]/.test(name); // tanda pemisah penanda
    const cats = (list) => [...new Set(list.map((x) => x.category).filter((c) => c && ok(c)))].sort((a, b) => a.localeCompare(b));
    const VIS = { semua: 'lore · semua', terkunci: 'lore · terkunci', dm: 'lore · DM saja' };
    const list = [
      ...wikiDb.loreList(viewer.worldId).map((l) => [`lore:${l.name}`, VIS[l.visibility]]),
      ...(items.length ? [['daftar:Item', 'tabel semua item'], ...cats(items).map((c) => [`daftar:Item:${c}`, 'tabel item'])] : []),
      ...(statuses.length ? [['daftar:Status', 'tabel semua status'], ...cats(statuses).map((c) => [`daftar:Status:${c}`, 'tabel status']),
        ['rincian:Status', 'semua status, satu judul per status'], ...cats(statuses).map((c) => [`rincian:Status:${c}`, 'satu judul per status'])] : []),
      ...items.filter((i) => ok(i.name)).map((i) => [`Item.${i.name}.Deskripsi`, 'keterangan item']),
      ...statuses.filter((s) => ok(s.name)).map((s) => [`Status.${s.name}.Deskripsi`, 'keterangan status']),
    ];
    res.json({ tokens: list.map(([ref, detail]) => ({ label: ref, detail, ref })) });
  }));
  return { collabDoc: (viewer, id) => collabDocRef(viewer, id) };
}

module.exports = { mount };
