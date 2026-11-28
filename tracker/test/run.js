// Jalankan semua uji: npm test
//
// Uji menyalakan server SENDIRI dengan database sementara (dihapus setelah selesai),
// jadi data demo/asli tidak pernah tersentuh. Kalau port sudah dipakai server lain,
// uji BERHENTI tanpa melakukan apa pun.
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { io } = require('socket.io-client');

const PORT = Number(process.env.PORT || 8792);
const BASE = `http://127.0.0.1:${PORT}`;
// Pengaturan login wiki khusus uji (bukan rahasia asli).
const WIKI = {
  secret: 'uji-rahasia-wiki-0123456789',
  redirect: 'https://wiki.contoh.test/auth/oauth2/callback',
  url: 'https://wiki.contoh.test',
  fakePort: PORT + 2, // HedgeDoc palsu untuk uji tampilan wiki
  outlinePort: PORT + 3, // Outline palsu (dipakai langsung oleh 8-outline.test.js)
  hackmdPort: PORT + 4, // HackMD palsu (dipakai langsung oleh 10-hackmd-wiki.test.js)
  outlineSecret: 'uji-rahasia-outline-0123456789',
  outlineRedirect: 'https://outline.contoh.test/auth/oidc.callback',
};

// Isi catatan di HedgeDoc palsu: /<id>/download → markdown. 'privat' → 403 seperti catatan privat.
const FAKE_NOTES = {
  'contoh-aturan': [
    '---', 'tags: uji', '---',
    '# Aturan', 'Pembuka.',
    '## Warrior', 'HP awal {{Warrior.HPMax}}, Shield Slam {{ warrior . shield slam . mp }} MP, boost {{Warrior.ShieldSlam.Boost.MP}}.',
    '### Detail', 'Herb {{Item.Healing Herb.PulihHP}} HP, Tenet {{Status.Tenet.MaksStack}}.',
    '## Lain', 'Salah {{Warrior.Tidak.Ada}}, rahasia {{Warrior.[CONTOH] Extra Skill Rahasia.MP}}.',
    '<script>alert(1)</script>', '[link](https://wiki.contoh.test/contoh-aturan#x) [jahat](javascript:alert(1))',
    '{%hackmd @tim/gaya %}', '<style>', '.markdown-body { color: red; }', '</style>',
    ':::spoiler Boost (pilih satu)', '* (+10 MP) ==Target **Stun**==', ':::info', 'Di dalam', ':::', ':::',
    '```', 'kode ==tetap== :::spoiler', '```',
    '<!-- :::spoiler Feat lama', 'teks komentar tersembunyi', '::: -->', 'Setelah komentar <!-- sebaris --> tetap.',
  ].join('\n'),
};
// Note Class Lists palsu (HackMD) — isinya diganti uji 10 lewat PUT /_classlist.
let fakeClassList = null;
function startFakeWiki() {
  const srv = http.createServer((req, res) => {
    if (req.url === '/_classlist' && req.method === 'PUT') {
      let b = ''; req.on('data', (c) => { b += c; });
      return req.on('end', () => { fakeClassList = b; res.writeHead(204); res.end(); });
    }
    if (req.url === '/@tim/ClassLists/download') {
      if (fakeClassList === null) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'text/markdown' }); return res.end(fakeClassList);
    }
    const m = /^\/([^/]+)\/download$/.exec(req.url);
    if (m && m[1] === 'privat') { res.writeHead(403); return res.end(); }
    if (m && FAKE_NOTES[m[1]]) { res.writeHead(200, { 'Content-Type': 'text/markdown' }); return res.end(FAKE_NOTES[m[1]]); }
    res.writeHead(404); res.end();
  });
  return new Promise((resolve) => srv.listen(WIKI.fakePort, '127.0.0.1', () => resolve(srv)));
}

function portInUse(port) {
  return new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => resolve(false));
  });
}

