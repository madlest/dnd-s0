// Status aktif: pasang, stack, turn, lepas, hak akses, status musuh tidak bocor.
module.exports = async (t) => {
  const { codes, check } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  const p2 = await t.as(codes.K2);
  const st = () => p1.last().statuses;
  const find = (name) => st().find((s) => s.status === name);

  const r1 = await p1.emit2('statusAdd', { target: 'char', id: 'K1', status: 'Slowed', turns: 2 });
  check('pemain pasang Slowed 2 turn di dirinya', r1.ok && find('Slowed') && find('Slowed').turns === 2);
  await new Promise((r) => setTimeout(r, 100));
  check('DM melihat status K1', (dm.last().statuses.char.K1 || []).some((s) => s.status === 'Slowed'));
  check('status yang tidak bertumpuk tidak bisa dipasang dua kali', !!(await p1.emit2('statusAdd', { target: 'char', id: 'K1', status: 'Slowed' })).error);
  check('pemain tidak bisa pasang status ke karakter lain', !!(await p1.emit2('statusAdd', { target: 'char', id: 'K2', status: 'Stun' })).error);

  const slowId = find('Slowed').id;
  check('pemain lain tidak bisa ubah status K1', !!(await p2.emit2('statusUpdate', { statusId: slowId, turnsDelta: -1 })).error);
  await p1.emit2('statusUpdate', { statusId: slowId, turnsDelta: 1 });
  check('+1 turn: 2 → 3', find('Slowed').turns === 3);
  await p1.emit2('statusUpdate', { statusId: slowId, turnsDelta: 99 });
  check('turn dibatasi 99', find('Slowed').turns === 99);
  await p1.emit2('statusUpdate', { statusId: slowId, turnsDelta: -98 });
  check('−1 turn: … → 1', find('Slowed').turns === 1);
  await p1.emit2('statusUpdate', { statusId: slowId, turnsDelta: -1 });
  check('turn habis → status lepas otomatis', !find('Slowed'));

  // Tenet: maks. 3 stack (khusus Paladin → pakai karakter Paladin baru)
  await dm.emit2('charAdd', { charName: 'Uji Paladin', cls: 'Paladin' });
  const pal = dm.last().characters.find((c) => c.char_name === 'Uji Paladin');
  const tenet = () => (dm.last().statuses.char[pal.id] || []).find((s) => s.status === 'Tenet');
  for (let i = 0; i < 3; i++) await dm.emit2('statusAdd', { target: 'char', id: pal.id, status: 'Tenet' });
  check('Tenet bertumpuk sampai 3', tenet() && tenet().stack === 3);
  check('Tenet ke-4 ditolak', !!(await dm.emit2('statusAdd', { target: 'char', id: pal.id, status: 'Tenet' })).error);
  await dm.emit2('statusUpdate', { statusId: tenet().id, stackDelta: 5 });
  await new Promise((r) => setTimeout(r, 100));
  check('stack tidak bisa melewati batas', tenet().stack === 3);

  await p1.emit2('statusAdd', { target: 'char', id: 'K1', status: 'Diberkati Dewi Bulan' });
  check('status khusus (di luar daftar) bisa dipasang', !!find('Diberkati Dewi Bulan'));
  await p1.emit2('statusRemove', { statusId: find('Diberkati Dewi Bulan').id });
  check('lepas status', !find('Diberkati Dewi Bulan'));
  check('pasang status tanpa batas turn', (await p1.emit2('statusAdd', { target: 'char', id: 'K1', status: 'Mark' })).ok && find('Mark').turns === null);

  // Musuh
  await dm.emit2('enemyAdd', { name: 'Orc', hpMax: 30 });
  const orc = dm.last().enemies.find((e) => e.name === 'Orc');
  const nP = p1.states.length;
  check('pemain tidak bisa pasang status ke musuh', !!(await p1.emit2('statusAdd', { target: 'enemy', id: orc.id, status: 'Stun' })).error);
  await dm.emit2('statusAdd', { target: 'enemy', id: orc.id, status: 'Stun', turns: 1 });
  check('DM pasang Stun ke musuh', (dm.last().statuses.enemy[String(orc.id)] || []).some((s) => s.status === 'Stun'));
  check('status musuh TIDAK dikirim ke pemain', p1.states.length === nP && !JSON.stringify(p1.last()).includes('Orc'));
  await dm.emit2('enemyRemove', { id: orc.id });
  check('hapus musuh ikut menghapus statusnya', !dm.last().statuses.enemy[String(orc.id)]);
};
