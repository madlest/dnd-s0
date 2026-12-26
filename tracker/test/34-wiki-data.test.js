// Wiki dari database (TODO 9 tahap A): halaman Class / Skill, menu "Kompendium", pencarian,
// termasuk Unlockable Skill, tanpa skill buatan DM; nama status jadi keterangan.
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
  check('menu Kompendium: Class & Skill + jumlah', data && data.children[0].id === 'class' && data.children[0].count >= 2 && data.children[1].id === 'skill');
  check('halaman class jadi anak menu Class', data.children[0].children.some((c) => c.id === 'class-warrior'));

  const idx = await get('/api/wiki/class');
  check('daftar class: kartu per grup + link', idx.data && idx.html.includes('href="#class-warrior"') && idx.toc.some((h) => h.text === 'Melee'));

  const w = await get('/api/wiki/class-warrior');
  check('halaman class: stats + skill + Boost', w.status === 200 && w.html.includes('Stats awal') && w.html.includes('Shield Slam') && w.html.includes('Boost'));
  check('halaman class: daftar isi per skill', w.toc.some((h) => h.level === 3 && h.text === 'Shield Slam' && h.id === 'Shield-Slam'));
  check('halaman class: jejak Class › Melee', w.head.crumb[0].id === 'class' && w.head.chips.some((c) => c.text === 'Melee'));
  check('Unlockable Skill di halaman class + daftar isi', w.html.includes(extra.name) && JSON.stringify(w.toc).includes(extra.name));
  check('skill buatan DM TIDAK di wiki', !w.html.includes('Jurus Buatan DM') && !(await get('/api/wiki/skill')).html.includes('Jurus Buatan DM'));
  check('karakter class ini tertaut (Aldric)', w.html.includes('href="#karakter-K1"'));
  const wd = require('../src/wiki-data');
  const list = [{ name: 'Stun', category: 'Debuff', desc: 'Diam', groupCls: 'st-debuff' }, { name: 'Mark', category: '', desc: '', groupCls: 'st-class' }];
  const tl = (h) => wd.linkStatuses(h, list);
  const auto = tl('Kena Stun.').match(/<a[^>]*>/)[0];
  check('status yang ditulis sebagai link = bentuk & keterangan yang sama dengan yang otomatis', ['/wiki#x/Stun', 'https://hackmd.io/abc#Stun'].every((u) => tl(`<a href="${u}" title="lama"><strong>Stun</strong></a>`) === `${auto}<strong>Stun</strong></a>`));
  check('istilah lain: keterangan dari link-nya, tujuan tetap', tl('<a href="/wiki#x/Dodge" title="Kena &quot;D&quot;">Dodge</a>') === '<a class="stl st-term" href="/wiki#x/Dodge" data-tip="Dodge&#10;Kena &quot;D&quot;">Dodge</a>' && tl('<a href="/wiki#x/Mark" title="T">Marked</a>').includes('stl st-class'));
  check('link luar, link berkelas, dan link tanpa keterangan tidak diubah', ['<a href="https://example.com" title="t">Stun</a>', '<a class="wl" href="/wiki#a">Stun</a>', '<a href="/wiki#a">Dodge</a>'].every((h) => tl(h) === h));
  check('nama status → link ke halaman Status + keterangan', /<a class="stl st-debuff" href="#status\/Stun" data-tip="Stun · Debuff[^"]*">Stun<\/a>/.test(w.html));
  check('pemain tidak mendapat tombol Edit', !w.editUrl);
  check('keterangan status tanpa <br> di dalam data-tip (teks polos)', !/data-tip="[^"]*&lt;br|data-tip="[^"]*<br/.test(w.html + (await get('/api/wiki/item')).html));

  const sk = await get('/api/wiki/skill');
  check('halaman Skill: semua skill + link ke class#skill', sk.html.includes('href="#class-warrior/Shield-Slam"') && sk.html.includes('Etheric Expansion'));

  const ix = await get('/api/wiki-index');
  const wi = ix.pages.find((p) => p.id === 'class-warrior');
  check('halaman data ikut pencarian (per skill)', wi && wi.sections.some((s) => s.heading === 'Shield Slam') && wi.tags.includes('class'));
  const dataIdx = JSON.stringify(ix.pages.filter((p) => p.id === 'class' || p.id === 'skill' || p.id.startsWith('class-')));
  check('pencarian halaman data berisi Unlockable Skill, tanpa skill DM', dataIdx.includes(extra.name) && !dataIdx.includes('Jurus Buatan DM'));
  check('halaman data yang tidak ada → 404', (await get('/api/wiki/class-tidakada')).status === 404);

  // ===== Status, Item, Bestiary =====
  const st = await get('/api/wiki/status');
  check('halaman Status: per kelompok, Kondisi terpisah', st.data && st.toc.some((h) => h.text === 'Kondisi') && st.toc.some((h) => h.text === 'Buff')
    && st.html.includes('id="h-Stun"') && st.html.includes('Maks. 3 stack'));

  await dm.emit2('defSave', { kind: 'item', values: { name: 'Jimat Wiki', category: 'Jimat', effect: 'Kebal Stun sekali.', lore: 'LORE-TERKUNCI-WIKI', loreVisibility: 'terkunci',
    contributor: 'KONTRIB-WIKI', evolvesTo: 'EVO-WIKI', evolveNote: 'SYARAT-WIKI' } });
  await dm.emit2('defSave', { kind: 'item', values: { name: 'Batu Wiki DM', lore: 'LORE-DM-WIKI', loreVisibility: 'dm' } });
  let it = await get('/api/wiki/item');
  check('halaman Item: kartu per kategori + status tertaut', it.html.includes('id="h-Jimat-Wiki"') && it.toc.some((h) => h.text === 'Jimat') && it.html.includes('href="#status/Stun"'));
  check('Item pemain: lore terkunci = ???, lore DM/evolusi/kontributor tidak ada', it.html.includes('Lore item ini belum terbuka')
    && !/LORE-TERKUNCI-WIKI|LORE-DM-WIKI|KONTRIB-WIKI|EVO-WIKI|SYARAT-WIKI/.test(JSON.stringify(it)));
  const jimat = dm.last().rules.items.find((x) => x.name === 'Jimat Wiki');
  await dm.emit2('loreUnlock', { charId: 'K2', itemId: jimat.id, unlock: true });
  it = await get('/api/wiki/item');
  check('lore yang dibuka untuk karakter ini tampil', it.html.includes('LORE-TERKUNCI-WIKI'));
  const { cookie: dmC } = await t.login(codes.DM);
  const itDm = await get('/api/wiki/item', dmC);
  check('DM melihat lore DM + evolusi, tanpa kontributor', itDm.html.includes('LORE-DM-WIKI') && itDm.html.includes('EVO-WIKI') && !itDm.html.includes('KONTRIB-WIKI'));
  check('DM: tombol edit ke tab Data', /^\/dm#data\/item/.test(itDm.editUrl), itDm.editUrl);
  const idxP = JSON.stringify(await get('/api/wiki-index'));
  check('pencarian pemain tanpa lore DM', !idxP.includes('LORE-DM-WIKI') && !idxP.includes('EVO-WIKI'));

  await dm.emit2('defSave', { kind: 'bestiary', values: { name: 'Goblin Wiki', category: 'Humanoid', hpMax: 20, desc: 'Goblin terlihat.', descVisibility: 'semua', dmNotes: 'CATATAN-DM-GOB', skillsText: 'Gigit Rahasia (2 MP): x' } });
  await dm.emit2('defSave', { kind: 'bestiary', values: { name: 'Naga Spoiler', hpMax: 300, desc: 'Naga tersembunyi.', descVisibility: 'terkunci' } });
  await dm.emit2('defSave', { kind: 'bestiary', values: { name: 'Lich DM', hpMax: 99, desc: 'Hanya DM.', descVisibility: 'dm' } });
  let be = await get('/api/wiki/bestiary');
  check('Bestiary pemain: hanya entri "semua", hanya nama/kategori/deskripsi', be.html.includes('Goblin Wiki') && be.html.includes('Goblin terlihat')
    && !/Naga Spoiler|Lich DM|CATATAN-DM-GOB|Gigit Rahasia|HP 20/.test(JSON.stringify(be)));
  const tP = (await get('/api/wiki')).tree.find((c) => c.data).children.find((c) => c.id === 'bestiary');
  check('jumlah Bestiary di menu = yang terlihat pemain', tP && tP.count === 1);
  const naga = dm.last().bestiary.find((b) => b.name === 'Naga Spoiler');
  await dm.emit2('enemyDescUnlock', { defId: naga.id, charId: 'K2', unlock: true });
  be = await get('/api/wiki/bestiary');
  check('entri terkunci yang dibuka untuk karakter ini tampil', be.html.includes('Naga tersembunyi') && !be.html.includes('Lich DM'));
  const beDm = await get('/api/wiki/bestiary', dmC);
  check('DM melihat semua entri + stat & skill', beDm.html.includes('Lich DM') && beDm.html.includes('Gigit Rahasia') && beDm.html.includes('HP 20'));
  const idxB = JSON.stringify(await get('/api/wiki-index'));
  check('pencarian pemain tanpa entri bestiary tersembunyi', !idxB.includes('Lich DM') && !idxB.includes('Gigit Rahasia'));

  for (const b of dm.last().bestiary.filter((x) => /Wiki|Spoiler|Lich DM/.test(x.name))) await dm.emit2('defDelete', { kind: 'bestiary', id: b.id });
  for (const x of dm.last().rules.items.filter((i) => /Wiki/.test(i.name))) await dm.emit2('defDelete', { kind: 'item', id: x.id });

  const s = dm.last().skillDefs.find((x) => x.name === 'Jurus Buatan DM');
  await dm.emit2('defDelete', { kind: 'skill', id: s.id });
};
