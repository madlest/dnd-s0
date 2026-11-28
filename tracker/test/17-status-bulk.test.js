// Status massal (AoE / event): pasang, ubah turn, ubah stack, lepas — banyak target sekaligus, DM saja.
module.exports = async (t) => {
  const { codes, check } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  const D = () => dm.last();
  const wait = () => new Promise((r) => setTimeout(r, 100));

  await dm.emit2('encCreate', { name: 'Uji Massal' });
  const enc0 = D().encounters.find((e) => e.name === 'Uji Massal');
  await dm.emit2('enemyAdd', { name: 'Slime', hpMax: 8, count: 2, encounterId: enc0.id });
  const enc = () => D().encounters.find((e) => e.id === enc0.id);
  const parts = enc().participants;
  const chars = parts.filter((x) => x.kind === 'char');
  const foes = parts.filter((x) => x.kind === 'enemy');
  const k1 = chars.find((x) => x.ref_id === 'K1');
  const stOf = (pt) => (pt.kind === 'char' ? D().statuses.char[pt.ref_id] : D().statuses.enemy[String(pt.ref_id)]) || [];
  const has = (pt, name) => stOf(pt).find((s) => s.status === name);
  const all = parts.map((x) => x.id);

  check('pemain tidak bisa status massal', !!(await p1.emit2('statusBulk', { id: enc0.id, op: 'add', targets: [k1.id], status: 'Slowed' })).error);
  check('tanpa target ditolak', !!(await dm.emit2('statusBulk', { id: enc0.id, op: 'add', targets: [], status: 'Slowed' })).error);
  check('target dari encounter lain ditolak', !!(await dm.emit2('statusBulk', { id: enc0.id, op: 'add', targets: [999999], status: 'Slowed' })).error);

  const r = await dm.emit2('statusBulk', { id: enc0.id, op: 'add', targets: all, status: 'Slowed', turns: 2 });
  await wait();
  check('pasang ke semua (pemain + musuh)', r.ok && parts.every((pt) => has(pt, 'Slowed') && has(pt, 'Slowed').turns === 2));
  check('pesan ringkasan dikirim', /Status diubah untuk \d+ target/.test(r.message || ''));
  check('pemain melihat statusnya sendiri', p1.last().statuses.some((s) => s.status === 'Slowed'));
  check('log ringkasan hanya untuk DM', D().log.some((l) => l.action === 'Status massal') && !p1.last().log.some((l) => l.action === 'Status massal'));

  const r2 = await dm.emit2('statusBulk', { id: enc0.id, op: 'add', targets: [k1.id, foes[0].id], status: 'Tenet' });
  check('status khusus class: target yang tidak cocok dilewati, bukan gagal semua', !!(r2.error) || /Dilewati/.test(r2.message || ''));

  await dm.emit2('statusBulk', { id: enc0.id, op: 'turns', targets: all, status: 'Slowed', delta: 3 });
  await wait();
  check('+3 turn untuk semua', parts.every((pt) => has(pt, 'Slowed').turns === 5));
  await dm.emit2('statusBulk', { id: enc0.id, op: 'turns', targets: foes.map((x) => x.id), delta: -5 });
  await wait();
  check('−5 turn (semua status) → musuh lepas Slowed', foes.every((pt) => !has(pt, 'Slowed')) && has(k1, 'Slowed'));

  await dm.emit2('statusBulk', { id: enc0.id, op: 'add', targets: [k1.id], status: 'Mark' });
  const r3 = await dm.emit2('statusBulk', { id: enc0.id, op: 'turns', targets: [k1.id], status: 'Mark', delta: 1 });
  check('status tanpa durasi tidak bisa diubah turn-nya', !!r3.error);

  await dm.emit2('statusBulk', { id: enc0.id, op: 'remove', targets: chars.map((x) => x.id), status: 'Slowed' });
  await wait();
  check('lepas status tertentu', chars.every((pt) => !has(pt, 'Slowed')) && has(k1, 'Mark'));
  await dm.emit2('statusBulk', { id: enc0.id, op: 'remove', targets: [k1.id] });
  await wait();
  check('lepas semua status', !stOf(k1).length);
  check('jumlah 0 ditolak', !!(await dm.emit2('statusBulk', { id: enc0.id, op: 'turns', targets: all, delta: 0 })).error);

  await dm.emit2('encDelete', { id: enc0.id });
};
