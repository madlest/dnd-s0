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
//   POST /api/wiki-folder             { id, folder }              → pindah folder ("A/B"; kosong = tanpa folder)
//   POST /api/wiki-remove             { id }                      → hapus halaman (masuk GET /api/wiki-trash; POST /api/wiki-untrash { tid } = pulihkan)
//   POST /api/wiki-title              { id, title }               → ganti judul halaman tracker
//   id "class:<Nama|c3|aturan>" = halaman satu class / aturan umum (class-docs.js); POST /api/class-new { title, group },
//        /api/class-group { id, group }, /api/class-roles { id, roles: ['DPS', …] }, /api/class-remove { id }
//   POST /api/wiki-draft              { id, action: 'start'|'publish'|'drop', okStale?, force?, body? } = draf halaman class / wiki (hanya DM sampai diterbitkan)
//   POST /api/wiki-visibility         { id, visibility: 'semua'|'terkunci'|'dm' } (class: 'semua'|'dm', kv classlist_hidden)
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
const classDocs = require('./class-docs');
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
  /**
   * Halaman class: id "class:<Nama>" / "class:c3" (id tetap) / "class:aturan" → { cl, doc } atau null (bukan halaman class).
   * Class Lists utuh ("classlist") tidak punya editor sendiri setelah pindah ke tracker; API-nya tetap untuk pindah, impor, dan pemulihan.
   */
  const classDocOf = (viewer, id) => {
    const m = /^class:(.+)$/.exec(String(id ?? ''));
    if (!m) return null;
    const cl = clOf(viewer, 'classlist');
    if (!cl || !cl.owned()) throw new DefError('Class Lists masih di HackMD. Tekan "Pindahkan ke tracker" dulu.');
    try { return { cl, doc: cl.docOne(m[1]) }; } catch (err) { throw clFail(err); }
  };
  /** Isi class ini di teks Class Lists utuh dari versi lama. */
  const sectionIn = (text, doc) => {
    const d = classDocs.split(text).find((x) => (doc.id === classDocs.RULES_ID ? x.id === doc.id : x.id !== classDocs.RULES_ID && classDocs.nameOf(x.title).toLowerCase() === classDocs.nameOf(doc.title).toLowerCase()));
    if (!d) throw new DefError(`${classDocs.nameOf(doc.title)} belum ada di versi itu.`);
    return d;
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
  /** Halaman/folder campaign lain di dunia yang sama tidak terlihat DM ini (sama dengan pageOf). */
  const mine = (viewer) => (x) => viewer.admin || x.campaignId == null || x.campaignId === viewer.campaignId;
  const foldersOf = (viewer) => [...new Set(wikiDb.list(viewer.worldId).filter(mine(viewer)).map((x) => x.folder).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id'));
  /** Bungkus handler: cek penyunting, tanpa cache, galat → JSON. */
  const route = (fn) => async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ed = editorOf(req, res);
    if (!ed) return;
    try { await fn(req, res, ed); } catch (err) { fail(res, err); }
  };

  app.get('/api/wiki-src/:id', route((req, res, { viewer, author }) => {
    const k = classDocOf(viewer, req.params.id);
    if (k) {
      const draft = k.cl.draftOf(k.doc.id); // ada draf = editor membuka drafnya
      const d = draft ? { ...k.doc, body: draft.body } : k.doc;
      return res.json({ visibility: k.cl.isHidden(d.id) ? 'dm' : 'semua', draft: draft && { by: draft.by, at: draft.at, stale: draft.stale }, me: author, id: `class:${d.id}`, kind: d.id === classDocs.RULES_ID ? 'classrules' : 'class', title: d.title, name: classDocs.nameOf(d.title), slug: require('./wiki-data').slugOf(classDocs.nameOf(d.title)), group: d.group, body: d.body, stored: true,
        version: k.cl.version(), ...k.cl.lastAuthor(), groups: classDocs.GROUPS, allRoles: skills.CLASS_ROLES, roles: skills.rolesOf(skills.q.classes.all(skills.ruleWorld(viewer.worldId) ?? -1).find((c) => c.name === classDocs.nameOf(d.title))), docs: k.cl.docs().map((x) => ({ id: `class:${x.id}`, name: classDocs.nameOf(x.title), group: x.group })) });
    }
    const cl = clOf(viewer, req.params.id);
    if (cl) {
      const d = cl.doc();
      return res.json({ me: author, id: 'classlist', kind: 'classlist', title: 'Class Lists', body: d.owned ? d.text : '', stored: d.owned, version: d.version,
        updatedBy: d.updatedBy || '', updatedAt: d.updatedAt || null, hackmd: d.url.replace(/\/download$/, ''), counts: cl.status().counts, warnings: cl.status().warnings });
    }
    const p = pageOf(viewer, req.params.id);
    const src = wikiDb.source(viewer.worldId, p.id);
    const draft = wikiDb.draftOf(p.id);
    res.json({ draft: draft && { by: draft.by, at: draft.at, stale: draft.stale }, me: author, id: p.noteId, title: src.title, body: draft ? draft.body : src.body ?? '', stored: src.stored, version: src.version,
      folders: foldersOf(viewer), folder: src.folder, visibility: src.visibility, campaign: src.campaign || null, updatedBy: src.updatedBy, updatedAt: src.updatedAt, hackmd: src.links[0] || null });
  }));

  app.post('/api/wiki-save', big, route((req, res, { viewer, author }) => {
    const b = req.body || {};
    const k = classDocOf(viewer, b.id);
    if (k) {
      let r;
      try { r = k.cl.saveDoc(k.doc.id, { body: String(b.body ?? ''), ...(b.title && k.doc.group ? { title: classDocs.cleanTitle(b.title) } : {}) }, { base: b.base, author, force: !!b.force }); } catch (err) { throw clFail(err); }
      res.json({ ok: true, ...r });
      if (!r.unchanged) changed(viewer.worldId);
      return;
    }
    const cl = clOf(viewer, b.id);
    if (cl) {
      if (!cl.owned()) throw new DefError('Class Lists masih di HackMD. Tekan "Pindahkan ke tracker" dulu.');
      let r;
      try { r = cl.saveText(b.body, { base: b.base, author, force: !!b.force }); } catch (err) { throw clFail(err); }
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

  /**
   * Pratinjau halaman class / Aturan umum: dirakit persis seperti halaman wiki-nya (wiki.draftClassPage). Selama isinya belum bisa
   * dibaca (mis. tabel Stats belum lengkap) → markdown biasa + pesannya. Nomor baris peringatan = baris di halaman ini.
   */
  function classPreview(viewer, { cl, doc }, body, style) {
    const rules = doc.id === classDocs.RULES_ID;
    const out = { html: '', toc: [], unresolved: [], tags: [], parse: null, css: '' };
    let page = null;
    try {
      const c = cl.checkDoc(doc.id, { body }, { force: true });
      out.parse = { counts: c.res.docCounts || null, warnings: c.warnings.slice(0, 50) };
      page = rules ? wiki.draftClassRules(viewer, body) : wiki.draftClassPage(viewer, classDocs.nameOf(doc.title), c.res);
    } catch (err) {
      if (!(err instanceof ClassListError)) throw err;
      out.parse = { error: `${err.message} Sementara ditampilkan sebagai teks biasa.` };
    }
    // Penanda / link yang tidak dikenal dilaporkan dari teksnya sendiri.
    const raw = wiki.render(body, { map: wiki.aliasMap(wikiDb.pagesFor(viewer), viewer), self: 'class' }, wiki.renderView(viewer));
    out.unresolved = raw.unresolved;
    out.html = page ? page.html : require('./wiki-data').markStatuses(raw.html, viewer.worldId);
    out.toc = page ? page.toc : raw.toc;
    // Gaya = sama dengan halaman wiki-nya: gaya dunia; gaya Class Lists hanya di kotak aturan.
    try {
      const draft = style && typeof style === 'object';
      const world = draft ? wikiStyle.scope(wikiStyle.clean(style.world, 'Gaya dunia')) : wikiStyle.cssFor(viewer.worldId);
      const own = rules ? wikiStyle.cssInside(draft ? wikiStyle.clean(style.page, 'Gaya halaman') : wikiStyle.getClassList(), '.ent-rules') : '';
      out.css = [world, own].filter(Boolean).join('\n');
    } catch (err) { out.cssError = err.message; }
    return out;
  }
  app.post('/api/wiki-preview', big, route((req, res, { viewer }) => {
    const b = req.body || {};
    const body = String(b.body ?? '');
    if (body.length > 500000) throw new DefError('Isi terlalu panjang.');
    const map = wiki.aliasMap(wikiDb.pagesFor(viewer), viewer);
    const out = wiki.render(body, { map, self: b.id ? String(b.id) : null }, wiki.renderView(viewer));
    out.html = require('./wiki-data').markStatuses(out.html, viewer.worldId); // sama dengan halaman wiki
    const result = { html: out.html, toc: out.toc, unresolved: out.unresolved, tags: wiki.parseTags(body) };
    const k = b.id ? classDocOf(viewer, String(b.id)) : null;
    if (k) return res.json(classPreview(viewer, k, body, b.style));
    const cl = b.id ? clOf(viewer, String(b.id)) : null;
    // Gaya: yang sedang diketik di panel Gaya (b.style = { page, world }, diperiksa, tidak disimpan) atau yang tersimpan.
    if (b.style && typeof b.style === 'object') {
      try { result.css = [wikiStyle.clean(b.style.world, 'Gaya dunia'), wikiStyle.clean(b.style.page, 'Gaya halaman')].filter(Boolean).map((c) => wikiStyle.scope(c)).join('\n'); } catch (err) { result.cssError = err.message; result.css = ''; }
    } else if (b.id) result.css = wikiStyle.cssFor(viewer.worldId, styleOf(viewer, String(b.id)));
    if (cl) { // hasil baca class/skill (tanpa menyimpan) supaya salah format terlihat sebelum Simpan
      try { const { data, extra, warnings } = cl.check(body, { force: true }); result.parse = { counts: { unlockables: extra ? extra.length : 0, classes: data.classes.length, skills: data.skills.length, boosts: data.boosts.length, feats: data.feats.length }, warnings: warnings.slice(0, 50) }; } catch (err) { result.parse = { error: err.message }; }
    }
    res.json(result);
  }));

  /** Gaya halaman tersimpan (Class Lists: kv; halaman tracker: kolom style_css). */
  function styleOf(viewer, id) {
    if (classDocOf(viewer, id) || clOf(viewer, id)) return wikiStyle.getClassList();
    const p = wikiDb.list(viewer.worldId).find((x) => x.noteId === id);
    return p ? wikiStyle.getPage(viewer.worldId, p.noteId) : '';
  }
  app.get('/api/wiki-style/:id', route((req, res, { viewer }) => {
    const id = String(req.params.id);
    if (!classDocOf(viewer, id) && !clOf(viewer, id)) pageOf(viewer, id);
    res.json({ page: styleOf(viewer, id), world: wikiStyle.getWorld(viewer.worldId) });
  }));
  app.post('/api/wiki-style', route((req, res, { viewer }) => {
    const b = req.body || {};
    const id = String(b.id || '');
    const cl = classDocOf(viewer, id) || clOf(viewer, id);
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

  /** Komentar & bookmark note Class Lists → halaman class di Kompendium. */
  const merged = (viewer) => require('./wiki-notes').adoptMerged(viewer.worldId);

  // ===== Kolaborasi realtime (collab.js) =====
  /** Dokumen kolaborasi untuk id halaman: kunci + cara membaca & menerbitkan isinya. */
  const draftRoom = (cl, id) => `${cl.docRoom(id)}:draf`; // ruang kolaborasi draf ≠ ruang isi terbit
  function collabDoc(viewer, id) {
    const k = classDocOf(viewer, id);
    if (k) { // satu ruang kolaborasi per class
      const did = k.doc.id;
      const { cl } = k;
      if (cl.draftOf(did)) return { key: draftRoom(cl, did), adapter: { text: () => cl.draftOf(did)?.body ?? '', publish: (t, by) => cl.saveDraft(did, t, { author: by }) } };
      return { key: cl.docRoom(did), adapter: { text: () => cl.docOne(did).body, publish: (t, by, o = {}) => cl.saveLive(did, t, { author: by, force: !!o.force }) } };
    }
    if (clOf(viewer, id)) throw new DefError('Class Lists sekarang diedit per class: buka halaman class-nya, lalu Edit.');
    const p = pageOf(viewer, id);
    if (!p.stored) throw new DefError('Note ini masih di HackMD. Tekan "Pindahkan ke tracker" dulu.');
    if (wikiDb.draftOf(p.id)) return { key: `${wikiDb.pageDoc(p.id)}:draf`, adapter: { text: () => wikiDb.draftOf(p.id)?.body ?? '', publish: (t, by) => wikiDb.saveDraft(p.id, t, { author: by }) } };
    return { key: wikiDb.pageDoc(p.id), adapter: { text: () => wikiDb.source(viewer.worldId, p.id).body ?? '', publish: (t, by) => wikiDb.setLive(p.id, t, by) } };
  }
  collabDocRef = collabDoc;
  app.post('/api/wiki-title', route((req, res, { viewer, author }) => {
    const b = req.body || {};
    const k = classDocOf(viewer, b.id);
    if (k) {
      if (!k.doc.group) throw new DefError('Judul Aturan umum tetap.');
      collab.flush(k.cl.docRoom(k.doc.id)); // ketikan terakhir ikut
      let r;
      try { r = k.cl.saveDoc(k.doc.id, { title: classDocs.cleanTitle(b.title) }, { author, note: 'Judul diganti' }); } catch (err) { throw clFail(err); }
      res.json({ ok: true, title: k.cl.docOne(k.doc.id).title });
      if (!r.unchanged) changed(viewer.worldId);
      return;
    }
    if (clOf(viewer, String(b.id))) throw new DefError('Judul Class Lists tetap.');
    const p = pageOf(viewer, String(b.id));
    const title = wikiDb.setTitle(viewer.worldId, p.id, b.title);
    res.json({ ok: true, title });
    changed(viewer.worldId);
  }));
  // Class baru / pindah grup / hapus (dari halaman Class & editornya).
  app.post('/api/class-new', route((req, res, { viewer, author }) => {
    const b = req.body || {};
    const cl = clOf(viewer, 'classlist');
    if (!cl) throw new DefError('Class Lists tidak dipakai di server ini.');
    let r;
    try { r = cl.addClass({ title: b.title, group: b.group, hidden: b.hidden === true }, author); } catch (err) { throw clFail(err); }
    res.json({ ok: true, id: `class:${r.id}`, message: r.restored ? `${r.name} dikembalikan dari riwayat.` : `Class ${r.name} dibuat.` });
    changed(viewer.worldId);
  }));
  app.post('/api/class-group', route((req, res, { viewer, author }) => {
    const b = req.body || {};
    const k = classDocOf(viewer, b.id);
    const group = classDocs.groupOf(b.group);
    if (!k || !k.doc.group || !group) throw new DefError('Pilih class dan grupnya.');
    collab.flush(k.cl.docRoom(k.doc.id));
    try { k.cl.saveDoc(k.doc.id, { group }, { author, note: `Pindah ke ${group}` }); } catch (err) { throw clFail(err); }
    res.json({ ok: true, group });
    changed(viewer.worldId);
  }));
  // Draf: halaman class / Aturan umum (classlist-source) dan halaman wiki biasa (wiki-db). Isinya hanya dilihat DM sampai diterbitkan.
  function draftOps(viewer, id) {
    const k = classDocOf(viewer, id);
    if (k) {
      const { cl } = k; const did = k.doc.id; const live = cl.docRoom(did);
      return { live, room: `${live}:draf`, start: (o) => cl.startDraft(did, o), publish: (o) => cl.publishDraft(did, o), drop: () => cl.dropDraft(did) };
    }
    const p = pageOf(viewer, id); const w = viewer.worldId; const live = wikiDb.pageDoc(p.id);
    return { live, room: `${live}:draf`, start: (o) => wikiDb.startDraft(w, p.id, o), publish: (o) => wikiDb.publishDraft(w, p.id, o), drop: () => wikiDb.dropDraft(p.id) };
  }
  app.post('/api/wiki-draft', big, route((req, res, { viewer, author }) => {
    const b = req.body || {};
    const d = draftOps(viewer, b.id);
    try {
      if (b.action === 'start') {
        collab.flush(d.live); // ketikan terakhir terbit dulu, lalu disalin
        d.start({ author, body: typeof b.body === 'string' ? b.body.slice(0, 100000) : null });
        collab.close(d.live, `${author} membuat draf halaman ini.`, { reload: true });
      } else if (b.action === 'publish') {
        collab.flush(d.room);
        d.publish({ author, okStale: !!b.okStale, force: !!b.force });
        collab.close(d.room, `Draf diterbitkan oleh ${author}.`, { reload: true });
      } else if (b.action === 'drop') {
        d.drop();
        collab.close(d.room, `Draf dibuang oleh ${author}.`, { reload: true });
      } else throw new DefError('Aksi draf tidak dikenal.');
    } catch (err) {
      if (err instanceof ClassListError || err.code === 'stale') return res.status(400).json({ error: err.message, code: err.code });
      throw err;
    }
    res.json({ ok: true });
    changed(viewer.worldId);
  }));
  // Kategori class (DPS, Healer, …): kolom database, bukan bagian teks → tidak membuat versi baru.
  app.post('/api/class-roles', route((req, res, { viewer }) => {
    const b = req.body || {};
    const k = classDocOf(viewer, b.id);
    if (!k || !k.doc.group) throw new DefError('Pilih class-nya.');
    const roles = skills.setClassRoles(viewer.worldId, classDocs.nameOf(k.doc.title), b.roles);
    if (!roles) throw new DefError('Class ini belum terbit; lengkapi Stats-nya dulu.');
    res.json({ ok: true, roles });
    changed(viewer.worldId);
  }));
  app.post('/api/class-remove', route((req, res, { viewer, author }) => {
    const k = classDocOf(viewer, (req.body || {}).id);
    if (!k) throw new DefError('Class itu tidak ada.');
    collab.flush(k.cl.docRoom(k.doc.id));
    let r;
    try { r = k.cl.removeClass(k.doc.id, author); } catch (err) { throw clFail(err); }
    res.json({ ok: true, message: `Class ${r.name} dihapus.` });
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
  /** Versi wiki menyimpan Class Lists UTUH (satu item); halaman class mengambil bagiannya sendiri dari situ. */
  function snapDoc(viewer, id) {
    const k = classDocOf(viewer, id);
    if (k) return { key: k.cl.docKey(), doc: k.doc, cl: k.cl };
    const cl = clOf(viewer, id);
    return { key: cl ? cl.docKey() : collabDoc(viewer, id).key, doc: null };
  }
  app.get('/api/wiki-snapshots', route((req, res, { viewer }) => {
    if (req.query.id) {
      const key = snapDoc(viewer, String(req.query.id)).key;
      return res.json({ versions: qs.listDoc.all(key, viewer.worldId) });
    }
    res.json({ versions: qs.list.all(viewer.worldId).map((v) => ({ ...v, n: Math.max(0, v.n - 1) })) });
  }));
  app.get('/api/wiki-snapshot/:sid/:id', route((req, res, { viewer }) => {
    if (!qs.one.get(Number(req.params.sid), viewer.worldId)) throw new DefError('Versi itu tidak ada.');
    const { key, doc } = snapDoc(viewer, String(req.params.id));
    const it = qs.itemOne.get(Number(req.params.sid), key);
    if (!it) throw new DefError('Halaman ini belum ada di versi itu.');
    if (doc) { const d = sectionIn(it.body, doc); return res.json({ title: d.title, body: d.body, css: '' }); }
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
      const { key, doc, cl } = snapDoc(viewer, String(b.id));
      items = items.filter((x) => x.doc === key);
      if (!items.length) throw new DefError('Halaman ini belum ada di versi itu.');
      if (doc) { // hanya class ini; class lain tidak tersentuh
        const d = sectionIn(items[0].body, doc);
        try { cl.saveDoc(doc.id, { body: d.body }, { author, note: `${classDocs.nameOf(doc.title)}: dikembalikan ke versi wiki "${snap.name}"`, force: true }); } catch (err) { throw clFail(err); }
        changed(viewer.worldId);
        return res.json({ ok: true, message: `${classDocs.nameOf(doc.title)} dikembalikan ke versi "${snap.name}".` });
      }
    }
    let n = 0;
    for (const it of items) { try { if (restoreItem(viewer, it, author, snap.name) && it.doc !== 'style:world') n++; } catch (err) { throw clFail(err); } }
    changed(viewer.worldId);
    res.json({ ok: true, message: b.id ? `Halaman dikembalikan ke versi "${snap.name}".` : `${n} halaman dikembalikan ke versi "${snap.name}".` });
  }));

  const docOf = (viewer, id) => { const cl = classDocOf(viewer, id)?.cl || clOf(viewer, id); return cl ? cl.docKey() : wikiDb.pageDoc(pageOf(viewer, id).id); };
  app.get('/api/wiki-history/:id', route((req, res, { viewer }) => {
    res.json({ versions: wikiDb.history(docOf(viewer, req.params.id)) });
  }));
  app.get('/api/wiki-history/:id/:version', route((req, res, { viewer }) => {
    const r = wikiDb.revision(docOf(viewer, req.params.id), req.params.version);
    if (!r) throw new DefError('Versi itu tidak ada.');
    const k = classDocOf(viewer, req.params.id);
    if (k) { const d = sectionIn(r.body, k.doc); return res.json({ version: r.version, title: d.title, body: d.body, author: r.author, note: r.note, at: r.created_at }); }
    res.json({ version: r.version, title: r.title, body: r.body, author: r.author, note: r.note, at: r.created_at });
  }));
  app.post('/api/wiki-restore', route((req, res, { viewer, author }) => {
    const b = req.body || {};
    const k = classDocOf(viewer, b.id);
    if (k) {
      const rev = wikiDb.revision(k.cl.docKey(), b.version);
      if (!rev) throw new DefError('Versi itu tidak ada.');
      let r;
      try { r = k.cl.saveDoc(k.doc.id, { body: sectionIn(rev.body, k.doc).body }, { base: b.base, author, note: `${classDocs.nameOf(k.doc.title)}: dikembalikan ke versi ${rev.version}`, force: true }); } catch (err) { throw clFail(err); }
      res.json({ ok: true, ...r });
      changed(viewer.worldId);
      return;
    }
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

  app.post('/api/wiki-folder', route((req, res, { viewer }) => {
    const b = req.body || {};
    const p = pageOf(viewer, b.id);
    wikiDb.save(viewer.worldId, { folder: String(b.folder ?? '') }, p.id);
    res.json({ ok: true, folder: wikiDb.source(viewer.worldId, p.id).folder, folders: foldersOf(viewer) });
    changed(viewer.worldId);
  }));
  app.post('/api/wiki-visibility', route((req, res, { viewer }) => {
    const b = req.body || {};
    const k = classDocOf(viewer, b.id);
    if (k) {
      if (!['semua', 'dm'].includes(b.visibility)) throw new DefError('Class hanya bisa: semua atau dm.');
      try { k.cl.setHidden(k.doc.id, b.visibility === 'dm'); } catch (err) { throw clFail(err); }
      res.json({ ok: true, visibility: b.visibility });
      changed(viewer.worldId);
      return;
    }
    const p = pageOf(viewer, b.id);
    if (!['semua', 'terkunci', 'dm'].includes(b.visibility)) throw new DefError('Pilih: semua, terkunci, atau dm.');
    wikiDb.save(viewer.worldId, { visibility: b.visibility }, p.id);
    res.json({ ok: true, visibility: b.visibility });
    changed(viewer.worldId);
  }));
  app.post('/api/wiki-remove', route((req, res, { viewer, author }) => {
    const p = pageOf(viewer, (req.body || {}).id);
    const key = wikiDb.pageDoc(p.id);
    collab.flush(key); // ketikan terakhir ikut tersimpan di "Baru dihapus"
    collab.flush(`${key}:draf`);
    const title = wikiDb.remove(viewer.worldId, p.id, author);
    collab.close(`${key}:draf`, `Halaman ini dihapus oleh ${author}.`);
    collab.close(key, `Halaman ini dihapus oleh ${author}.`);
    res.json({ ok: true, title });
    changed(viewer.worldId);
  }));
  app.get('/api/wiki-trash', route((req, res, { viewer }) => {
    res.json({ items: wikiDb.trash(viewer.worldId).filter(mine(viewer)) });
  }));
  app.post('/api/wiki-untrash', route((req, res, { viewer }) => {
    const it = wikiDb.trash(viewer.worldId).filter(mine(viewer)).find((x) => x.tid === Number((req.body || {}).tid));
    if (!it) throw new DefError('Halaman itu tidak ada di daftar yang dihapus.');
    const r = wikiDb.untrash(viewer.worldId, it.tid);
    res.json({ ok: true, id: r.noteId, title: r.title });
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
