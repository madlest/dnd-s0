// Data master milik dunia (tab "Data"): item & status — simpan, periksa isian, ganti nama, impor CSV,
// visibilitas lore untuk pemain, item tidak habis dipakai, pemisahan antar-dunia.
module.exports = async (t) => {
  const { codes, check } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  const D = () => dm.last();
  const item = (name) => D().rules.items.find((i) => i.name === name);
  const pItem = (name) => p1.last().rules.items.find((i) => i.name === name);
  const wait = () => new Promise((r) => setTimeout(r, 120));

  // ===== Buff & Kondisi terpisah (2026-11-30) =====
  const cat = (n) => D().rules.statuses.find((s) => s.name === n)?.category;
  check('Buff dan Kondisi terpisah', cat('Stealth') === 'Buff' && cat('Disadvantage') === 'Kondisi' && cat('Critical') === 'Kondisi'
    && !D().rules.statuses.some((s) => s.category === 'Buff & Kondisi'));

  // ===== Simpan & periksa isian =====
  check('pemain tidak bisa mengubah data', !!(await p1.emit2('defSave', { kind: 'item', values: { name: 'Curang' } })).error);
  const r = await dm.emit2('defSave', { kind: 'item', values: {
    name: 'Jimat Kakek', category: 'Titipan', effect: '+1 AC sekali', healHp: '', usable: 'Ya', consumable: 'Tidak',
    price: '120', lore: 'Bau kemenyan.', loreVisibility: 'terkunci', contributor: 'Viewer Budi', evolvesTo: 'Jimat Kakek (Bangkit)',
    evolveNote: 'Setelah boss gua kalah', tags: '#Langka, langka, Titipan' } });
  check('DM menambah item', r.ok && !!item('Jimat Kakek') && /ditambahkan/.test(r.message));
  const j = item('Jimat Kakek');
  check('isian tersimpan rapi', j.price === 120 && !j.consumable && j.usable && j.tags.join() === 'langka, titipan'.split(', ').join() && j.contributor === 'Viewer Budi');
  check('nama dobel ditolak (huruf besar/kecil diabaikan)', /sudah ada/.test((await dm.emit2('defSave', { kind: 'item', values: { name: 'jimat kakek' } })).error || ''));
  check('angka tidak valid ditolak', /angka/.test((await dm.emit2('defSave', { kind: 'item', values: { name: 'X', healHp: 'banyak' } })).error || ''));
  check('Ya/Tidak tidak valid ditolak', !!(await dm.emit2('defSave', { kind: 'item', values: { name: 'X', usable: 'mungkin' } })).error);
  check('visibilitas lore tidak valid ditolak', !!(await dm.emit2('defSave', { kind: 'item', values: { name: 'X', loreVisibility: 'rahasia' } })).error);
  check('nama kosong ditolak', !!(await dm.emit2('defSave', { kind: 'item', values: { name: '  ' } })).error);

  // ===== Pemain: lore & evolusi =====
  await wait();
  const pj = pItem('Jimat Kakek');
  check('pemain melihat item, lore terkunci = tanpa isi, kontributor tidak dikirim', pj && pj.loreLocked === true && pj.lore === '' && !('contributor' in pj) && !JSON.stringify(p1.last()).includes('Viewer Budi'));
  check('syarat & tujuan evolusi TIDAK dikirim ke pemain', !JSON.stringify(p1.last()).includes('boss gua') && !JSON.stringify(p1.last()).includes('Bangkit'));
  await dm.emit2('defSave', { kind: 'item', id: j.id, values: { loreVisibility: 'dm' } });
  await wait();
  check('lore DM-only tidak dikirim ke pemain', !JSON.stringify(p1.last()).includes('kemenyan') && !pItem('Jimat Kakek').loreLocked);
  await dm.emit2('defSave', { kind: 'item', id: j.id, values: { loreVisibility: 'semua' } });
  await wait();
  check('lore "semua" terlihat pemain', pItem('Jimat Kakek').lore === 'Bau kemenyan.');

  // ===== Pakai item yang tidak habis =====
  await dm.emit2('setItemQty', { charId: 'K1', item: 'Jimat Kakek', qty: 1 });
  await p1.emit2('useItem', { charId: 'K1', item: 'Jimat Kakek' });
  check('item "Habis Dipakai = Tidak" tidak berkurang', (p1.last().inventory.find((i) => i.item === 'Jimat Kakek') || {}).qty === 1);

  // ===== Efek Pakai =====
  check('efek pakai tidak dikenal ditolak', /tidak dikenal/.test((await dm.emit2('defSave', { kind: 'item', values: { name: 'Aneh', useEffect: '+5 emas' } })).error || ''));
  check('status di efek pakai harus ada di daftar', /tidak ada di daftar/.test((await dm.emit2('defSave', { kind: 'item', values: { name: 'Aneh', useEffect: '+Kebal Dewa 2t' } })).error || ''));
  await dm.emit2('defSave', { kind: 'item', values: { name: 'Ramuan Campur', useEffect: '+15 hp ; -5 MP; +stun 1t' } });
  check('efek pakai dirapikan (huruf, nama status)', item('Ramuan Campur')?.useEffect === '+15 HP; -5 MP; +Stun 1t');
  await dm.emit2('adjust', { charId: 'K1', stat: 'hp', mode: 'set', value: 10 });
  await dm.emit2('adjust', { charId: 'K1', stat: 'mp', mode: 'set', value: 3 });
  await dm.emit2('setItemQty', { charId: 'K1', item: 'Ramuan Campur', qty: 2 });
  await p1.emit2('useItem', { charId: 'K1', item: 'Ramuan Campur' });
  const ch = p1.last().character;
  check('Pakai: +15 HP, −5 MP (dibatasi 0), pasang Stun 1t', ch.hp === 25 && ch.mp === 0 &&
    p1.last().statuses.some((x) => x.status === 'Stun' && x.turns === 1) && p1.last().inventory.find((i) => i.item === 'Ramuan Campur').qty === 1);
  check('log pemakaian menyebut semua efek', p1.last().log.some((l) => l.action === 'Pakai Ramuan Campur' && /\+15 HP/.test(l.change) && /MP/.test(l.change) && /Stun/.test(l.change)));
  check('status tidak bertumpuk sudah aktif → pemakaian dibatalkan utuh', !!(await p1.emit2('useItem', { charId: 'K1', item: 'Ramuan Campur' })).error &&
    p1.last().inventory.find((i) => i.item === 'Ramuan Campur').qty === 1 && p1.last().character.hp === 25);
  await dm.emit2('defSave', { kind: 'item', id: item('Ramuan Campur').id, values: { useEffect: '-Stun' } });
  await p1.emit2('useItem', { charId: 'K1', item: 'Ramuan Campur' });
  check('efek "-Status" melepas status', !p1.last().statuses.some((x) => x.status === 'Stun'));
  await dm.emit2('defDelete', { kind: 'item', id: item('Ramuan Campur').id });
  await dm.emit2('adjust', { charId: 'K1', stat: 'hp', mode: 'set', value: 999 });
  await dm.emit2('adjust', { charId: 'K1', stat: 'mp', mode: 'set', value: 999 });

  // ===== Ganti nama → inventori ikut =====
  await dm.emit2('defSave', { kind: 'item', id: j.id, values: { name: 'Jimat Nenek' } });
  await wait();
  check('ganti nama item → inventori pemain ikut berganti', p1.last().inventory.some((i) => i.item === 'Jimat Nenek') && !p1.last().inventory.some((i) => i.item === 'Jimat Kakek'));

  // ===== Status =====
  check('status: class tidak dikenal ditolak', /Class tidak dikenal/.test((await dm.emit2('defSave', { kind: 'status', values: { name: 'Fokus', classes: 'Penyihir Gaib' } })).error || ''));
  await dm.emit2('defSave', { kind: 'status', values: { name: 'Terbakar', category: 'DoT', desc: '1d4 tiap turn', maxStack: 3 } });
  check('status DoT baru dengan maks stack', D().rules.statuses.find((s) => s.name === 'Terbakar')?.maxStack === 3);
  await dm.emit2('statusAdd', { target: 'char', id: 'K1', status: 'Terbakar', turns: 2 });
  await dm.emit2('statusAdd', { target: 'char', id: 'K1', status: 'Terbakar' });
  check('maks stack dari data dunia dipakai', (D().statuses.char.K1 || []).find((s) => s.status === 'Terbakar')?.stack === 2);
  const tb = D().rules.statuses.find((s) => s.name === 'Terbakar');
  await dm.emit2('defSave', { kind: 'status', id: tb.id, values: { name: 'Terbakar Api' } });
  check('ganti nama status → status aktif ikut', (D().statuses.char.K1 || []).some((s) => s.status === 'Terbakar Api'));

  // ===== Impor CSV (baris diurai di browser) =====
  const imp = await dm.emit2('defImport', { kind: 'item', rows: [
    { Nama: 'Air Mineral Botol', 'Pulih HP': '1', Deskripsi: 'Bisa langsung diminum.' }, // kolom lama Pulih HP → "+1 HP"
    { Nama: 'Kolom Lama', Efek: 'kolom Efek lama tetap terbaca' },
    { Nama: 'Jimat Nenek', Harga: '200' },
    { Nama: 'Salah', 'Pulih HP': 'x' },
    { Nama: '' },
    { Nama: 'air mineral botol' },
  ] });
  check('impor: baru + diperbarui + yang salah dilewati', imp.ok && imp.data.added === 2 && imp.data.updated === 1 && item('Kolom Lama')?.effect === 'kolom Efek lama tetap terbaca' && imp.data.errors.length === 3);
  check('kolom lama Pulih HP → Efek Pakai', item('Air Mineral Botol').useEffect === '+1 HP');
  check('impor hanya mengubah kolom yang ada di file', item('Jimat Nenek').price === 200 && item('Jimat Nenek').lore === 'Bau kemenyan.');
  await dm.emit2('defImport', { kind: 'item', rows: [{ Nama: 'Jimat Nenek', Harga: '', Lore: '' }] });
  check('impor: sel kosong tidak menghapus isi lama', item('Jimat Nenek').price === 200 && item('Jimat Nenek').lore === 'Bau kemenyan.');
  check('impor kosong ditolak', !!(await dm.emit2('defImport', { kind: 'item', rows: [] })).error);

  // ===== Hapus =====
  const del = await dm.emit2('defDelete', { kind: 'item', id: item('Jimat Nenek').id });
  check('hapus item dari daftar; inventori tetap', del.ok && !item('Jimat Nenek') && p1.last().inventory.some((i) => i.item === 'Jimat Nenek'));
  await dm.emit2('setItemQty', { charId: 'K1', item: 'Jimat Nenek', qty: 0 });

  // ===== Lore terkunci: buka per karakter / semua; item berevolusi =====
  const p2 = await t.as(codes.K2);
  const p2Item = (name) => p2.last().rules.items.find((i) => i.name === name);
  await dm.emit2('defSave', { kind: 'item', values: { name: 'Batu Bertuah Hidup', lore: 'Batu itu berdenyut.', loreVisibility: 'terkunci' } });
  await dm.emit2('defSave', { kind: 'item', values: { name: 'Batu Bertuah', lore: 'Dingin dan berat.', loreVisibility: 'terkunci', evolvesTo: 'Batu Bertuah Hidup', evolveNote: 'Disiram air suci' } });
  const batu = item('Batu Bertuah');
  check('pemain tidak bisa membuka lore', !!(await p1.emit2('loreUnlock', { itemId: batu.id, charId: 'K1' })).error);
  await dm.emit2('loreUnlock', { itemId: batu.id, charId: 'K1' });
  await wait();
  check('lore dibuka untuk K1 saja', pItem('Batu Bertuah').lore === 'Dingin dan berat.' && !!pItem('Batu Bertuah').loreUnlockedAt && p2Item('Batu Bertuah').loreLocked === true);
  check('DM melihat daftar lore yang dibuka', D().unlocks.some((u) => u.itemId === batu.id && u.charId === 'K1'));
  check('pembukaan lore masuk riwayat pemain', p1.last().log.some((l) => l.action === 'Lore terbuka: Batu Bertuah'));
  await dm.emit2('loreUnlock', { itemId: batu.id });
  await wait();
  check('buka untuk semua pemain campaign', p2Item('Batu Bertuah').lore === 'Dingin dan berat.');
  await dm.emit2('loreUnlock', { itemId: batu.id, unlock: false });
  await wait();
  check('kunci lagi untuk semua → K2 terkunci lagi, K1 tetap (dibuka khusus)', p2Item('Batu Bertuah').loreLocked === true && pItem('Batu Bertuah').lore === 'Dingin dan berat.');

  check('evolusi: pemain tidak bisa', !!(await p1.emit2('itemEvolve', { charId: 'K1', item: 'Batu Bertuah' })).error);
  check('evolusi: karakter tidak punya item → ditolak', !!(await dm.emit2('itemEvolve', { charId: 'K1', item: 'Batu Bertuah' })).error);
  await dm.emit2('setItemQty', { charId: 'K1', item: 'Batu Bertuah', qty: 2 });
  const ev = await dm.emit2('itemEvolve', { charId: 'K1', item: 'Batu Bertuah' });
  await wait();
  const inv1 = p1.last().inventory;
  check('evolusi: item berganti, jumlah tetap', ev.ok && !inv1.some((i) => i.item === 'Batu Bertuah') && inv1.find((i) => i.item === 'Batu Bertuah Hidup')?.qty === 2);
  check('evolusi: lore bentuk baru otomatis terbuka untuk karakter itu', pItem('Batu Bertuah Hidup').lore === 'Batu itu berdenyut.' && p2Item('Batu Bertuah Hidup').loreLocked === true);
  check('evolusi tercatat di riwayat', p1.last().log.some((l) => l.action === 'Evolusi: Batu Bertuah → Batu Bertuah Hidup'));
  check('item tanpa bentuk evolusi ditolak', !!(await dm.emit2('itemEvolve', { charId: 'K1', item: 'Batu Bertuah Hidup' })).error);
  await dm.emit2('defSave', { kind: 'item', id: batu.id, values: { evolvesTo: 'Belum Ada' } });
  await dm.emit2('setItemQty', { charId: 'K1', item: 'Batu Bertuah', qty: 1 });
  check('bentuk evolusi belum ada di daftar → ditolak', /belum ada di daftar/.test((await dm.emit2('itemEvolve', { charId: 'K1', item: 'Batu Bertuah' })).error || ''));
  await dm.emit2('setItemQty', { charId: 'K1', item: 'Batu Bertuah', qty: 0 });
  await dm.emit2('setItemQty', { charId: 'K1', item: 'Batu Bertuah Hidup', qty: 0 });

  // ===== Lihat sebagai pemain (DM, hanya tampilan) =====
  const dmCookie = (await t.login(codes.DM)).cookie;
  const view = await t.connect(dmCookie, { as: 'K1', lihat: '1' });
  const vs = view.last();
  check('lihat sebagai pemain: state pemain K1 (tanpa data DM)', vs.role === 'Pemain' && vs.character.id === 'K1' && vs.viewAs === true && !vs.asDM && !('enemies' in vs) && !('playerCodes' in vs));
  check('lihat sebagai pemain: lore sama dengan yang dilihat pemain', JSON.stringify(vs.rules.items) === JSON.stringify(p1.last().rules.items));
  const hpBefore = p1.last().character.hp;
  check('lihat sebagai pemain: aksi ditolak', /hanya tampilan/.test((await view.emit2('adjust', { charId: 'K1', stat: 'hp', value: -1 })).error || '') && p1.last().character.hp === hpBefore);
  view.close();
  const pv = await t.connect((await t.login(codes.K2)).cookie, { as: 'K1', lihat: '1' });
  check('pemain tidak bisa "lihat sebagai" karakter lain', pv.last().character.id === 'K2');
  pv.close();

  // ===== Dunia lain =====
  const made = await dm.emit2('campaignCreate', { name: 'Dunia Lain', world: 'new' });
  const dmX = await t.as(made.data.code);
  check('dunia lain tidak melihat item dunia ini', !dmX.last().rules.items.some((i) => i.name === 'Air Mineral Botol'));
  check('dunia lain tidak bisa menghapus item dunia ini', !!(await dmX.emit2('defDelete', { kind: 'item', id: item('Air Mineral Botol').id })).error);
  await dmX.emit2('defSave', { kind: 'item', values: { name: 'Air Mineral Botol', healHp: 9 } });
  check('nama sama boleh di dunia lain', dmX.last().rules.items.find((i) => i.name === 'Air Mineral Botol')?.healHp === 9 && item('Air Mineral Botol').healHp === 1);
  await dm.emit2('defDelete', { kind: 'item', id: item('Air Mineral Botol').id });
  await dm.emit2('statusRemove', { statusId: (D().statuses.char.K1 || []).find((s) => s.status === 'Terbakar Api').id });
  await dm.emit2('defDelete', { kind: 'status', id: D().rules.statuses.find((s) => s.name === 'Terbakar Api').id });
};
