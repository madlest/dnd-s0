// Batalkan aksi DM terakhir (undo.js): snapshot campaign, 1 tingkat, ditolak kalau ada perubahan lain sesudahnya.
module.exports = async (t) => {
  const { codes, check } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  const D = () => dm.last();
  const K1 = () => D().characters.find((c) => c.id === 'K1');
  const wait = () => new Promise((r) => setTimeout(r, 120));

  // Mulai bersih: HP penuh.
  await dm.emit2('adjust', { charId: 'K1', stat: 'hp', mode: 'set', value: 9999 });
  const hpFull = K1().hp;

  check('pemain tidak bisa membatalkan', !!(await p1.emit2('undo', {})).error);

  // Damage lalu batalkan → HP kembali, log aksi ikut hilang (juga dari riwayat pemain).
  await dm.emit2('adjust', { charId: 'K1', stat: 'hp', value: -7 });
  check('tombol Batalkan muncul dengan nama aksi', D().undo && D().undo.ok && /HP/.test(D().undo.label), JSON.stringify(D().undo));
  const logId = D().log[0].id;
  const r = await dm.emit2('undo', {});
  await wait();
  check('batalkan berhasil', r.ok && /Dibatalkan/.test(r.message || ''), JSON.stringify(r));
  check('HP kembali seperti sebelum aksi', K1().hp === hpFull);
  check('log aksi itu dihapus', !D().log.some((l) => l.id === logId) && !p1.last().log.some((l) => l.id === logId));
  check('log "Dibatalkan" tercatat untuk DM saja', D().log[0].action === 'Dibatalkan' && !p1.last().log.some((l) => l.action === 'Dibatalkan'));
  check('hanya satu tingkat: tidak ada lagi yang bisa dibatalkan', !D().undo && !!(await dm.emit2('undo', {})).error);

  // Ada perubahan dari pemain sesudahnya → ditolak.
  await dm.emit2('adjust', { charId: 'K1', stat: 'hp', value: -3 });
  await p1.emit2('adjust', { charId: 'K1', stat: 'mp', value: -1 });
  await wait();
  check('perubahan pemain sesudahnya → Batalkan ditandai tidak bisa', D().undo && D().undo.ok === false);
  const r2 = await dm.emit2('undo', {});
  check('batalkan ditolak (perubahan pemain tidak ikut hilang)', /perubahan lain/.test(r2.error || '') && K1().hp === hpFull - 3);

  // Aksi tanpa perubahan tidak menggeser Batalkan.
  await dm.emit2('adjust', { charId: 'K1', stat: 'hp', mode: 'set', value: 9999 });
  const before = D().undo && D().undo.label;
  await dm.emit2('adjust', { charId: 'K1', stat: 'hp', mode: 'set', value: 9999 });
  check('aksi tanpa perubahan tidak mengganti Batalkan', D().undo && D().undo.label === before);

  // Status + musuh + encounter: hapus musuh lalu batalkan → musuh, statusnya, dan pesertanya kembali.
  await dm.emit2('encCreate', { name: 'Uji Undo' });
  const encId = D().encounters.find((e) => e.name === 'Uji Undo').id;
  await dm.emit2('enemyAdd', { name: 'Kobold Undo', hpMax: 12, encounterId: encId });
  const foe = D().enemies.find((e) => e.name === 'Kobold Undo');
  await dm.emit2('statusAdd', { target: 'enemy', id: foe.id, status: 'Stun', turns: 2 });
  const hasStun = () => (D().statuses.enemy[String(foe.id)] || []).some((s) => s.status === 'Stun');
  const inEnc = () => D().encounters.find((e) => e.id === encId).participants.some((p) => p.kind === 'enemy' && Number(p.ref_id) === foe.id);
  check('persiapan: musuh berstatus & ikut giliran', hasStun() && inEnc());
  await dm.emit2('enemyRemove', { id: foe.id });
  check('musuh terhapus', !D().enemies.some((e) => e.id === foe.id));
  await dm.emit2('undo', {});
  await wait();
  check('batalkan hapus musuh: musuh, status, dan giliran kembali', D().enemies.some((e) => e.id === foe.id) && hasStun() && inEnc());

  // Tambah musuh lalu batalkan → musuh hilang lagi.
  await dm.emit2('enemyAdd', { name: 'Kobold Kedua', hpMax: 5, encounterId: encId });
  await dm.emit2('undo', {});
  await wait();
  check('batalkan tambah musuh', !D().enemies.some((e) => e.name === 'Kobold Kedua'));

  // Giliran: Mulai lalu batalkan.
  await dm.emit2('encStart', { id: encId });
  check('encounter berjalan', D().encounters.find((e) => e.id === encId).state === 'berjalan');
  await dm.emit2('undo', {});
  await wait();
  check('batalkan Mulai → encounter kembali persiapan', D().encounters.find((e) => e.id === encId).state !== 'berjalan');

  // Inventori & dompet.
  await dm.emit2('walletAdjust', { charId: 'K1', value: 25, mode: 'delta' });
  const w = K1().wallet;
  await dm.emit2('undo', {});
  await wait();
  check('batalkan dompet', K1().wallet === w - 25);

  // Aksi data master (tab Data) tidak bisa dibatalkan → Batalkan tetap menunjuk aksi sebelumnya (tidak tergeser).
  await dm.emit2('adjust', { charId: 'K1', stat: 'hp', value: -1 });
  const lbl = D().undo.label;
  await dm.emit2('defSave', { kind: 'status', values: { name: 'Uji Undo Status', category: 'Debuff' } });
  check('aksi tab Data tidak menggeser Batalkan', D().undo && D().undo.label === lbl && D().undo.ok);
  const st = D().rules.statuses.find((s) => s.name === 'Uji Undo Status');
  if (st) await dm.emit2('defDelete', { kind: 'status', id: st.id });

  await dm.emit2('encDelete', { id: encId });
  await dm.emit2('adjust', { charId: 'K1', stat: 'hp', mode: 'set', value: 9999 });
};
