// wiki-db.js — daftar wiki MILIK DUNIA + lore wiki + yang sudah dibuka DM (TODO 6, keputusan pemilik repo 2026-11-29).
//
// - Daftar note (judul, link HackMD, folder, urutan) disimpan di database per dunia dan diedit di tab Data → Wiki
//   (dulu tab Wiki di Sheet; isinya diimpor sekali, tab Sheet sekarang salinan). Note boleh khusus satu campaign
//   (campaign_id) atau untuk semua campaign di dunia itu (kosong).
// - Visibilitas note: semua · terkunci (judul terlihat, isi "???" sampai DM membuka) · dm (pemain tidak tahu ada).
// - Di dalam note HackMD: blok ":::dm … :::" (dibuang untuk pemain) dan ":::terkunci Nama … :::" ("???" sampai dibuka).
//   Ingat: note HackMD bisa dibaca siapa pun yang tahu link-nya. Rahasia sungguhan → entri LORE (wiki_lore) yang
//   hanya tersimpan di tracker, disisipkan di note dengan baris "{{lore:Nama}}".
// - Membuka: per karakter, per campaign (semua karakter campaign itu), atau seluruh dunia (tabel wiki_unlocks).
//   Kunci: "k:<nama>" untuk blok terkunci / lore (nama sama = terbuka bersama), "n:<id note>" untuk note terkunci.
const { db, stmt } = require('./db');
const { DefError, check } = require('./defs');

const { txt, int, pickCols } = check;

db.exec(`
  CREATE TABLE IF NOT EXISTS wiki_pages (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    world_id    INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    campaign_id INTEGER,                          -- kosong = semua campaign di dunia ini
    note_id     TEXT NOT NULL,                    -- id dari link (alamat tracker /wiki#<note_id>)
    title       TEXT NOT NULL,
    links       TEXT NOT NULL,                    -- link note, satu per baris (pertama = sumber isi)
    folder      TEXT NOT NULL DEFAULT '',
    sort        INTEGER NOT NULL DEFAULT 9999,
    visibility  TEXT NOT NULL DEFAULT 'semua' CHECK (visibility IN ('semua', 'terkunci', 'dm')),
    UNIQUE (world_id, note_id)
  );
  -- Lore wiki: teks rahasia yang TIDAK ditulis di HackMD (disisipkan dengan {{lore:Nama}}).
  CREATE TABLE IF NOT EXISTS wiki_lore (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    world_id   INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    body       TEXT NOT NULL DEFAULT '',
    visibility TEXT NOT NULL DEFAULT 'terkunci' CHECK (visibility IN ('semua', 'terkunci', 'dm')),
    UNIQUE (world_id, name COLLATE NOCASE)
  );
  -- Yang sudah dibuka DM. campaign_id kosong = seluruh dunia; char_id kosong = semua karakter campaign itu.
  CREATE TABLE IF NOT EXISTS wiki_unlocks (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    world_id    INTEGER NOT NULL,
    campaign_id INTEGER,
    char_id     TEXT,
    lock_key    TEXT NOT NULL,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS wiki_unlocks_one ON wiki_unlocks (world_id, IFNULL(campaign_id, 0), IFNULL(char_id, ''), lock_key);
  -- Riwayat isi (TODO 9 tahap B, keputusan 2026-11-30): setiap Simpan = satu versi. doc = "page:<id wiki_pages>"
  -- atau "classlist:<id dunia>" (note Class Lists yang disimpan di tracker).
  CREATE TABLE IF NOT EXISTS wiki_revisions (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    doc        TEXT NOT NULL,
    version    INTEGER NOT NULL,
    title      TEXT NOT NULL DEFAULT '',
    body       TEXT NOT NULL,
    author     TEXT NOT NULL DEFAULT '',
    note       TEXT NOT NULL DEFAULT '',            -- mis. "Dipindah dari HackMD", "Dikembalikan ke versi 3"
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (doc, version)
  );
`);
// Isi note di tracker (TODO 9 tahap B). body_md kosong (NULL) = isi masih diambil dari HackMD (link pertama).
function addCol(table, column, def) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
}
addCol('wiki_pages', 'body_md', 'TEXT');
addCol('wiki_pages', 'version', 'INTEGER NOT NULL DEFAULT 0');
addCol('wiki_pages', 'updated_at', 'TEXT');
addCol('wiki_pages', 'updated_by', "TEXT NOT NULL DEFAULT ''");

