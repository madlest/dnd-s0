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
`);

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
  return {
    id: r.id, noteId: r.note_id, title: r.title, links, link: links[0] || '', folder: r.folder, sort: r.sort,
    visibility: r.visibility, campaignId: r.campaign_id, campaign: campName(r.campaign_id),
    src: ref.src || null, edit: ref.edit || null, aliases: links.map((l) => noteRef(l)?.url).filter(Boolean),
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
    .filter((p) => p.campaignId == null || p.campaignId === viewer.campaignId)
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
  if (has('links') || !cur) {
    links = splitLinks(txt(Array.isArray(v.links) ? v.links.join('\n') : v.links, 1000, 'Link', true));
    if (links.length > 5) throw new DefError('Maks. 5 link per note.');
    for (const l of links) {
      const ref = noteRef(l);
      if (!ref || !ref.src) throw new DefError(`Link "${l.slice(0, 80)}" bukan alamat note HackMD (contoh: https://hackmd.io/@tim/NamaNote).`);
    }
  }
  const main = noteRef(links[0]);
  const folder = has('folder') ? txt(v.folder, 120, 'Folder').split('/').map((x) => x.trim()).filter(Boolean).join('/') : cur?.folder ?? '';
  return {
    world_id: worldId,
    note_id: main.id,
    title: has('title') || !cur ? txt(v.title, 80, 'Judul') || main.id : cur.title,
    links: links.map((l) => noteRef(l).url).join('\n'),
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
    if (cur) {
      q.update.run({ ...out, id: cur.id });
      pid = cur.id;
      if (cur.note_id !== out.note_id) q.unlockRename.run(noteKey(out.note_id), worldId, noteKey(cur.note_id));
    } else pid = q.insert.run(out).lastInsertRowid;
    return { id: pid, created: !cur, name: out.title };
  })();
}

function remove(worldId, id) {
  const cur = q.one.get(Number(id));
  if (!cur || cur.world_id !== worldId) throw new DefError('Note wiki tidak ditemukan.');
  db.transaction(() => {
    q.unlockDelKey.run(worldId, noteKey(cur.note_id));
    q.del.run(cur.id);
  })();
  return cur.title;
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
  q, noteRef, noteIdFrom, list, loreList, hasPages, pagesFor, openKeys, loreByName, unlockState, setUnlocked, lockKey, noteKey,
  save, remove, importRows, saveLore, removeLore, importLore, HEADERS, LORE_HEADERS, exportRows, exportLore, importLegacy, VIS_OUT,
};
