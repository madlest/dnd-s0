// Screenshot halaman demo lokal dengan Brave headless (profil sementara sendiri, bukan profil pengguna), lewat Chrome DevTools Protocol.
// Butuh Node 26 + demo hidup (tools/demo.js). Tinggi gambar maksimum: env MAXH.
// Pakai: node tools/shot.js <kode> <path> <out.png di folder sementara> [lebar] [tinggi] [mobile 0/1] [js sebelum foto]
// Ukuran cek: 1440 900 0 (desktop) dan 390 844 1 (HP). Matikan browsernya setelah selesai: pkill -f '[b]rave-prof'
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const [code, urlPath, out, w = '1400', h = '900', mobile = '0', js = ''] = process.argv.slice(2);
const BASE = 'http://127.0.0.1:8792';
const PORT = 9333;
const prof = path.join(require('os').tmpdir(), 'brave-prof'); // jangan di dalam repo

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  let browser = null;
  try { await fetch(`http://127.0.0.1:${PORT}/json/version`); } catch {
    browser = spawn('brave-browser', ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`,
      '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore', detached: true });
    browser.unref();
    for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break; } catch { await sleep(200); } }
  }
  const login = await fetch(`${BASE}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
  const sid = (login.headers.get('set-cookie') || '').split(';')[0].split('=')[1];
  const tgt = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(tgt.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } });
  const cmd = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await cmd('Network.enable');
  await cmd('Network.setCookie', { name: 'sid', value: sid, url: BASE });
  await cmd('Emulation.setDeviceMetricsOverride', { width: Number(w), height: Number(h), deviceScaleFactor: 1, mobile: mobile === '1' });
  await cmd('Page.enable');
  await cmd('Page.navigate', { url: BASE + urlPath });
  await sleep(2500);
  if (js) { const r = await cmd('Runtime.evaluate', { expression: js, awaitPromise: true }); if (r.result?.exceptionDetails) console.error(JSON.stringify(r.result.exceptionDetails)); await sleep(1200); }
  const lm = await cmd('Page.getLayoutMetrics');
  const ch = Math.min(Number(process.env.MAXH || 6000), Math.ceil(lm.result.cssContentSize.height));
  const shot = await cmd('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: Number(w), height: ch, scale: 1 } });
  fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
  await fetch(`http://127.0.0.1:${PORT}/json/close/${tgt.id}`);
  ws.close();
  console.log('ok', out, `${w}x${ch}`);
})().catch((e) => { console.error(e); process.exit(1); });
