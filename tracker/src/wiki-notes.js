// wiki-notes.js — panel kanan wiki (TODO 9 tahap B3, keputusan 2026-11-30): komentar & bookmark.
//
// Komentar menempel ke halaman (section '') atau satu bagian (id judul, sama dengan alamat /wiki#<halaman>/<bagian>).
//   umum    = terlihat semua orang di DUNIA itu yang boleh membaca bagian tersebut (semua campaign di dunia itu)
//   pribadi = hanya penulisnya (DM pun tidak)
// Bookmark: fav = favorit pribadi; pin = disematkan DM untuk satu campaign. "Terakhir dibaca" = localStorage browser.
//
// Visibilitas DICEK DI SERVER setiap kali dibaca: halaman harus terlihat penonton (bukan note DM / campaign lain /
// note terkunci yang belum dibuka), dan bagiannya harus ada di halaman versi penonton itu (bagian di :::dm /
// :::terkunci yang belum dibuka tidak ada → komentar/bookmark-nya tidak dikirim). Kalau judul bagian sudah tidak ada
// untuk siapa pun (diganti/dihapus), komentar pindah ke tingkat halaman — hanya kalau "gerbang" yang dicatat saat
// komentar dibuat (gate: null = umum, 'dm', 'k:<blok terkunci>', 'n:<note terkunci>') terbuka untuk penonton.
// Penulis selalu melihat komentarnya sendiri (teksnya sendiri, tidak membocorkan apa pun).
const { db } = require('./db');
const wiki = require('./wiki');
const wikiDb = require('./wiki-db');
const { DefError } = require('./defs');

db.exec(`
  CREATE TABLE IF NOT EXISTS wiki_comments (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    world_id      INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    page_id       TEXT NOT NULL,                 -- id alamat halaman (/wiki#<page_id>)
    section       TEXT NOT NULL DEFAULT '',      -- id judul bagian ('' = halaman)
    section_title TEXT NOT NULL DEFAULT '',      -- judul bagian saat komentar dibuat (kalau bagiannya hilang)
    gate          TEXT,                          -- null | 'dm' | 'k:<nama>' | 'n:<note>' (lihat atas)
    parent_id     INTEGER REFERENCES wiki_comments(id) ON DELETE CASCADE,
    kind          TEXT NOT NULL CHECK (kind IN ('umum', 'pribadi')),
    owner         TEXT NOT NULL,                 -- 'c:<id karakter>' (pemain) | 'a:<id akses>' (DM/Admin)
    author        TEXT NOT NULL DEFAULT '',
    campaign_id   INTEGER,
    body          TEXT NOT NULL,
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    edited_at     TEXT
  );
  CREATE INDEX IF NOT EXISTS wiki_comments_page ON wiki_comments (world_id, page_id);
  CREATE TABLE IF NOT EXISTS wiki_bookmarks (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    world_id    INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    kind        TEXT NOT NULL CHECK (kind IN ('fav', 'pin')),
    owner       TEXT NOT NULL DEFAULT '',        -- fav: pemiliknya; pin: '' (milik campaign)
    campaign_id INTEGER,                         -- pin: campaign yang melihat
    page_id     TEXT NOT NULL,
    section     TEXT NOT NULL DEFAULT '',
    label       TEXT NOT NULL DEFAULT '',        -- "Judul halaman › Bagian" saat dibuat
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS wiki_bookmarks_one ON wiki_bookmarks (world_id, kind, owner, IFNULL(campaign_id, 0), page_id, section);
`);

