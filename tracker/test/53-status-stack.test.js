// Tumpukan status per kelompok: Buff tanpa batas, Kondisi & Debuff 1, DoT entri sendiri-sendiri maks. 4 per target.
module.exports = async (t) => {
  const { codes, check } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  const mk = (name, v) => dm.emit2('defSave', { kind: 'status', values: { name, ...v } });
  await mk('Buff Uji', { category: 'Buff' });
  await mk('Buff Batas', { category: 'Buff', maxStack: 2 });
  await mk('Kondisi Uji', { category: 'Kondisi', maxStack: 9 });
  await mk('Debuff Uji', { category: 'Debuff', maxStack: 9 });
  await mk('Racun Uji', { category: 'DoT', maxStack: 9, turnEffect: '-5 HP', turnTiming: 'awal' });
  await mk('Darah Uji', { category: 'DoT' });
  const mine = (n) => p1.last().statuses.filter((s) => s.status === n);
  const add = (status, turns) => p1.emit2('statusAdd', { target: 'char', id: 'K1', status, turns });
  for (const s of p1.last().statuses) await dm.emit2('statusRemove', { statusId: s.id });

  for (let i = 0; i < 12; i++) await add('Buff Uji');
  check('Buff bertumpuk tanpa batas', mine('Buff Uji').length === 1 && mine('Buff Uji')[0].stack === 12);
  await add('Buff Batas'); await add('Buff Batas');
  check('Buff dengan Maks stack sendiri tetap dibatasi', /maksimal \(2/.test((await add('Buff Batas')).error || ''));
  await add('Kondisi Uji'); await add('Debuff Uji');
  check('Kondisi & Debuff: 1 stack saja', /sudah aktif/.test((await add('Kondisi Uji')).error || '') && /sudah aktif/.test((await add('Debuff Uji')).error || ''));
  check('Debuff lain tetap bisa bersamaan', (await add('Stun')).ok && mine('Stun').length === 1);

  await add('Racun Uji', 5); await add('Racun Uji', 2); await add('Darah Uji', 2); await add('Darah Uji');
  const dots = () => p1.last().statuses.filter((s) => /^(Racun|Darah) Uji$/.test(s.status)).map((s) => `${s.status[0]}${s.turns ?? '-'}`).join();
  check('DoT yang sama = entri sendiri, bukan stack', dots() === 'R5,R2,D2,D-' && p1.last().statuses.every((s) => !/^(Racun|Darah) Uji$/.test(s.status) || s.stack === 1), dots());
  const fifth = await add('Racun Uji', 3);
  check('DoT kelima menggantikan turn terkecil (sama → yang paling bawah)', fifth.ok && dots() === 'R5,R2,D-,R3' && /menggantikan Darah Uji \(2 turn\)/.test(fifth.message || '') && /menggantikan Darah Uji/.test(p1.last().log[0].change), `${dots()} ${fifth.message}`);
  await add('Darah Uji', 1);
  check('tetap maksimal 4', dots() === 'R5,D-,R3,D1', dots());

  // Efek per turn: tiap entri DoT punya efek sendiri.
  await dm.emit2('encCreate', { name: 'Uji DoT' });
  const enc = () => dm.last().encounters.find((e) => e.name === 'Uji DoT');
  await dm.emit2('encStart', { id: enc().id });
  for (let i = 0; i < 12 && dm.last().turnEffects.filter((x) => x.status === 'Racun Uji').length < 1; i++) await dm.emit2('encNext', { id: enc().id });
  check('dua Racun = dua efek menunggu', dm.last().turnEffects.filter((x) => x.status === 'Racun Uji').length === mine('Racun Uji').length && mine('Racun Uji').length === 2, JSON.stringify(dm.last().turnEffects));
  await dm.emit2('turnEffectResolve', { all: true, apply: false });

  await dm.emit2('defSave', { kind: 'item', values: { name: 'Penawar Uji', useEffect: '-Racun Uji', consumable: true } });
  await dm.emit2('setItemQty', { charId: 'K1', item: 'Penawar Uji', qty: 1 });
  await p1.emit2('useItem', { charId: 'K1', item: 'Penawar Uji' });
  check('item pelepas status melepas semua DoT itu', mine('Racun Uji').length === 0);

  await dm.emit2('encDelete', { id: enc().id });
  for (const s of p1.last().statuses) await dm.emit2('statusRemove', { statusId: s.id });
  for (const n of ['Buff Uji', 'Buff Batas', 'Kondisi Uji', 'Debuff Uji', 'Racun Uji', 'Darah Uji']) await dm.emit2('defDelete', { kind: 'status', id: dm.last().rules.statuses.find((s) => s.name === n).id });
  await dm.emit2('defDelete', { kind: 'item', id: dm.last().rules.items.find((i) => i.name === 'Penawar Uji').id });
};
