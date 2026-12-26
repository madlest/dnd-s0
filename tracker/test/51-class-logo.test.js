// Logo class di Kompendium → Class: unggah DM, isi berkas diperiksa, terlihat pemain, dihapus. Juga: metadata YAML dobel di catatan.
module.exports = async (t) => {
  const { check, codes, BASE } = t;
  const cookie = async (code) => (await t.login(code)).cookie;
  const [dmC, k1C] = [await cookie(codes.DM), await cookie(codes.K1)];
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const up = (c, body, cls = 'Warrior', type = 'image/png') => fetch(`${BASE}/api/class-logo?cls=${encodeURIComponent(cls)}`, { method: 'POST', headers: { cookie: c, 'Content-Type': type }, body });
  const page = async (c) => (await (await fetch(`${BASE}/api/wiki/class`, { headers: { cookie: c } })).json()).html;

  const before = await page(k1C);
  check('kartu class dua bagian, tanpa logo = huruf depan', /ent-card-main[\s\S]*?ent-card-logo none" aria-hidden="true">W</.test(before) && !before.includes('data-logo'));
  check('DM mendapat tombol + Logo', (await page(dmC)).includes('data-logo="Warrior"'));
  check('pemain tidak bisa mengunggah', (await up(k1C, png)).status === 403 && !(await page(k1C)).includes('<img'));
  check('tanpa login ditolak', (await up('', png)).status === 401);
  check('SVG / bukan gambar ditolak walau mengaku PNG', (await up(dmC, '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>')).status === 400);
  check('terlalu besar ditolak', (await up(dmC, Buffer.concat([png, Buffer.alloc(500 * 1024)]))).status === 413);
  check('class tidak dikenal ditolak', (await up(dmC, png, 'Tidak Ada')).status === 404);
  check('DM mengunggah logo', (await up(dmC, png)).ok);
  const html = await page(k1C);
  const kar = async (id) => (await (await fetch(`${BASE}/api/wiki/${id}`, { headers: { cookie: k1C } })).json()).html;
  const kartu = (await kar('karakter')).split('<a class="ent-card"').slice(1);
  check('kartu karakter: susunan sama dengan kartu class, logo = logo class-nya', kartu.length > 1 && kartu.every((k) => /ent-card-main[\s\S]*ent-card-logo/.test(k)) && /<img src="/.test(kartu.find((k) => k.includes('karakter-K1'))) && /ent-card-logo none/.test(kartu.find((k) => k.includes('karakter-K2'))), kartu[0]);
  check('halaman karakter: Profil = baris label dan nilai', /Profil<\/h3><div class="ent-stat-rows"><div><small>Class/.test(await kar('karakter-K1')));
  const src = (/<img src="([^"]+)"/.exec(html) || [])[1];
  check('pemain melihat logo di kartu', !!src && src.includes('cls=Warrior'), html.slice(0, 600));
  const img = await fetch(`${BASE}${String(src).replace(/&amp;/g, '&')}`, { headers: { cookie: k1C } });
  check('gambar terkirim utuh, jenis dari isinya', img.status === 200 && img.headers.get('content-type') === 'image/png' && Buffer.from(await img.arrayBuffer()).equals(png));
  check('gambar butuh login', (await fetch(`${BASE}/api/class-logo?cls=Warrior`)).status === 401);
  const rm = (c) => fetch(`${BASE}/api/class-logo-remove?cls=Warrior`, { method: 'POST', headers: { cookie: c, 'Content-Type': 'application/json' }, body: '{}' });
  check('hapus: hanya DM', (await rm(k1C)).status === 403 && (await rm(dmC)).ok && !(await page(k1C)).includes('<img'));

  const wiki = require('../src/wiki');
  const r = (s) => wiki.render(s, { map: new Map(), self: null }, { dm: true }).html;
  check('metadata YAML dobel dibuang', !/tags|title/.test(r('---\ntitle: A\ntags: [x]\n\n---\n\n---\ntags: x, y\n---\n\n# Judul\n')));
  check('garis --- biasa sesudah metadata tetap', /<hr[\s\S]*Isi biasa[\s\S]*<hr/.test(r('---\ntags: x\n---\n\n---\nIsi biasa\n\n---\n')));
};