const q = {
  comments: db.prepare('SELECT * FROM wiki_comments WHERE world_id = ? AND page_id = ? ORDER BY id'),
  comment: db.prepare('SELECT * FROM wiki_comments WHERE id = ?'),
  add: db.prepare(`INSERT INTO wiki_comments (world_id, page_id, section, section_title, gate, parent_id, kind, owner, author, campaign_id, body)
    VALUES (@world_id, @page_id, @section, @section_title, @gate, @parent_id, @kind, @owner, @author, @campaign_id, @body)`),
  edit: db.prepare("UPDATE wiki_comments SET body = ?, edited_at = datetime('now') WHERE id = ?"),
  del: db.prepare('DELETE FROM wiki_comments WHERE id = ? OR parent_id = ?'),
  recent: db.prepare("SELECT COUNT(*) AS n FROM wiki_comments WHERE owner = ? AND created_at > datetime('now', '-1 hour')"),
  marks: db.prepare(`SELECT * FROM wiki_bookmarks WHERE world_id = ? AND ((kind = 'fav' AND owner = ?) OR (kind = 'pin' AND campaign_id = ?)) ORDER BY id DESC`),
  markAdd: db.prepare('INSERT OR IGNORE INTO wiki_bookmarks (world_id, kind, owner, campaign_id, page_id, section, label) VALUES (?, ?, ?, ?, ?, ?, ?)'),
  // Balasan orang lain untuk komentar milik penonton (terbaru dulu); disaring lagi lewat commentsFor.
  replies: db.prepare(`SELECT r.id, r.page_id FROM wiki_comments r JOIN wiki_comments p ON p.id = r.parent_id
    WHERE r.world_id = ? AND p.owner = ? AND r.owner <> ? ORDER BY r.id DESC LIMIT 50`),
  markDel: db.prepare('DELETE FROM wiki_bookmarks WHERE world_id = ? AND kind = ? AND owner = ? AND IFNULL(campaign_id, 0) = IFNULL(?, 0) AND page_id = ? AND section = ?'),
};

