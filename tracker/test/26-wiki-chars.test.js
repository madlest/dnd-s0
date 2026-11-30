// Halaman karakter di wiki (buatan tracker): profil + skill, terlihat semua campaign di dunia itu,
// tanpa stat/dompet/catatan DM/HP, Extra Skill hanya yang "Tampilkan di wiki", DM bisa menyembunyikan.
module.exports = async (t) => {
  const { codes, check, BASE } = t;
  const dm = await t.as(codes.DM);
  const D = () => dm.last();
  const { cookie } = await t.login(codes.K2);
  const get = async (path) => (await fetch(BASE + path, { headers: { cookie } })).json();
  const flat = (nodes, path = []) => nodes.flatMap((n) => [...(n.id ? [{ ...n, path }] : []), ...flat(n.children || [], n.title ? [...path, n.title] : path)]);

  await dm.emit2('charText', { charId: 'K1', field: 'descr', text: '# Bukan judul {{Warrior.HPMax}} [link](javascript:alert(1))' });
  await dm.emit2('charText', { charId: 'K1', field: 'dmNotes', text: 'RAHASIA-DM-K1' });
  await dm.emit2('walletAdjust', { charId: 'K1', value: 4321, mode: 'set' });

  const leaves = flat((await get('/api/wiki')).tree);
  const k1 = leaves.find((l) => l.id === 'karakter-K1');
  check('karakter tampil di menu wiki: Kompendium → Karakter', k1 && k1.title === 'Aldric' && k1.path.join('/') === 'Kompendium/Karakter');
  const ci = await get('/api/wiki/karakter');
  check('daftar karakter per campaign', ci.html.includes('href="#karakter-K1"') && ci.toc.some((h) => h.text === D().campaign.name));
  const pg = await get('/api/wiki/karakter-K1');
  check('halaman karakter: profil + skill', pg.html.includes('Warrior') && pg.html.includes('Level') && /Skill/.test(pg.html) && pg.html.includes('Shield Slam')
    && pg.html.includes('href="#class-warrior"'));
  check('deskripsi di-escape (bukan judul, bukan penanda, bukan link)', pg.html.includes('# Bukan judul') && pg.html.includes('{{Warrior.HPMax}}') && !pg.html.includes('href="javascript'));
  check('tanpa catatan DM, dompet, stat', !pg.html.includes('RAHASIA-DM-K1') && !pg.html.includes('4321') && !pg.html.includes('STR'));
  check('tag karakter untuk pencarian', pg.tags.includes('karakter') && pg.tags.includes('warrior'));
  const idx = await get('/api/wiki-index');
  check('halaman karakter ikut pencarian (tanpa catatan DM)', idx.pages.some((p) => p.id === 'karakter-K1') && !JSON.stringify(idx).includes('RAHASIA-DM-K1'));

  // Extra Skill: hanya yang "Tampilkan di wiki".
  const ex = D().skillDefs.find((s) => s.source === 'extra');
  if (ex) {
    await dm.emit2('charLevel', { charId: 'K1', level: 99 });
    await dm.emit2('skillGrant', { charId: 'K1', skillId: ex.id });
    check('Extra Skill milik karakter TIDAK tampil di wiki', !(await get('/api/wiki/karakter-K1')).html.includes(ex.name));
    await dm.emit2('defSave', { kind: 'skill', id: ex.id, values: { wikiPublic: true } });
    check('Extra Skill "Tampilkan di wiki" tampil', (await get('/api/wiki/karakter-K1')).html.includes(ex.name));
    await dm.emit2('defSave', { kind: 'skill', id: ex.id, values: { wikiPublic: false } });
    await dm.emit2('skillRevoke', { charId: 'K1', skillId: ex.id });
    await dm.emit2('charLevel', { charId: 'K1', level: 1 });
  } else check('ada Extra Skill contoh untuk diuji', false);

  // Sembunyikan.
  check('pemain tidak bisa menyembunyikan', !!(await (await t.as(codes.K1)).emit2('charWikiHidden', { charId: 'K1', hidden: true })).error);
  await dm.emit2('charWikiHidden', { charId: 'K1', hidden: true });
  check('DM menyembunyikan: hilang dari menu & halaman 404', !flat((await get('/api/wiki')).tree).some((l) => l.id === 'karakter-K1')
    && (await fetch(`${BASE}/api/wiki/karakter-K1`, { headers: { cookie } })).status === 404);
  await dm.emit2('charWikiHidden', { charId: 'K1', hidden: false });
  check('tampil lagi', flat((await get('/api/wiki')).tree).some((l) => l.id === 'karakter-K1'));

  await dm.emit2('charText', { charId: 'K1', field: 'descr', text: '' });
  await dm.emit2('charText', { charId: 'K1', field: 'dmNotes', text: '' });
  await dm.emit2('walletAdjust', { charId: 'K1', value: 0, mode: 'set' });
};
