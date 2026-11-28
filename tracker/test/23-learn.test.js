// Tahap 3d: skill point, "Pelajari skill" (permintaan pemain → DM setujui/tolak), respec.
module.exports = async (t) => {
  const { codes, check } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1); // Warrior
  const p3 = await t.as(codes.K3); // Magician
  const D = () => dm.last();
  const P = () => p1.last();
  const def = (name, src) => D().skillDefs.find((s) => s.name === name && (!src || s.source === src));
  const bc = def('Battlecry', 'classlist');
  await dm.emit2('charLevel', { charId: 'K1', level: 1 });
  await dm.emit2('defSave', { kind: 'skill', id: bc.id, values: { learnable: true, learnCost: '2', learnClasses: 'Warrior' } });
  await dm.emit2('defSave', { kind: 'skill', values: { name: 'Lari Uji', slot: 'Lainnya', mp: '2', learnable: true, learnCost: '1', levelReq: '2', boosts: '(+1 MP) Lebih jauh' } });
  const lari = def('Lari Uji', 'manual');

  const L = (s, name) => s.last().learnable.find((x) => x.name === name);
  check('daftar Pelajari skill: skill yang bisa dipelajari (belum dimiliki)', L(p1, 'Battlecry')?.cost === 2 && L(p1, 'Lari Uji') && !P().rules.skills.some((s) => s.name === 'Battlecry'));
  check('syarat level di daftar Pelajari', L(p1, 'Lari Uji').levelOk === false && L(p1, 'Lari Uji').levelReq === 2 && L(p1, 'Lari Uji').boosts[0] === '(+1 MP) Lebih jauh');
  check('class pelajar: Magician tidak melihat Battlecry', !L(p3, 'Battlecry') && !!L(p3, 'Lari Uji'));
  check('poin kurang → ditolak', /tidak cukup/.test((await p1.emit2('skillRequest', { skillIds: [bc.id] })).error || ''));
  check('pemain tidak bisa menambah skill point', !!(await p1.emit2('skillPoints', { charId: 'K1', value: 5, mode: 'delta' })).error);
  await dm.emit2('skillPoints', { charId: 'K1', value: 3, mode: 'delta' });
  check('DM memberi skill point (+ log di riwayat pemain)', P().character.skill_points === 3 && P().log.some((l) => l.action === 'Skill point'));
  check('level kurang → ditolak', /butuh Level 2/.test((await p1.emit2('skillRequest', { skillIds: [lari.id] })).error || ''));
  check('DM tidak mengirim permintaan (pakai Beri skill)', !!(await dm.emit2('skillRequest', { skillIds: [bc.id] })).error);

  const r1 = await p1.emit2('skillRequest', { skillIds: [bc.id], note: 'Latihan teriak' });
  check('permintaan terkirim & muncul di DM', r1.ok && D().skillRequests.length === 1 && D().skillRequests[0].names === 'Battlecry' && D().skillRequests[0].note === 'Latihan teriak' && D().skillRequests[0].points === 3);
  check('satu permintaan menunggu per karakter', /Masih ada permintaan/.test((await p1.emit2('skillRequest', { skillIds: [bc.id] })).error || ''));
  check('pemain lain tidak bisa membatalkan', !!(await p3.emit2('skillRequestCancel', { id: D().skillRequests[0].id })).error);
  await p1.emit2('skillRequestCancel', { id: D().skillRequests[0].id });
  check('pemain membatalkan permintaannya', !D().skillRequests.length && P().skillRequests[0].state === 'cancelled');

  await p1.emit2('skillRequest', { skillIds: [bc.id] });
  check('pemain tidak bisa menyetujui', !!(await p1.emit2('skillRequestResolve', { id: D().skillRequests[0].id, approve: true })).error);
  const ok = await dm.emit2('skillRequestResolve', { id: D().skillRequests[0].id, approve: true, note: 'Boleh' });
  const mine = P().rules.skills.find((s) => s.name === 'Battlecry');
  check('disetujui: skill menempel (dipelajari), poin dikurangi', ok.ok && mine?.origin === 'learn' && mine.costPaid === 2 && P().character.skill_points === 1);
  check('disetujui: tercatat di log campaign & status permintaan', D().log.some((l) => l.action === 'Mempelajari skill' && /Battlecry/.test(l.change)) && P().skillRequests[0].state === 'approved' && P().skillRequests[0].dmNote === 'Boleh');
  check('skill yang sudah dipelajari hilang dari daftar Pelajari', !L(p1, 'Battlecry'));
  check('skill dipelajari bisa di-cast', (await p1.emit2('cast', { charId: 'K1', skillId: bc.id })).ok);
  check('skill dipelajari tidak bisa "Cabut" (harus respec)', /Respec/.test((await dm.emit2('skillRevoke', { charId: 'K1', skillId: bc.id })).error || ''));
  await dm.emit2('skillRespec', { charId: 'K1', skillId: bc.id });
  check('respec: skill dicabut, poin kembali', !P().rules.skills.some((s) => s.name === 'Battlecry') && P().character.skill_points === 3 && D().log.some((l) => l.action === 'Respec skill'));

  await p1.emit2('skillRequest', { skillIds: [bc.id] });
  await dm.emit2('skillRequestResolve', { id: D().skillRequests[0].id, approve: false, note: 'Belum waktunya' });
  check('ditolak: tidak ada perubahan, catatan DM sampai ke pemain', P().character.skill_points === 3 && P().skillRequests[0].state === 'rejected' && P().skillRequests[0].dmNote === 'Belum waktunya');

  await p1.emit2('skillRequest', { skillIds: [bc.id] });
  await dm.emit2('skillPoints', { charId: 'K1', value: 0, mode: 'set' });
  check('disetujui tapi poin sudah tidak cukup → ditolak sistem', /tidak cukup/.test((await dm.emit2('skillRequestResolve', { id: D().skillRequests[0].id, approve: true })).error || ''));
  await dm.emit2('skillRequestResolve', { id: D().skillRequests[0].id, approve: false });

  // Rapikan.
  await dm.emit2('defSave', { kind: 'skill', id: bc.id, values: { learnable: false, learnCost: '1', learnClasses: '' } });
  await dm.emit2('defDelete', { kind: 'skill', id: lari.id });
  check('dirapikan', P().rules.skills.some((s) => s.name === 'Battlecry') && !P().learnable.some((s) => ['Battlecry', 'Lari Uji'].includes(s.name)));
};
