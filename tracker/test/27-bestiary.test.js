// TODO 5 — Bestiary: daftar musuh milik dunia (tab Data), skill musuh terstruktur (Pakai), tambah musuh dari bestiary
// (salinan + ingat asalnya), deskripsi terkunci yang dibuka DM (per karakter / semua), tidak bocor ke pemain.
module.exports = async (t) => {
  const { codes, check } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  const p2 = await t.as(codes.K2);
  const D = () => dm.last();
  const wait = () => new Promise((r) => setTimeout(r, 150));
  const def = (name) => D().bestiary.find((d) => d.name === name);
  const str = D().statDefs.find((s) => s.short === 'STR');
  const dex = D().statDefs.find((s) => s.short === 'DEX');

  // ===== Data bestiary =====
  check('pemain tidak bisa mengubah bestiary', !!(await p1.emit2('defSave', { kind: 'bestiary', values: { name: 'X', hpMax: 5 } })).error);
  check('HP wajib', /HP wajib/.test((await dm.emit2('defSave', { kind: 'bestiary', values: { name: 'Tanpa HP' } })).error || ''));
  check('biaya skill salah ditolak', /biaya/.test((await dm.emit2('defSave', { kind: 'bestiary', values: { name: 'X', hpMax: 5, skillsText: 'Tusuk (lima MP)' } })).error || ''));
  check('link wiki harus http(s)', !!(await dm.emit2('defSave', { kind: 'bestiary', values: { name: 'X', hpMax: 5, wiki: 'javascript:alert(1)' } })).error);
  const r = await dm.emit2('defSave', { kind: 'bestiary', values: {
    name: 'Goblin Dukun', category: 'Goblinoid', hpMax: '18', mpMax: '20', ac: '12', [`stat:${str.id}`]: '8', [`stat:${dex.id}`]: '14',
    desc: 'Goblin kecil berjubah tulang, suka mengutuk.', descVisibility: 'terkunci', dmNotes: 'Kabur kalau HP < 5. Loot: jimat.',
    wiki: 'https://hackmd.io/@rajelasdnd/bestiary#Goblin-Dukun', tags: 'goblin, Caster',
    skillsText: 'Kutukan (5 MP): Target kena Racun.\nLedakan Tulang (8 MP + 2 HP): Damage area.\nKulit Tebal (Passive): -2 damage.\nCakar',
  } });
  const g = def('Goblin Dukun');
  check('DM menambah musuh bestiary', r.ok && g && g.hpMax === 18 && g.mpMax === 20 && g.ac === 12 && g.tags.join() === 'goblin,caster');
  check('stat musuh bestiary tersimpan (hanya yang diisi)', g.stats.length === 2 && g.stats.find((s) => s.id === str.id).value === 8);
  check('skill terurai: biaya MP/HP, passive, tanpa biaya',
    g.skills.length === 4 && g.skills[1].mp === 8 && g.skills[1].hp === 2 && g.skills[2].passive && g.skills[3].mp === 0 && g.skills[3].name === 'Cakar');
  check('nama dobel ditolak', /sudah ada/.test((await dm.emit2('defSave', { kind: 'bestiary', values: { name: 'goblin dukun', hpMax: 5 } })).error || ''));
  check('pemain tidak menerima bestiary', !('bestiary' in p1.last()) && !JSON.stringify(p1.last()).includes('Goblin Dukun'));

  // Ubah skill: dicocokkan dengan nama → id skill lama tetap.
  const kutukanId = g.skills[0].id;
  await dm.emit2('defSave', { kind: 'bestiary', id: g.id, values: { skillsText: 'Kutukan (6 MP): Racun 2 turn.\nLedakan Tulang (8 MP + 2 HP): Damage area.' } });
  check('ubah skill: id tetap, skill yang dihapus hilang', def('Goblin Dukun').skills.length === 2 && def('Goblin Dukun').skills[0].id === kutukanId && def('Goblin Dukun').skills[0].mp === 6);

  // ===== Impor CSV =====
  const imp = await dm.emit2('defImport', { kind: 'bestiary', rows: [
    { Nama: 'Serigala', HP: '11', AC: '13', STR: '12', Skill: 'Gigit (0 MP): 1d6', 'Visibilitas Deskripsi': 'Semua', Deskripsi: 'Serigala abu-abu.' },
    { Nama: 'Goblin Dukun', Kategori: 'Goblin' }, // sel kosong lain = tidak diubah
    { Nama: 'Rusak', HP: 'banyak' },
  ] });
  check('impor CSV: 1 baru, 1 diperbarui, 1 dilewati', imp.ok && imp.data.added === 1 && imp.data.updated === 1 && imp.data.errors.length === 1);
  check('impor: kolom stat (singkatan) terbaca; data lama tetap', def('Serigala').stats[0]?.value === 12 && def('Goblin Dukun').category === 'Goblin' && def('Goblin Dukun').hpMax === 18);

  // ===== Tambah musuh dari bestiary =====
  await dm.emit2('encCreate', { name: 'Uji Bestiary' });
  const encId = D().encounters.find((e) => e.name === 'Uji Bestiary').id;
  await dm.emit2('enemyAdd', { defId: g.id, count: 2, encounterId: encId });
  const mine = () => D().enemies.filter((e) => e.encounter_id === encId);
  const [e1, e2] = mine();
  check('tambah dari bestiary: nama/HP/MP/AC disalin', mine().length === 2 && e1.name === 'Goblin Dukun 1' && e1.hp_max === 18 && e1.mp === 20 && e1.ac === 12);
  check('catatan DM & stat disalin, asal diingat', e1.notes.startsWith('Kabur') && e1.def_id === g.id && e1.stats.find((s) => s.id === str.id)?.value === 8 && e1.def.skills.length === 2);
  await dm.emit2('enemyAdd', { defId: g.id, name: 'Dukun Besar', hpMax: '40', encounterId: encId });
  const big = mine().find((e) => e.name === 'Dukun Besar');
  check('isian form mengalahkan nilai bestiary', big && big.hp_max === 40 && big.mp_max === 20);

  // Salinan: edit bestiary tidak mengubah HP/AC musuh yang sudah ada; skill & deskripsi ikut terbaru.
  await dm.emit2('defSave', { kind: 'bestiary', id: g.id, values: { hpMax: '99', skillsText: 'Kutukan (6 MP): Racun 2 turn.\nLedakan Tulang (8 MP + 2 HP): Damage area.\nTeriak (2 MP)' } });
  const now1 = () => D().enemies.find((e) => e.id === e1.id);
  check('salinan: HP musuh tetap; skill bestiary terbaru terlihat di kartu', now1().hp_max === 18 && now1().def.skills.length === 3);

  // ===== Stat musuh =====
  check('pemain tidak bisa ubah stat musuh', !!(await p1.emit2('enemyStatSet', { id: e1.id, statId: str.id, value: 2 })).error);
  await dm.emit2('enemyStatSet', { id: e1.id, statId: str.id, value: 3, mode: 'delta' });
  check('DM ubah stat musuh (musuh lain tetap)', now1().stats.find((s) => s.id === str.id).value === 11 && D().enemies.find((e) => e.id === e2.id).stats.find((s) => s.id === str.id).value === 8);

  // ===== Pakai skill musuh =====
  const kut = now1().def.skills.find((s) => s.name === 'Kutukan');
  const led = now1().def.skills.find((s) => s.name === 'Ledakan Tulang');
  const use = await dm.emit2('enemySkillUse', { id: e1.id, skillId: kut.id });
  check('Pakai skill: MP musuh berkurang', use.ok && now1().mp === 14);
  await dm.emit2('enemySkillUse', { id: e1.id, skillId: led.id });
  check('skill dengan biaya HP: MP & HP berkurang', now1().mp === 6 && now1().hp === 16);
  check('MP kurang → ditolak', /MP tidak cukup/.test((await dm.emit2('enemySkillUse', { id: e1.id, skillId: led.id })).error || '') && now1().mp === 6);
  check('pemain tidak bisa memakai skill musuh', !!(await p1.emit2('enemySkillUse', { id: e1.id, skillId: kut.id })).error);
  check('log DM mencatat skill musuh', D().log.some((l) => l.action === 'Cast musuh' && /Kutukan/.test(l.change)));
  check('log skill musuh tidak masuk riwayat pemain', !p1.last().log.some((l) => l.action === 'Cast musuh'));

  // ===== Deskripsi untuk pemain =====
  await dm.emit2('encAddChar', { id: encId, charId: 'K1' });
  await dm.emit2('encAddChar', { id: encId, charId: 'K2' });
  await dm.emit2('enemyAdd', { defId: def('Serigala').id, encounterId: encId });
  await dm.emit2('enemyAdd', { name: 'Bandit', hpMax: 10, encounterId: encId });
  await dm.emit2('encStart', { id: encId });
  await wait();
  const foe = (s, name) => s.last().encounter.order.find((x) => x.name === name);
  check('terkunci → pemain lihat "???" (tanpa isi)', foe(p1, 'Goblin Dukun 1')?.descLocked === true && !('desc' in foe(p1, 'Goblin Dukun 1')));
  check('visibilitas semua → deskripsi terlihat', foe(p1, 'Serigala')?.desc === 'Serigala abu-abu.');
  check('musuh biasa: tanpa info', foe(p1, 'Bandit') && !('desc' in foe(p1, 'Bandit')) && !foe(p1, 'Bandit').descLocked);
  const leak = JSON.stringify(p1.last());
  check('pemain TIDAK menerima stat/skill/catatan/link musuh', !/Kutukan|Kabur|hackmd\.io\/@rajelasdnd\/bestiary|Goblin kecil/.test(leak));

  check('pemain tidak bisa membuka deskripsi', !!(await p1.emit2('enemyDescUnlock', { defId: g.id })).error);
  await dm.emit2('enemyDescUnlock', { defId: g.id, charId: 'K1' });
  await wait();
  check('dibuka untuk K1: K1 lihat, K2 masih "???"', foe(p1, 'Goblin Dukun 1')?.desc?.startsWith('Goblin kecil') && foe(p2, 'Goblin Dukun 1')?.descLocked === true);
  check('DM melihat siapa yang sudah dibuka', D().bestiaryUnlocks.some((u) => u.defId === g.id && u.charId === 'K1'));
  check('riwayat pemain: info musuh terbuka', p1.last().log.some((l) => /Info musuh terbuka: Goblin Dukun/.test(l.action)));
  await dm.emit2('enemyDescUnlock', { defId: g.id });
  await wait();
  check('dibuka untuk semua: K2 juga lihat', foe(p2, 'Goblin Dukun 1')?.desc?.startsWith('Goblin kecil'));
  await dm.emit2('enemyDescUnlock', { defId: g.id, unlock: false });
  await dm.emit2('enemyDescUnlock', { defId: g.id, charId: 'K1', unlock: false });
  await wait();
  check('kunci lagi → "???" lagi', foe(p2, 'Goblin Dukun 1')?.descLocked === true && foe(p1, 'Goblin Dukun 1')?.descLocked === true);
  check('deskripsi tidak terkunci tidak bisa "dibuka"', !!(await dm.emit2('enemyDescUnlock', { defId: def('Serigala').id })).error);
  await dm.emit2('defSave', { kind: 'bestiary', id: g.id, values: { descVisibility: 'DM' } });
  await wait();
  check('visibilitas DM → pemain tidak dapat info sama sekali', foe(p1, 'Goblin Dukun 1') && !foe(p1, 'Goblin Dukun 1').descLocked && !('desc' in foe(p1, 'Goblin Dukun 1')));

  // ===== Hapus entri bestiary: musuh tetap ada, lepas dari bestiary =====
  await dm.emit2('defDelete', { kind: 'bestiary', id: def('Serigala').id });
  const wolf = D().enemies.find((e) => e.name === 'Serigala');
  check('hapus bestiary: musuh tetap ada tanpa asal', !def('Serigala') && wolf && wolf.def_id === null && wolf.def === null && wolf.stats.length === 1);

  // Rapikan: selesai encounter, hapus musuh uji.
  await dm.emit2('encEnd', { id: encId });
  await dm.emit2('encDelete', { id: encId });
  check('encounter uji dihapus (musuhnya ikut)', !D().enemies.some((e) => e.encounter_id === encId));
};
