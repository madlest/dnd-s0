// server.js — web server + realtime (Socket.IO).
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const rules = require('./rules');
const skillEdit = require('./skill-edit');
const charSkills = require('./char-skills');
const unlockable = require('./unlockable');
const sheet = require('./char-sheet');
const bestiary = require('./bestiary');
const { DATA_DIR, db, stmt, login, whoIs, logout, pruneSessions, SESSION_DAYS, seedIfEmpty, seedInventoryIfEmpty, ensureDefaultEncounter, firstCampaignId, worldOf, adminCodeJustCreated } = require('./db');
const actions = require('./actions');
const defs = require('./defs');
const wiki = require('./wiki');
const wikiDb = require('./wiki-db');
const extraSpoiler = require('./extra-spoiler');
const skills = require('./skills');
const classListExport = require('./classlist-export');
const undo = require('./undo');
const recap = require('./recap');
const notes = require('./notes');
const { createBackups } = require('./backup');
const { version: VERSION } = require('../package.json');

// Cadangan database mingguan (backup.js). Di VM BACKUP_DIR=/backups (= ~/dnd-s0/backups/auto di host).
const backups = createBackups({
  dir: process.env.BACKUP_DIR || path.join(DATA_DIR, 'backups'),
  days: Number(process.env.BACKUP_DAYS ?? 7),
  keep: Number(process.env.BACKUP_KEEP || 8),
});

// Sinkron Google Sheets: aktif kalau SHEET_ID & file kunci service account diisi.
const SHEET_ID = process.env.SHEET_ID || '';
const SHEET_KEY = process.env.GOOGLE_APPLICATION_CREDENTIALS || '';
let sheetSync = null;
// Note Class Lists (HackMD) = sumber class/skill/boost/feat. Kosong = pakai Sheet / data contoh.
const CLASSLIST_URL = process.env.CLASSLIST_URL || '';
let classList = null;

const PORT = Number(process.env.PORT || 8792);
const HOST = process.env.HOST || '127.0.0.1';
// Di VM (di belakang nginx + HTTPS) set COOKIE_SECURE=1.
const COOKIE_SECURE = process.env.COOKIE_SECURE === '1';
const COOKIE_NAME = 'sid';

const app = express();
// nginx di mesin yang sama. Di Docker, nginx terlihat dari IP jaringan Docker (172.x),
// jadi di VM set TRUST_PROXY=loopback,uniquelocal agar IP asli pemain terbaca (untuk batas login).
app.set('trust proxy', (process.env.TRUST_PROXY || 'loopback').split(',').map((s) => s.trim()));
app.disable('x-powered-by');

// Header keamanan untuk semua jawaban. CSP: skrip HANYA dari file tracker sendiri (tidak ada skrip inline /
// onclick="" di HTML), jadi kalau suatu saat ada teks berbahaya lolos ke halaman (mis. dari note wiki), skrip
// itu tidak dijalankan browser. Gambar boleh dari https mana pun (gambar di note HackMD).
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: https:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');
app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow'); // wiki tamu & seluruh tracker tidak didaftarkan mesin pencari
  next();
});
// Isi halaman wiki (editor) boleh besar; jalur lain tetap kecil.
const BIG_BODY = new Set(['/api/wiki-save', '/api/wiki-preview']);
const smallJson = express.json({ limit: '10kb' });
app.use((req, res, next) => (BIG_BODY.has(req.path) ? next() : smallJson(req, res, next)));