const q = {
  all: db.prepare('SELECT * FROM wiki_pages WHERE world_id = ? ORDER BY sort, title COLLATE NOCASE'),
  one: db.prepare('SELECT * FROM wiki_pages WHERE id = ?'),
  byNote: db.prepare('SELECT * FROM wiki_pages WHERE world_id = ? AND note_id = ?'),
  count: db.prepare('SELECT COUNT(*) AS n FROM wiki_pages WHERE world_id = ?'),
  insert: db.prepare(`INSERT INTO wiki_pages (world_id, campaign_id, note_id, title, links, folder, sort, visibility)
    VALUES (@world_id, @campaign_id, @note_id, @title, @links, @folder, @sort, @visibility)`),
  update: db.prepare(`UPDATE wiki_pages SET campaign_id = @campaign_id, note_id = @note_id, title = @title, links = @links, folder = @folder,
    sort = @sort, visibility = @visibility WHERE id = @id`),
  del: db.prepare('DELETE FROM wiki_pages WHERE id = ?'),
  body: db.prepare(`UPDATE wiki_pages SET title = @title, body_md = @body, version = @version, updated_at = datetime('now'), updated_by = @author
    WHERE id = @id AND version = @base`),
  // Kolaborasi realtime (collab.js): isi terbit langsung, tanpa versi baru (versi = "Simpan versi" seluruh wiki).
  live: db.prepare(`UPDATE wiki_pages SET body_md = @body, updated_at = datetime('now'), updated_by = @author WHERE id = @id AND body_md IS NOT NULL`),
  titleSet: db.prepare('UPDATE wiki_pages SET title = ? WHERE id = ?'),
  revAdd: db.prepare('INSERT INTO wiki_revisions (doc, version, title, body, author, note) VALUES (?, ?, ?, ?, ?, ?)'),
  revList: db.prepare('SELECT id, version, title, author, note, created_at, length(body) AS size FROM wiki_revisions WHERE doc = ? ORDER BY version DESC LIMIT 200'),
  revOne: db.prepare('SELECT * FROM wiki_revisions WHERE doc = ? AND version = ?'),
  revLast: db.prepare('SELECT * FROM wiki_revisions WHERE doc = ? ORDER BY version DESC LIMIT 1'),
  revDelDoc: db.prepare('DELETE FROM wiki_revisions WHERE doc = ?'),
  lore: db.prepare('SELECT * FROM wiki_lore WHERE world_id = ? ORDER BY name COLLATE NOCASE'),
  loreOne: db.prepare('SELECT * FROM wiki_lore WHERE id = ?'),
  loreByName: db.prepare('SELECT * FROM wiki_lore WHERE world_id = ? AND name = ? COLLATE NOCASE'),
  loreInsert: db.prepare('INSERT INTO wiki_lore (world_id, name, body, visibility) VALUES (@world_id, @name, @body, @visibility)'),
  loreUpdate: db.prepare('UPDATE wiki_lore SET name = @name, body = @body, visibility = @visibility WHERE id = @id'),
  loreDel: db.prepare('DELETE FROM wiki_lore WHERE id = ?'),
  unlockAdd: db.prepare('INSERT OR IGNORE INTO wiki_unlocks (world_id, campaign_id, char_id, lock_key) VALUES (?, ?, ?, ?)'),
  unlockDel: db.prepare(`DELETE FROM wiki_unlocks WHERE world_id = ? AND IFNULL(campaign_id, 0) = IFNULL(?, 0)
    AND IFNULL(char_id, '') = IFNULL(?, '') AND lock_key = ?`),
  unlockDelKey: db.prepare('DELETE FROM wiki_unlocks WHERE world_id = ? AND lock_key = ?'),
  unlockRename: db.prepare('UPDATE OR IGNORE wiki_unlocks SET lock_key = ? WHERE world_id = ? AND lock_key = ?'),
  unlockDelChar: db.prepare('DELETE FROM wiki_unlocks WHERE char_id = ?'),
  // Terbuka untuk karakter ini: seluruh dunia, seluruh campaign-nya, atau karakter itu sendiri.
  openFor: db.prepare(`SELECT lock_key FROM wiki_unlocks WHERE world_id = ?
    AND (campaign_id IS NULL OR (campaign_id = ? AND (char_id IS NULL OR char_id = ?)))`),
  // DM: keadaan di dunia ini (seluruh dunia) + campaign DM itu.
  stateOf: db.prepare('SELECT * FROM wiki_unlocks WHERE world_id = ? AND (campaign_id IS NULL OR campaign_id = ?) ORDER BY id'),
  kvGet: db.prepare('SELECT value FROM kv WHERE key = ?'),
  kvSet: db.prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value'),
};

// ===== Link note =====

