// Tampilan wiki di tracker: penanda {{...}}, HTML aman, Extra Skill tidak bocor, akses.
module.exports = async (t) => {
  const { codes, check, BASE } = t;
  const get = (url, cookie) => fetch(`${BASE}${url}`, { headers: cookie ? { cookie } : {} });
  const p1 = (await t.login(codes.K1)).cookie;
  const dm = (await t.login(codes.DM)).cookie;

  check('tanpa login ditolak', (await get('/api/wiki')).status === 401);
  check('indeks pencarian tanpa login ditolak', (await get('/api/wiki-index')).status === 401);
  check('pemain dapat indeks pencarian', Array.isArray((await (await get('/api/wiki-index', p1)).json()).pages));
  const lp = await (await get('/api/wiki', p1)).json();
  check('pemain melihat daftar catatan', lp.tree[0].children.some((p) => p.id === 'contoh-aturan'));
  check('pemain tidak dapat alamat edit', (await (await get('/api/wiki/contoh-aturan', p1)).json()).editUrl === null);
  check('DM dapat alamat edit', (await (await get('/api/wiki/contoh-aturan', dm)).json()).editUrl === `${t.WIKI.url}/contoh-aturan`);

  const r = await get('/api/wiki/contoh-aturan', p1);
  const pg = await r.json();
  const h = pg.html || '';
  check('catatan tampil', r.status === 200 && h.includes('<h2 id="h-Warrior">Warrior</h2>'), String(r.status));
  check('metadata YAML dibuang', !h.includes('tags: uji'));
  check('{{Warrior.HPMax}} → 50', />50<\/span>/.test(h));
  check('spasi & huruf diabaikan: Shield Slam MP → 20', h.includes('>20</span> MP'));
  check('Boost MP → 10', h.includes('boost <span class="ph" title="{{Warrior.ShieldSlam.Boost.MP}}">10</span>'));
  check('Item & Status', h.includes('>15</span> HP') && />Tenet<\/a> <span class="ph" title="\{\{Status\.Tenet\.MaksStack\}\}">3<\/span>/.test(h));
  check('penanda salah ditandai', h.includes('ph bad') && pg.unresolved.includes('Warrior.Tidak.Ada'));
  check('Extra Skill TIDAK pernah diisi', !h.includes('>25<') && pg.unresolved.some((u) => u.includes('Extra Skill')));
  check('HTML mentah tidak dijalankan', !h.includes('<script>') && h.includes('&lt;script&gt;'));
  check('link javascript: dibuang', !h.includes('href="javascript:'));
  check('link ke catatan di daftar dibuka di tracker', h.includes('href="/wiki#contoh-aturan"'));

  check('spoiler jadi blok yang bisa dibuka', /<details class="spoiler"><summary>Boost \(pilih satu\)<\/summary>/.test(h));
  check('spoiler bersarang + kotak info', h.includes('<div class="box box-info">') && h.indexOf('box-info') < h.lastIndexOf('</details>'));
  check('==sorotan== jadi <mark>', /<mark>Target <strong><a class="stl st-debuff"[^>]*>Stun<\/a><\/strong><\/mark>/.test(h));
  check('<style> & {%hackmd%} dibuang', !h.includes('markdown-body') && !h.includes('hackmd'));
  check('komentar HTML <!-- --> disembunyikan', !h.includes('tersembunyi') && !h.includes('Feat lama') && !h.includes('&lt;!--') && h.includes('Setelah komentar  tetap.'));
  check('isi blok kode tidak diubah', h.includes('kode ==tetap== :::spoiler'));
  check('catatan di luar daftar ditolak', (await get('/api/wiki/features', p1)).status === 404);
  check('id aneh ditolak', (await get('/api/wiki/..%2F..%2Fetc', p1)).status === 404);
  const kode = await t.login('SALAHKODE');
  check('kode salah tidak bisa baca', (await get('/api/wiki/contoh-aturan', kode.cookie)).status === 401);
  check('halaman /wiki ada', (await get('/wiki')).status === 200);
};
