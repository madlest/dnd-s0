// Tahap 3b: tab Data bagian Skill — skill buatan DM, kolom milik tracker, isi Class Lists hanya dibaca, salin, impor CSV.
module.exports = async (t) => {
  const { codes, check } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1); // Warrior
  const D = () => dm.last();
  const def = (name, src) => D().skillDefs.find((s) => s.name === name && (!src || s.source === src));

  check('DM menerima daftar skill (termasuk Extra Skill)', def('Shield Slam', 'classlist') && D().skillDefs.some((s) => s.source === 'extra'));
  check('pemain TIDAK menerima daftar skill tab Data', !('skillDefs' in p1.last()));
  check('pemain tidak bisa menyimpan skill', !!(await p1.emit2('defSave', { kind: 'skill', values: { name: 'X' } })).error);

  // Skill buatan DM untuk class Warrior → langsung muncul di kartu Warrior, bisa di-cast.
  const r = await dm.emit2('defSave', { kind: 'skill', values: { name: 'Tendang', cls: 'warrior', slot: 'Cantrip 2', mp: '4', hp: '', desc: 'Tendang lutut.', boosts: '(+2 MP) Jatuh\n(Per 1 MP) +1 dmg', feats: 'Level 3: Lebih jauh' } });
  check('skill buatan DM disimpan', r.ok && def('Tendang', 'manual')?.cls === 'Warrior' && def('Tendang').boosts.split('\n').length === 2);
  const pk = p1.last().rules.skills.find((s) => s.name === 'Tendang');
  check('skill buatan DM ber-class muncul di kartu pemain', !!pk && p1.last().rules.boosts.filter((b) => b.skill === pk.id).length === 2 &&
    p1.last().rules.feats.some((f) => f.skill === pk.id && f.level === 3));
  await dm.emit2('adjust', { charId: 'K1', stat: 'mp', mode: 'set', value: 40 });
  const rep = p1.last().rules.boosts.find((b) => b.skill === pk.id && b.repeatable);
  const c = await p1.emit2('cast', { charId: 'K1', skillId: pk.id, boostId: rep.id, times: 3 });
  check('Cast skill buatan DM: 4 + 3×1 = 7 MP', c.ok && p1.last().character.mp === 33, `${p1.last().character.mp}`);
  check('Boost tidak terbaca → ditolak', /Boost tidak terbaca/.test((await dm.emit2('defSave', { kind: 'skill', values: { name: 'Salah', boosts: 'murah sekali' } })).error || ''));
  check('class tidak dikenal → ditolak', /Class tidak dikenal/.test((await dm.emit2('defSave', { kind: 'skill', values: { name: 'Salah', cls: 'Penyihir' } })).error || ''));
  check('nama kembar di class yang sama → ditolak', !!(await dm.emit2('defSave', { kind: 'skill', values: { name: 'tendang', cls: 'Warrior' } })).error);

  // Skill Class Lists: isi hanya dibaca, kolom tracker bisa diubah.
  const slam = def('Shield Slam', 'classlist');
  await dm.emit2('defSave', { kind: 'skill', id: slam.id, values: { name: 'Diubah', mp: '1', levelReq: '3', learnCost: '2', learnable: true, learnClasses: 'paladin', tags: 'Tank' } });
  const s2 = def('Shield Slam', 'classlist');
  check('skill Class Lists: isi tidak berubah', s2 && s2.mp === 20 && !def('Diubah'));
  check('skill Class Lists: kolom tracker tersimpan', s2.levelReq === 3 && s2.learnCost === 2 && s2.learnable && s2.learnClasses.join() === 'Paladin' && s2.tags.join() === 'tank');
  check('skill Class Lists tidak bisa dihapus', /tidak bisa dihapus/.test((await dm.emit2('defDelete', { kind: 'skill', id: slam.id })).error || ''));
  check('Sambungkan hanya untuk skill yang hilang', !!(await dm.emit2('skillLink', { fromId: slam.id, toId: pk.id })).error);

  // Salin → skill buatan DM "umum" (tidak dobel di kartu class).
  const cp = await dm.emit2('skillCopy', { id: slam.id });
  const copy = D().skillDefs.find((s) => s.id === cp.data?.id);
  check('salinan = skill buatan DM umum, class asal jadi Class pelajar', copy && copy.source === 'manual' && copy.cls === '' && copy.learnClasses.join() === 'Warrior' && copy.mp === 20 && copy.boosts === s2.boosts);
  check('salinan tidak muncul di kartu Warrior', p1.last().rules.skills.filter((s) => s.name === 'Shield Slam').length === 1);
  const ex = D().skillDefs.find((s) => s.source === 'extra');
  const cpx = await dm.emit2('skillCopy', { id: ex.id });
  check('salinan Extra Skill juga umum (tidak bocor ke kartu class)', cpx.ok && !JSON.stringify(p1.last()).includes(ex.name));

  // Impor CSV: cocok Class+Nama.
  const imp = await dm.emit2('defImport', { kind: 'skill', rows: [
    { Class: 'Warrior', Nama: 'Shield Slam', 'Biaya MP': '99', 'Syarat Level': '5' },
    { Class: 'Warrior', Nama: 'Tendang', 'Biaya MP': '6' },
    { Class: '', Nama: 'Lari Cepat', Slot: 'Lainnya', 'Biaya MP': '3', 'Bisa Dipelajari': 'Ya', 'Harga Poin': '2' },
    { Class: 'Warrior', Nama: 'Rusak', Boost: 'tanpa biaya' },
  ] });
  check('impor: 1 baru, 2 diperbarui, 1 dilewati', imp.ok && imp.data.added === 1 && imp.data.updated === 2 && imp.data.errors.length === 1, JSON.stringify(imp.data || imp));
  check('impor: skill Class Lists hanya kolom tracker', def('Shield Slam', 'classlist').mp === 20 && def('Shield Slam', 'classlist').levelReq === 5);
  check('impor: skill buatan DM diperbarui & baru', def('Tendang', 'manual').mp === 6 && def('Lari Cepat')?.learnable && def('Lari Cepat').learnCost === 2);
  check('skill umum tidak muncul di kartu class mana pun', !p1.last().rules.skills.some((s) => s.name === 'Lari Cepat'));

  const del = await dm.emit2('defDelete', { kind: 'skill', id: def('Tendang', 'manual').id });
  check('skill buatan DM bisa dihapus (boost ikut)', del.ok && !def('Tendang') && !p1.last().rules.skills.some((s) => s.name === 'Tendang'));
  check('perubahan skill tercatat di log DM', D().log.some((l) => l.action === 'Data Skill ditambah') && D().log.some((l) => l.action === 'Impor Skill'));
  // Rapikan untuk uji berikutnya.
  await dm.emit2('defSave', { kind: 'skill', id: slam.id, values: { levelReq: '', learnCost: '1', learnable: false, learnClasses: '', tags: '' } });
};
