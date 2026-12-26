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
// Server palsu untuk uji (bukan layanan asli).
const WIKI = {
  fakePort: PORT + 2, // HackMD palsu untuk server uji (wiki contoh + Class Lists)
  hackmdPort: PORT + 4, // HackMD palsu kedua (dipakai langsung oleh 10-hackmd-wiki.test.js)
};
WIKI.url = `http://127.0.0.1:${WIKI.fakePort}`;
WIKI.down = false; // true = HackMD palsu membalas 500 (uji "versi tersimpan")

// Isi note di HackMD palsu: /<id>/download → markdown. 'privat' → 403 seperti note privat.
const FAKE_NOTES = {
  'contoh-aturan': [
    '---', 'tags: uji', '---',
    '# Aturan', 'Pembuka.',
    '## Warrior', 'HP awal {{Warrior.HPMax}}, Shield Slam {{ warrior . shield slam . mp }} MP, boost {{Warrior.ShieldSlam.Boost.MP}}.',
    '### Detail', 'Herb {{Item.Healing Herb.PulihHP}} HP, Tenet {{Status.Tenet.MaksStack}}.',
    '## Lain', 'Salah {{Warrior.Tidak.Ada}}, rahasia {{Warrior.[CONTOH] Extra Skill Rahasia.MP}}.',
    '<script>alert(1)</script>', `[link](${WIKI.url}/contoh-aturan) [jahat](javascript:alert(1))`,
    '{%hackmd @tim/gaya %}', '<style>', '.markdown-body { color: red; }', '</style>',
    ':::spoiler Boost (pilih satu)', '* (+10 MP) ==Target **Stun**==', ':::info', 'Di dalam', ':::', ':::',
    '```', 'kode ==tetap== :::spoiler', '```',
    '<!-- :::spoiler Feat lama', 'teks komentar tersembunyi', '::: -->', 'Setelah komentar <!-- sebaris --> tetap.',
  ].join('\n'),
};
WIKI.notes = FAKE_NOTES; // uji boleh menambah note (mis. 10-hackmd-wiki, 28-wiki-world)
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
    const m = /^\/(.+)\/download$/.exec(req.url);
    const key = m && decodeURIComponent(m[1]);
    if (WIKI.down && key) { res.writeHead(500); return res.end(); }
    if (key === 'privat') { res.writeHead(403); return res.end(); }
    // Note privat HackMD: halaman login (HTML), bukan markdown.
    if (key === '@tim/Privat') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!DOCTYPE html><html>login</html>'); }
    if (key && FAKE_NOTES[key]) { res.writeHead(200, { 'Content-Type': 'text/markdown' }); return res.end(FAKE_NOTES[key]); }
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
        HACKMD_ORIGIN: WIKI.url, SHEET_ID: '', HACKMD_CACHE_MS: '0', // isi note selalu diambil ulang (uji mengganti isinya)
        LOGIN_MAX_FAIL: '5', LOGIN_FAIL_WINDOW_MS: '1500', // batas login dikecilkan untuk uji 98
        CLASSLIST_URL: `http://127.0.0.1:${WIKI.fakePort}/@tim/ClassLists`,
        COLLAB_SAVE_MS: '40', COLLAB_UNLOAD_MS: '200', // kolaborasi: simpan otomatis cepat di uji
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const codes = {};
    let out = '';
    const timer = setTimeout(() => reject(new Error(`Server tidak menyala:\n${out}`)), 10000);
    const onData = (buf) => {
      out += buf;
      for (const m of String(buf).matchAll(/^\s+(Admin|DM|K\d+)\s+:\s+(\w+)$/gm)) codes[m[1]] = m[2];
      if (out.includes('Tracker jalan di')) { clearTimeout(timer); resolve({ child, codes }); }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    if (process.env.TEST_LOG) child.stderr.on('data', (d) => process.stderr.write(d)); // TEST_LOG=1: galat server ikut tampil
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
function connect(cookie, query) {
  return new Promise((resolve, reject) => {
    const s = io(BASE, { transports: ['websocket'], extraHeaders: { cookie }, reconnection: false, forceNew: true, ...(query ? { query } : {}) });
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
  for (const p of [PORT, WIKI.fakePort, WIKI.hackmdPort]) {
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
  // TEST_ONLY="1-24" / "25-41,98" = hanya nomor berkas itu (menjalankan beberapa bagian bersamaan dengan PORT berbeda).
  const only = (process.env.TEST_ONLY || '').split(',').filter(Boolean).map((r) => r.split('-').map(Number));
  const picked = (f) => !only.length || only.some(([lo, hi = lo]) => parseInt(f, 10) >= lo && parseInt(f, 10) <= hi);
  const files = fs.readdirSync(__dirname).filter((f) => f.endsWith('.test.js') && picked(f)).sort((a, b) => parseInt(a, 10) - parseInt(b, 10) || a.localeCompare(b));
  try {
    for (const f of files) {
      console.log(`\n# ${f}`);
      const sockets = [];
      const t = {
        codes, BASE, WIKI, login, connect, dataDir,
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