/** Pemilik: pemain = karakternya (tetap walau kode diganti), DM/Admin = kode aksesnya. */
const ownerOf = (user) => (user.role === 'Pemain' ? `c:${user.char_id}` : `a:${user.id}`);
const decode = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (all, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[e]));
const plain = (html) => decode(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

/**
 * Halaman versi penonton ini: { ok, title, heads: Map(id bagian → judul), gates: Map(id bagian → gate blok) }.
 * ok = false kalau halaman tidak ada / tidak boleh dilihat / masih terkunci. Disimpan per request (memo).
 */
async function pageView(viewer, pageId, memo = new Map()) {
  const k = `${viewer.dm ? 'dm' : viewer.charId || '-'}|${pageId}`;
  if (memo.has(k)) return memo.get(k);
  const p = await wiki.page(pageId, viewer);
  const out = { ok: p.status === 200 && !p.locked, title: p.title || pageId, heads: new Map(), gates: new Map() };
  if (out.ok) {
    // Judul (id="h-…") + blok DM/terkunci yang membungkusnya (hanya berarti di versi DM).
    const stack = [];
    for (const m of p.html.matchAll(/<div class="box box-(dm|lock)"(?: data-lock="([^"]*)")?>|<div\b[^>]*>|<\/div>|<h[1-6] id="h-([^"]*)">([\s\S]*?)<\/h[1-6]>/g)) {
      if (m[0].startsWith('<h')) {
        const id = decode(m[3]);
        out.heads.set(id, plain(m[4]));
        const g = [...stack].reverse().find(Boolean);
        if (g) out.gates.set(id, g);
      } else if (m[0] === '</div>') stack.pop();
      else stack.push(m[1] === 'dm' ? 'dm' : m[1] === 'lock' ? (m[2] ? wikiDb.lockKey(decode(m[2])) : 'dm') : null);
    }
    out.noteGate = p.visibility === 'dm' ? 'dm' : p.visibility === 'terkunci' && p.id ? wikiDb.noteKey(p.id) : null;
  }
  memo.set(k, out);
  return out;
}

const publicViewer = (viewer) => ({ worldId: viewer.worldId, campaignId: viewer.campaignId, charId: null, dm: false });
const dmViewer = (viewer) => ({ ...viewer, charId: null, dm: true });

/** Gerbang bagian ini (dicatat saat komentar dibuat): siapa saja yang boleh tahu bagian ini ada. */
async function gateOf(viewer, pageId, section, memo) {
  const pub = await pageView(publicViewer(viewer), pageId, memo);
  const full = await pageView(dmViewer(viewer), pageId, memo);
  if (!pub.ok) return full.noteGate || 'dm'; // halaman sendiri tidak umum (note DM / terkunci / entri tersembunyi)
  if (!section || pub.heads.has(section)) return null;
  return full.gates.get(section) || 'dm';
}

function gatePass(gate, viewer, open) {
  if (!gate || viewer.dm) return true;
  if (gate === 'dm') return false;
  return open.has(gate);
}

/** Bagian sudah tidak ada untuk siapa pun (judul diganti/dihapus)? */
async function orphan(viewer, pageId, section, memo) {
  if (!section) return false;
  return !(await pageView(dmViewer(viewer), pageId, memo)).heads.has(section);
}

/**
 * Komentar satu halaman untuk penonton ini.
 * @returns {Promise<object[]>} { id, parent, section, sectionTitle, orphan, kind, author, mine, body, created, edited, canEdit, canDelete }
 */
async function commentsFor(viewer, me, pageId, memo = new Map()) {
  const view = await pageView(viewer, pageId, memo);
  if (!view.ok) return [];
  const open = wikiDb.openKeys(viewer);
  const rows = q.comments.all(viewer.worldId, String(pageId));
  const shown = new Map();
  for (const c of rows) {
    const mine = c.owner === me;
    if (c.kind === 'pribadi' && !mine) continue;
    const parent = c.parent_id ? shown.get(c.parent_id) : null;
    if (c.parent_id && !parent) continue; // balasan hanya terlihat bersama induknya
    let section = parent ? parent.section : c.section;
    let isOrphan = parent ? parent.orphan : false;
    if (!parent && section && !view.heads.has(section)) {
      // Bagian tidak ada di versi penonton ini: rahasia untuknya (sembunyikan) atau memang sudah dihapus (→ tingkat halaman).
      if (!mine && !((await orphan(viewer, pageId, section, memo)) && gatePass(c.gate, viewer, open))) continue;
      isOrphan = true;
      section = '';
    }
    shown.set(c.id, {
      id: c.id, parent: c.parent_id, section, sectionTitle: isOrphan ? (parent ? parent.sectionTitle : c.section_title) : view.heads.get(section) || '',
      orphan: isOrphan, kind: c.kind, author: c.author, mine, body: c.body, created: c.created_at, edited: c.edited_at,
      canEdit: mine, canDelete: mine || (viewer.dm && c.kind === 'umum'),
    });
  }
  return [...shown.values()];
}

/** Bookmark penonton ini (favorit sendiri + sematan campaign-nya) yang masih bisa dibuka. */
async function bookmarksFor(viewer, me, memo = new Map()) {
  const out = { favs: [], pins: [] };
  for (const b of q.marks.all(viewer.worldId, me, viewer.campaignId ?? -1)) {
    const view = await pageView(viewer, b.page_id, memo);
    if (!view.ok) continue;
    if (b.section && !view.heads.has(b.section)) continue;
    const item = { page: b.page_id, section: b.section, title: view.title, sectionTitle: b.section ? view.heads.get(b.section) : '' };
    (b.kind === 'pin' ? out.pins : out.favs).push(item);
  }
  return out;
}

/**
 * Balasan untuk komentar penonton ini di seluruh wiki dunianya (maks. 15, terbaru dulu).
 * Hanya yang lolos commentsFor (halaman & bagian terlihat untuknya), jadi tidak membocorkan apa pun.
 * @returns {Promise<{id, page, title, section, sectionTitle, author, body, created}[]>}
 */
async function repliesFor(viewer, me, memo = new Map()) {
  const rows = q.replies.all(viewer.worldId, me, me);
  const out = [];
  const pages = new Map();
  for (const r of rows) {
    if (out.length >= 15) break;
    if (!pages.has(r.page_id)) pages.set(r.page_id, await commentsFor(viewer, me, r.page_id, memo));
    const c = pages.get(r.page_id).find((x) => x.id === r.id);
    if (!c) continue;
    const view = await pageView(viewer, r.page_id, memo);
    out.push({ id: c.id, page: r.page_id, title: view.title, section: c.section, sectionTitle: c.sectionTitle, author: c.author,
      body: c.body.length > 140 ? `${c.body.slice(0, 140)}…` : c.body, created: c.created });
  }
  return out;
}

/** Jumlah komentar per bagian (untuk tombol komentar di judul) dari daftar yang sudah disaring. */
const countsOf = (list) => list.reduce((m, c) => { const k = c.section || ''; m[k] = (m[k] || 0) + 1; return m; }, {});

// ===== Ubah =====

async function checkTarget(viewer, pageId, section, memo) {
  const view = await pageView(viewer, String(pageId || ''), memo);
  if (!view.ok) throw new DefError('Halaman ini tidak ada atau belum terbuka untukmu.');
  const sec = String(section || '');
  if (sec && !view.heads.has(sec)) throw new DefError('Bagian ini tidak ada di halaman.');
  return { view, sec };
}

async function addComment(viewer, user, { page, section, kind, body, parent }) {
  const me = ownerOf(user);
  const text = String(body ?? '').replace(/\r\n?/g, '\n').trim();
  if (!text) throw new DefError('Komentar kosong.');
  if (text.length > 2000) throw new DefError('Komentar terlalu panjang (maks. 2.000 huruf).');
  if (q.recent.get(me).n >= 60) throw new DefError('Terlalu banyak komentar dalam satu jam. Coba lagi nanti.');
  const memo = new Map();
  let k = kind === 'pribadi' ? 'pribadi' : 'umum';
  let sec = String(section || '');
  let par = null;
  if (parent != null && parent !== '') {
    par = q.comment.get(Number(parent));
    const visible = par && par.world_id === viewer.worldId && par.page_id === String(page)
      && (await commentsFor(viewer, me, page, memo)).some((c) => c.id === par.id);
    if (!visible) throw new DefError('Komentar yang dibalas tidak ditemukan.');
    if (par.parent_id) par = q.comment.get(par.parent_id); // satu tingkat balasan saja
    if (par.kind === 'pribadi' && par.owner !== me) throw new DefError('Catatan pribadi tidak bisa dibalas.');
    k = par.kind;
    sec = par.section;
  }
  const { view } = await checkTarget(viewer, page, par ? '' : sec, memo);
  const id = q.add.run({
    world_id: viewer.worldId, page_id: String(page), section: sec, section_title: view.heads.get(sec) || '',
    gate: par ? par.gate : await gateOf(viewer, String(page), sec, memo), parent_id: par ? par.id : null, kind: k, owner: me,
    author: authorName(user), campaign_id: viewer.campaignId ?? null, body: text,
  }).lastInsertRowid;
  return { id };
}

function authorName(user) {
  if (user.role === 'Pemain') {
    const ch = require('./db').stmt.getChar.get(user.char_id);
    return (ch && ch.char_name) || user.char_id;
  }
  return user.role === 'Admin' ? `Admin${user.name && user.name !== 'Admin' ? ` ${user.name}` : ''}` : `DM${user.name ? ` ${user.name}` : ''}`;
}

function editComment(viewer, user, { id, body }) {
  const c = q.comment.get(Number(id));
  if (!c || c.world_id !== viewer.worldId || c.owner !== ownerOf(user)) throw new DefError('Komentar tidak ditemukan.');
  const text = String(body ?? '').replace(/\r\n?/g, '\n').trim();
  if (!text) throw new DefError('Komentar kosong.');
  if (text.length > 2000) throw new DefError('Komentar terlalu panjang (maks. 2.000 huruf).');
  q.edit.run(text, c.id);
}

/** Hapus: penulisnya, atau DM/Admin dunia itu untuk komentar umum. Balasannya ikut terhapus. */
function removeComment(viewer, user, { id }) {
  const c = q.comment.get(Number(id));
  const mine = c && c.owner === ownerOf(user);
  if (!c || c.world_id !== viewer.worldId || !(mine || (viewer.dm && c.kind === 'umum'))) throw new DefError('Komentar tidak ditemukan.');
  q.del.run(c.id, c.id);
}

/** Favorit (siapa saja) / sematkan (DM, untuk campaign-nya). on = false → lepas. */
async function setBookmark(viewer, user, { page, section, kind, on }) {
  const pin = kind === 'pin';
  if (pin && (!viewer.dm || viewer.campaignId == null)) throw new DefError('Hanya DM yang bisa menyematkan untuk campaign.');
  const owner = pin ? '' : ownerOf(user);
  const cid = pin ? viewer.campaignId : null;
  if (on === false) { q.markDel.run(viewer.worldId, pin ? 'pin' : 'fav', owner, cid, String(page), String(section || '')); return; }
  const { view, sec } = await checkTarget(viewer, page, section, new Map());
  q.markAdd.run(viewer.worldId, pin ? 'pin' : 'fav', owner, cid, String(page), sec, [view.title, view.heads.get(sec)].filter(Boolean).join(' › '));
}

/**
 * API panel wiki. viewerOf(req, res) → { user, viewer } atau null (sudah dibalas 401/404).
 *   GET  /api/wiki-panel?page=<id>   bookmark + komentar halaman itu + jumlah per bagian
 *   GET  /api/wiki-replies           balasan orang lain untuk komentarku (seluruh dunia, versi penonton)
 *   POST /api/wiki-comment           { page, section, kind, body, parent }
 *   POST /api/wiki-comment-edit      { id, body }
 *   POST /api/wiki-comment-delete    { id }
 *   POST /api/wiki-bookmark          { page, section, kind: 'fav'|'pin', on }
 */
function mount(app, viewerOf) {
  const route = (fn) => async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const who = viewerOf(req, res);
    if (!who) return;
    try { res.json({ ok: true, ...(await fn(who.viewer, who.user, req.body || {}, req)) }); } catch (err) {
      if (err instanceof DefError) return res.status(400).json({ error: err.message });
      console.error(err);
      res.status(500).json({ error: 'Terjadi kesalahan di server.' });
    }
  };
  app.get('/api/wiki-panel', route(async (viewer, user, b, req) => {
    const memo = new Map();
    const me = ownerOf(user);
    const page = String(req.query.page || '');
    const comments = page ? await commentsFor(viewer, me, page, memo) : [];
    return { ...(await bookmarksFor(viewer, me, memo)), comments, counts: countsOf(comments), canPin: !!viewer.dm && viewer.campaignId != null };
  }));
  app.get('/api/wiki-replies', route(async (viewer, user) => ({ replies: await repliesFor(viewer, ownerOf(user)) })));
  app.post('/api/wiki-comment', route(async (viewer, user, b) => addComment(viewer, user, b)));
  app.post('/api/wiki-comment-edit', route(async (viewer, user, b) => { editComment(viewer, user, b); return {}; }));
  app.post('/api/wiki-comment-delete', route(async (viewer, user, b) => { removeComment(viewer, user, b); return {}; }));
  app.post('/api/wiki-bookmark', route(async (viewer, user, b) => { await setBookmark(viewer, user, b); return {}; }));
}

/** Karakter dihapus permanen: catatan pribadi & favoritnya ikut hilang (komentar umum tetap, nama penulis tersimpan). */
function forgetChar(charId) {
  db.prepare("DELETE FROM wiki_comments WHERE owner = ? AND kind = 'pribadi'").run(`c:${charId}`);
  db.prepare("DELETE FROM wiki_bookmarks WHERE kind = 'fav' AND owner = ?").run(`c:${charId}`);
}

/**
 * Note Class Lists dilebur ke Kompendium → Class: komentar & bookmark lamanya ikut pindah ke halaman/bagian yang sama isinya
 * (mis. bagian "Skills" Warrior → class-warrior, bagian Skill). Aman diulang (sesudahnya tidak ada lagi baris di alamat lama).
 */
function adoptMerged(worldId) {
  const m = wiki.mergedNote(worldId);
  if (!m) return 0;
  let n = 0;
  db.transaction(() => {
    for (const table of ['wiki_comments', 'wiki_bookmarks']) {
      for (const r of db.prepare(`SELECT id, section FROM ${table} WHERE world_id = ? AND page_id = ?`).all(worldId, m.id)) {
        const [page, ...rest] = m.to(r.section).split('/');
        const moved = db.prepare(`UPDATE OR IGNORE ${table} SET page_id = ?, section = ? WHERE id = ?`).run(page, decodeURIComponent(rest.join('/')), r.id).changes;
        if (!moved) db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(r.id); // bookmark yang sama sudah ada di tujuan
        n += 1;
      }
    }
  })();
  return n;
}

module.exports = { adoptMerged, mount, forgetChar, q, ownerOf, pageView, commentsFor, repliesFor, bookmarksFor, countsOf, addComment, editComment, removeComment, setBookmark, gateOf };