/**
 * Baca link note wiki.
 *   HackMD: https://hackmd.io/@tim/ClassLists atau https://hackmd.io/Gk3X... (#bagian & ?view diabaikan)
 *     → { id: 'tim~ClassLists', src: '.../download', edit: link note, url: link tanpa #/? }
 *   HedgeDoc / ID saja (lama) → { id, src: null, edit: null, url }
 */
function noteRef(link) {
  let u = null;
  try { u = /^https?:\/\//i.test(link) ? new URL(link) : null; } catch { return null; }
  const hackmd = new URL(process.env.HACKMD_ORIGIN || 'https://hackmd.io'); // bisa diganti untuk uji
  if (u && (u.host === hackmd.host || u.hostname === 'www.hackmd.io')) {
    const path = u.pathname.replace(/^\/+|\/+$/g, '').replace(/\/download$/, '');
    if (!/^(@[A-Za-z0-9_-]+\/)?[A-Za-z0-9_-]{1,100}$/.test(path)) return null;
    const base = `${hackmd.origin}/${path}`;
    return { id: path.replace(/^@/, '').replace('/', '~'), src: `${base}/download`, edit: base, url: base };
  }
  const id = noteIdFrom(link);
  return id ? { id, src: null, edit: null, url: u ? `${u.origin}/${id}` : null } : null;
}

/**
 * Ambil ID catatan dari link HedgeDoc (lama). Contoh:
 *   https://wiki.madlest.my.id/AbC123xyz?both#judul → AbC123xyz
 *   AbC123xyz → AbC123xyz
 */
function noteIdFrom(link) {
  let path = String(link || '').trim();
  try { if (/^https?:\/\//i.test(path)) path = new URL(path).pathname; } catch { return null; }
  path = path.split(/[?#]/)[0].replace(/^\/+|\/+$/g, '');
  return /^[A-Za-z0-9_-]{1,100}$/.test(path) ? path : null;
}

// ===== Bentuk data =====

const VIS = { semua: 'semua', '': 'semua', terkunci: 'terkunci', kunci: 'terkunci', locked: 'terkunci', dm: 'dm', 'dm saja': 'dm' };
const VIS_OUT = { semua: 'Semua', terkunci: 'Terkunci', dm: 'DM' };
const campName = (id) => (id == null ? '' : stmt.campGet.get(id)?.name || `#${id}`);
const splitLinks = (s) => String(s || '').split(/\s+/).filter(Boolean);

/** Nama kunci (blok terkunci / lore): huruf kecil, spasi dirapikan. */
const lockKey = (name) => `k:${String(name || '').trim().replace(/\s+/g, ' ').toLowerCase()}`;
const noteKey = (noteId) => `n:${noteId}`;

function pageOut(r) {
  const links = splitLinks(r.links);
  const ref = noteRef(links[0]) || {};
  const stored = r.body_md != null; // isi di tracker (bukan HackMD lagi)
  return {
    id: r.id, noteId: r.note_id, title: r.title, links, link: links[0] || '', folder: r.folder, sort: r.sort,
    visibility: r.visibility, campaignId: r.campaign_id, campaign: campName(r.campaign_id),
    src: stored ? null : ref.src || null, edit: stored ? null : ref.edit || null, aliases: links.map((l) => noteRef(l)?.url).filter(Boolean),
    stored, version: r.version, updatedAt: r.updated_at || null, updatedBy: r.updated_by || '',
  };
}

const loreOut = (r) => ({ id: r.id, name: r.name, body: r.body, visibility: r.visibility });

/** Semua note dunia (DM-ONLY: termasuk note DM & campaign lain). */
const list = (worldId) => q.all.all(worldId).map(pageOut);
const loreList = (worldId) => q.lore.all(worldId).map(loreOut);
const hasPages = (worldId) => worldId != null && q.count.get(worldId).n > 0;

/**
 * Note yang boleh dilihat penonton ini. viewer = { worldId, campaignId, charId, dm }.
 * Note campaign lain tidak pernah masuk; note "dm" hanya untuk DM. Note terkunci (belum dibuka) diberi locked: true.
 */
function pagesFor(viewer) {
  const open = openKeys(viewer);
  return list(viewer.worldId)
    .filter((p) => viewer.admin || p.campaignId == null || p.campaignId === viewer.campaignId)
    .filter((p) => viewer.dm || p.visibility !== 'dm')
    .map((p) => ({ ...p, locked: !viewer.dm && p.visibility === 'terkunci' && !open.has(noteKey(p.noteId)) }));
}

/** Kunci yang terbuka untuk penonton ini (DM: semua dianggap terlihat, jadi tidak dipakai). */
function openKeys(viewer) {
  if (viewer.dm || !viewer.charId) return new Set();
  return new Set(q.openFor.all(viewer.worldId, viewer.campaignId, viewer.charId).map((r) => r.lock_key));
}

/** Lore dunia berdasarkan nama (huruf besar/kecil diabaikan). */
const loreByName = (worldId, name) => {
  const r = q.loreByName.get(worldId, String(name || '').trim());
  return r ? loreOut(r) : null;
};

/**
 * Keadaan buka untuk DM (dunia + campaign DM): Map(kunci → { world, campaign, chars: [id] }).
 */
function unlockState(worldId, campaignId) {
  const out = new Map();
  for (const r of q.stateOf.all(worldId, campaignId)) {
    if (!out.has(r.lock_key)) out.set(r.lock_key, { world: false, campaign: false, chars: [] });
    const s = out.get(r.lock_key);
    if (r.campaign_id == null) s.world = true;
    else if (r.char_id == null) s.campaign = true;
    else s.chars.push(r.char_id);
  }
  return out;
}

/** scope: 'world' | 'campaign' | 'char'. */
function setUnlocked(worldId, key, scope, campaignId, charId, on) {
  const cid = scope === 'world' ? null : campaignId;
  const ch = scope === 'char' ? charId : null;
  if (on) q.unlockAdd.run(worldId, cid, ch, key);
  else q.unlockDel.run(worldId, cid, ch, key);
}

// ===== Pemeriksaan isian (form Data / impor CSV) =====

const COLS = {
  title: ['title', 'Judul'], links: ['linksText', 'links', 'Link'], sort: ['sort', 'Urutan'], folder: ['folder', 'Folder'],
  campaign: ['campaignId', 'Campaign'], visibility: ['visibility', 'Visibilitas'],
};

function visOf(v, what) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!(s in VIS)) throw new DefError(`${what} harus Semua, Terkunci, atau DM.`);
  return VIS[s];
}

/** Campaign dari isian: id (form) atau nama (CSV). Kosong = semua campaign di dunia. Harus campaign dunia ini. */
function campaignOf(worldId, v) {
  const s = String(v ?? '').trim();
  if (!s || /^semua/i.test(s)) return null;
  const camps = stmt.campOfWorld.all(worldId);
  const c = /^\d+$/.test(s) ? camps.find((x) => x.id === Number(s)) : camps.find((x) => x.name.toLowerCase() === s.toLowerCase());
  if (!c) throw new DefError(`Campaign "${s}" tidak ada di dunia ini.`);
  return c.id;
}

function pageRow(worldId, values, cur) {
  const v = pickCols(values, COLS);
  const has = (k) => k in v;
  let links = cur ? splitLinks(cur.links) : [];
  // Halaman tracker (isi di database): link boleh kosong; link lama HackMD tetap dipakai sebagai alias
  // (link "hackmd.io/…" di note lain tetap mengarah ke halaman ini). Note baru tanpa link = halaman tracker.
  const native = cur ? cur.body_md != null : !String(Array.isArray(v.links) ? v.links.join('') : v.links ?? '').trim();
  if (has('links') || !cur) {
    links = splitLinks(txt(Array.isArray(v.links) ? v.links.join('\n') : v.links, 1000, 'Link', !native));
    if (links.length > 5) throw new DefError('Maks. 5 link per note.');
    for (const l of links) {
      const ref = noteRef(l);
      if (!ref || !ref.src) throw new DefError(`Link "${l.slice(0, 80)}" bukan alamat note HackMD (contoh: https://hackmd.io/@tim/NamaNote).`);
    }
  }
  const main = links.length ? noteRef(links[0]) : null;
  const title = has('title') || !cur ? txt(v.title, 80, 'Judul', native) || main?.id : cur.title;
  // Alamat halaman (/wiki#<id>) tidak berubah setelah isinya pindah ke tracker.
  const noteId = cur && native ? cur.note_id : main ? main.id : freeNoteId(worldId, title);
  const folder = has('folder') ? txt(v.folder, 120, 'Folder').split('/').map((x) => x.trim()).filter(Boolean).join('/') : cur?.folder ?? '';
  return {
    world_id: worldId,
    note_id: noteId,
    title,
    links: links.map((l) => noteRef(l).url).join('\n'),
    native,
    folder,
    sort: has('sort') ? int(v.sort, 0, 99999, 'Urutan', 9999) : cur?.sort ?? 9999,
    campaign_id: has('campaign') ? campaignOf(worldId, v.campaign) : cur?.campaign_id ?? null,
    visibility: has('visibility') && String(v.visibility).trim() !== '' ? visOf(v.visibility, 'Visibilitas') : cur?.visibility ?? 'semua',
  };
}

/** Simpan satu note (baru kalau id kosong). Ganti link → id note ikut berganti (kunci note ikut pindah). */
function save(worldId, values, id) {
  const cur = id != null && id !== '' ? q.one.get(Number(id)) : null;
  if (id != null && id !== '' && (!cur || cur.world_id !== worldId)) throw new DefError('Note wiki tidak ditemukan.');
  const out = pageRow(worldId, values || {}, cur);
  const dup = q.byNote.get(worldId, out.note_id);
  if (dup && dup.id !== cur?.id) throw new DefError(`Note itu sudah ada di daftar wiki ("${dup.title}").`);
  return db.transaction(() => {
    let pid;
    const { native, ...row } = out;
    if (cur) {
      q.update.run({ ...row, id: cur.id });
      pid = cur.id;
      if (cur.note_id !== out.note_id) q.unlockRename.run(noteKey(out.note_id), worldId, noteKey(cur.note_id));
    } else {
      pid = q.insert.run(row).lastInsertRowid;
      if (native) q.body.run({ id: pid, title: row.title, body: '', version: 0, base: 0, author: '' }); // isi kosong, versi 0
    }
    return { id: pid, created: !cur, name: out.title };
  })();
}

/**
 * Hapus halaman → "Baru dihapus" (Perawatan wiki), bisa dipulihkan. Tanpa tabel baru: baris wiki_pages utuh disimpan sebagai JSON
 * di wiki_revisions, doc "trash:<dunia>". Riwayat "page:<id>" tidak dihapus: id tidak pernah dipakai ulang & kembali sama saat dipulihkan.
 */
const trashDoc = (worldId) => `trash:${Number(worldId)}`;
function remove(worldId, id, author = '') {
  const cur = q.one.get(Number(id));
  if (!cur || cur.world_id !== worldId) throw new DefError('Note wiki tidak ditemukan.');
  db.transaction(() => {
    q.unlockDelKey.run(worldId, noteKey(cur.note_id));
    q.revAdd.run(trashDoc(worldId), (q.revLast.get(trashDoc(worldId))?.version || 0) + 1, cur.title, JSON.stringify(cur), String(author || '').slice(0, 60), 'Dihapus');
    q.del.run(cur.id);
  })();
  return cur.title;
}

/** Halaman yang dihapus, terbaru dulu: [{ tid, title, folder, campaignId, by, at, size }]. */
function trash(worldId) {
  return db.prepare('SELECT * FROM wiki_revisions WHERE doc = ? ORDER BY version DESC LIMIT 200').all(trashDoc(worldId)).map((r) => {
    const p = JSON.parse(r.body);
    return { tid: r.version, title: p.title, folder: p.folder, campaignId: p.campaign_id, by: r.author, at: r.created_at, size: (p.body_md || '').length };
  });
}
/** Pulihkan halaman yang dihapus (id, isi, folder, visibilitas, riwayat sama). Alamat yang sudah dipakai halaman lain → alamat baru. */
function untrash(worldId, tid) {
  const r = q.revOne.get(trashDoc(worldId), Number(tid));
  if (!r) throw new DefError('Halaman itu tidak ada di daftar yang dihapus.');
  const p = JSON.parse(r.body);
  const cols = db.prepare('PRAGMA table_info(wiki_pages)').all().map((c) => c.name).filter((c) => c in p);
  if (q.byNote.get(worldId, p.note_id)) {
    if (p.body_md == null) throw new DefError(`Note itu sudah ada lagi di daftar wiki ("${p.title}").`);
    p.note_id = freeNoteId(worldId, p.title);
  }
  db.transaction(() => {
    db.prepare(`INSERT INTO wiki_pages (${cols.join(', ')}) VALUES (${cols.map((c) => `@${c}`).join(', ')})`).run(Object.fromEntries(cols.map((c) => [c, p[c]])));
    db.prepare('DELETE FROM wiki_revisions WHERE id = ?').run(r.id);
  })();
  return { title: p.title, noteId: p.note_id };
}

/** Id alamat untuk halaman tracker baru: dari judul ("Kota Hilang" → "kota-hilang"), dibuat unik di dunia ini. */
function freeNoteId(worldId, title) {
  const base = String(title || 'halaman').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'halaman';
  // Jangan bentrok dengan halaman buatan tracker (panduan, class-…, karakter-…, dll.).
  const reserved = /^(panduan|extra-skill-terbuka|class|skill|item|status|bestiary|karakter)(-|$)/;
  let id = reserved.test(base) ? `catatan-${base}` : base;
  for (let n = 2; q.byNote.get(worldId, id); n++) id = `${base}-${n}`;
  return id;
}

// ===== Isi halaman di tracker + riwayat (TODO 9 tahap B) =====

/** Bentrok: halaman sudah disimpan orang lain sejak dibuka. Membawa versi terbaru supaya editor bisa menunjukkannya. */
class ConflictError extends DefError {
  constructor(current) { super('Halaman ini sudah diubah orang lain sejak kamu membukanya. Salin tulisanmu, muat ulang, lalu gabungkan.'); this.current = current; }
}

const pageDoc = (id) => `page:${id}`;

/** Isi markdown halaman tracker untuk editor (DM). */
function source(worldId, id) {
  const r = q.one.get(Number(id));
  if (!r || r.world_id !== worldId) throw new DefError('Note wiki tidak ditemukan.');
  return { ...pageOut(r), body: r.body_md };
}

/**
 * Simpan isi halaman (judul + markdown) = versi baru. base = versi yang dibuka editor; beda = ConflictError.
 * Note HackMD juga bisa langsung diisi (pindah ke tracker): base 0, note: "Dipindah dari HackMD".
 */
function saveBody(worldId, id, { title, body, base, note = '' }, author) {
  const r = q.one.get(Number(id));
  if (!r || r.world_id !== worldId) throw new DefError('Note wiki tidak ditemukan.');
  const t = txt(title ?? r.title, 80, 'Judul', true);
  const b = String(body ?? '');
  if (b.length > 500000) throw new DefError('Isi terlalu panjang (maks. 500.000 huruf).');
  const want = Number(base ?? r.version);
  if (want !== r.version) throw new ConflictError({ version: r.version, title: r.title, body: r.body_md ?? '', updatedBy: r.updated_by, updatedAt: r.updated_at });
  if (r.body_md === b && r.title === t) return { version: r.version, unchanged: true };
  const version = r.version + 1;
  const who = String(author || '').slice(0, 60);
  db.transaction(() => {
    if (!q.body.run({ id: r.id, title: t, body: b, version, base: r.version, author: who }).changes) {
      throw new ConflictError({ version: r.version, title: r.title, body: r.body_md ?? '' });
    }
    q.revAdd.run(pageDoc(r.id), version, t, b, who, String(note).slice(0, 120));
  })();
  return { version, unchanged: false };
}

/** Terbitkan isi dari editor kolaborasi (tanpa versi baru). Halaman yang masih di HackMD tidak disentuh. */
function setLive(id, body, author) {
  const b = String(body ?? '');
  if (b.length > 500000) throw new DefError('Isi terlalu panjang (maks. 500.000 huruf).');
  q.live.run({ id: Number(id), body: b, author: String(author || '').slice(0, 60) });
}

// ===== Draf halaman wiki (2026-12-26; sama dengan draf halaman class di classlist-source.js) =====
// kv wiki_page_drafts = { <id>: { body, base, by, at } }, DM-ONLY. Halaman yang dihapus lalu dipulihkan (id sama) mendapat drafnya lagi.
const kvOne = db.prepare('SELECT value FROM kv WHERE key = ?');
const kvPut = db.prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value');
const readDrafts = () => JSON.parse(kvOne.get('wiki_page_drafts')?.value || '{}');
const putDraft = (id, d) => { const all = readDrafts(); if (d) all[id] = d; else delete all[id]; kvPut.run('wiki_page_drafts', JSON.stringify(all)); };
const nowText = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
function draftOf(id) {
  const d = readDrafts()[id];
  return d ? { body: d.body, by: d.by, at: d.at, stale: d.base !== (q.one.get(Number(id))?.body_md ?? '') } : null;
}
function startDraft(worldId, id, { author = '', body = null } = {}) {
  const live = source(worldId, id);
  if (live.body == null) throw new DefError('Note ini masih di HackMD. Tekan "Pindahkan ke tracker" dulu.');
  if (readDrafts()[live.id]) throw new DefError('Halaman ini sudah punya draf.');
  putDraft(live.id, { body: body ?? live.body, base: live.body, by: String(author).slice(0, 60), at: nowText() });
}
function saveDraft(id, body, { author = '' } = {}) {
  const d = readDrafts()[id];
  if (!d) return { error: 'Draf ini sudah tidak ada.' };
  if (body.length > 500000) return { error: 'Isi terlalu panjang.' };
  if (d.body !== body) putDraft(id, { ...d, body, by: String(author || d.by).slice(0, 60), at: nowText() });
  return {};
}
const dropDraft = (id) => putDraft(Number(id), null);
/** Terbitkan draf = versi baru. Yang terbit berubah sejak draf dibuat → galat code 'stale' sampai disetujui. */
function publishDraft(worldId, id, { author = '', okStale = false } = {}) {
  const d = draftOf(id);
  if (!d) throw new DefError('Draf ini sudah tidak ada.');
  if (d.stale && !okStale) throw Object.assign(new DefError('Isi yang terbit sudah berubah sejak draf ini dibuat. Kalau diterbitkan, perubahan itu tertimpa isi draf.'), { code: 'stale' });
  const live = source(worldId, id);
  const r = saveBody(worldId, id, { title: live.title, body: d.body, base: live.version, note: 'Draf diterbitkan' }, author);
  dropDraft(id);
  return r;
}

/** Ganti judul halaman tracker (editor). */
function setTitle(worldId, id, title) {
  const r = q.one.get(Number(id));
  if (!r || r.world_id !== worldId) throw new DefError('Note wiki tidak ditemukan.');
  const t = txt(title, 80, 'Judul', true);
  q.titleSet.run(t, r.id);
  return t;
}

/** Daftar versi (tanpa isi) satu dokumen. */
const history = (doc) => q.revList.all(doc).map((x) => ({ version: x.version, title: x.title, author: x.author, note: x.note, at: x.created_at, size: x.size }));
const revision = (doc, version) => q.revOne.get(doc, Number(version)) || null;

/** Kembalikan halaman ke isi versi lama (jadi versi baru; riwayat tidak dihapus). */
function restore(worldId, id, version, base, author) {
  const rev = revision(pageDoc(Number(id)), version);
  if (!rev) throw new DefError('Versi itu tidak ada.');
  return saveBody(worldId, id, { title: rev.title, body: rev.body, base, note: `Dikembalikan ke versi ${rev.version}` }, author);
}


/** Impor CSV: dicocokkan dengan link note (sel kosong = tidak diubah untuk note yang sudah ada). */
function importRows(worldId, rows) {
  if (!Array.isArray(rows) || !rows.length) throw new DefError('Tidak ada baris untuk diimpor.');
  if (rows.length > 500) throw new DefError('Terlalu banyak baris (maks. 500 sekali impor).');
  const res = { added: 0, updated: 0, errors: [] };
  const seen = new Set();
  db.transaction(() => {
    rows.forEach((values, i) => {
      try {
        const link = splitLinks(pickCols(values, { l: ['Link', 'links'] }).l)[0];
        const ref = link && noteRef(link);
        if (!ref) throw new DefError('Link kosong / bukan alamat note.');
        if (seen.has(ref.id)) throw new DefError('note dobel di file.');
        seen.add(ref.id);
        const cur = q.byNote.get(worldId, ref.id);
        const vals = cur ? Object.fromEntries(Object.entries(values).filter(([, x]) => String(x ?? '').trim() !== '')) : values;
        const r = save(worldId, vals, cur ? cur.id : null);
        if (r.created) res.added += 1; else res.updated += 1;
      } catch (err) {
        if (!(err instanceof DefError)) throw err;
        res.errors.push(`baris ${i + 2}: ${err.message}`);
      }
    });
  })();
  return res;
}

// ===== Lore =====

const LORE_COLS = { name: ['name', 'Nama'], body: ['body', 'Isi'], visibility: ['visibility', 'Visibilitas'] };

function loreRow(worldId, values, cur) {
  const v = pickCols(values, LORE_COLS);
  const has = (k) => k in v;
  const name = has('name') || !cur ? txt(v.name, 60, 'Nama lore', true).replace(/\s+/g, ' ') : cur.name;
  if (/[{}]/.test(name)) throw new DefError('Nama lore tidak boleh berisi { atau }.');
  return {
    world_id: worldId,
    name,
    body: has('body') ? txt(v.body, 20000, 'Isi lore') : cur?.body ?? '',
    visibility: has('visibility') && String(v.visibility).trim() !== '' ? visOf(v.visibility, 'Visibilitas lore') : cur?.visibility ?? 'terkunci',
  };
}

/** Simpan lore. Ganti nama → yang sudah dibuka ikut pindah ke nama baru. */
function saveLore(worldId, values, id) {
  const cur = id != null && id !== '' ? q.loreOne.get(Number(id)) : null;
  if (id != null && id !== '' && (!cur || cur.world_id !== worldId)) throw new DefError('Lore tidak ditemukan.');
  const out = loreRow(worldId, values || {}, cur);
  const dup = q.loreByName.get(worldId, out.name);
  if (dup && dup.id !== cur?.id) throw new DefError(`Lore "${out.name}" sudah ada.`);
  return db.transaction(() => {
    let lid;
    if (cur) {
      q.loreUpdate.run({ ...out, id: cur.id });
      lid = cur.id;
      if (lockKey(cur.name) !== lockKey(out.name)) q.unlockRename.run(lockKey(out.name), worldId, lockKey(cur.name));
    } else lid = q.loreInsert.run(out).lastInsertRowid;
    return { id: lid, created: !cur, name: out.name };
  })();
}

function removeLore(worldId, id) {
  const cur = q.loreOne.get(Number(id));
  if (!cur || cur.world_id !== worldId) throw new DefError('Lore tidak ditemukan.');
  db.transaction(() => {
    q.unlockDelKey.run(worldId, lockKey(cur.name));
    q.loreDel.run(cur.id);
  })();
  return cur.name;
}

function importLore(worldId, rows) {
  if (!Array.isArray(rows) || !rows.length) throw new DefError('Tidak ada baris untuk diimpor.');
  if (rows.length > 1000) throw new DefError('Terlalu banyak baris (maks. 1000 sekali impor).');
  const res = { added: 0, updated: 0, errors: [] };
  const seen = new Set();
  db.transaction(() => {
    rows.forEach((values, i) => {
      try {
        const name = String(pickCols(values, { n: ['name', 'Nama'] }).n ?? '').trim();
        if (!name) throw new DefError('Nama kosong.');
        if (seen.has(name.toLowerCase())) throw new DefError(`"${name}" dobel di file.`);
        seen.add(name.toLowerCase());
        const cur = q.loreByName.get(worldId, name);
        const vals = cur ? Object.fromEntries(Object.entries(values).filter(([, x]) => String(x ?? '').trim() !== '')) : values;
        const r = saveLore(worldId, vals, cur ? cur.id : null);
        if (r.created) res.added += 1; else res.updated += 1;
      } catch (err) {
        if (!(err instanceof DefError)) throw err;
        res.errors.push(`baris ${i + 2}: ${err.message}`);
      }
    });
  })();
  return res;
}

// ===== Salinan ke Google Sheet (tab Wiki & Lore) =====

const HEADERS = ['Judul', 'Link', 'Urutan', 'Folder', 'Campaign', 'Visibilitas'];
const LORE_HEADERS = ['Nama', 'Visibilitas', 'Isi'];
const exportRows = (worldId) => list(worldId).map((p) => [p.title, p.links.join('\n'), p.sort, p.folder, p.campaign, VIS_OUT[p.visibility]]);
const exportLore = (worldId) => loreList(worldId).map((l) => [l.name, VIS_OUT[l.visibility], l.body]);

/**
 * Isi awal (sekali per dunia): daftar lama dari tab Wiki Sheet (tersimpan di aturan terakhir) → dunia pertama.
 * HARUS setelah loadCachedRules(), supaya yang diimpor daftar asli dari Sheet.
 */
function importLegacy(worldId, legacy) {
  if (worldId == null) return;
  const key = `wiki:imported:${worldId}`;
  if (q.kvGet.get(key)) return;
  const first = stmt.worldAll.all()[0];
  db.transaction(() => {
    q.kvSet.run(key, new Date().toISOString());
    if (!first || first.id !== worldId) return;
    for (const w of legacy || []) {
      const links = (w.aliases && w.aliases.length ? w.aliases : [w.edit]).filter(Boolean);
      const main = links.length && noteRef(links[0]);
      if (!main || !main.src || q.byNote.get(worldId, main.id)) continue;
      q.insert.run({
        world_id: worldId, campaign_id: null, note_id: main.id, title: w.title || main.id, links: links.join('\n'),
        folder: w.folder || '', sort: Number.isInteger(w.order) ? w.order : 9999, visibility: 'semua',
      });
    }
  })();
}

module.exports = {
  setLive, setTitle,
  q, ConflictError, pageDoc, source, saveBody, history, revision, restore, freeNoteId, noteRef, noteIdFrom, list, loreList, hasPages, pagesFor, openKeys, loreByName, unlockState, setUnlocked, lockKey, noteKey,
  save, remove, trash, untrash, draftOf, startDraft, saveDraft, dropDraft, publishDraft, importRows, saveLore, removeLore, importLore, HEADERS, LORE_HEADERS, exportRows, exportLore, importLegacy, VIS_OUT,
};