// ===== Cookie sederhana =====
function readCookie(header, name) {
  for (const part of String(header || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}
function setSessionCookie(res, token) {
  const parts = [`${COOKIE_NAME}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${60 * 60 * 24 * SESSION_DAYS}`];
  if (COOKIE_SECURE) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

// ===== Batas percobaan login (anti tebak kode) =====
// Hanya percobaan GAGAL yang dihitung (satu meja sering berbagi satu IP Wi-Fi, jadi salah ketik beberapa orang
// tidak langsung mengunci semua). Login berhasil TIDAK me-reset hitungan — kalau me-reset, pemisah kode sah
// bisa dipakai untuk terus menebak kode lain (mis. kode DM).
const LOGIN_MAX_FAIL = Number(process.env.LOGIN_MAX_FAIL || 30);
const LOGIN_WINDOW_MS = Number(process.env.LOGIN_FAIL_WINDOW_MS || 10 * 60 * 1000);
const failures = new Map(); // ip -> { n, since }
/** Sisa waktu blokir (ms) untuk IP ini, atau 0 kalau boleh mencoba. */
function loginBlockedFor(ip) {
  const f = failures.get(ip);
  if (!f) return 0;
  const left = f.since + LOGIN_WINDOW_MS - Date.now();
  if (left <= 0) { failures.delete(ip); return 0; }
  return f.n >= LOGIN_MAX_FAIL ? left : 0;
}
function loginFailed(ip) {
  const f = failures.get(ip);
  if (!f || Date.now() - f.since > LOGIN_WINDOW_MS) failures.set(ip, { n: 1, since: Date.now() });
  else f.n += 1;
}

// Peran yang boleh membuka tracker (Admin punya halaman sendiri: /admin).
const TRACKER_ROLES = new Set(['DM', 'Pemain']);
const SOCKET_ROLES = new Set(['Admin', 'DM', 'Pemain']);

// Sinkron Sheet hanya untuk campaign pertama ("DnD S0"). Wiki: milik dunia (TODO 6, wiki-db.js), tiap campaign
// melihat wiki dunianya sendiri.
const wikiCampaign = () => firstCampaignId();

// ===== API =====
app.post('/api/login', (req, res) => {
  const wait = loginBlockedFor(req.ip);
  if (wait) return res.status(429).json({ error: `Terlalu banyak kode salah dari jaringan ini. Coba lagi ${Math.max(1, Math.ceil(wait / 60000))} menit lagi.` });
  const result = login(req.body && req.body.code);
  if (!result) { loginFailed(req.ip); return res.status(401).json({ error: 'Kode salah.' }); }
  setSessionCookie(res, result.token);
  res.json({ role: result.access.role });
});

app.post('/api/logout', (req, res) => {
  logout(readCookie(req.headers.cookie, COOKIE_NAME));
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; Max-Age=0`);
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => {
  const user = whoIs(readCookie(req.headers.cookie, COOKIE_NAME));
  if (!user) return res.status(401).json({ error: 'Belum login.' });
  const camp = user.campaign_id != null ? stmt.campGet.get(user.campaign_id) : null;
  res.json({ role: user.role, charId: user.char_id, campaign: camp ? camp.name : null });
});

// ===== Wiki (baca note HackMD di tracker) =====
const WIKI_WORLD_COOKIE = 'wikiw';
const WIKI_AS_COOKIE = 'wikias'; // DM: "Lihat sebagai" karakter campaign-nya di wiki (hanya baca)
/** Wiki: Pemain, DM, dan Admin (Admin memilih dunia dari /admin). */
function wikiUser(req, res, opts = {}) {
  const user = whoIs(readCookie(req.headers.cookie, COOKIE_NAME));
  if (user && SOCKET_ROLES.has(user.role)) return user;
  // Tamu (opts.guest = jalur baca saja): cookie wikitamu dari /tamu/<alamat> dunia yang wiki tamunya menyala.
  const g = opts.guest ? guestWorld(req) : null;
  if (g) return { role: 'Tamu', guestWorld: g.id, campaign_id: null, char_id: null };
  res.status(401).json({ error: 'Belum login.' });
  return null;
}
const WIKI_GUEST_COOKIE = 'wikitamu';
const WIKI_SPOIL_COOKIE = 'wikispoil'; // tamu: class yang spoiler Extra Skill-nya sudah dikonfirmasi (di browser saja)
/** Dunia tamu dari cookie, atau null (alamat dimatikan / diganti = tidak berlaku lagi). */
function guestWorld(req) {
  const slug = readCookie(req && req.headers.cookie, WIKI_GUEST_COOKIE);
  return slug ? stmt.worldByGuest.get(slug) || null : null;
}
function guestSpoilers(req) {
  try { return new Set(JSON.parse(readCookie(req && req.headers.cookie, WIKI_SPOIL_COOKIE) || '[]').map(String)); } catch { return new Set(); }
}
function setCookie(res, name, value, maxAgeS) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', ...(maxAgeS != null ? [`Max-Age=${maxAgeS}`] : [])];
  if (COOKIE_SECURE) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}
/** Pemain & DM saja. */
function trackerUser(req, res) {
  const user = whoIs(readCookie(req.headers.cookie, COOKIE_NAME));
  if (!user || !TRACKER_ROLES.has(user.role)) { res.status(401).json({ error: 'Belum login.' }); return null; }
  return user;
}
/**
 * Penonton wiki: dunia campaign-nya + karakter (pemain) atau DM. Semua penyaringan visibilitas memakai ini.
 * DM yang memakai "Lihat sebagai pemain" di dashboard tetap DM di wiki (wiki dibuka di tab sendiri).
 * DM dengan cookie wikias=K1 (/wiki?sebagai=K1): penonton = karakter itu (viewAs), HANYA BACA (penulisan ditolak);
 * opts.real = abaikan wikias (editor, kolaborasi).
 */
function wikiViewer(user, req, opts = {}) {
  // Admin (TODO 9 tahap B4): dunia yang dipilih di /admin (cookie wikiw, dipasang /wiki?dunia=N); melihat & mengedit
  // seperti DM, termasuk note khusus campaign mana pun di dunia itu; tidak membuka kunci (tidak punya campaign).
  // Tamu: hanya baca, tanpa campaign & karakter → hanya catatan untuk semua campaign, tanpa blok DM/terkunci,
  // tanpa komentar/bookmark server. Extra Skill: konfirmasi spoiler disimpan di cookie browser (spoilers).
  if (user.role === 'Tamu') return { worldId: user.guestWorld, campaignId: null, charId: null, dm: false, guest: true, spoilers: guestSpoilers(req) };
  if (user.role === 'Admin') {
    const w = Number(readCookie(req && req.headers.cookie, WIKI_WORLD_COOKIE));
    return stmt.worldAll.all().some((x) => x.id === w) ? { worldId: w, campaignId: null, charId: null, dm: true, admin: true } : null;
  }
  if (user.campaign_id == null) return null;
  const worldId = defs.worldOfCampaign(user.campaign_id);
  if (user.role === 'DM' && !opts.real) {
    const as = viewAsChar(user, req);
    if (as) return { worldId, campaignId: user.campaign_id, charId: as.id, dm: false, viewAs: as.id };
  }
  return { worldId, campaignId: user.campaign_id, charId: user.role === 'Pemain' ? user.char_id : null, dm: user.role === 'DM' };
}
/** Karakter aktif campaign DM ini dari cookie wikias, atau null. */
function viewAsChar(user, req) {
  const id = readCookie(req && req.headers.cookie, WIKI_AS_COOKIE);
  if (!id || user.campaign_id == null) return null;
  const c = stmt.activeChars.all(user.campaign_id).find((x) => x.id === id);
  return c ? { id: c.id, name: c.char_name || c.id } : null;
}

app.get('/api/wiki', async (req, res) => {
  const user = wikiUser(req, res, { guest: true });
  if (!user) return;
  res.setHeader('Cache-Control', 'no-store');
  const v = wikiViewer(user, req);
  try {
    const world = v ? stmt.worldAll.all().find((x) => x.id === v.worldId) : null;
    // me = kunci penyimpanan di browser (tanda "Diperbarui" per penonton; bukan rahasia).
    const me = v ? `${user.role}:${v.charId || ''}:${v.campaignId ?? ''}:${v.worldId}` : user.role;
    // DM: daftar karakter untuk "Lihat sebagai" + karakter yang sedang dipakai (viewAs).
    const extra = user.role === 'DM' && user.campaign_id != null ? {
      chars: stmt.activeChars.all(user.campaign_id).map((c) => ({ id: c.id, name: c.char_name || c.id })),
      viewAs: v && v.viewAs ? viewAsChar(user, req) : null,
    } : user.role === 'Tamu' ? { guestSlug: world ? world.guest_slug : null } : user.role === 'Admin' ? { worlds: stmt.worldAll.all().map((x) => ({ id: x.id, name: x.name })), worldId: v ? v.worldId : null } : {};
    res.json({ role: user.role, me, world: world ? world.name : null, ...extra, tree: v ? await wiki.tree(v) : [{ title: null, children: [] }] });
  } catch (err) {
    res.status(502).json({ role: user.role, tree: [], error: err.name === 'TimeoutError' ? 'Wiki tidak menjawab.' : err.message });
  }
});

// Tamu bisa siapa saja: indeks (merender semua catatan) disimpan 60 detik per dunia + spoiler yang dibuka.
const guestIdx = new Map();
async function guestIndex(v) {
  const key = `${v.worldId}|${[...v.spoilers].sort().join(',')}`;
  const hit = guestIdx.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.pages;
  if (guestIdx.size > 200) guestIdx.clear();
  const pages = await wiki.index(v);
  guestIdx.set(key, { at: Date.now(), pages });
  return pages;
}
// Isi semua catatan per bagian + tag, untuk pencarian & filter tag di browser (tanpa Extra Skill, blok DM/terkunci).
app.get('/api/wiki-index', async (req, res) => {
  const user = wikiUser(req, res, { guest: true });
  if (!user) return;
  res.setHeader('Cache-Control', 'no-store');
  const v = wikiViewer(user, req);
  if (v && v.guest) return res.json({ pages: await guestIndex(v) });
  res.json({ pages: v ? await wiki.index(v) : [] });
});

app.get('/api/wiki/:id', async (req, res) => {
  const user = wikiUser(req, res, { guest: true });
  if (!user) return;
  const v = wikiViewer(user, req);
  const p = v ? await wiki.page(req.params.id, v) : { status: 404, error: 'Campaign ini belum punya wiki.' };
  if (p.status === 200 && v.dm && !v.admin) {
    // DM-ONLY: karakter campaign ini untuk tombol "Buka untuk…".
    p.chars = stmt.activeChars.all(user.campaign_id).map((c) => ({ id: c.id, name: c.char_name || c.id }));
  }
  res.setHeader('Cache-Control', 'no-store');
  res.status(p.status).json(p);
});

// Backlink ("Ditautkan dari") & tujuan satu [[link]] (Ctrl+klik di editor) — disaring per penonton.
app.get('/api/wiki-backlinks/:id', async (req, res) => {
  const user = wikiUser(req, res, { guest: true });
  if (!user) return;
  const v = wikiViewer(user, req);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ pages: v ? await wiki.backlinks(req.params.id, v) : [] });
});
// Perawatan wiki: hanya DM / Admin (tampilan DM sungguhan, bukan "Lihat sebagai").
app.get('/api/wiki-maintenance', async (req, res) => {
  const user = wikiUser(req, res);
  if (!user) return;
  res.setHeader('Cache-Control', 'no-store');
  const v = wikiViewer(user, req, { real: true });
  if (!v || !v.dm) return res.status(403).json({ error: 'Hanya DM / Admin.' });
  res.json(await wiki.maintenance(v));
});
app.get('/api/wiki-resolve', (req, res) => {
  const user = wikiUser(req, res, { guest: true });
  if (!user) return;
  const v = wikiViewer(user, req);
  const href = v ? wiki.resolveLink(String(req.query.ref || '').slice(0, 200), v) : null;
  res.setHeader('Cache-Control', 'no-store');
  res.status(href ? 200 : 404).json(href ? { href } : { error: 'Halaman tujuan link ini tidak ada.' });
});

// ===== Editor wiki (TODO 9 tahap B): isi halaman di tracker + riwayat =====
/** Nama penulis di riwayat: nama di kode akses, atau peran. */
const authorOf = (user) => (user.name ? `${user.name}` : user.role);
const wikiEditApi = require('./wiki-edit-api').mount({
  app,
  editorOf(req, res) {
    const user = whoIs(readCookie(req.headers.cookie, COOKIE_NAME));
    if (!user || !['DM', 'Admin'].includes(user.role)) { res.status(user ? 403 : 401).json({ error: user ? 'Hanya DM / Admin yang bisa mengedit wiki.' : 'Belum login.' }); return null; }
    const viewer = wikiViewer(user, req, { real: true });
    if (!viewer) { res.status(404).json({ error: 'Campaign ini belum punya dunia.' }); return null; }
    return { user, viewer, author: authorOf(user) };
  },
  changed: (worldId) => broadcastWorld(worldId),
  classList: () => classList,
});
// Panel kanan wiki: komentar & bookmark (TODO 9 tahap B3). Pemain & DM (penyaringan di wiki-notes.js).
require('./wiki-notes').mount(app, (req, res) => {
  const user = wikiUser(req, res);
  if (!user) return null;
  const viewer = wikiViewer(user, req);
  if (!viewer) { res.status(404).json({ error: 'Campaign ini belum punya wiki.' }); return null; }
  if (viewer.viewAs && req.method !== 'GET') { res.status(403).json({ error: 'Sedang melihat sebagai pemain (hanya baca). Kembali ke tampilan DM dulu.' }); return null; }
  return { user, viewer };
});
app.get('/wiki-edit', (req, res) => res.sendFile(path.join(PUBLIC, 'wiki-edit.html')));

// DM membuka / mengunci lagi bagian wiki dari halaman wiki (sama dengan aksi socket "wikiUnlock").
app.post('/api/wiki-unlock', (req, res) => {
  const user = trackerUser(req, res);
  if (!user) return;
  res.setHeader('Cache-Control', 'no-store');
  try {
    const r = actions.wikiUnlock(user, req.body || {});
    res.json({ ok: true, message: r.message });
    if (r.world != null) broadcastWorld(r.world); else broadcastCampaign(user.campaign_id);
    broadcastAdmin();
  } catch (err) {
    if (err instanceof actions.ActionError) return res.status(400).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Terjadi kesalahan di server.' });
  }
});

// Pemain mengonfirmasi spoiler Extra Skill satu class di wiki (extra-spoiler.js); terbuka seterusnya untuk karakternya.
app.post('/api/wiki-spoiler', (req, res) => {
  const user = wikiUser(req, res, { guest: true });
  if (!user) return;
  res.setHeader('Cache-Control', 'no-store');
  const viewer = wikiViewer(user, req);
  if (!viewer) return res.status(404).json({ error: 'Campaign ini belum punya wiki.' });
  if (viewer.viewAs) return res.status(403).json({ error: 'Sedang melihat sebagai pemain (hanya baca).' });
  if (viewer.guest) { // tamu: hanya diingat di browser ini (cookie), tidak tercatat di server
    const cls = String((req.body || {}).cls || '').trim();
    if (!extraSpoiler.extrasOf(viewer.worldId, cls).length) return res.status(400).json({ error: 'Class ini tidak punya Extra Skill.' });
    setCookie(res, WIKI_SPOIL_COOKIE, JSON.stringify([...new Set([...viewer.spoilers, cls])].slice(0, 50)), 60 * 60 * 24 * 365);
    return res.json({ ok: true });
  }
  try {
    const ch = viewer.charId != null ? stmt.getChar.get(viewer.charId) : null;
    const r = extraSpoiler.confirm(viewer, (req.body || {}).cls, ch && ch.char_name);
    res.json({ ok: true });
    if (r.added) broadcastCampaign(user.campaign_id); // log DM
  } catch (err) {
    if (err instanceof extraSpoiler.SpoilerError) return res.status(400).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Terjadi kesalahan di server.' });
  }
});

// ===== Health check (untuk pemantau luar, mis. UptimeRobot) =====
// Publik, jadi TANPA pesan galat / nama / data: hanya ya/tidak + waktu. 200 = semua sehat, 503 = ada yang bermasalah.
const MIN = 60 * 1000;
app.get('/health', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  // 2 menit pertama setelah mulai: sinkron/baca pertama mungkin belum selesai, jangan dianggap rusak.
  const fresh = (iso, ms) => (iso ? Date.now() - Date.parse(iso) < ms : process.uptime() < 120);
  let dbOk = false;
  try { dbOk = db.prepare('SELECT 1 AS x').get().x === 1; } catch { /* dbOk tetap false */ }
  const sh = sheetSync ? sheetSync.status() : null;
  const cl = classList ? classList.status() : null;
  const bk = backups.status();
  const checks = {
    db: { ok: dbOk },
    sheet: sh ? { ok: fresh(sh.lastOk, 5 * MIN), lastOk: sh.lastOk } : { ok: true, enabled: false },
    classlist: cl ? { ok: fresh(cl.lastOk, 2 * 60 * MIN), lastOk: cl.lastOk } : { ok: true, enabled: false },
    backup: bk.enabled ? { ok: !bk.error && fresh(bk.last, (Number(process.env.BACKUP_DAYS ?? 7) + 1) * 24 * 60 * MIN), last: bk.last } : { ok: true, enabled: false },
  };
  const ok = Object.values(checks).every((c) => c.ok);
  res.status(ok ? 200 : 503).json({ ok, version: VERSION, uptimeS: Math.round(process.uptime()), ...checks });
});

// ===== Halaman =====
const PUBLIC = path.join(__dirname, '..', 'public');
app.get('/', (req, res) => res.sendFile(path.join(PUBLIC, 'index.html')));
app.get('/pemain', (req, res) => res.sendFile(path.join(PUBLIC, 'player.html')));
app.get('/dm', (req, res) => res.sendFile(path.join(PUBLIC, 'dm.html')));
app.get('/wiki', (req, res) => {
  // DM: /wiki?sebagai=K1 → lihat wiki sebagai karakter itu (cookie sesi wikias); /wiki?sebagai= → kembali ke tampilan DM.
  if ('sebagai' in req.query) {
    const u = whoIs(readCookie(req.headers.cookie, COOKIE_NAME));
    const id = String(req.query.sebagai || '');
    const ok = u && u.role === 'DM' && id && u.campaign_id != null && stmt.activeChars.all(u.campaign_id).some((c) => c.id === id);
    const parts = [`${WIKI_AS_COOKIE}=${ok ? encodeURIComponent(id) : ''}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', ...(ok ? [] : ['Max-Age=0'])];
    if (COOKIE_SECURE) parts.push('Secure');
    res.setHeader('Set-Cookie', parts.join('; '));
    return res.redirect('/wiki');
  }
  // Admin membuka wiki satu dunia dari /admin: /wiki?dunia=N → ingat dunia itu (cookie), lalu halaman wiki biasa.
  const user = req.query.dunia ? whoIs(readCookie(req.headers.cookie, COOKIE_NAME)) : null;
  if (user && user.role === 'Admin' && stmt.worldAll.all().some((w) => w.id === Number(req.query.dunia))) {
    const parts = [`${WIKI_WORLD_COOKIE}=${Number(req.query.dunia)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${60 * 60 * 24 * SESSION_DAYS}`];
    if (COOKIE_SECURE) parts.push('Secure');
    res.setHeader('Set-Cookie', parts.join('; '));
    return res.redirect('/wiki');
  }
  res.sendFile(path.join(PUBLIC, 'wiki.html'));
});
// Wiki tamu: /tamu/<alamat> → ingat dunia itu (cookie wikitamu), lalu /wiki hanya baca. Login biasa tetap didahulukan.
app.get('/tamu/:slug', (req, res) => {
  const w = stmt.worldByGuest.get(String(req.params.slug).toLowerCase());
  if (!w) return res.status(404).type('text/plain').send('Wiki tamu ini tidak ada atau sudah dimatikan.');
  setCookie(res, WIKI_GUEST_COOKIE, w.guest_slug, 60 * 60 * 24 * 365);
  res.redirect('/wiki');
});
app.get('/robots.txt', (req, res) => res.type('text/plain').send('User-agent: *\nDisallow: /\n'));
app.get('/admin', (req, res) => res.sendFile(path.join(PUBLIC, 'admin.html')));
// no-cache: browser selalu cek versi terbaru ke server (cukup refresh biasa / F5).
app.use(express.static(PUBLIC, { index: false, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));

// ===== Realtime =====
const server = http.createServer(app);
const io = new Server(server);

/** Nama peserta encounter (karakter = nama karakter, musuh = nama musuh). */
function participantName(pt) {
  if (pt.kind === 'char') {
    const c = stmt.getChar.get(pt.ref_id);
    return c ? c.char_name || c.id : null;
  }
  const e = stmt.enemyGet.get(Number(pt.ref_id));
  return e ? e.name : null;
}

/**
 * Urutan giliran encounter yang SEDANG BERJALAN, untuk pemain.
 * Hanya nama & giliran (nama musuh boleh terlihat — keputusan pemilik repo 2026-11-21).
 * TIDAK berisi catatan DM, HP/MP/status musuh, atau encounter lain.
 */
function playerEncounter(charId, campaignId) {
  const enc = stmt.encRunning.get(campaignId);
  if (!enc) return null;
  // Musuh tersembunyi (enemies.hidden) TIDAK dikirim sama sekali. Kalau sedang gilirannya, pemain tetap melihat giliran
  // peserta terlihat sebelumnya (dilewati diam-diam, tanpa "???" — keputusan pemilik repo 2026-12-05).
  const all = stmt.partOf.all(enc.id);
  const isHidden = (pt) => pt.kind === 'enemy' && !!(stmt.enemyGet.get(Number(pt.ref_id)) || {}).hidden;
  let current = enc.current_participant;
  const at = all.findIndex((pt) => pt.id === current);
  if (at >= 0 && isHidden(all[at])) {
    current = null;
    for (let i = 1; i < all.length; i++) {
      const pt = all[(at - i + all.length) % all.length];
      if (!isHidden(pt) && participantName(pt)) { current = pt.id; break; }
    }
  }
  const order = all.filter((pt) => !isHidden(pt))
    .map((pt) => {
      const x = { id: pt.id, name: participantName(pt), kind: pt.kind, current: pt.id === current, me: pt.kind === 'char' && pt.ref_id === charId };
      // Musuh dari bestiary: HANYA deskripsi yang boleh dilihat (atau "???" kalau terkunci). Tanpa HP/AC/stat/skill.
      if (pt.kind === 'enemy') {
        const e = stmt.enemyGet.get(Number(pt.ref_id));
        const info = e && bestiary.playerInfo(e, campaignId, charId);
        if (info) Object.assign(x, info);
      }
      return x;
    })
    .filter((x) => x.name);
  return { id: enc.id, name: enc.name, round: enc.round, order };
}

function targetNameOf(r) {
  const pt = stmt.partGet.get(r.target_part);
  return pt ? participantName(pt) || '?' : '?';
}

/** Data untuk pemain: hanya karakternya + aturan class-nya. TANPA Extra Skill. */
function playerState(charId) {
  const character = stmt.getChar.get(charId);
  if (!character) return { error: 'Karakter tidak ditemukan.' };
  if (character.archived) return { error: 'Karakter ini diarsipkan DM.' };
  const camp = stmt.campGet.get(character.campaign_id);
  return {
    role: 'Pemain',
    campaign: campaignInfo(camp),
    character: sheet.playerChar(character), // TANPA catatan DM
    stats: sheet.statsOf(character), // stat (atribut/substat) karakter ini saja
    party: sheet.partyOf(character), // tab Party: teman se-campaign (HP/MP/status/deskripsi saja)
    walletRequests: sheet.q.reqOfChar.all(charId).map(sheet.walletReqOut),
    // Item & status dari dunia campaign. Item: lore DM-only/terkunci & syarat evolusi tidak dikirim.
    rules: { ...charSkills.viewFor(character), items: defs.playerItems(camp.world_id, camp.id, charId), statuses: defs.statuses(camp.world_id) },
    inventory: stmt.invFor.all(charId),
    statuses: stmt.statusFor.all('char', charId),
    log: stmt.recentLogFor.all(charId, 20),
    encounter: playerEncounter(charId, character.campaign_id),
    // Laporan aksi terakhir milik pemain ini (tanpa data musuh selain nama target).
    learnable: charSkills.learnableFor(character), // mode "Pelajari skill"
    skillRequests: charSkills.q.reqOfChar.all(charId).map(charSkills.requestOut),
    reports: stmt.repOfChar.all(charId).map((r) => ({ id: r.id, skill: r.skill, target: targetNameOf(r), hit: !!r.hit, kind: r.kind, amount: r.amount, status: r.status, note: r.note, roll: r.roll, state: r.state })),
  };
}

function groupStatus(rows) {
  const out = {};
  for (const r of rows) {
    (out[r.target_id] ||= []).push({ id: r.id, status: r.status, stack: r.stack, turns: r.turns, note: r.note });
  }
  return out;
}

/** Info campaign yang boleh dilihat semua anggotanya (bukan rahasia). */
function campaignInfo(c) {
  if (!c) return null;
  const w = stmt.worldGet.get(c.world_id);
  return {
    id: c.id, name: c.name, currencyName: c.currency_name, currencyShort: c.currency_short, category: c.category || '',
    world: w ? { id: w.id, name: w.name } : null, hasWiki: wikiDb.hasPages(c.world_id),
  };
}

/** Data untuk DM satu campaign: karakter + inventory + musuh + aturan lengkap. */
function dmState(cid) {
  const inventory = {};
  for (const row of stmt.invAll.all(cid)) (inventory[row.char_id] ||= []).push({ item: row.item, qty: row.qty });
  const isSheetCampaign = cid === wikiCampaign();
  return {
    role: 'DM',
    version: VERSION,
    campaign: campaignInfo(stmt.campGet.get(cid)),
    dmCodes: stmt.dmCodes.all(cid).map((r) => r.code), // DM-ONLY
    characters: stmt.allChars.all(cid),
    inventory,
    // DM-ONLY. Musuh dari bestiary: + stat salinan + data bestiary (skill, deskripsi, link wiki).
    enemies: stmt.enemyAll.all(cid).map((e) => ({ ...e, stats: bestiary.enemyStatsOf(e, worldOf(cid)), def: bestiary.enemyDef(e, worldOf(cid)) })),
    bestiary: bestiary.list(worldOf(cid)), // DM-ONLY: tab Data → Bestiary + "Tambah dari bestiary"
    bestiaryUnlocks: bestiary.unlocksOf(cid), // DM-ONLY: deskripsi musuh yang sudah dibuka
    // DM-ONLY: tab Data → Wiki & Lore (termasuk note DM / campaign lain di dunia ini) + yang sudah dibuka.
    wikiPages: wikiDb.list(worldOf(cid)),
    wikiLore: wikiDb.loreList(worldOf(cid)),
    wikiUnlocks: Object.fromEntries(wikiDb.unlockState(worldOf(cid), cid)),
    worldCampaigns: stmt.campOfWorld.all(worldOf(cid)).map((c) => ({ id: c.id, name: c.name })),
    statuses: { char: groupStatus(stmt.statusCharsOf.all(cid)), enemy: groupStatus(stmt.statusEnemiesOf.all(cid)) }, // status musuh = DM-ONLY
    // Item & status dunia campaign ini (lengkap untuk DM, termasuk lore DM-only & syarat evolusi).
    rules: { ...rules.dmRules(worldOf(cid)), items: defs.items(worldOf(cid)), statuses: defs.statuses(worldOf(cid)) },
    // Skill milik tiap karakter (dihitung server: class + diberikan/dipelajari, kunci & syarat level).
    charSkills: Object.fromEntries(stmt.allChars.all(cid).filter((c) => !c.archived).map((c) => [c.id, charSkills.viewFor(c)])),
    skillDefs: skillEdit.list(worldOf(cid)), // DM-ONLY: tab Data bagian Skill (termasuk Extra Skill & yang hilang)
    statDefs: sheet.stats(worldOf(cid)), // tab Data bagian Stat
    charStats: Object.fromEntries(stmt.allChars.all(cid).filter((c) => !c.archived).map((c) => [c.id, sheet.statsOf(c)])),
    otherWorlds: stmt.worldAll.all().filter((w) => w.id !== worldOf(cid)).map((w) => ({ id: w.id, name: w.name })), // impor stat dari dunia lain
    walletRequests: sheet.q.reqPending.all(cid).map((r) => {
      const c = stmt.getChar.get(r.char_id);
      return { ...sheet.walletReqOut(r), charName: c ? c.char_name || c.id : r.char_id, wallet: c ? c.wallet : 0 };
    }),
    unlocks: defs.unlocksOf(cid), // DM-ONLY: lore yang sudah dibuka (per karakter / seluruh campaign)
    log: stmt.recentLog.all(cid, 50),
    undo: undo.info(cid), // DM-ONLY: aksi DM terakhir yang bisa dibatalkan
    turnEffects: require('./turn-effects').pending(cid), // DM-ONLY: efek status per turn yang menunggu Terapkan/Lewati
    encounters: stmt.encAll.all(cid).map((enc) => ({ // DM-ONLY: termasuk catatan DM
      ...enc,
      participants: stmt.partOf.all(enc.id).map((pt) => ({ ...pt, name: participantName(pt) })).filter((x) => x.name),
    })),
    // Laporan aksi pemain yang menunggu persetujuan DM.
    reports: stmt.repPending.all(cid).map((r) => {
      const c = stmt.getChar.get(r.char_id);
      const enc = stmt.encGet.get(r.encounter_id);
      return { ...r, hit: !!r.hit, reporter: c ? c.char_name || c.id : r.char_id, target: targetNameOf(r), encounter: enc ? enc.name : '?' };
    }),
    // Permintaan "Pelajari skill" yang menunggu DM.
    skillRequests: charSkills.q.reqPending.all(cid).map((r) => {
      const c = stmt.getChar.get(r.char_id);
      return { ...charSkills.requestOut(r), charName: c ? c.char_name || c.id : r.char_id, points: c ? c.skill_points : 0 };
    }),
    playerCodes: Object.fromEntries(stmt.playerCodes.all(cid).map((r) => [r.char_id, r.code])), // DM-ONLY
    sheetUrl: SHEET_ID && isSheetCampaign ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(SHEET_ID)}/edit` : null,
    sync: sheetSync && isSheetCampaign ? sheetSync.status() : null, // DM-ONLY: status sinkron Sheet
    classlist: classList ? classList.status() : null, // DM-ONLY: status baca Class Lists
  };
}

/** Data halaman Admin: semua campaign + kode DM-nya (ADMIN-ONLY). */
function adminState() {
  const count = (sql, id) => db.prepare(sql).get(id).n;
  return {
    role: 'Admin',
    worlds: stmt.worldAll.all().map((w) => ({ id: w.id, name: w.name, guestSlug: w.guest_slug || '' })),
    campaigns: stmt.campAll.all().map((c) => ({
      ...campaignInfo(c),
      archived: !!c.archived,
      createdAt: c.created_at,
      dmCodes: stmt.dmCodes.all(c.id).map((r) => r.code),
      characters: count('SELECT COUNT(*) AS n FROM characters WHERE campaign_id = ? AND archived = 0', c.id),
      enemies: count('SELECT COUNT(*) AS n FROM enemies WHERE campaign_id = ?', c.id),
    })),
  };
}

const dmRoom = (cid) => `dm:${cid}`;

/** Kirim ulang state ke semua orang di satu campaign. */
function broadcastCampaign(cid) {
  io.to(dmRoom(cid)).emit('state', dmState(cid));
  for (const c of stmt.allChars.all(cid)) io.to(`char:${c.id}`).emit('state', playerState(c.id));
}

/** Kirim ulang ke semua campaign di satu dunia (data master dunia berubah). */
function broadcastWorld(worldId) {
  for (const c of stmt.campOfWorld.all(worldId)) broadcastCampaign(c.id);
}

/** Kirim ulang ke semua campaign (dipakai setelah aturan berubah, mis. Class Lists). */
function broadcastAll() {
  for (const c of stmt.campAll.all()) broadcastCampaign(c.id);
  broadcastAdmin();
}

/**
 * Satu karakter berubah. Tetap dikirim ke SEMUA pemain campaign: tab Party menampilkan HP/MP/status teman.
 * (Campaign kecil, jadi murah.) charId tetap dicatat untuk kejelasan pemanggil.
 */
function broadcastChange(cid, _charId) {
  broadcastCampaign(cid);
}

function broadcastAdmin() {
  if (io.sockets.adapter.rooms.get('admin')?.size) io.to('admin').emit('state', adminState());
}

/** Putuskan socket yang sesinya sudah tidak berlaku (kode diganti/dicabut, sesi kedaluwarsa). */
async function dropRevokedSockets() {
  for (const s of await io.fetchSockets()) {
    if (!whoIs(s.data.token)) s.disconnect(true);
  }
}

// Kolaborasi realtime editor wiki (collab.js, namespace /collab): hanya DM / Admin; Admin = dunia dari cookie wikiw.
require('./collab').mount(io, (socket) => {
  const user = whoIs(readCookie(socket.handshake.headers.cookie, COOKIE_NAME));
  if (!user || !['DM', 'Admin'].includes(user.role)) return null;
  const viewer = wikiViewer(user, { headers: socket.handshake.headers }, { real: true });
  return viewer ? { user, viewer, author: authorOf(user) } : null;
}, (viewer, id) => wikiEditApi.collabDoc(viewer, id));

// Catatan pribadi + bersama (notes.js, namespace /notes): pemain & DM campaign itu. ?as=K5 (&lihat=1) seperti socket utama.
require('./collab').mount(io, (socket) => {
  const user = whoIs(readCookie(socket.handshake.headers.cookie, COOKIE_NAME));
  const w = notes.who(user, socket.handshake.query.as, socket.handshake.query.lihat === '1');
  return w ? { user, viewer: w, author: w.author, readOnly: w.readOnly } : null;
}, (w, id) => notes.resolve(w, id), { name: '/notes', denied: 'Catatan hanya untuk pemain & DM campaign ini.' });

io.use((socket, next) => {
  const token = readCookie(socket.handshake.headers.cookie, COOKIE_NAME);
  const user = whoIs(token);
  if (!user) return next(new Error('Belum login.'));
  if (!SOCKET_ROLES.has(user.role)) return next(new Error('Kode ini tidak bisa membuka tracker.'));
  socket.data.token = token;
  next();
});

io.on('connection', (socket) => {
  const user = whoIs(socket.data.token);
  // DM memainkan karakter (mis. karakter "Dimainkan DM") lewat halaman pemain: /pemain?as=K5.
  // Socket ini hanya menerima data karakter itu; aksinya tetap atas nama DM (boleh semua).
  // Hanya karakter di campaign DM itu sendiri.
  const asChar = user.role === 'DM' && socket.handshake.query.as ? stmt.getChar.get(String(socket.handshake.query.as)) : null;
  const as = asChar && asChar.campaign_id === user.campaign_id ? asChar.id : '';
  if (user.role === 'Admin') {
    socket.join('admin');
    socket.emit('state', adminState());
  } else if (as) {
    // ?lihat=1 = "Lihat sebagai pemain": tampilan PERSIS seperti pemain itu, semua aksi ditolak (lihat handle()).
    socket.data.as = as;
    socket.data.viewOnly = socket.handshake.query.lihat === '1';
    socket.join(`char:${as}`);
    socket.emit('state', { ...playerState(as), ...(socket.data.viewOnly ? { viewAs: true } : { asDM: true }) });
  } else if (user.role === 'DM') {
    socket.join(dmRoom(user.campaign_id));
    socket.emit('state', dmState(user.campaign_id));
  } else {
    socket.join(`char:${user.char_id}`);
    socket.emit('state', playerState(user.char_id));
  }

  // Setiap aksi: cek ulang login (kode bisa saja sudah dicabut DM).
  function handle(fn, ev) {
    return (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      if (socket.data.viewOnly) return reply({ error: 'Mode "Lihat sebagai pemain": hanya tampilan, tombol tidak bisa dipakai.' });
      const current = whoIs(socket.data.token);
      if (!current || !SOCKET_ROLES.has(current.role)) {
        reply({ error: 'Sesi tidak berlaku. Silakan login ulang.' });
        return socket.disconnect(true);
      }
      try {
        // Aksi DM yang bisa dibatalkan: foto data campaign sebelum aksi (undo.js).
        const undoBegin = current.role === 'DM' && current.campaign_id != null && undo.UNDOABLE.has(ev) ? undo.begin(current.campaign_id) : null;
        let result = fn(current, payload || {});
        if (undoBegin) undo.commit(undoBegin, ev);
        // Aksi boleh mengembalikan { broadcast, message?, data?, campaign? }:
        // message = pesan ringkas untuk yang menekan tombol, data = hasil (mis. kode baru), campaign = campaign lain.
        let message;
        let data;
        let cid = current.campaign_id;
        let world = null;
        let kick = false;
        if (result && typeof result === 'object' && 'broadcast' in result) {
          ({ message, data } = result);
          kick = !!result.kick;
          if (result.campaign != null) cid = result.campaign;
          if (result.world != null) world = result.world;
          result = result.broadcast;
        }
        reply({ ok: true, ...(message ? { message } : {}), ...(data ? { data } : {}) });
        if (result === actions.ADMIN) broadcastAdmin();
        else if (world != null) broadcastWorld(world);
        else if (cid == null) { /* Admin tanpa campaign: cukup halaman Admin */ }
        else if (result === actions.DM_ONLY) io.to(dmRoom(cid)).emit('state', dmState(cid));
        else if (result === actions.ALL) broadcastCampaign(cid);
        else if (result) broadcastChange(cid, result);
        if (result !== actions.ADMIN) broadcastAdmin();
        if (kick) dropRevokedSockets();
      } catch (err) {
        if (err instanceof actions.ActionError) return reply({ error: err.message });
        console.error(err);
        reply({ error: 'Terjadi kesalahan di server.' });
      }
    };
  }

  for (const ev of ['cast', 'adjust', 'rest', 'skillUpgrade', 'useItem', 'setItemQty', 'enemyAdd', 'enemyAdjust', 'enemyEdit', 'enemyHide', 'enemyRemove',
    'statusAdd', 'statusUpdate', 'statusRemove', 'statusBulk', 'charAdd', 'charArchive', 'charDelete', 'charSetDmPlayed', 'charCodeRenew',
    'actionReport', 'reportResolve', 'enemyMove', 'logRemove',
    'campaignCreate', 'campaignEdit', 'dmCodeAdd', 'dmCodeRemove', 'worldGuest', 'defSave', 'defBulk', 'defDelete', 'defImport', 'skillLink', 'skillCopy', 'skillGrant', 'skillRevoke', 'skillLock', 'charLevel', 'skillOrder', 'skillPoints', 'skillRequest', 'skillRequestCancel', 'skillRequestResolve', 'skillRespec', 'loreUnlock', 'itemEvolve',
    'statCopyWorld', 'statSet', 'charText', 'charRename', 'charClass', 'charWikiHidden', 'walletAdjust', 'walletRequest', 'walletRequestCancel', 'walletRequestResolve',
    'enemyStatSet', 'enemySkillUse', 'enemyDescUnlock', 'wikiUnlock',
    'encCreate', 'encEdit', 'encDelete', 'encAddChar', 'encAddEnemy', 'encRemovePart', 'encSetInitiative', 'encStart', 'encNext', 'encPrev', 'encEnd', 'encAction', 'turnEffectResolve']) {
    socket.on(ev, handle(actions[ev], ev));
  }

  // DM: ringkasan perubahan sebelum ganti class (hanya baca).
  socket.on('classPreview', (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const current = whoIs(socket.data.token);
    if (!current || current.role !== 'DM' || socket.data.viewOnly || socket.data.as) return reply({ error: 'Hanya DM yang boleh melakukan ini.' });
    try {
      reply({ ok: true, data: actions.classPlan(current, payload || {}).summary });
    } catch (err) {
      reply({ error: err instanceof actions.ActionError ? err.message : 'Terjadi kesalahan di server.' });
    }
  });

  // DM: ringkasan sesi (hanya baca) → markdown untuk note Session di HackMD. Tanpa from/to = sesi terakhir.
  socket.on('sessionRecap', (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const current = whoIs(socket.data.token);
    if (!current || current.role !== 'DM' || socket.data.viewOnly || socket.data.as) return reply({ error: 'Hanya DM yang boleh melakukan ini.' });
    try {
      const p = payload || {};
      reply({ ok: true, data: recap.build(current.campaign_id, { from: p.from || null, to: p.to || null, forPlayers: p.forPlayers !== false }) });
    } catch (err) {
      reply({ error: err.message });
    }
  });

  // DM: batalkan aksi DM terakhir (undo.js). Hanya dari dashboard DM (bukan "Lihat sebagai" / "Mainkan").
  socket.on('undo', (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const current = whoIs(socket.data.token);
    if (!current || current.role !== 'DM' || socket.data.viewOnly || socket.data.as) return reply({ error: 'Hanya DM yang boleh melakukan ini.' });
    try {
      const label = undo.undo(current.campaign_id);
      reply({ ok: true, message: `Dibatalkan: ${label}` });
      broadcastCampaign(current.campaign_id);
      broadcastAdmin();
    } catch (err) {
      reply({ error: err.message });
    }
  });

  // Riwayat lebih lama (hanya baca): pemain/"lihat sebagai" = riwayat karakternya, DM = log campaign.
  socket.on('logPage', (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const current = whoIs(socket.data.token);
    if (!current || !SOCKET_ROLES.has(current.role) || current.role === 'Admin') return reply({ error: 'Sesi tidak berlaku.' });
    const before = Number.parseInt(payload && payload.before, 10);
    const limit = Math.min(100, Math.max(1, Number.parseInt(payload && payload.limit, 10) || 50));
    const from = Number.isInteger(before) && before > 0 ? before : Number.MAX_SAFE_INTEGER;
    const charId = socket.data.as || (current.role === 'Pemain' ? current.char_id : null);
    const rows = charId ? stmt.logBeforeChar.all(charId, from, limit) : stmt.logBeforeCamp.all(current.campaign_id, from, limit);
    reply({ ok: true, entries: rows, more: rows.length === limit });
  });

  // DM: ekspor Class Lists ke markdown (hanya baca; untuk disalin ke HackMD). Extra Skill tidak pernah ikut.
  socket.on('classListExport', (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const current = whoIs(socket.data.token);
    if (!current || current.role !== 'DM' || socket.data.viewOnly || socket.data.as) return reply({ error: 'Hanya DM yang boleh melakukan ini.' });
    const worldId = defs.worldOfCampaign(current.campaign_id);
    // Note asli hanya untuk dunia yang class-nya dari note Class Lists (sementara: dunia pertama).
    const raw = classList && skills.ruleWorld(worldId) === skills.firstWorldId() ? classList.rawText() : null;
    reply({ ok: true, data: { note: raw ? classListExport.noteWithoutExtra(raw) : null, db: classListExport.fromDatabase(worldId) } });
  });

  // DM: impor Unlockable Skill dari note (unlockable.js). apply = false → hanya ringkasan.
  socket.on('unlockableImport', async (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const dmNow = () => { const u = whoIs(socket.data.token); return u && u.role === 'DM' && !socket.data.viewOnly && !socket.data.as ? u : null; };
    const current = dmNow();
    if (!current) return reply({ error: 'Hanya DM yang boleh melakukan ini.' });
    try {
      const p = payload && typeof payload === 'object' ? payload : {};
      const data = await unlockable.run(defs.worldOfCampaign(current.campaign_id), p, 'Impor Unlockable Skill');
      reply({ ok: true, data });
      if (data.applied) broadcastAll();
    } catch (err) {
      if (err instanceof unlockable.UnlockError) return reply({ error: err.message });
      console.error(err);
      reply({ error: 'Terjadi kesalahan di server.' });
    }
  });

  // DM: ambil ulang Class Lists & isi wiki sekarang (tanpa menunggu jadwal).
  socket.on('refreshSources', async (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const current = whoIs(socket.data.token);
    if (!current || current.role !== 'DM') return reply({ error: 'Hanya DM yang boleh melakukan ini.' });
    wiki.clearCache();
    const changed = classList ? await classList.refresh() : false;
    reply({ ok: true, changed });
    if (!changed) io.to(dmRoom(current.campaign_id)).emit('state', dmState(current.campaign_id)); // perbarui status (onChange sudah broadcast kalau berubah)
  });
});

// ===== Mulai =====
let codes = null;
if (CLASSLIST_URL) {
  const { createClassListSource } = require('./classlist-source');
  classList = createClassListSource({ url: CLASSLIST_URL, onChange: broadcastAll });
  wiki.setClassList(classList); // Class Lists bisa dipindah & diedit di tracker (TODO 9 tahap B2)
  // Tiap 30 menit (keputusan pemilik repo 2026-11-29); DM bisa menekan "Segarkan sekarang" kapan saja.
  classList.refresh().finally(() => classList.start(Number(process.env.CLASSLIST_MS || 30 * 60 * 1000)));
  console.log('Class Lists dibaca dari note (tiap 30 menit).');
}
if (SHEET_ID) {
  // Data dari Sheet; tidak ada data contoh.
  const { createSheetsClient } = require('./sheets-client');
  const { createSync, loadCachedRules } = require('./sync');
  loadCachedRules();
  // Wiki: impor daftar lama tab Wiki SEBELUM sinkron pertama (tab Wiki Sheet sekarang salinan dan akan ditimpa).
  for (const w of stmt.worldAll.all()) wikiDb.importLegacy(w.id, rules.wikiPages());
  sheetSync = createSync({
    client: createSheetsClient(SHEET_ID, SHEET_KEY),
    onChange: () => broadcastCampaign(wikiCampaign()),
    onCycle: (st) => io.to(dmRoom(wikiCampaign())).emit('sync', st), // DM-ONLY
    timeZone: process.env.SHEET_TZ || 'Asia/Makassar',
  });
  sheetSync.runOnce().finally(() => sheetSync.start(Number(process.env.SHEET_SYNC_MS || 10000)));
  console.log('Sinkron Google Sheets aktif (tiap 10 detik).');
} else {
  rules.seedSample(); // class/skill contoh kalau database masih kosong (tanpa Sheet)
  codes = seedIfEmpty(rules);
  seedInventoryIfEmpty();
}
// Isi awal data master dunia pertama dari daftar lama (Sheet tab Item/Status yang tersimpan, atau data contoh).
// HARUS setelah loadCachedRules() di atas, supaya yang diimpor daftar asli dari Sheet, bukan data contoh.
for (const w of stmt.worldAll.all()) defs.importLegacy(w.id);
// Wiki (TODO 6): daftar lama dari tab Wiki Sheet (aturan tersimpan) → database dunia pertama, sekali. Tab Wiki Sheet
// sesudah ini jadi salinan, jadi impor HARUS sebelum sinkron pertama menulis Sheet (runOnce async, mulai setelah ini).
for (const w of stmt.worldAll.all()) wikiDb.importLegacy(w.id, rules.wikiPages());
// Giliran "Penjelajahan" selalu ada di setiap campaign (setelah data contoh dibuat).
for (const c of stmt.campAll.all()) ensureDefaultEncounter(c.id);
if (adminCodeJustCreated()) {
  console.log('\n=== Kode login sudah diganti ke format baru (A/D/P + 5). ===');
  console.log(`  Admin : ${adminCodeJustCreated()}`);
  console.log('  (Semua kode: npm run codes)');
}
if (codes) {
  console.log('\n=== DATA CONTOH dibuat. Kode login: ===');
  for (const [who, code] of Object.entries(codes)) console.log(`  ${who.padEnd(3)} : ${code}`);
  console.log('(Lihat lagi kapan saja dengan: npm run codes)\n');
}

backups.start();

// Sesi kedaluwarsa: hapus saat mulai lalu tiap 6 jam (whoIs sudah menolaknya; ini hanya merapikan tabel).
pruneSessions();
setInterval(() => { pruneSessions(); dropRevokedSockets().catch(() => {}); }, 6 * 60 * 60 * 1000).unref();

server.listen(PORT, HOST, () => {
  console.log(`Tracker jalan di http://${HOST}:${PORT}`);
});
