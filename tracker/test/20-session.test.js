// Alur sesi: interaksi dengan musuh (catatan + angka dadu), angka dadu di laporan serangan,
// riwayat lebih lama (logPage), memasukkan lagi musuh yang dikeluarkan dari giliran.
module.exports = async (t) => {
  const { codes, check } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  const D = () => dm.last();
  const wait = () => new Promise((r) => setTimeout(r, 120));

  await dm.emit2('encCreate', { name: 'Uji Sesi' });
  const encId = D().encounters.find((e) => e.name === 'Uji Sesi').id;
  const enc = () => D().encounters.find((e) => e.id === encId);
  await dm.emit2('enemyAdd', { name: 'Penjaga Gerbang', hpMax: 20, encounterId: encId });
  await dm.emit2('encStart', { id: encId });
  await wait();
  const foe = () => enc().participants.find((x) => x.name === 'Penjaga Gerbang');

  // ===== Interaksi =====
  check('interaksi tanpa catatan ditolak', !!(await p1.emit2('actionReport', { kind: 'interaksi', targetPartId: foe().id, note: ' ' })).error);
  check('angka dadu tidak valid ditolak', !!(await p1.emit2('actionReport', { kind: 'interaksi', targetPartId: foe().id, note: 'x', roll: 'dua puluh' })).error);
  const r1 = await p1.emit2('actionReport', { kind: 'interaksi', targetPartId: foe().id, note: 'Membujuk penjaga membuka gerbang', roll: 17 });
  await wait();
  const rep = () => D().reports.find((r) => r.kind === 'interaksi');
  check('interaksi terkirim ke DM dengan catatan & dadu', r1.ok && rep() && rep().note === 'Membujuk penjaga membuka gerbang' && rep().roll === 17);
  check('pemain melihat interaksinya di "Laporanmu"', p1.last().reports.some((r) => r.kind === 'interaksi' && r.roll === 17 && r.state === 'menunggu'));
  const hp0 = D().enemies.find((e) => e.name === 'Penjaga Gerbang').hp;
  await dm.emit2('reportResolve', { id: rep().id, apply: true });
  await wait();
  check('DM menerima interaksi tanpa efek → HP tetap', D().enemies.find((e) => e.name === 'Penjaga Gerbang').hp === hp0 &&
    p1.last().reports.some((r) => r.kind === 'interaksi' && r.state === 'diterapkan'));
  await p1.emit2('actionReport', { kind: 'interaksi', targetPartId: foe().id, note: 'Menyiram penjaga dengan air panas', roll: 12 });
  await wait();
  await dm.emit2('reportResolve', { id: rep().id, apply: true, kind: 'damage', amount: 4, status: 'Stun', turns: 1 });
  await wait();
  const pj = D().enemies.find((e) => e.name === 'Penjaga Gerbang');
  check('DM menerima interaksi + status; TANPA damage walau dikirim', pj.hp === hp0 && (D().statuses.enemy[String(pj.id)] || []).some((s) => s.status === 'Stun'));
  check('riwayat pemain mencatat interaksi', p1.last().log.some((l) => l.action === 'Interaksi diterima' && /air panas/.test(l.change)));

  // ===== Angka dadu di laporan serangan =====
  await p1.emit2('actionReport', { skill: 'Serangan', kind: 'damage', targetPartId: foe().id, hit: true, amount: 3, roll: 19 });
  await wait();
  const atk = D().reports.find((r) => r.kind === 'damage');
  check('laporan serangan membawa angka dadu', atk && atk.roll === 19);
  await dm.emit2('reportResolve', { id: atk.id, apply: false });

  // ===== Musuh dikeluarkan lalu dimasukkan lagi =====
  await dm.emit2('encRemovePart', { partId: foe().id });
  check('musuh dikeluarkan dari giliran (masih ada)', !foe() && D().enemies.some((e) => e.name === 'Penjaga Gerbang'));
  const pjId = D().enemies.find((e) => e.name === 'Penjaga Gerbang').id;
  check('pemain tidak bisa memasukkan musuh', !!(await p1.emit2('encAddEnemy', { id: encId, enemyId: pjId })).error);
  await dm.emit2('encAddEnemy', { id: encId, enemyId: pjId });
  check('musuh dimasukkan lagi ke giliran', !!foe());
  await dm.emit2('enemyAdd', { name: 'Musuh Lain', hpMax: 5, encounterId: D().encounters.find((e) => e.is_default).id });
  const other = D().enemies.find((e) => e.name === 'Musuh Lain');
  check('musuh encounter lain tidak bisa dimasukkan begitu saja', /encounter lain/.test((await dm.emit2('encAddEnemy', { id: encId, enemyId: other.id })).error || ''));

  // ===== Tombol di kartu: karakter keluar/masuk, musuh pindah & masuk =====
  const k1Part = () => enc().participants.find((x) => x.kind === 'char' && x.ref_id === 'K1');
  await dm.emit2('encRemovePart', { partId: k1Part().id });
  check('karakter dikeluarkan dari giliran', !k1Part());
  await dm.emit2('encAddChar', { id: encId, charId: 'K1' });
  check('karakter dimasukkan lagi', !!k1Part());
  await dm.emit2('enemyMove', { id: other.id, encounterId: encId });
  check('musuh encounter lain dipindah dan langsung ikut giliran', enc().participants.some((x) => x.name === 'Musuh Lain') &&
    D().enemies.find((e) => e.id === other.id).encounter_id === encId);

  // ===== Riwayat lebih lama =====
  for (let i = 0; i < 25; i++) await dm.emit2('adjust', { charId: 'K1', stat: 'mp', value: i % 2 ? 1 : -1 });
  const latest = p1.last().log;
  const page = await new Promise((r) => p1.emit('logPage', { before: Math.min(...latest.map((e) => e.id)), limit: 10 }, r));
  check('pemain memuat riwayat lebih lama (miliknya saja)', page.ok && page.entries.length === 10 &&
    page.entries.every((e) => e.char_id === 'K1' && e.id < Math.min(...latest.map((x) => x.id))));
  const dmPage = await new Promise((r) => dm.emit('logPage', { before: 0, limit: 5 }, r));
  check('DM memuat log campaign', dmPage.ok && dmPage.entries.length === 5);
  const dmCookie = (await t.login(codes.DM)).cookie;
  const view = await t.connect(dmCookie, { as: 'K2', lihat: '1' });
  const vp = await new Promise((r) => view.emit('logPage', { before: 0, limit: 20 }, r));
  check('"lihat sebagai" memuat riwayat karakter itu saja', vp.ok && vp.entries.every((e) => e.char_id === 'K2'));
  view.close();

  // Interaksi langsung oleh DM (karakter dimainkan DM): tercatat, tanpa damage/heal.
  await dm.emit2('encAddChar', { id: encId, charId: 'K1' });
  const me = enc().participants.find((x) => x.kind === 'char' && x.ref_id === 'K1');
  const hpFoe = D().enemies.find((e) => e.name === 'Penjaga Gerbang').hp;
  check('interaksi DM tanpa catatan ditolak', !!(await dm.emit2('encAction', { id: encId, actorPartId: me.id, targetPartId: foe().id, kind: 'interaksi', note: '' })).error);
  const ia = await dm.emit2('encAction', { id: encId, actorPartId: me.id, targetPartId: foe().id, kind: 'interaksi', note: 'Mengancam penjaga', roll: 15, amount: 50 });
  await wait();
  check('interaksi DM tercatat, HP musuh tetap', ia.ok && D().enemies.find((e) => e.name === 'Penjaga Gerbang').hp === hpFoe &&
    p1.last().log.some((l) => l.action === 'Interaksi' && /Mengancam penjaga/.test(l.change) && /dadu 15/.test(l.change)));
  check('pemain tidak bisa encAction interaksi', !!(await p1.emit2('encAction', { id: encId, targetPartId: foe().id, kind: 'interaksi', note: 'x' })).error);

  await dm.emit2('encEnd', { id: encId });
  await dm.emit2('encDelete', { id: encId });
  await dm.emit2('enemyRemove', { id: other.id });
};
