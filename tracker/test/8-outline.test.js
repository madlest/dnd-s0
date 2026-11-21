// Wiki dari Outline (OUTLINE palsu): pohon folder, isi dokumen, toggle +++, link, gambar.
// Modul wiki dimuat di proses uji dengan pengaturan Outline (server uji sendiri memakai HedgeDoc).
const http = require('http');
const path = require('path');

const KEY = 'ol_api_uji_123';
const DOCS = {
  'd-home': { title: 'Home', url: '/doc/home-AAA111', text: '# Pembuka\nLihat [Kelas](/doc/class-lists-BBB222) dan ![peta](/api/attachments.redirect?id=11111111-2222-3333-4444-555555555555)' },
  'd-class': { title: 'Class Lists', url: '/doc/class-lists-BBB222', text: '## Warrior\nHP \\{\\{Warrior.HPMax\\}\\}\n\n+++\nBoost (pilih satu)\n\n* (+10 MP) Stun\n+++\n\n:::tip\nCatatan\n:::' },
  'd-sub': { title: 'Detail Warrior', url: '/doc/detail-CCC333', text: 'Isi sub' },
};

function fakeOutline(port) {
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const send = (code, data, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...headers }); res.end(data === undefined ? '' : JSON.stringify(data)); };
      // Seperti Outline asli dengan FORCE_HTTPS: tanpa X-Forwarded-Proto https → 405.
      if (req.headers['x-forwarded-proto'] !== 'https') { res.writeHead(405); return res.end(); }
      if (req.url.startsWith('/files/')) { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end('PNGDATA'); }
      if (req.headers.authorization !== `Bearer ${KEY}`) return send(401, { ok: false });
      const p = body ? JSON.parse(body) : {};
      if (req.url === '/api/collections.list') return send(200, { data: p.offset ? [] : [{ id: 'c1', name: 'DnD S0', index: 'a' }] });
      if (req.url === '/api/collections.documents') {
        return send(200, { data: [
          { id: 'd-home', title: 'Home', url: DOCS['d-home'].url, children: [] },
          { id: 'd-class', title: 'Class Lists', url: DOCS['d-class'].url, children: [{ id: 'd-sub', title: 'Detail Warrior', url: DOCS['d-sub'].url, children: [] }] },
        ] });
      }
      if (req.url === '/api/documents.info') return DOCS[p.id] ? send(200, { data: { id: p.id, ...DOCS[p.id] } }) : send(404, { ok: false });
      if (req.url.startsWith('/api/attachments.redirect?id=11111111')) {
        res.writeHead(302, { Location: 'https://outline.contoh.test/files/peta.png?sig=abc' });
        return res.end();
      }
      return send(404, { ok: false });
    });
  });
  return new Promise((resolve) => srv.listen(port, '127.0.0.1', () => resolve(srv)));
}

module.exports = async (t) => {
  const { check, WIKI } = t;
  const srv = await fakeOutline(WIKI.outlinePort);
  const saved = { ...process.env };
  try {
    Object.assign(process.env, {
      OUTLINE_URL: `http://127.0.0.1:${WIKI.outlinePort}`,
      OUTLINE_API_KEY: KEY,
      WIKI_URL: 'https://outline.contoh.test',
    });
    // DATA_DIR sementara sudah diatur oleh 6-sheets (rules butuh db? tidak, tapi aman).
    delete require.cache[require.resolve(path.join(__dirname, '../src/wiki'))];
    const wiki = require('../src/wiki');
    check('mode Outline aktif', wiki.MODE === 'outline');

    const tree = await wiki.tree();
    check('pohon folder: collection → dokumen → subdokumen', tree[0].title === 'DnD S0' &&
      tree[0].children[1].children[0].title === 'Detail Warrior');

    const home = await wiki.page('d-home', false);
    check('dokumen tampil', home.status === 200 && home.html.includes('<h1 id="h-Pembuka">Pembuka</h1>'), home.error || '');
    check('link antar-dokumen Outline → tracker', home.html.includes('href="/wiki#d-class"'));
    check('gambar lewat tracker', home.html.includes('src="/api/wiki-file/11111111-2222-3333-4444-555555555555"'));
    check('pemain tidak dapat alamat edit', home.editUrl === null);
    check('DM dapat alamat edit Outline', (await wiki.page('d-home', true)).editUrl === 'https://outline.contoh.test/doc/home-AAA111');

    const cls = await wiki.page('d-class', false);
    check('penanda \\{\\{..\\}\\} dari Outline tetap terbaca', />50<\/span>/.test(cls.html), cls.html.slice(0, 120));
    check('toggle +++ jadi blok lipat dengan judul', /<details class="spoiler">\s*<summary>Boost \(pilih satu\)<\/summary>/.test(cls.html));
    check('notice :::tip', cls.html.includes('box-tip'));
    check('subdokumen bisa dibuka', (await wiki.page('d-sub')).status === 200);
    check('dokumen di luar pohon ditolak', (await wiki.page('d-rahasia')).status === 404);

    const f = await wiki.file('11111111-2222-3333-4444-555555555555');
    check('file diambil lewat jaringan internal', f && (await f.text()) === 'PNGDATA');
    check('id file aneh ditolak', (await wiki.file('../../etc')) === null);
  } finally {
    for (const k of ['OUTLINE_URL', 'OUTLINE_API_KEY', 'WIKI_URL']) { if (k in saved) process.env[k] = saved[k]; else delete process.env[k]; }
    srv.close();
  }
};
