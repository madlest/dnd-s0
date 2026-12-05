// Kotak Catatan (pribadi + bersama, realtime Yjs, notes.js) · musuh tersembunyi dari pemain (enemyHide) · AC musuh lewat enemyAdjust.
const { editor, wait } = require('./collab-client');

module.exports = async (t) => {
  const { check, codes, BASE } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  const D = () => dm.last();
  const cookie = async (code) => (await t.login(code)).cookie;
  const [dmC, k1C, k2C] = [await cookie(codes.DM), await cookie(codes.K1), await cookie(codes.K2)];
  const N = (c, id, query) => editor(BASE, c, id, { ns: '/notes', query });
  const open = [];
  const get = (sql, ...a) => require('better-sqlite3')(require('path').join(t.dataDir, 'tracker.db'), { readonly: true }).prepare(sql).get(...a);
  try {
    // ===== Catatan =====
    const k1 = await N(k1C, 'mine'); open.push(k1);
    const k2 = await N(k2C, 'mine'); open.push(k2);
    const dmMine = await N(dmC, 'mine'); open.push(dmMine);
    check('pemain & DM membuka catatan pribadi', k1.joined.ok && k2.joined.ok && dmMine.joined.ok);
    k1.text.insert(0, 'Rahasia K1: kunci di sepatu');
    dmMine.text.insert(0, 'Rahasia DM: raja = naga');
    check('catatan pribadi tersimpan otomatis', await wait(() => k1.saved.length > 0 && dmMine.saved.length > 0));
    check('catatan pribadi tidak terlihat pemain lain', !k2.text.toString().includes('K1') && !k2.text.toString().includes('DM'));
    const k1b = await N(k1C, 'mine'); open.push(k1b);
    check('dibuka lagi: isi tetap (tersimpan)', k1b.text.toString() === 'Rahasia K1: kunci di sepatu');
    const dmAsK1 = await N(dmC, 'mine', { as: 'K1', lihat: '1' }); open.push(dmAsK1);
    check('DM "Lihat sebagai pemain": catatan pribadi pemain TIDAK bisa dibuka', dmAsK1.joined && !!dmAsK1.joined.error);
    const dmPlay = await N(dmC, 'mine', { as: 'K1' }); open.push(dmPlay);
    check('DM memainkan karakter yang bukan "Dimainkan DM": catatan pribadi ditolak', dmPlay.joined && !!dmPlay.joined.error);

    const s1 = await N(k1C, 'shared'); open.push(s1);
    const s2 = await N(k2C, 'shared'); open.push(s2);
    const sd = await N(dmC, 'shared'); open.push(sd);
    s1.text.insert(0, 'Party: ');
    check('catatan bersama realtime ke pemain lain & DM', await wait(() => s2.text.toString() === 'Party: ' && sd.text.toString() === 'Party: '));
    s2.text.insert(s2.text.length, 'beli tali');
    sd.text.insert(0, '> ');
    check('ketikan bersamaan digabung sama', await wait(() => s1.text.toString() === '> Party: beli tali' && s2.text.toString() === s1.text.toString() && sd.text.toString() === s1.text.toString()), s1.text.toString());
    const view = await N(dmC, 'shared', { as: 'K1', lihat: '1' }); open.push(view);
    check('"Lihat sebagai pemain": catatan bersama terbaca', view.joined.ok && view.text.toString() === '> Party: beli tali');
    view.text.insert(0, 'XX');
    await wait(() => false, 200);
    check('"Lihat sebagai pemain": hanya baca (perubahan dibuang)', !s1.text.toString().includes('XX'));
    await wait(() => sd.saved.length > 0 || s1.saved.length > 0);
    await wait(() => false, 150);
    const row = get("SELECT body, updated_by FROM notes WHERE owner = 'shared'");
    check('catatan bersama tersimpan di database', row && row.body === '> Party: beli tali', JSON.stringify(row));
    const bad = await N(k1C, 'dm'); open.push(bad);
    check('id catatan tidak dikenal ditolak', bad.joined && !!bad.joined.error);

    // ===== Musuh tersembunyi =====
    await dm.emit2('encCreate', { name: 'Penyergapan' });
    const enc0 = D().encounters.find((e) => e.name === 'Penyergapan');
    const enc = () => D().encounters.find((e) => e.id === enc0.id);
    for (const pt of enc().participants) if (pt.kind === 'char' && pt.ref_id !== 'K1') await dm.emit2('encRemovePart', { partId: pt.id });
    await dm.emit2('enemyAdd', { name: 'Bandit', hpMax: 10, ac: 12, encounterId: enc0.id });
    await dm.emit2('enemyAdd', { name: 'Pemanah Gelap', hpMax: 8, encounterId: enc0.id });
    const archer = D().enemies.find((e) => e.name === 'Pemanah Gelap');
    const bandit = D().enemies.find((e) => e.name === 'Bandit');
    const part = (name) => enc().participants.find((x) => x.name === name);
    const k1Name = D().characters.find((c) => c.id === 'K1').char_name;
    await dm.emit2('encSetInitiative', { partId: part(k1Name).id, initiative: 20 });
    await dm.emit2('encSetInitiative', { partId: part('Pemanah Gelap').id, initiative: 15 });
    await dm.emit2('encSetInitiative', { partId: part('Bandit').id, initiative: 10 });
    check('pemain tidak bisa menyembunyikan musuh', !!(await p1.emit2('enemyHide', { id: archer.id, hidden: true })).error);
    await dm.emit2('enemyHide', { id: archer.id, hidden: true });
    check('DM melihat musuh tersembunyi (hidden = 1)', D().enemies.find((e) => e.id === archer.id).hidden === 1);
    await dm.emit2('encStart', { id: enc0.id });
    const names = () => p1.last().encounter.order.map((x) => x.name).join('|');
    check('pemain tidak melihat musuh tersembunyi di urutan', names() === `${k1Name}|Bandit`, names());
    check('nama musuh tersembunyi tidak terkirim sama sekali', !JSON.stringify(p1.last()).includes('Pemanah Gelap'));
    await dm.emit2('encNext', { id: enc0.id });
    check('giliran musuh tersembunyi: DM melihat gilirannya', enc().current_participant === part('Pemanah Gelap').id);
    const cur = () => (p1.last().encounter.order.find((x) => x.current) || {}).name;
    check('pemain: giliran sebelumnya tetap tampil (dilewati diam-diam)', cur() === k1Name, cur());
    await dm.emit2('encNext', { id: enc0.id });
    check('giliran berikutnya tampil normal', cur() === 'Bandit');
    const r = await p1.emit2('actionReport', { targetPartId: part('Pemanah Gelap').id, kind: 'damage', amount: 3 });
    check('laporan ke musuh tersembunyi ditolak', !!(r && r.error));
    await dm.emit2('enemyHide', { id: archer.id, hidden: false });
    check('ditampilkan lagi → pemain melihatnya', names() === `${k1Name}|Pemanah Gelap|Bandit`, names());
    await dm.emit2('enemyHide', { id: archer.id, hidden: true });
    await dm.emit2('undo', {});
    await wait(() => D().enemies.find((e) => e.id === archer.id).hidden === 0, 500);
    check('sembunyikan bisa Dibatalkan', D().enemies.find((e) => e.id === archer.id).hidden === 0);

    // ===== AC musuh =====
    await dm.emit2('enemyAdjust', { id: bandit.id, stat: 'ac', value: 2 });
    check('AC +2 (12 → 14)', D().enemies.find((e) => e.id === bandit.id).ac === 14);
    await dm.emit2('enemyAdjust', { id: bandit.id, stat: 'ac', value: 200, mode: 'set' });
    check('AC dibatasi 0..99', D().enemies.find((e) => e.id === bandit.id).ac === 99);
    await dm.emit2('enemyAdjust', { id: archer.id, stat: 'ac', value: 3 });
    check('musuh tanpa AC: +3 → 3', D().enemies.find((e) => e.id === archer.id).ac === 3);

    await dm.emit2('encEnd', { id: enc0.id });
    await dm.emit2('encDelete', { id: enc0.id });
  } finally {
    open.forEach((x) => x.close());
  }
};
