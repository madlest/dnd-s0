// Status khusus class (Tenet = Paladin, Crest = Magician, Katalis = Alchemist): hanya untuk class itu.
module.exports = async (t) => {
  const { codes, check } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1); // Warrior
  const p3 = await t.as(codes.K3); // Magician
  const err = async (s, ev, p) => ((await s.emit2(ev, p)) || {}).error || '';

  check('aturan: Tenet khusus Paladin', dm.last().rules.statuses.find((s) => s.name === 'Tenet').classes.join() === 'Paladin');
  check('Warrior tidak bisa memasang Tenet ke dirinya', /hanya untuk class Paladin/.test(await err(p1, 'statusAdd', { target: 'char', id: 'K1', status: 'Tenet' })));
  check('DM juga tidak bisa memasang Tenet ke Warrior', /Paladin/.test(await err(dm, 'statusAdd', { target: 'char', id: 'K1', status: 'Tenet' })));
  await dm.emit2('enemyAdd', { name: 'Kobold', hpMax: 5 });
  const kobold = dm.last().enemies.find((e) => e.name === 'Kobold');
  check('musuh tidak bisa mendapat Crest', /Magician/.test(await err(dm, 'statusAdd', { target: 'enemy', id: kobold.id, status: 'Crest' })));

  await p3.emit2('statusAdd', { target: 'char', id: 'K3', status: 'Crest' });
  await p3.emit2('statusAdd', { target: 'char', id: 'K3', status: 'Crest' });
  check('Magician mendapat Crest (bertumpuk)', p3.last().statuses.find((s) => s.status === 'Crest')?.stack === 2);
  check('Magician tidak bisa mendapat Tenet', /Paladin/.test(await err(p3, 'statusAdd', { target: 'char', id: 'K3', status: 'Tenet' })));

  await dm.emit2('encCreate', { name: 'Uji Mekanik' });
  const enc = dm.last().encounters.find((e) => e.name === 'Uji Mekanik');
  const k1Part = enc.participants.find((p) => p.ref_id === 'K1');
  check('aksi cepat juga menolak Crest untuk Warrior', /Magician/.test(await err(dm, 'encAction', { id: enc.id, targetPartId: k1Part.id, kind: 'damage', amount: 0, status: 'Crest' })));
  const crest = p3.last().statuses.find((s) => s.status === 'Crest');
  await p3.emit2('statusRemove', { statusId: crest.id });
  check('"Pakai semua" (lepas) Crest', !p3.last().statuses.some((s) => s.status === 'Crest'));
  await dm.emit2('encDelete', { id: enc.id });
  await dm.emit2('enemyRemove', { id: kobold.id });
};
