// Efek status per turn (semi-otomatis): status dengan "Efek per turn" + "Waktu efek" → saat giliran pindah tercatat
// sebagai efek menunggu (DM-ONLY) → DM Terapkan (dadu: isi hasil) / Lewati. Log, Batalkan, tidak dobel.
module.exports = async (t) => {
  const { check, codes } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  const D = () => dm.last();
  const status = (name) => D().rules.statuses.find((s) => s.name === name);
  const wait = async (cond) => { for (let i = 0; i < 50 && !cond(); i++) await new Promise((r) => setTimeout(r, 20)); return cond(); };
  const made = [];
  const defEnc = () => D().encounters.find((e) => e.is_default);
  const wasRunning = defEnc().state === 'berjalan';
  try {
    // ===== Data status =====
    check('efek per turn salah ditolak', /tidak dikenal/.test((await dm.emit2('defSave', { kind: 'status', values: { name: 'Salah Uji', turnEffect: '+5 nyawa' } })).error || ''));
    check('waktu efek salah ditolak', /awal|akhir/.test((await dm.emit2('defSave', { kind: 'status', values: { name: 'Salah Uji', turnTiming: 'tengah' } })).error || ''));
    await dm.emit2('defSave', { kind: 'status', values: { name: 'Regen Uji', category: 'Buff', turnEffect: '+5 hp', turnTiming: 'awal' } });
    await dm.emit2('defSave', { kind: 'status', values: { name: 'Racun Uji', category: 'DoT', turnEffect: '-1d4+1 HP; -2 MP', turnTiming: 'Akhir giliran' } });
    made.push(status('Regen Uji').id, status('Racun Uji').id);
    check('efek dirapikan & disimpan', status('Regen Uji').turnEffect === '+5 HP' && status('Racun Uji').turnEffect === '-1d4+1 HP; -2 MP' && status('Racun Uji').turnTiming === 'akhir');

    // ===== Giliran =====
    await dm.emit2('turnEffectResolve', { all: true, apply: false }); // bersihkan sisa uji lain
    await dm.emit2('adjust', { charId: 'K1', stat: 'hp', mode: 'set', value: 20 });
    await dm.emit2('adjust', { charId: 'K1', stat: 'mp', mode: 'set', value: 30 });
    await dm.emit2('statusAdd', { target: 'char', id: 'K1', status: 'Regen Uji', turns: 3 });
    await dm.emit2('statusAdd', { target: 'char', id: 'K1', status: 'Racun Uji', turns: 1 });
    if (defEnc().state !== 'berjalan') await dm.emit2('encStart', { id: defEnc().id });
    const k1Part = () => defEnc().participants.find((pt) => pt.kind === 'char' && pt.ref_id === 'K1');
    // Maju sampai giliran K1 (Regen "awal" tercatat saat giliran K1 dimulai).
    for (let i = 0; i < 10 && defEnc().current_participant !== k1Part().id; i++) await dm.emit2('encNext', { id: defEnc().id });
    const fx = () => D().turnEffects || [];
    check('awal giliran K1: Regen menunggu', await wait(() => fx().some((f) => f.status === 'Regen Uji' && f.targetId === 'K1' && f.timing === 'awal')), JSON.stringify(fx()));
    check('Racun (akhir) belum tercatat', !fx().some((f) => f.status === 'Racun Uji'));
    check('pemain tidak menerima efek menunggu', p1.last().turnEffects === undefined);
    check('HP belum berubah (menunggu DM)', D().characters.find((c) => c.id === 'K1').hp === 20);

    await dm.emit2('encNext', { id: defEnc().id });
    const racun = fx().find((f) => f.status === 'Racun Uji');
    check('akhir giliran K1: Racun menunggu walau statusnya habis', racun && racun.active === false && racun.parts[0].dice && racun.parts[0].dice.d === 4, JSON.stringify(racun));
    // Bolak-balik di ronde yang sama tidak membuat efek dobel.
    await dm.emit2('encPrev', { id: defEnc().id });
    await dm.emit2('encNext', { id: defEnc().id });
    check('tidak dobel', fx().filter((f) => f.status === 'Racun Uji').length === 1 && fx().filter((f) => f.status === 'Regen Uji').length === 1);

    // ===== Terapkan =====
    check('pemain tidak bisa menerapkan', !!(await p1.emit2('turnEffectResolve', { id: racun.id, apply: true, rolls: [3] })).error);
    const regen = fx().find((f) => f.status === 'Regen Uji');
    const r1 = await dm.emit2('turnEffectResolve', { id: regen.id, apply: true });
    check('Regen diterapkan: +5 HP', r1.ok && D().characters.find((c) => c.id === 'K1').hp === 25 && !fx().some((f) => f.id === regen.id), JSON.stringify(r1));
    check('pemain melihat HP baru + log', await wait(() => p1.last().character.hp === 25));
    check('dadu wajib diisi', /dadu/.test((await dm.emit2('turnEffectResolve', { id: racun.id, apply: true })).error || ''));
    check('dadu di luar rentang ditolak', /dadu/.test((await dm.emit2('turnEffectResolve', { id: racun.id, apply: true, rolls: [9] })).error || ''));
    await dm.emit2('turnEffectResolve', { id: racun.id, apply: true, rolls: [3] });
    const k1 = D().characters.find((c) => c.id === 'K1');
    check('Racun: −3 HP, −2 MP', k1.hp === 22 && k1.mp === 28, `${k1.hp}/${k1.mp}`);

    // ===== Batalkan =====
    const u = await dm.emit2('undo', {});
    check('Batalkan: HP/MP kembali & efek menunggu lagi', u.ok && D().characters.find((c) => c.id === 'K1').hp === 25 && fx().some((f) => f.id === racun.id), JSON.stringify(u));

    // ===== Lewati =====
    await dm.emit2('turnEffectResolve', { id: racun.id, apply: false });
    check('Lewati: hilang tanpa mengubah HP', !fx().some((f) => f.id === racun.id) && D().characters.find((c) => c.id === 'K1').hp === 25);
    check('sudah diproses → ditolak', !!(await dm.emit2('turnEffectResolve', { id: racun.id, apply: true, rolls: [3] })).error);
  } finally {
    await dm.emit2('turnEffectResolve', { all: true, apply: false });
    for (const st of ((D().statuses.char || {}).K1 || []).filter((s) => /Uji$/.test(s.status))) await dm.emit2('statusRemove', { statusId: st.id });
    for (const id of made) await dm.emit2('defDelete', { kind: 'status', id });
    const k1 = D().characters.find((c) => c.id === 'K1');
    await dm.emit2('adjust', { charId: 'K1', stat: 'hp', mode: 'set', value: k1.hp_max });
    await dm.emit2('adjust', { charId: 'K1', stat: 'mp', mode: 'set', value: k1.mp_max });
    if (!wasRunning && defEnc().state === 'berjalan') await dm.emit2('encEnd', { id: defEnc().id });
  }
};
