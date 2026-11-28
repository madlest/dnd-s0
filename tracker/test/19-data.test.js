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
  check('pemain melihat item, lore terkunci = tanpa isi', pj && pj.loreLocked === true && pj.lore === '' && pj.contributor === 'Viewer Budi');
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
    { Nama: 'Air Mineral Botol', 'Pulih HP': '1', Deskripsi: 'Bisa langsung diminum.' },
    { Nama: 'Kolom Lama', Efek: 'kolom Efek lama tetap terbaca' },
    { Nama: 'Jimat Nenek', Harga: '200' },
    { Nama: 'Salah', 'Pulih HP': 'x' },
    { Nama: '' },
    { Nama: 'air mineral botol' },
  ] });
  check('impor: baru + diperbarui + yang salah dilewati', imp.ok && imp.data.added === 2 && imp.data.updated === 1 && item('Kolom Lama')?.effect === 'kolom Efek lama tetap terbaca' && imp.data.errors.length === 3);
  check('impor hanya mengubah kolom yang ada di file', item('Jimat Nenek').price === 200 && item('Jimat Nenek').lore === 'Bau kemenyan.');
  await dm.emit2('defImport', { kind: 'item', rows: [{ Nama: 'Jimat Nenek', Harga: '', Lore: '' }] });
  check('impor: sel kosong tidak menghapus isi lama', item('Jimat Nenek').price === 200 && item('Jimat Nenek').lore === 'Bau kemenyan.');
  check('impor kosong ditolak', !!(await dm.emit2('defImport', { kind: 'item', rows: [] })).error);

  // ===== Hapus =====
  const del = await dm.emit2('defDelete', { kind: 'item', id: item('Jimat Nenek').id });
  check('hapus item dari daftar; inventori tetap', del.ok && !item('Jimat Nenek') && p1.last().inventory.some((i) => i.item === 'Jimat Nenek'));
  await dm.emit2('setItemQty', { charId: 'K1', item: 'Jimat Nenek', qty: 0 });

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
