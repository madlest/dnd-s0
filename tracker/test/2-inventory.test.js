// Inventory: pakai item, hak akses, DM atur jumlah.
module.exports = async (t) => {
  const { codes, check } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  const inv = () => Object.fromEntries(p1.last().inventory.map((r) => [r.item, r.qty]));

  check('pemain menerima inventory sendiri', inv()['Healing Herb'] === 5);
  await dm.emit2('adjust', { charId: 'K1', stat: 'hp', value: 20, mode: 'set' });
  await new Promise((r) => setTimeout(r, 100));
  const r1 = await p1.emit2('useItem', { charId: 'K1', item: 'Healing Herb' });
  check('pakai Healing Herb: HP 20→35, herb 5→4', r1.ok && p1.last().character.hp === 35 && inv()['Healing Herb'] === 4);
  await new Promise((r) => setTimeout(r, 100));
  check('DM melihat inventory K1 ikut berubah', dm.last().inventory.K1.find((r) => r.item === 'Healing Herb').qty === 4);
  check('pemain tidak bisa pakai item karakter lain', !!(await p1.emit2('useItem', { charId: 'K2', item: 'Healing Herb' })).error);
  check('pemain tidak bisa menambah item sendiri', !!(await p1.emit2('setItemQty', { charId: 'K1', item: 'Gold', qty: 999 })).error);
  check('Gold tidak bisa "dipakai"', !!(await dm.emit2('useItem', { charId: 'K3', item: 'Gold' })).error);
  check('item yang tidak dimiliki ditolak', !!(await p1.emit2('useItem', { charId: 'K1', item: 'Bom Api' })).error);

  await dm.emit2('setItemQty', { charId: 'K1', item: 'Kunci Ruang Bawah Tanah', qty: 1 });
  await new Promise((r) => setTimeout(r, 100));
  check('DM beri item khusus ke K1', inv()['Kunci Ruang Bawah Tanah'] === 1);
  await dm.emit2('setItemQty', { charId: 'K1', item: 'Batu Asah', qty: 0 });
  await new Promise((r) => setTimeout(r, 100));
  check('DM set jumlah 0 = item hilang', !('Batu Asah' in inv()));
};
