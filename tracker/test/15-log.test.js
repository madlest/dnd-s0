// Hapus log (DM): per entri & semua. Pemain tidak bisa.
module.exports = async (t) => {
  const { codes, check } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  await dm.emit2('adjust', { charId: 'K1', stat: 'hp', value: -1 });
  await dm.emit2('adjust', { charId: 'K1', stat: 'hp', value: 1 });
  const entry = dm.last().log[0];
  check('pemain tidak bisa menghapus log', !!(await p1.emit2('logRemove', { id: entry.id })).error && !!(await p1.emit2('logRemove', { all: true })).error);
  await dm.emit2('logRemove', { id: entry.id });
  check('hapus satu entri (juga hilang dari riwayat pemain)', !dm.last().log.some((l) => l.id === entry.id) && !p1.last().log.some((l) => l.id === entry.id) && dm.last().log.length > 0);
  await dm.emit2('logRemove', { all: true });
  check('hapus semua log', dm.last().log.length === 0 && p1.last().log.length === 0);
};
