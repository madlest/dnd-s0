// Tambah pemain (DM), Encounter (catatan, musuh, inisiatif) & turn.
module.exports = async (t) => {
  const { codes, check } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  const D = () => dm.last();

  // ===== Tambah pemain =====
  check('pemain tidak bisa menambah pemain', !!(await p1.emit2('charAdd', { charName: 'X', cls: 'Warrior' })).error);
  const cls = Object.values(D().rules.classes)[0];
  check('class tidak dikenal ditolak', !!(await dm.emit2('charAdd', { charName: 'Y', cls: 'Ninja' })).error);
  await dm.emit2('charAdd', { charName: 'Dara', playerName: 'Pemain D', cls: cls.name, level: 2 });
  const dara = D().characters.find((c) => c.char_name === 'Dara');
  check('karakter baru: HP/MP dari class', dara && dara.hp === cls.hpMax && dara.mp_max === cls.mpMax && dara.level === 2);
  const daraCode = D().playerCodes[dara.id];
  check('kode login dibuatkan (DM melihatnya)', /^[A-Z0-9]{8}$/.test(daraCode || ''));
  const lg = await t.login(daraCode);
  check('kode baru bisa login sebagai pemain itu', lg.status === 200 && lg.body.role === 'Pemain');
  check('pemain tidak menerima kode login', p1.states.every((s) => !('playerCodes' in s) && !JSON.stringify(s).includes(daraCode)));

  // ===== Encounter =====
  check('pemain tidak bisa membuat encounter', !!(await p1.emit2('encCreate', { name: 'X' })).error);
  await dm.emit2('encCreate', { name: 'Gua Goblin' });
  const enc0 = D().encounters.find((e) => e.name === 'Gua Goblin');
  check('encounter dibuat, semua pemain ikut', enc0 && enc0.state === 'persiapan' && enc0.participants.filter((x) => x.kind === 'char').length === D().characters.length);
  await dm.emit2('encEdit', { id: enc0.id, notes: 'RAHASIA-PLOT: bos di belakang' });
  await dm.emit2('enemyAdd', { name: 'Goblin', hpMax: 10, count: 2, encounterId: enc0.id });
  const gobs = D().enemies.filter((e) => e.encounter_id === enc0.id);
  const enc = () => D().encounters.find((e) => e.id === enc0.id);
  check('musuh milik encounter + otomatis ikut giliran', gobs.length === 2 && enc().participants.filter((x) => x.kind === 'enemy').length === 2);
  check('belum mulai: pemain tidak melihat encounter', p1.last().encounter === null);

  // Sisakan 3 peserta supaya mudah: K1, Goblin 1, Goblin 2.
  for (const pt of enc().participants) if (pt.kind === 'char' && pt.ref_id !== 'K1') await dm.emit2('encRemovePart', { partId: pt.id });
  const part = (name) => enc().participants.find((x) => x.name === name);
  await dm.emit2('encSetInitiative', { partId: part('Goblin 1').id, initiative: 20 });
  await dm.emit2('encSetInitiative', { partId: part('Goblin 2').id, initiative: 5 });
  const k1Name = D().characters.find((c) => c.id === 'K1').char_name;
  await dm.emit2('encSetInitiative', { partId: part(k1Name).id, initiative: 12 });
  check('urutan dari inisiatif', enc().participants.map((x) => x.name).join('|') === `Goblin 1|${k1Name}|Goblin 2`);

  check('pemain tidak bisa memajukan giliran', !!(await p1.emit2('encNext', { id: enc0.id })).error);
  await dm.emit2('encStart', { id: enc0.id });
  check('mulai: ronde 1, giliran Goblin 1', enc().state === 'berjalan' && enc().round === 1 && enc().current_participant === part('Goblin 1').id);
  const pe = p1.last().encounter;
  check('pemain melihat urutan + nama musuh + giliran', pe && pe.round === 1 && pe.order.map((x) => x.name).join('|') === `Goblin 1|${k1Name}|Goblin 2` && pe.order[0].current && pe.order[1].me);
  check('pemain TIDAK menerima catatan DM / HP musuh', p1.states.every((s) => !JSON.stringify(s).includes('RAHASIA-PLOT')) && !JSON.stringify(pe).includes('hp'));

  // Sisa Turn berkurang di akhir giliran pemiliknya
  const g1 = gobs.find((g) => g.name === 'Goblin 1');
  await dm.emit2('statusAdd', { target: 'enemy', id: g1.id, status: 'Stun', turns: 2 });
  await dm.emit2('statusAdd', { target: 'char', id: 'K1', status: 'Slowed', turns: 1 });
  await dm.emit2('statusAdd', { target: 'char', id: 'K1', status: 'Mark' }); // tanpa batas
  const stunOf = () => (D().statuses.enemy[String(g1.id)] || []).find((s) => s.status === 'Stun');
  await dm.emit2('encNext', { id: enc0.id });
  check('giliran Goblin 1 selesai → Stun 2 → 1', stunOf() && stunOf().turns === 1);
  check('giliran pindah ke K1', enc().current_participant === part(k1Name).id && p1.last().encounter.order[1].current);
  check('status K1 belum berubah (gilirannya belum selesai)', p1.last().statuses.some((s) => s.status === 'Slowed' && s.turns === 1));
  await dm.emit2('encNext', { id: enc0.id });
  check('giliran K1 selesai → Slowed (1) lepas, Mark tetap', !p1.last().statuses.some((s) => s.status === 'Slowed') && p1.last().statuses.some((s) => s.status === 'Mark'));
  check('lepasnya status dicatat di log pemain', p1.last().log.some((l) => l.action === 'Status Slowed habis'));
  await dm.emit2('encNext', { id: enc0.id });
  check('akhir urutan → ronde 2, kembali ke Goblin 1', enc().round === 2 && enc().current_participant === part('Goblin 1').id);
  await dm.emit2('encNext', { id: enc0.id });
  check('giliran Goblin 1 selesai lagi → Stun lepas', !stunOf());
  await dm.emit2('encPrev', { id: enc0.id });
  check('kembali ke giliran sebelumnya', enc().current_participant === part('Goblin 1').id && enc().round === 2);

  // ===== Aksi cepat =====
  const k1Part = part(k1Name);
  const g2 = gobs.find((g) => g.name === 'Goblin 2');
  const g2Part = part('Goblin 2');
  check('pemain tidak bisa memakai aksi cepat', !!(await p1.emit2('encAction', { id: enc0.id, targetPartId: k1Part.id, kind: 'damage', amount: 3 })).error);
  await dm.emit2('adjust', { charId: 'K1', stat: 'hp', mode: 'set', value: 20 });
  await dm.emit2('encAction', { id: enc0.id, actorPartId: g2Part.id, targetPartId: k1Part.id, kind: 'damage', amount: 7 });
  check('damage ke pemain: HP berkurang', p1.last().character.hp === 13);
  check('log pemain: pelaku = nama musuh', p1.last().log.some((l) => l.actor === 'Goblin 2' && l.action === 'Damage' && l.change.includes('20 → 13')));
  await dm.emit2('encAction', { id: enc0.id, targetPartId: k1Part.id, kind: 'heal', amount: 999 });
  check('heal dibatasi HP max', p1.last().character.hp === p1.last().character.hp_max);
  await dm.emit2('encAction', { id: enc0.id, actorPartId: k1Part.id, targetPartId: g2Part.id, kind: 'damage', amount: 50, status: 'Stun', turns: 1 });
  const g2now = D().enemies.find((e) => e.id === g2.id);
  check('damage ke musuh: HP tidak di bawah 0 + status terpasang', g2now.hp === 0 && (D().statuses.enemy[String(g2.id)] || []).some((s) => s.status === 'Stun'));
  check('log musuh hanya untuk DM (tidak ke pemain)', D().log.some((l) => l.action === 'Damage → Goblin 2') && p1.states.every((s) => !JSON.stringify(s.log).includes('Damage → Goblin 2')));
  check('aksi kosong ditolak', !!(await dm.emit2('encAction', { id: enc0.id, targetPartId: k1Part.id, kind: 'damage', amount: '' })).error);
  check('target dari encounter lain ditolak', !!(await dm.emit2('encAction', { id: enc0.id, targetPartId: 999999, kind: 'damage', amount: 1 })).error);

  // Hapus musuh yang sedang giliran → giliran pindah
  await dm.emit2('enemyRemove', { id: g1.id });
  check('musuh yang sedang giliran dihapus → giliran ke berikutnya', enc().current_participant === part(k1Name).id && !part('Goblin 1'));

  // Hapus semua musuh hanya di encounter ini
  await dm.emit2('encCreate', { name: 'Hutan' });
  const hutan = D().encounters.find((e) => e.name === 'Hutan');
  await dm.emit2('enemyAdd', { name: 'Serigala', hpMax: 8, encounterId: hutan.id });
  await dm.emit2('enemyRemove', { all: true, encounterId: enc0.id });
  check('hapus semua musuh hanya di encounter yang dipilih', !D().enemies.some((e) => e.encounter_id === enc0.id) && D().enemies.some((e) => e.name === 'Serigala'));

  // ===== Di luar combat (encounter tetap) & pindah musuh =====
  const def = () => D().encounters.find((e) => e.is_default);
  check('encounter tetap "Di luar combat" ada + semua pemain ikut', def() && def().name === 'Di luar combat' && D().characters.every((c) => def().participants.some((x) => x.ref_id === c.id)));
  check('"Di luar combat" tidak bisa dihapus', !!(await dm.emit2('encDelete', { id: def().id })).error);
  await dm.emit2('enemyAdd', { name: 'Kelelawar', hpMax: 4, count: 2 });
  check('musuh tanpa pilihan encounter → masuk "Di luar combat" + punya giliran', D().enemies.filter((e) => e.name.startsWith('Kelelawar') && e.encounter_id === def().id).length === 2 &&
    def().participants.filter((x) => x.name.startsWith('Kelelawar')).length === 2);
  check('pemain tidak bisa memindahkan musuh', !!(await p1.emit2('enemyMove', { id: D().enemies.find((e) => e.name === 'Kelelawar 2').id, encounterId: enc0.id })).error);
  const bat2 = D().enemies.find((e) => e.name === 'Kelelawar 2');
  await dm.emit2('enemyMove', { id: bat2.id, encounterId: enc0.id });
  check('pindah ke combat: keluar dari giliran lama, masuk giliran combat', enc().participants.some((x) => x.name === 'Kelelawar 2') && !def().participants.some((x) => x.name === 'Kelelawar 2'));
  const bat = D().enemies.find((e) => e.name === 'Kelelawar 1');
  await dm.emit2('enemyMove', { id: bat.id, encounterId: 'new', newName: 'Gua Kelelawar' });
  const gk = D().encounters.find((e) => e.name === 'Gua Kelelawar');
  check('pindah ke encounter baru', gk && gk.participants.some((x) => x.name === 'Kelelawar 1') && D().enemies.find((e) => e.id === bat.id).encounter_id === gk.id);
  await dm.emit2('encDelete', { id: gk.id });

  // Jeda & lanjut "Di luar combat"
  await dm.emit2('encEnd', { id: enc0.id });
  check('combat selesai → "Di luar combat" otomatis berjalan', enc().state === 'selesai' && def().state === 'berjalan' && p1.last().encounter && p1.last().encounter.name === 'Di luar combat');
  await dm.emit2('encNext', { id: def().id });
  const defCur = def().current_participant;
  await dm.emit2('encStart', { id: enc0.id });
  check('combat dimulai → "Di luar combat" dijeda (posisi disimpan)', def().state === 'persiapan' && def().current_participant === defCur && p1.last().encounter.name === 'Gua Goblin');
  await dm.emit2('encEnd', { id: enc0.id });
  check('lanjut dari posisi terakhir', def().state === 'berjalan' && def().current_participant === defCur);
  await dm.emit2('encEnd', { id: def().id });
  check('"Di luar combat" bisa dijeda manual: pemain tidak melihat giliran', def().state === 'persiapan' && p1.last().encounter === null);
  await dm.emit2('encDelete', { id: hutan.id });
  check('hapus encounter → musuhnya ikut terhapus', !D().encounters.some((e) => e.id === hutan.id) && !D().enemies.some((e) => e.name === 'Serigala'));
};
