// Tahap 4: stat per dunia (+ impor dari dunia lain), nilai stat karakter (DM saja), deskripsi & catatan DM,
// tab Party, dompet (DM langsung; pemain mengajukan Bayar/Kirim → DM setujui), Efek Pakai "+5 Gold".
module.exports = async (t) => {
  const { codes, check } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  const p2 = await t.as(codes.K2);
  const D = () => dm.last();
  const P = () => p1.last();
  const P2 = () => p2.last();
  const stat = (name) => D().statDefs.find((s) => s.name === name);
  const myStat = (s, short) => s.last().stats.find((x) => x.short === short);

  // ===== Daftar stat dunia =====
  check('isi awal stat: STR–CHA, nilai awal 10', D().statDefs.map((s) => s.short).join() === 'STR,DEX,CON,INT,WIS,CHA' && stat('Strength').base === 10);
  check('pemain melihat stat karakternya', myStat(p1, 'STR')?.value === 10 && P().stats.length === 6);
  check('pemain tidak bisa mengubah daftar stat', !!(await p1.emit2('defSave', { kind: 'stat', values: { name: 'Curang' } })).error);
  const r = await dm.emit2('defSave', { kind: 'stat', values: { name: 'Perception', short: 'PER', group: 'Substat', base: '2', min: '0', max: '20' } });
  check('DM menambah substat (urutan paling akhir)', r.ok && stat('Perception')?.group === 'Substat' && D().statDefs.at(-1).name === 'Perception');
  check('nama stat dobel ditolak', /sudah ada/.test((await dm.emit2('defSave', { kind: 'stat', values: { name: 'perception' } })).error || ''));
  check('min > maks ditolak', !!(await dm.emit2('defSave', { kind: 'stat', values: { name: 'X', min: '5', max: '1' } })).error);
  check('nilai awal di luar batas ditolak', !!(await dm.emit2('defSave', { kind: 'stat', values: { name: 'X', base: '50', max: '20' } })).error);

  // ===== Nilai stat karakter =====
  const str = stat('Strength');
  check('pemain tidak bisa mengubah nilai stat', !!(await p1.emit2('statSet', { charId: 'K1', statId: str.id, value: 5, mode: 'delta' })).error);
  await dm.emit2('statSet', { charId: 'K1', statId: str.id, value: 4, mode: 'delta' });
  check('DM menambah STR (+ log di riwayat pemain)', myStat(p1, 'STR').value === 14 && P().log.some((l) => l.action === 'Ubah STR' && /10 → 14/.test(l.change)));
  await dm.emit2('statSet', { charId: 'K1', statId: str.id, value: 500, mode: 'set' });
  check('nilai dibatasi maks', myStat(p1, 'STR').value === 99);
  await dm.emit2('statSet', { charId: 'K1', statId: str.id, value: 12, mode: 'set' });
  check('Set nilai pasti; karakter lain tetap nilai awal', myStat(p1, 'STR').value === 12 && myStat(p2, 'STR').value === 10 && D().charStats.K1.find((s) => s.short === 'STR').value === 12);
  check('stat karakter lain tidak dikirim ke pemain', !JSON.stringify(P().party).includes('"stats"') && !P().party.some((m) => 'stats' in m));

  // ===== Impor stat dari dunia lain =====
  const made = await dm.emit2('campaignCreate', { name: 'Dunia Stat', world: 'new', worldName: 'Dunia Stat' });
  const dmB = await t.as(made.data.code);
  check('dunia baru juga dapat STR–CHA', dmB.last().statDefs.length === 6);
  const otherId = dmB.last().campaign.world.id;
  check('DM melihat dunia lain untuk impor', D().otherWorlds.some((w) => w.id === otherId));
  const cp = await dmB.emit2('statCopyWorld', { fromWorld: D().campaign.world.id });
  check('impor dari dunia lain: yang belum ada ditambah, yang sama dilewati', cp.ok && dmB.last().statDefs.some((s) => s.name === 'Perception') && dmB.last().statDefs.length === 7 && /6 sudah ada/.test(cp.message));
  check('impor dari dunia sendiri ditolak', !!(await dm.emit2('statCopyWorld', { fromWorld: D().campaign.world.id })).error);
  const per = stat('Perception');
  await dm.emit2('defDelete', { kind: 'stat', id: per.id });
  check('hapus stat di satu dunia tidak mengubah dunia lain', !stat('Perception') && dmB.last().statDefs.some((s) => s.name === 'Perception') && P().stats.length === 6);

  // ===== Deskripsi, catatan DM, tab Party =====
  await p1.emit2('charText', { charId: 'K1', field: 'descr', text: 'Ksatria pengembara bermata satu.' });
  check('pemain menulis deskripsinya', P().character.descr === 'Ksatria pengembara bermata satu.');
  check('deskripsi terlihat teman di tab Party', P2().party.find((m) => m.id === 'K1')?.descr === 'Ksatria pengembara bermata satu.');
  check('pemain tidak bisa mengubah deskripsi karakter lain', !!(await p2.emit2('charText', { charId: 'K1', field: 'descr', text: 'Iseng' })).error);
  check('pemain tidak bisa menulis catatan DM', !!(await p1.emit2('charText', { charId: 'K1', field: 'dmNotes', text: 'x' })).error);
  await dm.emit2('charText', { charId: 'K1', field: 'dmNotes', text: 'Rahasia: anak raja yang hilang.' });
  check('catatan DM tersimpan untuk DM', D().characters.find((c) => c.id === 'K1').dm_notes === 'Rahasia: anak raja yang hilang.');
  check('catatan DM TIDAK pernah dikirim ke pemain', ![P(), P2()].some((s) => JSON.stringify(s).includes('anak raja')) && !('dm_notes' in P().character));
  await dm.emit2('adjust', { charId: 'K1', stat: 'hp', value: -3, mode: 'delta' });
  const mate = P2().party.find((m) => m.id === 'K1');
  check('tab Party: HP teman ikut berubah realtime', mate.hp === P().character.hp && mate.hpMax === P().character.hp_max);
  check('tab Party tanpa skill/inventori/dompet/diri sendiri', !P2().party.some((m) => m.id === 'K2') && !('wallet' in mate) && !('skills' in mate) && !('inventory' in mate));

  // ===== Dompet =====
  await dm.emit2('walletAdjust', { charId: 'K1', value: 20, mode: 'set' });
  check('DM mengisi dompet', P().character.wallet === 20 && P().log.some((l) => l.action === 'Dompet' && /\+20 G/.test(l.change)));
  check('pemain tidak bisa mengubah dompet langsung', !!(await p1.emit2('walletAdjust', { charId: 'K1', value: 99, mode: 'delta' })).error);
  check('bayar tanpa keterangan ditolak', !!(await p1.emit2('walletRequest', { kind: 'bayar', amount: 5 })).error);
  check('kirim ke diri sendiri ditolak', !!(await p1.emit2('walletRequest', { kind: 'kirim', amount: 5, toChar: 'K1' })).error);
  await p1.emit2('walletRequest', { kind: 'bayar', amount: 30, note: 'Pedang baru' });
  check('pengajuan bayar menunggu DM (dompet belum berubah)', P().character.wallet === 20 && D().walletRequests.length === 1 && D().walletRequests[0].wallet === 20);
  await dm.emit2('walletRequestResolve', { id: D().walletRequests[0].id, approve: true });
  check('disetujui: boleh minus (utang)', P().character.wallet === -10 && P().walletRequests[0].state === 'approved');
  await dm.emit2('walletAdjust', { charId: 'K1', value: 30, mode: 'delta' });
  await p1.emit2('walletRequest', { kind: 'kirim', amount: 15, toChar: 'K2', note: 'Bagi hasil' });
  check('pemain lain tidak bisa membatalkan', !!(await p2.emit2('walletRequestCancel', { id: D().walletRequests[0].id })).error);
  check('pemain tidak bisa menyetujui', !!(await p1.emit2('walletRequestResolve', { id: D().walletRequests[0].id, approve: true })).error);
  const w2 = P2().character.wallet;
  await dm.emit2('walletRequestResolve', { id: D().walletRequests[0].id, approve: true });
  check('kirim disetujui: pengirim berkurang, penerima bertambah (+ log penerima)', P().character.wallet === 5 && P2().character.wallet === w2 + 15
    && P2().log.some((l) => l.action === 'Uang masuk' && /Bagi hasil/.test(l.change)));
  await p1.emit2('walletRequest', { kind: 'bayar', amount: 1, note: 'Roti' });
  await dm.emit2('walletRequestResolve', { id: D().walletRequests[0].id, approve: false, note: 'Toko tutup' });
  check('ditolak: dompet tetap, catatan DM sampai', P().character.wallet === 5 && P().walletRequests[0].state === 'rejected' && P().walletRequests[0].dmNote === 'Toko tutup');
  await p1.emit2('walletRequest', { kind: 'bayar', amount: 1, note: 'Roti' });
  await p1.emit2('walletRequestCancel', { id: P().walletRequests[0].id });
  check('pemain membatalkan pengajuannya', !D().walletRequests.length && P().walletRequests[0].state === 'cancelled');

  // ===== Efek Pakai mata uang =====
  check('satuan bukan mata uang ditolak', /satuan tidak dikenal/.test((await dm.emit2('defSave', { kind: 'item', values: { name: 'Kantong Aneh', useEffect: '+5 kerang' } })).error || ''));
  await dm.emit2('defSave', { kind: 'item', values: { name: 'Kantong Koin', useEffect: '+5 gold' } });
  check('Efek Pakai "+5 Gold" dirapikan', D().rules.items.find((i) => i.name === 'Kantong Koin')?.useEffect === '+5 Gold');
  await dm.emit2('setItemQty', { charId: 'K1', item: 'Kantong Koin', qty: 1 });
  await p1.emit2('useItem', { charId: 'K1', item: 'Kantong Koin' });
  check('Pakai item → dompet bertambah', P().character.wallet === 10 && P().log.some((l) => l.action === 'Pakai Kantong Koin' && /\+5 G/.test(l.change)));

  // Rapikan.
  await dm.emit2('defDelete', { kind: 'item', id: D().rules.items.find((i) => i.name === 'Kantong Koin').id });
  await dm.emit2('statSet', { charId: 'K1', statId: str.id, value: 10, mode: 'set' });
  await dm.emit2('walletAdjust', { charId: 'K1', value: 0, mode: 'set' });
  await dm.emit2('walletAdjust', { charId: 'K2', value: w2, mode: 'set' });
  await dm.emit2('adjust', { charId: 'K1', stat: 'hp', value: 3, mode: 'delta' });
  await p1.emit2('charText', { charId: 'K1', field: 'descr', text: '' });
  await dm.emit2('charText', { charId: 'K1', field: 'dmNotes', text: '' });
  check('dirapikan', P().character.wallet === 0 && !P().character.descr);
};
