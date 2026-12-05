// Kategori campaign: campaign pertama = Homebrew (migrasi), pilihan tetap disamakan, teks sendiri maks. 20, pemain menerima.
module.exports = async (t) => {
  const { check, codes } = t;
  const dm = await t.as(codes.DM);
  const k1 = await t.as(codes.K1);
  check('campaign pertama = Homebrew', dm.last().campaign.category === 'Homebrew' && k1.last().campaign.category === 'Homebrew');
  check('pilihan tetap disamakan (one-shot → One-shot)', (await dm.emit2('campaignEdit', { category: 'one-shot' })).ok && dm.last().campaign.category === 'One-shot');
  check('teks sendiri', (await dm.emit2('campaignEdit', { category: 'Remake' })).ok && dm.last().campaign.category === 'Remake');
  check('terlalu panjang ditolak', !!(await dm.emit2('campaignEdit', { category: 'x'.repeat(21) })).error);
  check('pemain tidak bisa mengubah', !!(await k1.emit2('campaignEdit', { category: 'Official' })).error);
  await dm.emit2('campaignEdit', { category: 'Homebrew' });
  check('kembali Homebrew', dm.last().campaign.category === 'Homebrew');
};
