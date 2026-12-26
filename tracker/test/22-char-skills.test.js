// Tahap 3c: skill menempel ke karakter — syarat level, kunci/buka per karakter, DM memberi/mencabut skill & Extra Skill, level.
module.exports = async (t) => {
  const { codes, check } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1); // Warrior
  const p3 = await t.as(codes.K3); // Magician
  const D = () => dm.last();
  const def = (name, src) => D().skillDefs.find((s) => s.name === name && (!src || s.source === src));
  const mine = (name) => p1.last().rules.skills.find((s) => s.name === name);
  const K1 = () => D().characters.find((c) => c.id === 'K1');
  await dm.emit2('charLevel', { charId: 'K1', level: 1 });
  await dm.emit2('adjust', { charId: 'K1', stat: 'mp', mode: 'set', value: 45 });

  // Syarat level
  const slam = def('Shield Slam', 'classlist');
  await dm.emit2('defSave', { kind: 'skill', id: slam.id, values: { levelReq: '2' } });
  check('syarat level: skill terkunci untuk Level 1', mine('Shield Slam')?.locked === true && mine('Shield Slam').lockBy === 'level' && mine('Shield Slam').levelReq === 2);
  check('DM melihat skill karakter yang sama (charSkills)', D().charSkills.K1.skills.find((s) => s.id === slam.id)?.locked === true);
  check('skill terkunci tidak bisa di-cast', /Level 2/.test((await p1.emit2('cast', { charId: 'K1', skillId: slam.id })).error || ''));
  check('pemain tidak bisa mengubah level', !!(await p1.emit2('charLevel', { charId: 'K1', delta: 1 })).error);
  check('pemain tidak bisa membuka kunci', !!(await p1.emit2('skillLock', { charId: 'K1', skillId: slam.id, state: 'open' })).error);
  await dm.emit2('skillLock', { charId: 'K1', skillId: slam.id, state: 'open' });
  check('DM membuka lebih awal → bisa di-cast', !mine('Shield Slam').locked && (await p1.emit2('cast', { charId: 'K1', skillId: slam.id })).ok && p1.last().character.mp === 25);
  await dm.emit2('skillLock', { charId: 'K1', skillId: slam.id, state: null });
  await dm.emit2('charLevel', { charId: 'K1', delta: 1 });
  check('naik level → syarat terpenuhi, tercatat di riwayat pemain', K1().level === 2 && !mine('Shield Slam').locked && p1.last().log.some((l) => l.action === 'Naik level'));
  await dm.emit2('skillLock', { charId: 'K1', skillId: slam.id, state: 'locked' });
  check('DM mengunci → terkunci walau level cukup', mine('Shield Slam').locked && mine('Shield Slam').lockBy === 'dm' &&
    /dikunci DM/.test((await p1.emit2('cast', { charId: 'K1', skillId: slam.id })).error || ''));
  await dm.emit2('skillLock', { charId: 'K1', skillId: slam.id, state: null });
  check('↺ ikut syarat level lagi', !mine('Shield Slam').locked && mine('Shield Slam').lockOverride === null);

  // Skill class "Bisa dipelajari" tidak otomatis dimiliki; DM bisa memberikannya.
  const bc = def('Battlecry', 'classlist');
  await dm.emit2('defSave', { kind: 'skill', id: bc.id, values: { learnable: true } });
  check('skill class "bisa dipelajari" tidak otomatis dimiliki', !mine('Battlecry'));
  await dm.emit2('skillGrant', { charId: 'K1', skillId: bc.id });
  check('DM memberi skill → muncul (asal DM), log', mine('Battlecry')?.origin === 'dm' && p1.last().log.some((l) => l.action === 'Skill baru' && l.change === 'Battlecry'));
  check('tidak bisa memberi skill yang sudah dimiliki', /sudah punya/.test((await dm.emit2('skillGrant', { charId: 'K1', skillId: bc.id })).error || ''));
  check('skill class tidak bisa dicabut', !!(await dm.emit2('skillRevoke', { charId: 'K1', skillId: slam.id })).error);
  await dm.emit2('skillRevoke', { charId: 'K1', skillId: bc.id });
  check('DM mencabut skill pemberian DM', !mine('Battlecry'));

  // Skill class lain & skill umum bisa diberikan.
  const swing = D().rules.skills.find((s) => s.name === 'Reckless Swing');
  await dm.emit2('skillGrant', { charId: 'K1', skillId: swing.id });
  check('skill class lain bisa diberikan & di-cast', mine('Reckless Swing')?.origin === 'dm' && (await p1.emit2('cast', { charId: 'K1', skillId: swing.id })).ok);
  await dm.emit2('defSave', { kind: 'skill', values: { name: 'Jurus Umum Uji', slot: 'Lainnya', mp: '1' } });
  const umum = def('Jurus Umum Uji', 'manual');
  await dm.emit2('skillGrant', { charId: 'K1', skillId: umum.id });
  for (let i = 0; i < 20 && !mine('Jurus Umum Uji'); i++) await new Promise((r) => setTimeout(r, 50)); // state menyusul sesudah jawaban
  check('skill umum diberikan → muncul', !!mine('Jurus Umum Uji'));
  await dm.emit2('defDelete', { kind: 'skill', id: umum.id });
  check('skill dihapus dari daftar → hilang dari karakter', !mine('Jurus Umum Uji'));

  // Extra Skill: hanya DM yang memberi, syarat level, hanya terlihat pemiliknya.
  const ex = D().rules.extraSkills.find((x) => x.cls === 'Warrior');
  check('Extra Skill: level kurang → ditolak', /butuh Level 3/.test((await dm.emit2('skillGrant', { charId: 'K1', skillId: ex.id })).error || ''));
  check('pemain tidak bisa memberi skill', !!(await p1.emit2('skillGrant', { charId: 'K1', skillId: ex.id })).error);
  await dm.emit2('charLevel', { charId: 'K1', level: 3 });
  await dm.emit2('adjust', { charId: 'K1', stat: 'mp', mode: 'set', value: 45 });
  const g = await dm.emit2('skillGrant', { charId: 'K1', skillId: ex.id });
  check('Extra Skill diberikan saat Level 3', g.ok && mine(ex.name)?.source === 'extra');
  check('Extra Skill hanya terlihat pemiliknya', !JSON.stringify(p3.last()).includes(ex.name));
  check('Extra Skill bisa di-cast pemiliknya', (await p1.emit2('cast', { charId: 'K1', skillId: ex.id })).ok);
  check('Extra Skill milik orang lain tidak bisa di-cast', !!(await p3.emit2('cast', { charId: 'K3', skillId: ex.id })).error);

  // Rapikan untuk uji berikutnya.
  await dm.emit2('skillRevoke', { charId: 'K1', skillId: ex.id });
  await dm.emit2('skillRevoke', { charId: 'K1', skillId: swing.id });
  check('Extra Skill dicabut → hilang dari pemain', !JSON.stringify(p1.last().rules).includes(ex.name));
  await dm.emit2('defSave', { kind: 'skill', id: slam.id, values: { levelReq: '' } });
  await dm.emit2('defSave', { kind: 'skill', id: bc.id, values: { learnable: false } });
  await dm.emit2('charLevel', { charId: 'K1', level: 1 });
  check('dirapikan: Battlecry kembali otomatis', !!mine('Battlecry') && K1().level === 1);
};
