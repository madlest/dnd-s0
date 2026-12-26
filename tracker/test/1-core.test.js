// Login, Cast, HP/MP, hak akses, kebocoran Extra Skill.
module.exports = async (t) => {
  const { codes, check } = t;
  check('kode salah ditolak', (await t.login('SALAH123')).status === 401);
  check('tanpa login, socket ditolak', await t.connect('').then(() => false, () => true));
  check('login pemain (huruf kecil juga bisa)', (await t.login(codes.K1.toLowerCase())).body.role === 'Pemain');

  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  const p3 = await t.as(codes.K3);

  const st1 = JSON.stringify(p1.last());
  check('pemain TIDAK menerima Extra Skill', !st1.includes('Rahasia') && !st1.includes('extraSkills'));
  // Teman se-party hanya lewat `party` (tab Party: nama, class, HP/MP, status, deskripsi).
  const { party, ...rest1 } = p1.last();
  check('pemain hanya menerima karakternya sendiri (teman hanya di party)', p1.last().character.id === 'K1' && !JSON.stringify(rest1).includes('Brakka')
    && party.some((m) => m.name === 'Brakka') && party.every((m) => Object.keys(m).every((k) => ['id', 'name', 'player', 'dmPlayed', 'class', 'level', 'descr', 'hp', 'hpMax', 'tempHp', 'mp', 'mpMax', 'charges', 'statuses', 'wiki'].includes(k))));
  check('DM menerima Extra Skill', JSON.stringify(dm.last()).includes('Rahasia'));

  const sid = (s, name) => s.last().rules.skills.find((x) => x.name === name)?.id;
  const slam = sid(p1, 'Shield Slam');
  const swing = dm.last().rules.skills.find((x) => x.name === 'Reckless Swing').id;
  const boost = p1.last().rules.boosts.find((b) => b.skill === slam);
  const r1 = await p1.emit2('cast', { charId: 'K1', skillId: slam, boostId: boost.id });
  check('cast Shield Slam + Boost: MP 45 → 15', r1.ok && p1.last().character.mp === 15, `(mp=${p1.last().character.mp})`);
  await new Promise((r) => setTimeout(r, 100));
  check('dashboard DM ikut update realtime', dm.last().characters.find((c) => c.id === 'K1').mp === 15);
  check('pemain lain tidak menerima update K1', p3.states.every((s) => s.character.id === 'K3'));

  const r2 = await p1.emit2('cast', { charId: 'K1', skillId: slam });
  check('MP tidak cukup → ditolak', !!r2.error && r2.error.includes('MP tidak cukup'));
  check('pemain tidak bisa cast untuk karakter lain', !!(await p1.emit2('cast', { charId: 'K2', skillId: swing })).error);
  check('skill class lain ditolak', !!(await p1.emit2('cast', { charId: 'K1', skillId: swing })).error);
  check('pemain tidak bisa ubah HP karakter lain', !!(await p1.emit2('adjust', { charId: 'K2', stat: 'hp', value: -5 })).error);

  const r6 = await p3.emit2('cast', { charId: 'K3', skillId: sid(p3, 'Etheric Expansion') });
  check('cast dengan biaya HP: HP 30→10, MP 80→50', r6.ok && p3.last().character.hp === 10 && p3.last().character.mp === 50);
  const rep = p3.last().rules.boosts.find((b) => b.repeatable);
  const r7 = await p3.emit2('cast', { charId: 'K3', skillId: sid(p3, 'Uji Hit Beruntun'), boostId: rep.id, times: 3 });
  check('Boost berulang x3: 5 + 30 = 35 MP (50→15)', r7.ok && p3.last().character.mp === 15);

  await dm.emit2('adjust', { charId: 'K3', stat: 'hp', value: 999, mode: 'set' });
  await new Promise((r) => setTimeout(r, 100));
  check('DM set HP 999 → dibatasi ke max 30', p3.last().character.hp === 30);
  await dm.emit2('adjust', { charId: 'K1', stat: 'mp', value: -100 });
  check('MP tidak bisa di bawah 0', dm.last().characters.find((c) => c.id === 'K1').mp === 0);
};