/** Nyalakan server dengan DATA_DIR sementara, ambil kode login dari output-nya. */
function startServer(dataDir) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'server.js')], {
      env: {
        ...process.env, DATA_DIR: dataDir, PORT: String(PORT), HOST: '127.0.0.1',
        WIKI_OAUTH_SECRET: WIKI.secret, WIKI_OAUTH_REDIRECT: WIKI.redirect, WIKI_URL: WIKI.url,
        WIKI_INTERNAL_URL: `http://127.0.0.1:${WIKI.fakePort}`, SHEET_ID: '',
        OUTLINE_OAUTH_SECRET: WIKI.outlineSecret, OUTLINE_OAUTH_REDIRECT: WIKI.outlineRedirect,
        CLASSLIST_URL: `http://127.0.0.1:${WIKI.fakePort}/@tim/ClassLists`,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const codes = {};
    let out = '';
    const timer = setTimeout(() => reject(new Error(`Server tidak menyala:\n${out}`)), 10000);
    const onData = (buf) => {
      out += buf;
      for (const m of String(buf).matchAll(/^\s+(DM|K\d+)\s+:\s+(\w+)$/gm)) codes[m[1]] = m[2];
      if (out.includes('Tracker jalan di')) { clearTimeout(timer); resolve({ child, codes }); }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (c) => { clearTimeout(timer); reject(new Error(`Server berhenti (kode ${c}):\n${out}`)); });
  });
}

// ===== Alat bantu untuk file uji =====
async function login(code) {
  const r = await fetch(`${BASE}/api/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }),
  });
  return { status: r.status, cookie: (r.headers.get('set-cookie') || '').split(';')[0], body: await r.json() };
}

/** Sambung socket sebagai pemilik cookie. s.last() = state terbaru. s.emit2(ev, p) = kirim & tunggu balasan. */
function connect(cookie) {
  return new Promise((resolve, reject) => {
    const s = io(BASE, { transports: ['websocket'], extraHeaders: { cookie }, reconnection: false, forceNew: true });
    s.states = [];
    s.last = () => s.states[s.states.length - 1];
    s.emit2 = async (ev, p) => {
      const n = s.states.length;
      const res = await new Promise((r) => s.emit(ev, p, r));
      // Tunggu state baru (kalau aksi berhasil, server mengirim state sesudah balasan).
      if (res && res.ok) await waitFor(() => s.states.length > n, 300);
      return res;
    };
    s.on('state', (st) => { s.states.push(st); if (s.states.length === 1) resolve(s); });
    s.on('connect_error', reject);
  });
}

async function waitFor(cond, ms) {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
}

async function as(code) {
  return connect((await login(code)).cookie);
}

(async () => {
  for (const p of [PORT, WIKI.fakePort, WIKI.outlinePort, WIKI.hackmdPort]) {
    if (await portInUse(p)) {
      console.error(`Port ${p} sedang dipakai (mungkin server demo). Hentikan dulu, lalu jalankan uji lagi.`);
      process.exit(2);
    }
  }
  const fakeWiki = await startFakeWiki();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dnd-tracker-test-'));
  const { child, codes } = await startServer(dataDir);

  let pass = 0;
  let fail = 0;
  // Urut berdasarkan angka di depan nama (2 sebelum 10).
  const files = fs.readdirSync(__dirname).filter((f) => f.endsWith('.test.js')).sort((a, b) => parseInt(a, 10) - parseInt(b, 10) || a.localeCompare(b));
  try {
    for (const f of files) {
      console.log(`\n# ${f}`);
      const sockets = [];
      const t = {
        codes, BASE, WIKI, login, connect,
        as: async (code) => { const s = await as(code); sockets.push(s); return s; },
        check(name, cond, extra = '') {
          if (cond) pass++; else fail++;
          console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${extra ? ` ${extra}` : ''}`);
        },
      };
      try {
        await require(path.join(__dirname, f))(t);
      } catch (err) {
        fail++;
        console.log(`FAIL ${f} error: ${err.stack}`);
      }
      sockets.forEach((s) => s.close());
    }
  } finally {
    child.kill();
    fakeWiki.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
  console.log(`\n${pass} lulus, ${fail} gagal`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
