// Wiki dari database (TODO 9 tahap A): halaman Class / Skill, menu "Data game", pencarian,
// tanpa Extra Skill (spoiler) dan tanpa skill buatan DM; nama status jadi keterangan.
module.exports = async (t) => {
  const { codes, check, BASE } = t;
  const dm = await t.as(codes.DM);
  const { cookie } = await t.login(codes.K2);
  const get = async (path, c = cookie) => {
    const r = await fetch(BASE + path, { headers: { cookie: c } });
    return { status: r.status, ...(await r.json()) };
  };

  // Skill buatan DM (umum & untuk Warrior) — tidak boleh muncul di wiki.
  await dm.emit2('defSave', { kind: 'skill', values: { name: 'Jurus Buatan DM', cls: 'Warrior', slot: 'Cantrip 2', mp: '3', desc: 'Rahasia DM.' } });
  const extra = dm.last().skillDefs.find((s) => s.source === 'extra');

  const tree = (await get('/api/wiki')).tree;
  check('catatan tetap kelompok pertama (bentuk lama)', !tree[0].data && tree[0].children[0].id === 'panduan');
  const data = tree.find((c) => c.data);
  check('menu Data game: Class & Skill + jumlah', data && data.children[0].id === 'class' && data.children[0].count >= 2 && data.children[1].id === 'skill');
  check('halaman class jadi anak menu Class', data.children[0].children.some((c) => c.id === 'class-warrior'));

  const idx = await get('/api/wiki/class');
  check('daftar class: kartu per grup + link', idx.data && idx.html.includes('href="#class-warrior"') && idx.toc.some((h) => h.text === 'Melee'));

  const w = await get('/api/wiki/class-warrior');
  check('halaman class: stats + skill + Boost', w.status === 200 && w.html.includes('Stats awal') && w.html.includes('Shield Slam') && w.html.includes('Boost'));
  check('halaman class: daftar isi per skill', w.toc.some((h) => h.level === 3 && h.text === 'Shield Slam' && h.id === 'Shield-Slam'));
  check('halaman class: jejak Class › Melee', w.head.crumb[0].id === 'class' && w.head.chips.some((c) => c.text === 'Melee'));
  check('Extra Skill TIDAK di halaman class', !w.html.includes(extra.name) && !w.html.includes('Extra Skill'));
  check('skill buatan DM TIDAK di wiki', !w.html.includes('Jurus Buatan DM') && !(await get('/api/wiki/skill')).html.includes('Jurus Buatan DM'));
  check('karakter class ini tertaut (Aldric)', w.html.includes('href="#karakter-K1"'));
  check('nama status → keterangan (Stun · Debuff)', /<span class="stl st-debuff" tabindex="0" data-tip="Stun · Debuff[^"]*">Stun<\/span>/.test(w.html));
  check('pemain tidak mendapat tombol Edit', !w.editUrl);

  const sk = await get('/api/wiki/skill');
  check('halaman Skill: semua skill + link ke class#skill', sk.html.includes('href="#class-warrior/Shield-Slam"') && sk.html.includes('Etheric Expansion'));

  const ix = await get('/api/wiki-index');
  const wi = ix.pages.find((p) => p.id === 'class-warrior');
  check('halaman data ikut pencarian (per skill)', wi && wi.sections.some((s) => s.heading === 'Shield Slam') && wi.tags.includes('class'));
  const dataIdx = JSON.stringify(ix.pages.filter((p) => p.id === 'class' || p.id === 'skill' || p.id.startsWith('class-')));
  check('pencarian halaman data tanpa Extra Skill & skill DM', !dataIdx.includes(extra.name) && !dataIdx.includes('Jurus Buatan DM'));
  check('halaman data yang tidak ada → 404', (await get('/api/wiki/class-tidakada')).status === 404);

  const s = dm.last().skillDefs.find((x) => x.name === 'Jurus Buatan DM');
  await dm.emit2('defDelete', { kind: 'skill', id: s.id });
};
