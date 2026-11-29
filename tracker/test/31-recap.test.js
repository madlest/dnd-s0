// Ringkasan sesi (recap.js): markdown dari log sesi terakhir; versi pemain tanpa info DM-only.
module.exports = async (t) => {
  const { codes, check } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  const D = () => dm.last();

  await dm.emit2('encCreate', { name: 'Uji Ringkasan' });
  const encId = D().encounters.find((e) => e.name === 'Uji Ringkasan').id;
  await dm.emit2('enemyAdd', { name: 'Serigala Rahasia', hpMax: 30, encounterId: encId, notes: 'CATATAN-DM-RAHASIA' });
  await dm.emit2('encAddChar', { id: encId, charId: 'K1' });
  await dm.emit2('encStart', { id: encId });
  const enc = () => D().encounters.find((e) => e.id === encId);
  const wolf = () => enc().participants.find((x) => x.kind === 'enemy');
  const k1 = () => enc().participants.find((x) => x.kind === 'char' && x.ref_id === 'K1');
  await dm.emit2('encAction', { id: encId, actorPartId: k1().id, targetPartId: wolf().id, kind: 'damage', amount: 6 });
  await dm.emit2('walletAdjust', { charId: 'K1', value: 15, mode: 'delta' });
  await dm.emit2('setItemQty', { charId: 'K1', item: 'Healing Herb', qty: 9 });

  check('pemain tidak bisa membuat ringkasan', !!(await p1.emit2('sessionRecap', {})).error);
  const r = await dm.emit2('sessionRecap', {});
  const md = r.data && r.data.markdown;
  check('ringkasan dibuat (sesi terakhir otomatis)', r.ok && /^# Ringkasan sesi — /.test(md || '') && r.data.count > 0, r.error);
  check('ada sorotan uang & item', /Uang: [+−]\d+/.test(md) && /Dapat: .*Healing Herb/.test(md));
  check('kronologi berisi dompet & item', /Dompet — \+15 G/.test(md) && /Inventory Healing Herb — \+\d+/.test(md));
  check('serangan party ke musuh tampil, tanpa HP musuh', /\*\*Aldric\*\* · Damage → Serigala Rahasia — -6 HP$/m.test(md) && !/\(30 → 24\)/.test(md), md.split('\n').filter((l) => /Serigala/.test(l)).join(' | '));
  check('versi pemain tanpa catatan DM', !/CATATAN-DM-RAHASIA/.test(md) && !/Versi DM/.test(md));

  const full = (await dm.emit2('sessionRecap', { forPlayers: false })).data.markdown;
  check('versi DM berisi HP musuh + peringatan', /\(30 → 24\)/.test(full) && /Versi DM/.test(full));

  const future = new Date(Date.now() + 3600e3).toISOString();
  const empty = (await dm.emit2('sessionRecap', { from: future, to: new Date(Date.now() + 7200e3).toISOString() })).data;
  check('rentang tanpa log → keterangan kosong', empty.count === 0 && /Tidak ada kejadian/.test(empty.markdown));
  check('rentang terbalik ditolak', !!(await dm.emit2('sessionRecap', { from: future, to: new Date().toISOString() })).error);

  await dm.emit2('encDelete', { id: encId });
};
