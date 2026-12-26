// Item box (slot inventory dihitung dari jumlah item) & Temp HP. Saturation: 101-charge (butuh Spell Charge).
module.exports = async (t) => {
  const { codes, check } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  const p2 = await t.as(codes.K2);
  const me = () => p1.last().character;
  const qty = (n) => (p1.last().inventory.find((r) => r.item === n) || { qty: 0 }).qty;
  const set = (item, n) => dm.emit2('setItemQty', { charId: 'K1', item, qty: n });
  const before = p1.last().inventory.map((r) => ({ ...r }));
  for (const r of before) await set(r.item, 0);

  // ===== Item box =====
  const item = (name, v) => dm.emit2('defSave', { kind: 'item', values: { name, ...v } });
  await item('Kayu Uji', { stackType: 'resource' });
  await item('Roti Slot', { consumable: true });
  await item('Pedang Slot', { consumable: false });
  await item('Panah Slot', { stackType: 'unique', stackMax: 7 });
  await item('Surat Slot', { stackType: 'quest' });
  await item('Koin Antik', { stackType: 'collectible' });
  const def = (n) => p1.last().rules.items.find((i) => i.name === n);
  check('isi per slot: resource 20, otomatis (consumable 5 / unstackable 1), unique sendiri', [def('Kayu Uji').stack, def('Roti Slot').stack, def('Pedang Slot').stack, def('Panah Slot').stack].join() === '20,5,1,7');
  check('quest & collectible di luar item box', def('Surat Slot').stack === null && def('Koin Antik').stackKind === 'collectible');
  check('tipe slot ngawur ditolak', /tidak dikenal/.test((await item('Salah', { stackType: 'tas' })).error || ''));
  check('campaign: bawaan 10 slot', p1.last().campaign.invSlots === 10);

  await set('Kayu Uji', 41); // 3 slot
  await set('Roti Slot', 6); // 2
  await set('Panah Slot', 8); // 2
  check('tepat 10 slot boleh', (await set('Pedang Slot', 3)).ok && qty('Pedang Slot') === 3);
  const full = await set('Pedang Slot', 4);
  check('slot penuh → ditolak, isi tetap', /penuh: butuh 11 slot, kapasitas 10/.test(full.error || '') && qty('Pedang Slot') === 3, full.error);
  check('mengisi tumpukan yang belum penuh tetap boleh', (await set('Kayu Uji', 60)).ok && (await set('Roti Slot', 10)).ok);
  check('item khusus tanpa data = 5 per slot → ditolak saat penuh', !!(await set('Benda Aneh', 1)).error);
  check('quest item & collectible tetap bisa dibawa', (await set('Surat Slot', 3)).ok && (await set('Koin Antik', 30)).ok);
  check('slot tambahan: hanya DM', !!(await p1.emit2('adjust', { charId: 'K1', stat: 'invExtra', value: 5 })).error && (await dm.emit2('adjust', { charId: 'K1', stat: 'invExtra', value: 1, mode: 'delta' })).ok && me().inv_extra === 1);
  check('slot tambahan → muat satu lagi', (await set('Pedang Slot', 4)).ok && !!(await set('Pedang Slot', 5)).error);
  await dm.emit2('adjust', { charId: 'K1', stat: 'invExtra', value: 0, mode: 'set' });
  check('sudah kelebihan: mengurangi boleh, menambah tidak', (await set('Kayu Uji', 59)).ok && !!(await set('Kayu Uji', 61)).error);
  await item('Pedang Slot', {}).catch(() => {});
  await item('Batu Evo', { stackType: 'resource', evolvesTo: 'Pedang Slot' });
  await set('Pedang Slot', 2);
  await set('Batu Evo', 3); // 3+2+2+2+1 = 10 slot
  check('evolusi yang butuh slot lebih banyak ditolak', /penuh/.test((await dm.emit2('itemEvolve', { charId: 'K1', item: 'Batu Evo' })).error || '') && qty('Batu Evo') === 3);
  await dm.emit2('campaignEdit', { invSlots: 0 });
  check('campaign 0 slot = tanpa batas', (await set('Pedang Slot', 40)).ok);
  await dm.emit2('campaignEdit', { invSlots: 10 });
  check('ubah massal tipe slot', (await dm.emit2('defBulk', { kind: 'item', ids: [def('Roti Slot').id, def('Kayu Uji').id], values: { stackType: 'quest' } })).ok && def('Roti Slot').stack === null);
  check('impor CSV: Tipe Slot & Isi per Slot', (await dm.emit2('defImport', { kind: 'item', rows: [{ Nama: 'Kayu Uji', 'Tipe Slot': 'Unique', 'Isi per Slot': '12' }] })).ok && def('Kayu Uji').stack === 12);
  check('ganti tipe → isi per slot khusus dibuang', (await dm.emit2('defSave', { kind: 'item', id: def('Kayu Uji').id, values: { stackType: 'Resource', stackMax: 12 } })).ok && def('Kayu Uji').stack === 20 && def('Kayu Uji').stackMax === null);
  for (const n of ['Kayu Uji', 'Roti Slot', 'Pedang Slot', 'Panah Slot', 'Surat Slot', 'Koin Antik', 'Batu Evo']) {
    await set(n, 0);
    await dm.emit2('defDelete', { kind: 'item', id: def(n).id });
  }

  // ===== Temp HP =====
  const hp = (v) => dm.emit2('adjust', { charId: 'K1', stat: 'hp', value: v, mode: 'set' });
  await hp(20);
  await p1.emit2('adjust', { charId: 'K1', stat: 'temp', value: 5, mode: 'delta' });
  check('Temp HP bertumpuk (pemain & DM)', (await dm.emit2('adjust', { charId: 'K1', stat: 'temp', value: 3, mode: 'delta' })).ok && me().temp_hp === 8);
  check('pemain lain tidak bisa', !!(await p2.emit2('adjust', { charId: 'K1', stat: 'temp', value: 3 })).error);
  check('tab Party: Temp HP teman terlihat', p2.last().party.find((x) => x.id === 'K1').tempHp === 8);
  await p1.emit2('adjust', { charId: 'K1', stat: 'hp', value: -6, mode: 'delta' });
  check('damage memotong Temp HP dulu', me().temp_hp === 2 && me().hp === 20 && /-6 Temp HP \(8 → 2\)$/.test(p1.last().log[0].change), p1.last().log[0].change);
  await p1.emit2('adjust', { charId: 'K1', stat: 'hp', value: -6, mode: 'delta' });
  check('sisanya baru ke HP', me().temp_hp === 0 && me().hp === 16 && /-2 Temp HP \(2 → 0\), -4 HP \(20 → 16\)/.test(p1.last().log[0].change), p1.last().log[0].change);
  await item('Perisai Cair', { useEffect: '+4 temp hp; -1 HP', consumable: true });
  await set('Perisai Cair', 1);
  await p1.emit2('useItem', { charId: 'K1', item: 'Perisai Cair' });
  check('Efek Pakai +4 Temp HP; −1 HP kena Temp HP', me().temp_hp === 3 && me().hp === 16, JSON.stringify([me().temp_hp, me().hp]));
  await dm.emit2('defDelete', { kind: 'item', id: def('Perisai Cair').id });

  const enc = (await dm.emit2('encCreate', { name: 'Uji Temp HP' })) && dm.last().encounters.find((e) => e.name === 'Uji Temp HP');
  const parts = () => dm.last().encounters.find((e) => e.id === enc.id).order || dm.last().encounters.find((e) => e.id === enc.id).participants;
  await dm.emit2('encStart', { id: enc.id });
  const part = parts().find((x) => (x.ref_id ?? x.refId) === 'K1');
  await dm.emit2('encAction', { encounterId: enc.id, id: enc.id, targetPartId: part.id, kind: 'damage', amount: 5 });
  check('aksi cepat Damage: Temp HP dulu', me().temp_hp === 0 && me().hp === 14, JSON.stringify([me().temp_hp, me().hp]));
  await dm.emit2('adjust', { charId: 'K1', stat: 'temp', value: 9, mode: 'set' });
  const def0 = dm.last().encounters.find((e) => e.is_default || e.isDefault);
  await dm.emit2('encEnd', { id: enc.id });
  check('encounter selesai → Temp HP hilang + tercatat', me().temp_hp === 0 && p1.last().log.some((l) => /Temp HP hilang \(9 → 0\)/.test(l.change)));
  check('bisa dibatalkan', (await dm.emit2('undo', {})).ok && me().temp_hp === 9);
  await dm.emit2('encEnd', { id: enc.id });
  await dm.emit2('adjust', { charId: 'K1', stat: 'temp', value: 2, mode: 'set' });
  await dm.emit2('encEnd', { id: def0.id });
  check('jeda Penjelajahan tidak menghapus Temp HP', me().temp_hp === 2);
  await dm.emit2('encStart', { id: def0.id });
  await dm.emit2('encDelete', { id: enc.id });
  await dm.emit2('adjust', { charId: 'K1', stat: 'temp', value: 0, mode: 'set' });
  await hp(me().hp_max);
  for (const r of before) await set(r.item, r.qty);
};
