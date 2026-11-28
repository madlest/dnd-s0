// server.js — web server + realtime (Socket.IO).
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const rules = require('./rules');
const { stmt, login, whoIs, logout, seedIfEmpty, seedInventoryIfEmpty } = require('./db');
const actions = require('./actions');
const oauth = require('./oauth');
const wiki = require('./wiki');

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
app.use(express.json({ limit: '10kb' }));

// ===== Cookie sederhana =====
function readCookie(header, name) {
  for (const part of String(header || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}
function setSessionCookie(res, token) {
  const parts = [`${COOKIE_NAME}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${60 * 60 * 24 * 30}`];
  if (COOKIE_SECURE) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

// ===== Batas percobaan login (anti tebak kode) =====
const attempts = new Map(); // ip -> { n, since }
function tooManyAttempts(ip) {
  const now = Date.now();
  const a = attempts.get(ip);
  if (!a || now - a.since > 10 * 60 * 1000) {
    attempts.set(ip, { n: 1, since: now });
    return false;
  }
  a.n += 1;
  return a.n > 10;
}

// Peran yang boleh membuka tracker. Kontributor hanya untuk wiki.
const TRACKER_ROLES = new Set(['DM', 'Pemain']);

// ===== Login wiki (OAuth2 untuk HedgeDoc) =====
oauth.mount(app, {
  readCookie, cookieName: COOKIE_NAME, setSessionCookie, tooManyAttempts,
  clearAttempts: (ip) => attempts.delete(ip),
});

// ===== API =====
app.post('/api/login', (req, res) => {
  if (tooManyAttempts(req.ip)) return res.status(429).json({ error: 'Terlalu banyak percobaan. Coba lagi 10 menit lagi.' });
  const result = login(req.body && req.body.code);
  if (!result) return res.status(401).json({ error: 'Kode salah.' });
  attempts.delete(req.ip);
  setSessionCookie(res, result.token);
  res.json({ role: result.access.role, wikiUrl: oauth.WIKI_URL });
});

app.post('/api/logout', (req, res) => {
  logout(readCookie(req.headers.cookie, COOKIE_NAME));
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; Max-Age=0`);
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => {
  const user = whoIs(readCookie(req.headers.cookie, COOKIE_NAME));
  if (!user) return res.status(401).json({ error: 'Belum login.' });
  res.json({ role: user.role, charId: user.char_id, wikiUrl: oauth.WIKI_URL });
});

// ===== Wiki (baca catatan HedgeDoc di tracker) =====
/** Pemain & DM saja (Kontributor memakai wiki langsung). */
function trackerUser(req, res) {
  const user = whoIs(readCookie(req.headers.cookie, COOKIE_NAME));
  if (!user || !TRACKER_ROLES.has(user.role)) { res.status(401).json({ error: 'Belum login.' }); return null; }
  return user;
}

app.get('/api/wiki', async (req, res) => {
  const user = trackerUser(req, res);
  if (!user) return;
  res.setHeader('Cache-Control', 'no-store');
  try {
    res.json({ role: user.role, source: wiki.MODE, tree: await wiki.tree() });
  } catch (err) {
    res.status(502).json({ role: user.role, tree: [], error: err.name === 'TimeoutError' ? 'Wiki tidak menjawab.' : err.message });
  }
});

// Isi semua catatan per bagian + tag, untuk pencarian & filter tag di browser (tanpa Extra Skill).
app.get('/api/wiki-index', async (req, res) => {
  const user = trackerUser(req, res);
  if (!user) return;
  res.setHeader('Cache-Control', 'no-store');
  res.json({ pages: await wiki.index() });
});

app.get('/api/wiki/:id', async (req, res) => {
  const user = trackerUser(req, res);
  if (!user) return;
  const p = await wiki.page(req.params.id, user.role === 'DM'); // alamat edit hanya untuk DM
  res.setHeader('Cache-Control', 'no-store');
  res.status(p.status).json(p);
});

// Gambar/file dari Outline (pemain tidak punya akun Outline, jadi diambil lewat tracker).
app.get('/api/wiki-file/:id', async (req, res) => {
  const user = trackerUser(req, res);
  if (!user) return;
  try {
    const r = await wiki.file(req.params.id);
    if (!r) return res.status(404).end();
    res.setHeader('Content-Type', r.headers.get('content-type') || 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    res.send(Buffer.from(await r.arrayBuffer()));
  } catch {
    res.status(502).end();
  }
});

// ===== Halaman =====
const PUBLIC = path.join(__dirname, '..', 'public');
app.get('/', (req, res) => res.sendFile(path.join(PUBLIC, 'index.html')));
app.get('/pemain', (req, res) => res.sendFile(path.join(PUBLIC, 'player.html')));
app.get('/dm', (req, res) => res.sendFile(path.join(PUBLIC, 'dm.html')));
app.get('/wiki', (req, res) => res.sendFile(path.join(PUBLIC, 'wiki.html')));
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
function playerEncounter(charId) {
  const enc = stmt.encRunning.get();
  if (!enc) return null;
  const order = stmt.partOf.all(enc.id)
    .map((pt) => ({ id: pt.id, name: participantName(pt), kind: pt.kind, current: pt.id === enc.current_participant, me: pt.kind === 'char' && pt.ref_id === charId }))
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
  return {
    role: 'Pemain',
    character,
    rules: rules.playerRulesFor(character.class),
    inventory: stmt.invFor.all(charId),
    statuses: stmt.statusFor.all('char', charId),
    log: stmt.recentLogFor.all(charId, 20),
    encounter: playerEncounter(charId),
    // Laporan aksi terakhir milik pemain ini (tanpa data musuh selain nama target).
    reports: stmt.repOfChar.all(charId).map((r) => ({ id: r.id, skill: r.skill, target: targetNameOf(r), hit: !!r.hit, kind: r.kind, amount: r.amount, status: r.status, state: r.state })),
  };
}

function groupStatus(type) {
  const out = {};
  for (const r of stmt.statusAllOf.all(type)) {
    (out[r.target_id] ||= []).push({ id: r.id, status: r.status, stack: r.stack, turns: r.turns, note: r.note });
  }
  return out;
}

/** Data untuk DM: semua karakter + inventory + musuh + aturan lengkap. */
function dmState() {
  const inventory = {};
  for (const row of stmt.invAll.all()) (inventory[row.char_id] ||= []).push({ item: row.item, qty: row.qty });
  return {
    role: 'DM',
    characters: stmt.allChars.all(),
    inventory,
    enemies: stmt.enemyAll.all(), // DM-ONLY
    statuses: { char: groupStatus('char'), enemy: groupStatus('enemy') }, // status musuh = DM-ONLY
    rules: rules.dmRules(),
    log: stmt.recentLog.all(50),
    encounters: stmt.encAll.all().map((enc) => ({ // DM-ONLY: termasuk catatan DM
      ...enc,
      participants: stmt.partOf.all(enc.id).map((pt) => ({ ...pt, name: participantName(pt) })).filter((x) => x.name),
    })),
    // Laporan aksi pemain yang menunggu persetujuan DM.
    reports: stmt.repPending.all().map((r) => {
      const c = stmt.getChar.get(r.char_id);
      const enc = stmt.encGet.get(r.encounter_id);
      return { ...r, hit: !!r.hit, reporter: c ? c.char_name || c.id : r.char_id, target: targetNameOf(r), encounter: enc ? enc.name : '?' };
    }),
    playerCodes: Object.fromEntries(stmt.playerCodes.all().map((r) => [r.char_id, r.code])), // DM-ONLY
    wikiUsers: stmt.wikiUsers.all(), // DM-ONLY: kode Kontributor wiki
    wikiLogin: oauth.ENABLED, // login wiki pakai kode aktif? (tidak, kalau wiki = HackMD)
    wikiUrl: oauth.WIKI_URL,
    sheetUrl: SHEET_ID ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(SHEET_ID)}/edit` : null,
    sync: sheetSync ? sheetSync.status() : null, // DM-ONLY: status sinkron Sheet
    classlist: classList ? classList.status() : null, // DM-ONLY: status baca Class Lists
  };
}

/** Kirim ulang state ke semua orang (dipakai setelah data berubah dari Sheet). */
function broadcastAll() {
  io.to('dm').emit('state', dmState());
  for (const c of stmt.allChars.all()) io.to(`char:${c.id}`).emit('state', playerState(c.id));
}

function broadcastChange(charId) {
  io.to('dm').emit('state', dmState());
  io.to(`char:${charId}`).emit('state', playerState(charId));
}

io.use((socket, next) => {
  const token = readCookie(socket.handshake.headers.cookie, COOKIE_NAME);
  const user = whoIs(token);
  if (!user) return next(new Error('Belum login.'));
  if (!TRACKER_ROLES.has(user.role)) return next(new Error('Kode ini khusus wiki.'));
  socket.data.token = token;
  next();
});

io.on('connection', (socket) => {
  const user = whoIs(socket.data.token);
  // DM memainkan karakter (mis. karakter "Dimainkan DM") lewat halaman pemain: /pemain?as=K5.
  // Socket ini hanya menerima data karakter itu; aksinya tetap atas nama DM (boleh semua).
  const as = user.role === 'DM' ? String(socket.handshake.query.as || '') : '';
  if (as) {
    socket.data.as = as;
    socket.join(`char:${as}`);
    socket.emit('state', { ...playerState(as), asDM: true });
  } else if (user.role === 'DM') {
    socket.join('dm');
    socket.emit('state', dmState());
  } else {
    socket.join(`char:${user.char_id}`);
    socket.emit('state', playerState(user.char_id));
  }

  // Setiap aksi: cek ulang login (kode bisa saja sudah dicabut DM).
  function handle(fn) {
    return (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const current = whoIs(socket.data.token);
      if (!current || !TRACKER_ROLES.has(current.role)) {
        reply({ error: 'Sesi tidak berlaku. Silakan login ulang.' });
        return socket.disconnect(true);
      }
      try {
        let result = fn(current, payload || {});
        // Aksi boleh mengembalikan { broadcast, message } → pesan ringkas untuk yang menekan tombol.
        let message;
        if (result && typeof result === 'object' && 'broadcast' in result) ({ broadcast: result, message } = result);
        reply(message ? { ok: true, message } : { ok: true });
        if (result === actions.DM_ONLY) io.to('dm').emit('state', dmState());
        else if (result === actions.ALL) broadcastAll();
        else if (result) broadcastChange(result);
      } catch (err) {
        if (err instanceof actions.ActionError) return reply({ error: err.message });
        console.error(err);
        reply({ error: 'Terjadi kesalahan di server.' });
      }
    };
  }

  socket.on('cast', handle(actions.cast));
  socket.on('adjust', handle(actions.adjust));
  socket.on('useItem', handle(actions.useItem));
  socket.on('setItemQty', handle(actions.setItemQty));
  socket.on('enemyAdd', handle(actions.enemyAdd));
  socket.on('enemyAdjust', handle(actions.enemyAdjust));
  socket.on('enemyEdit', handle(actions.enemyEdit));
  socket.on('enemyRemove', handle(actions.enemyRemove));
  socket.on('statusAdd', handle(actions.statusAdd));
  socket.on('statusUpdate', handle(actions.statusUpdate));
  socket.on('statusRemove', handle(actions.statusRemove));
  socket.on('statusBulk', handle(actions.statusBulk));
  socket.on('wikiUserAdd', handle(actions.wikiUserAdd));
  socket.on('charAdd', handle(actions.charAdd));
  socket.on('charArchive', handle(actions.charArchive));
  socket.on('charDelete', handle(actions.charDelete));
  socket.on('charSetDmPlayed', handle(actions.charSetDmPlayed));
  socket.on('actionReport', handle(actions.actionReport));
  socket.on('reportResolve', handle(actions.reportResolve));
  socket.on('enemyMove', handle(actions.enemyMove));
  socket.on('logRemove', handle(actions.logRemove));
  for (const ev of ['encCreate', 'encEdit', 'encDelete', 'encAddChar', 'encRemovePart', 'encSetInitiative', 'encStart', 'encNext', 'encPrev', 'encEnd', 'encAction']) {
    socket.on(ev, handle(actions[ev]));
  }
  socket.on('wikiUserRemove', handle(actions.wikiUserRemove));

  // DM: ambil ulang Class Lists & isi wiki sekarang (tanpa menunggu jadwal).
  socket.on('refreshSources', async (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const current = whoIs(socket.data.token);
    if (!current || current.role !== 'DM') return reply({ error: 'Hanya DM yang boleh melakukan ini.' });
    wiki.clearCache();
    const changed = classList ? await classList.refresh() : false;
    reply({ ok: true, changed });
    if (!changed) io.to('dm').emit('state', dmState()); // perbarui status (onChange sudah broadcast kalau berubah)
  });
});

// ===== Mulai =====
let codes = null;
if (CLASSLIST_URL) {
  const { createClassListSource } = require('./classlist-source');
  classList = createClassListSource({ url: CLASSLIST_URL, onChange: broadcastAll });
  classList.refresh().finally(() => classList.start(Number(process.env.CLASSLIST_MS || 5 * 60 * 1000)));
  console.log('Class Lists dibaca dari note (tiap 5 menit).');
}
if (SHEET_ID) {
  // Data dari Sheet; tidak ada data contoh.
  const { createSheetsClient } = require('./sheets-client');
  const { createSync, loadCachedRules } = require('./sync');
  loadCachedRules();
  sheetSync = createSync({
    client: createSheetsClient(SHEET_ID, SHEET_KEY),
    onChange: broadcastAll,
    onCycle: (st) => io.to('dm').emit('sync', st), // DM-ONLY
    timeZone: process.env.SHEET_TZ || 'Asia/Makassar',
  });
  sheetSync.runOnce().finally(() => sheetSync.start(Number(process.env.SHEET_SYNC_MS || 10000)));
  console.log('Sinkron Google Sheets aktif (tiap 10 detik).');
} else {
  codes = seedIfEmpty(rules);
  seedInventoryIfEmpty();
}
require('./db').ensureDefaultEncounter(); // giliran "Penjelajahan" selalu ada (setelah data contoh dibuat)
if (codes) {
  console.log('\n=== DATA CONTOH dibuat. Kode login: ===');
  for (const [who, code] of Object.entries(codes)) console.log(`  ${who.padEnd(3)} : ${code}`);
  console.log('(Lihat lagi kapan saja dengan: npm run codes)\n');
}

server.listen(PORT, HOST, () => {
  console.log(`Tracker jalan di http://${HOST}:${PORT}`);
});
