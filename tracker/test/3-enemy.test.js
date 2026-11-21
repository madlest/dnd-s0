// Musuh (DM-only): tambah, HP/MP, ubah, hapus, tidak bocor ke pemain.
module.exports = async (t) => {
  const { codes, check } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  const p2 = await t.as(codes.K2);
  const E = () => dm.last().enemies;
  const n1 = p1.states.length;

  check('pemain tidak bisa tambah musuh', !!(await p1.emit2('enemyAdd', { name: 'X', hpMax: 5 })).error);
  await dm.emit2('enemyAdd', { name: 'Goblin', hpMax: 12, ac: 11, count: 3 });
  check('DM tambah 3 Goblin', E().length === 3 && E()[2].name === 'Goblin 3' && E()[0].ac === 11);
  check('pemain TIDAK menerima data musuh', p1.states.length === n1 && p1.states.every((s) => !JSON.stringify(s).includes('Goblin')));

  const [g1, g2, g3] = E();
  await dm.emit2('enemyAdjust', { id: g1.id, value: -20 });
  check('HP musuh tidak di bawah 0', E()[0].hp === 0);
  await dm.emit2('enemyAdjust', { id: g2.id, value: 7, mode: 'set' });
  check('set HP musuh = 7', E()[1].hp === 7);
  await dm.emit2('enemyEdit', { id: g2.id, hpMax: 5, notes: 'Terkena Stun', ac: '' });
  const e1 = E()[1];
  check('HP max 5: HP ikut turun, catatan & AC kosong tersimpan', e1.hp === 5 && e1.hp_max === 5 && e1.notes === 'Terkena Stun' && e1.ac === null);

  // MP opsional
  check('Goblin tanpa MP', g3.mp === null && g3.mp_max === null);
  check('MP musuh tanpa MP ditolak', !!(await dm.emit2('enemyAdjust', { id: g3.id, stat: 'mp', value: -1 })).error);
  await dm.emit2('enemyAdd', { name: 'Dukun', hpMax: 20, mpMax: 40 });
  const d = E().find((e) => e.name === 'Dukun');
  check('musuh dengan MP', d.mp === 40 && d.mp_max === 40);
  await dm.emit2('enemyAdjust', { id: d.id, stat: 'mp', value: -15 });
  check('kurangi MP musuh 40→25 (HP tetap)', E().find((e) => e.id === d.id).mp === 25 && E().find((e) => e.id === d.id).hp === 20);
  await dm.emit2('enemyEdit', { id: d.id, mpMax: 10 });
  check('MP max diturunkan ke 10 → MP ikut 10', E().find((e) => e.id === d.id).mp === 10);
  await dm.emit2('enemyEdit', { id: g3.id, mpMax: 30 });
  check('Goblin diberi MP 30 → penuh', E().find((e) => e.id === g3.id).mp === 30);
  await dm.emit2('enemyEdit', { id: d.id, mpMax: '' });
  check('MP dihapus → kembali tanpa MP', E().find((e) => e.id === d.id).mp_max === null);

  await dm.emit2('enemyRemove', { id: g3.id });
  check('hapus 1 musuh', E().length === 3);
  check('pemain tidak bisa hapus musuh', !!(await p2.emit2('enemyRemove', { all: true })).error && E().length === 3);
  await dm.emit2('enemyRemove', { all: true });
  check('hapus semua musuh', E().length === 0);
};
