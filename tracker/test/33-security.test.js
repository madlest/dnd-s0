// Keamanan: header (CSP dll.), tanpa skrip inline di HTML, sesi kedaluwarsa, DM ganti kode login pemain, versi.
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

module.exports = async (t) => {
  const { codes, check, BASE } = t;

  // ===== Header keamanan =====
  for (const page of ['/', '/pemain', '/dm', '/wiki', '/admin', '/common.js']) {
    const r = await fetch(`${BASE}${page}`);
    const csp = r.headers.get('content-security-policy') || '';
    check(`${page}: CSP melarang skrip inline & framing`, /script-src 'self'(;|$)/.test(csp) && /frame-ancestors 'none'/.test(csp), csp);
    check(`${page}: nosniff + X-Frame-Options + tanpa X-Powered-By`,
      r.headers.get('x-content-type-options') === 'nosniff' && r.headers.get('x-frame-options') === 'DENY' && !r.headers.get('x-powered-by'));
  }
  // CSP 'self' hanya berguna kalau HTML memang tidak punya skrip inline / atribut on...="".
  const pub = path.join(__dirname, '..', 'public');
  for (const f of fs.readdirSync(pub).filter((x) => x.endsWith('.html'))) {
    const html = fs.readFileSync(path.join(pub, f), 'utf8');
    check(`${f}: tanpa <script> inline`, !/<script(?![^>]*\bsrc=)[^>]*>/i.test(html));
    check(`${f}: tanpa atribut onclick="" dsb.`, !/\son[a-z]+\s*=\s*["']/i.test(html));
  }

  // ===== Versi =====
  const pkg = require('../package.json');
  const health = await (await fetch(`${BASE}/health`)).json();
  check('/health menyebut versi package.json', health.version === pkg.version, health.version);
  const dm = await t.as(codes.DM);
  check('dashboard DM menerima versi', dm.last().version === pkg.version);

  // ===== Sesi kedaluwarsa (> 30 hari) =====
  const db = new Database(path.join(t.dataDir, 'tracker.db'));
  try {
    const { cookie } = await t.login(codes.K1);
    const token = decodeURIComponent(cookie.split('=')[1]);
    const me = (c) => fetch(`${BASE}/api/me`, { headers: { cookie: c } }).then((r) => r.status);
    check('sesi baru berlaku', (await me(cookie)) === 200);
    db.prepare("UPDATE sessions SET created_at = datetime('now', '-31 days') WHERE token = ?").run(token);
    check('sesi lebih dari 30 hari ditolak', (await me(cookie)) === 401);
    let failed = false;
    try { await t.connect(cookie); } catch { failed = true; }
    check('socket dengan sesi kedaluwarsa ditolak', failed);
  } finally {
    db.close();
  }

  // ===== DM ganti kode login pemain =====
  await dm.emit2('charAdd', { charName: 'Kode Bocor', cls: 'Warrior', level: 1 });
  const ch = dm.last().characters.find((c) => c.char_name === 'Kode Bocor');
  const oldCode = dm.last().playerCodes[ch.id];
  const victim = await t.as(oldCode);
  const disconnected = new Promise((r) => victim.on('disconnect', r));
  const p1 = await t.as(codes.K1);
  check('pemain tidak bisa ganti kode', /DM/.test(((await p1.emit2('charCodeRenew', { id: ch.id })) || {}).error || ''));
  const res = await dm.emit2('charCodeRenew', { id: ch.id });
  const newCode = dm.last().playerCodes[ch.id];
  check('DM ganti kode → kode baru, pesan menyebut kode', res.ok && newCode && newCode !== oldCode && res.message.includes(newCode), JSON.stringify(res));
  check('kode baru sesuai format pemain', /^P[A-Z2-9]{5}$/.test(newCode));
  const gone = await Promise.race([disconnected.then(() => true), new Promise((r) => setTimeout(() => r(false), 1000))]);
  check('perangkat yang memakai kode lama langsung diputus', gone);
  check('kode lama tidak bisa login', (await t.login(oldCode)).status === 401);
  check('kode baru bisa login', (await t.login(newCode)).status === 200);
  check('pemain lain tetap tersambung', p1.connected);
  await dm.emit2('charSetDmPlayed', { id: ch.id, dmPlayed: true });
  check('karakter DM tidak bisa ganti kode', /dimainkan DM/.test(((await dm.emit2('charCodeRenew', { id: ch.id })) || {}).error || ''));
  await dm.emit2('charArchive', { id: ch.id, archived: true });
};
