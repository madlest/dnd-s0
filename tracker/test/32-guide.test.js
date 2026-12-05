// Panduan "Panduan penggunaan tracker" (src/guide.md) di wiki: selalu ada, paling atas; bagian :::dm hanya untuk DM.
module.exports = async (t) => {
  const { codes, check } = t;
  const get = async (code, url) => (await fetch(`${t.BASE}${url}`, { headers: { cookie: (await t.login(code)).cookie } })).json();
  const tree = await get(codes.K1, '/api/wiki');
  check('panduan ada paling atas di menu wiki', tree.tree[0].children[0].id === 'panduan');
  const pl = await get(codes.K1, '/api/wiki/panduan');
  check('pemain membuka panduan', /Skill &amp; Cast|Skill & Cast/.test(pl.html || '') && pl.toc.length > 3, pl.error);
  check('pemain tidak melihat catatan DM di panduan', !/Catatan untuk DM|Batalkan/.test(pl.html));
  const dm = await get(codes.DM, '/api/wiki/panduan');
  check('DM melihat catatan DM di panduan', /Catatan untuk DM/.test(dm.html || ''));
  const idx = await get(codes.K1, '/api/wiki-index');
  const g = idx.pages.find((p) => p.id === 'panduan');
  check('panduan ikut pencarian (tanpa bagian DM)', g && g.sections.some((s) => /Dompet/.test(s.heading)) && !JSON.stringify(g).includes('Ringkasan sesi'));
};
