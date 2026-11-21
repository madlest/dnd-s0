// Arsip / pulihkan / hapus permanen karakter, dan karakter yang dimainkan DM (halaman pemain ?as=).
const { io } = require('socket.io-client');

module.exports = async (t) => {
  const { codes, check, BASE } = t;
  const dm = await t.as(codes.DM);
  const err = async (s, ev, p) => ((await s.emit2(ev, p)) || {}).error || '';
  const chars = () => dm.last().characters;
  const def = () => dm.last().encounters.find((e) => e.is_default);
  const inDefault = (id) => def().participants.some((p) => p.kind === 'char' && p.ref_id === id);

  // ===== Karakter dimainkan DM =====
  await dm.emit2('charAdd', { charName: 'Sir NPC', cls: 'Warrior', level: 2, dmPlayed: true });
  const npc = chars().find((c) => c.char_name === 'Sir NPC');
  check('karakter DM dibuat dengan tanda dm_played', npc && npc.dm_played === 1);
  check('karakter DM tidak punya kode login', !dm.last().playerCodes[npc.id]);
  check('karakter DM ikut giliran Penjelajahan', inDefault(npc.id));

  const p1 = await t.as(codes.K1);
  check('pemain tidak bisa arsipkan', /DM/.test(await err(p1, 'charArchive', { id: 'K2' })));
  check('pemain tidak bisa ubah tanda DM', /DM/.test(await err(p1, 'charSetDmPlayed', { id: 'K2', dmPlayed: true })));

  // DM membuka halaman pemain atas nama karakter DM.
  const cookie = (await t.login(codes.DM)).cookie;
  const play = await new Promise((resolve, reject) => {
    const s = io(BASE, { transports: ['websocket'], extraHeaders: { cookie }, query: { as: npc.id }, reconnection: false, forceNew: true });
    s.states = [];
    s.on('state', (st) => { s.states.push(st); if (s.states.length === 1) resolve(s); });
    s.on('connect_error', reject);
  });
  const ps = play.states[0];
  check('DM ?as= → data pemain karakter itu + tanda asDM', ps.role === 'Pemain' && ps.asDM === true && ps.character.id === npc.id);
  check('mode DM-pemain tidak membawa data DM (musuh/kode)', !('enemies' in ps) && !('playerCodes' in ps));
  const skill = ps.rules.skills.find((s) => s.mp > 0 && s.mp <= ps.character.mp);
  const castRes = await new Promise((r) => play.emit('cast', { charId: npc.id, skillId: skill.id }, r));
  await new Promise((r) => setTimeout(r, 150));
  check('DM bisa Cast untuk karakter DM', castRes.ok && play.states[play.states.length - 1].character.mp === ps.character.mp - skill.mp, JSON.stringify(castRes));

  // Pemain biasa yang mencoba ?as= tetap mendapat karakternya sendiri.
  const p1cookie = (await t.login(codes.K1)).cookie;
  const sneaky = await new Promise((resolve, reject) => {
    const s = io(BASE, { transports: ['websocket'], extraHeaders: { cookie: p1cookie }, query: { as: 'K2' }, reconnection: false, forceNew: true });
    s.on('state', (st) => resolve({ s, st }));
    s.on('connect_error', reject);
  });
  check('pemain tidak bisa ?as= karakter lain', sneaky.st.character.id === 'K1' && !sneaky.st.asDM);
  sneaky.s.close();

  // Karakter pemain → DM: kode lamanya tidak bisa login; kembali ke pemain: berlaku lagi.
  await dm.emit2('charSetDmPlayed', { id: 'K2', dmPlayed: true });
  check('K2 jadi karakter DM', chars().find((c) => c.id === 'K2').dm_played === 1);
  check('kode pemain K2 ditolak selama dimainkan DM', (await t.login(codes.K2)).status !== 200);
  await dm.emit2('charSetDmPlayed', { id: 'K2', dmPlayed: false });
  check('K2 kembali ke pemain: kode berlaku lagi', (await t.login(codes.K2)).status === 200);
  await dm.emit2('charSetDmPlayed', { id: npc.id, dmPlayed: false });
  check('karakter DM → pemain: kode login dibuatkan', !!dm.last().playerCodes[npc.id]);
  const npcCode = dm.last().playerCodes[npc.id];

  // ===== Arsip =====
  const npcSock = await t.as(npcCode);
  await dm.emit2('encCreate', { name: 'Uji Arsip' });
  const enc = dm.last().encounters.find((e) => e.name === 'Uji Arsip');
  check('encounter baru berisi karakter itu', enc.participants.some((p) => p.ref_id === npc.id));
  await dm.emit2('charArchive', { id: npc.id, archived: true });
  const arch = chars().find((c) => c.id === npc.id);
  check('karakter diarsipkan', arch.archived === 1);
  check('keluar dari semua giliran', !dm.last().encounters.some((e) => e.participants.some((p) => p.kind === 'char' && p.ref_id === npc.id)));
  check('kode login karakter arsip ditolak', (await t.login(npcCode)).status !== 200);
  check('sesi lama karakter arsip tidak bisa beraksi', /Sesi tidak berlaku/.test(await err(npcSock, 'adjust', { charId: npc.id, hp: -1 })));
  check('karakter arsip tidak bisa ditambahkan ke encounter', /arsip/i.test(await err(dm, 'encAddChar', { id: enc.id, charId: npc.id })));
  await dm.emit2('encCreate', { name: 'Uji Arsip 2' });
  check('encounter baru tidak memasukkan karakter arsip', !dm.last().encounters.find((e) => e.name === 'Uji Arsip 2').participants.some((p) => p.ref_id === npc.id));

  await dm.emit2('charArchive', { id: npc.id, archived: false });
  check('dipulihkan: ikut Penjelajahan lagi', chars().find((c) => c.id === npc.id).archived === 0 && inDefault(npc.id));
  check('dipulihkan: kode login berlaku lagi', (await t.login(npcCode)).status === 200);

  // ===== Hapus permanen =====
  check('hapus permanen ditolak kalau belum diarsipkan', /Arsipkan/.test(await err(dm, 'charDelete', { id: npc.id })));
  await dm.emit2('setItemQty', { charId: npc.id, item: 'Healing Herb', qty: 2 });
  await dm.emit2('charArchive', { id: npc.id, archived: true });
  await dm.emit2('charDelete', { id: npc.id });
  check('karakter terhapus', !chars().some((c) => c.id === npc.id));
  check('kode & inventori ikut terhapus', !dm.last().playerCodes[npc.id] && !dm.last().inventory[npc.id]);
  check('kode lama tidak bisa login', (await t.login(npcCode)).status !== 200);
  check('log hapus tercatat', dm.last().log.some((l) => l.action === 'Karakter dihapus permanen'));

  for (const name of ['Uji Arsip', 'Uji Arsip 2']) {
    const e = dm.last().encounters.find((x) => x.name === name);
    if (e) await dm.emit2('encDelete', { id: e.id });
  }
  play.close();
};
