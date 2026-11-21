// Laporan aksi pemain (setelah Cast / Serang) → antrean DM → Terapkan / Tolak.
module.exports = async (t) => {
  const { codes, check } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  const p2 = await t.as(codes.K2);
  const D = () => dm.last();
  const err = async (s, ev, p) => ((await s.emit2(ev, p)) || {}).error || '';

  check('tanpa encounter berjalan: laporan ditolak', /encounter/.test(await err(p1, 'actionReport', { skill: 'Serangan', targetPartId: 1, kind: 'damage', amount: 5 })));
  await dm.emit2('encCreate', { name: 'Uji Laporan' });
  const encId = D().encounters.find((e) => e.name === 'Uji Laporan').id;
  await dm.emit2('enemyAdd', { name: 'Orc', hpMax: 30, encounterId: encId });
  await dm.emit2('encStart', { id: encId });
  const enc = () => D().encounters.find((e) => e.id === encId);
  const orcPart = enc().participants.find((x) => x.name === 'Orc');
  const orc = () => D().enemies.find((e) => e.name === 'Orc' && e.encounter_id === encId);
  const k1Part = enc().participants.find((x) => x.ref_id === 'K1');

  check('pemain melihat ID peserta untuk memilih target', p1.last().encounter.order.some((x) => x.id === orcPart.id));
  check('DM tidak memakai laporan (pakai Aksi cepat)', /pemain/.test(await err(dm, 'actionReport', { targetPartId: orcPart.id, kind: 'damage', amount: 1 })));
  check('status khusus class ditolak saat lapor', /Magician/.test(await err(p1, 'actionReport', { skill: 'Serangan', targetPartId: orcPart.id, kind: 'damage', amount: 1, status: 'Crest' })));
  check('laporan kosong ditolak', !!(await err(p1, 'actionReport', { skill: 'Serangan', targetPartId: orcPart.id, kind: 'damage', amount: '' })));

  await p1.emit2('actionReport', { skill: 'Shield Slam', targetPartId: orcPart.id, hit: true, kind: 'damage', amount: 7, status: 'Stun', turns: 1, note: 'kritikal' });
  const rep = D().reports.find((r) => r.skill === 'Shield Slam');
  check('laporan masuk antrean DM', rep && rep.reporter && rep.target === 'Orc' && rep.amount === 7 && rep.note === 'kritikal');
  check('laporan BELUM mengubah HP musuh', orc().hp === 30);
  check('pemain melihat laporannya: menunggu', p1.last().reports[0].state === 'menunggu' && p1.last().log.some((l) => l.action === 'Lapor aksi'));
  check('pemain lain tidak melihat laporan itu', p2.states.every((s) => !JSON.stringify(s.reports || []).includes('Shield Slam') && !JSON.stringify(s.log || []).includes('Shield Slam')));
  check('pemain tidak bisa menyetujui', /DM/.test(await err(p1, 'reportResolve', { id: rep.id, apply: true })));

  await dm.emit2('reportResolve', { id: rep.id, apply: true, amount: 9, status: 'Stun', turns: 1 });
  check('Terapkan (angka diubah DM 7 → 9): HP musuh 30 → 21 + Stun', orc().hp === 21 && (D().statuses.enemy[String(orc().id)] || []).some((s) => s.status === 'Stun'));
  check('status laporan: diterapkan', p1.last().reports[0].state === 'diterapkan' && !D().reports.some((r) => r.id === rep.id));
  check('laporan yang sudah diproses tidak bisa diproses lagi', !!(await err(dm, 'reportResolve', { id: rep.id, apply: true })));

  await p2.emit2('actionReport', { skill: 'Serangan', targetPartId: orcPart.id, hit: false, kind: 'damage' });
  const miss = D().reports.find((r) => r.reporter && !r.hit);
  await dm.emit2('reportResolve', { id: miss.id, apply: true });
  check('meleset: dikonfirmasi tanpa mengubah HP', orc().hp === 21 && p2.last().reports[0].state === 'diterapkan');

  await dm.emit2('adjust', { charId: 'K1', stat: 'hp', mode: 'set', value: 10 });
  await p2.emit2('actionReport', { skill: 'Serangan', targetPartId: k1Part.id, hit: true, kind: 'heal', amount: 5 });
  const heal = D().reports.find((r) => r.kind === 'heal');
  await dm.emit2('reportResolve', { id: heal.id, apply: false });
  check('Tolak: HP tidak berubah + tercatat', p1.last().character.hp === 10 && p2.last().reports[0].state === 'ditolak' && p2.last().log.some((l) => l.action === 'Laporan ditolak'));

  await dm.emit2('encDelete', { id: encId });
};
