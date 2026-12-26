// Multi-campaign: format kode, Admin, DM membuat campaign, data antar-campaign terpisah, arsip campaign.
module.exports = async (t) => {
  const { codes, check, BASE } = t;
  const get = (url, cookie) => fetch(`${BASE}${url}`, { headers: cookie ? { cookie } : {} });

  // ===== Format kode =====
  check('kode Admin = A + 5', /^A[A-Z0-9]{5}$/.test(codes.Admin || ''));
  check('kode DM = D + 5', /^D[A-Z0-9]{5}$/.test(codes.DM));
  check('kode Pemain = P + 5', /^P[A-Z0-9]{5}$/.test(codes.K1));
  check('tanpa huruf mirip (I, L, O, 0, 1)', ![codes.Admin, codes.DM, codes.K1].some((c) => /[ILO01]/.test(c.slice(1))));
  check('kode huruf kecil + spasi tetap bisa', (await t.login(` ${codes.K1.toLowerCase().replace(/^(..)/, '$1 ')} `)).status === 200);

  // ===== Admin =====
  const adm = await t.as(codes.Admin);
  const A = () => adm.last();
  check('Admin dapat daftar campaign', A().role === 'Admin' && A().campaigns.some((c) => c.name === 'DnD S0' && c.dmCodes.includes(codes.DM)));
  check('Admin tidak bisa aksi DM campaign', !!(await adm.emit2('charAdd', { charName: 'X', cls: 'Warrior' })).error);
  const lgA = await t.login(codes.Admin);
  check('login Admin → peran Admin', lgA.body.role === 'Admin');
  // TODO 9 B4: Admin membuka wiki per dunia (pilih dari /admin); tanpa dunia terpilih = kosong.
  const awr = await get('/api/wiki', lgA.cookie);
  const aw = await awr.json();
  check('Admin tanpa dunia terpilih: wiki kosong', awr.status === 200 && aw.world === null && aw.tree[0].children.length === 0, JSON.stringify(aw).slice(0, 200));

  // ===== DM membuat campaign baru =====
  const dm1 = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  check('pemain tidak bisa membuat campaign', !!(await p1.emit2('campaignCreate', { name: 'Iseng' })).error);
  const made = await dm1.emit2('campaignCreate', { name: 'Kampanye B', world: 'new', worldName: 'Dunia B' });
  const codeB = made.data && made.data.code;
  check('DM membuat campaign → kode DM baru', made.ok && /^D[A-Z0-9]{5}$/.test(codeB || ''));
  await new Promise((r) => setTimeout(r, 100));
  check('campaign baru muncul di Admin', A().campaigns.some((c) => c.name === 'Kampanye B' && c.dmCodes.includes(codeB)));

  const dm2 = await t.as(codeB);
  const D2 = () => dm2.last();
  check('DM baru masuk campaign B', D2().campaign.name === 'Kampanye B' && D2().characters.length === 0);
  check('campaign B punya "Penjelajahan" sendiri', D2().encounters.length === 1 && D2().encounters[0].name === 'Penjelajahan');
  check('campaign B tidak melihat log/kode campaign A', !JSON.stringify(D2()).includes(codes.K1) && !D2().log.some((l) => l.action === 'Karakter baru'));

  await dm2.emit2('charAdd', { charName: 'Bea', cls: 'Warrior' });
  const bea = D2().characters.find((c) => c.char_name === 'Bea');
  const beaCode = D2().playerCodes[bea.id];
  check('DM B menambah karakter + kode P', !!bea && /^P[A-Z0-9]{5}$/.test(beaCode || ''));
  await new Promise((r) => setTimeout(r, 100));
  check('karakter B tidak muncul di DM A', !dm1.last().characters.some((c) => c.id === bea.id) && !(bea.id in dm1.last().playerCodes));

  // ===== Data campaign lain tidak bisa disentuh =====
  check('DM B tidak bisa ubah HP karakter A', (await dm2.emit2('adjust', { charId: 'K1', stat: 'hp', value: -5 })).error === 'Karakter tidak ditemukan.');
  check('DM B tidak bisa pasang status ke karakter A', !!(await dm2.emit2('statusAdd', { target: 'char', id: 'K1', status: 'Stun' })).error);
  check('DM B tidak bisa atur item karakter A', !!(await dm2.emit2('setItemQty', { charId: 'K1', item: 'Bom', qty: 1 })).error);
  check('DM B tidak bisa arsipkan karakter A', !!(await dm2.emit2('charArchive', { id: 'K1' })).error);
  await dm1.emit2('enemyAdd', { name: 'Serigala A', hpMax: 10 });
  const wolf = dm1.last().enemies.find((e) => e.name === 'Serigala A');
  check('DM B tidak melihat musuh A', !D2().enemies.some((e) => e.id === wolf.id));
  check('DM B tidak bisa ubah musuh A', !!(await dm2.emit2('enemyAdjust', { id: wolf.id, stat: 'hp', value: -3 })).error);
  check('DM B tidak bisa hapus musuh A', !!(await dm2.emit2('enemyRemove', { id: wolf.id })).error && dm1.last().enemies.some((e) => e.id === wolf.id));
  const encA = dm1.last().encounters[0];
  check('DM B tidak bisa memulai encounter A', !!(await dm2.emit2('encStart', { id: encA.id })).error);
  check('DM B tidak bisa ubah inisiatif peserta A', !!(await dm2.emit2('encSetInitiative', { partId: encA.participants[0].id, initiative: 5 })).error);
  check('DM B tidak bisa memindah musuh A', !!(await dm2.emit2('enemyMove', { id: wolf.id, encounterId: D2().encounters[0].id })).error);
  check('pemain A tidak bisa ubah karakter B', !!(await p1.emit2('adjust', { charId: bea.id, stat: 'hp', value: -1 })).error);
  check('Hapus semua log B tidak menghapus log A', (await dm2.emit2('logRemove', { all: true })).ok && dm1.last().log.length > 0);
  await dm1.emit2('enemyRemove', { id: wolf.id });

  // ===== Pemain campaign B =====
  const pb = await t.as(beaCode);
  check('pemain B melihat karakternya + nama campaign', pb.last().character.id === bea.id && pb.last().campaign.name === 'Kampanye B');
  const lb = await t.login(beaCode);
  const tree = await (await get('/api/wiki', lb.cookie)).json();
  check('campaign B belum punya wiki (wiki DnD S0 tidak bocor): hanya panduan', tree.tree[0].children.length === 1 && tree.tree[0].children[0].id === 'panduan');
  check('note wiki A tidak bisa dibuka dari B', (await get('/api/wiki/contoh-aturan', lb.cookie)).status === 404);
  check('/api/me menyebut campaign', (await (await get('/api/me', lb.cookie)).json()).campaign === 'Kampanye B');
  check('dunia baru: daftar item & status kosong (tidak mewarisi dunia A)', !pb.last().rules.items.length && !D2().rules.statuses.length);

  // Campaign lanjutan di dunia yang SAMA: berbagi wiki & data master, data sesi tetap terpisah.
  const madeC = await dm1.emit2('campaignCreate', { name: 'One-shot A2' });
  const dm3 = await t.as(madeC.data.code);
  check('campaign baru bawaan = dunia DM pembuatnya', dm3.last().campaign.world.id === dm1.last().campaign.world.id);
  check('dunia sama → item sama', dm3.last().rules.items.length === dm1.last().rules.items.length && dm3.last().rules.items.length > 0);
  check('dunia sama → wiki sama', (await (await get('/api/wiki', (await t.login(madeC.data.code)).cookie)).json()).tree[0].children.length > 0);
  check('dunia sama, data sesi tetap terpisah', !dm3.last().characters.length);
  check('DM tidak bisa memilih dunia lain', !!(await dm2.emit2('campaignCreate', { name: 'Nyusup', world: dm1.last().campaign.world.id })).error);

  // ===== Ubah campaign =====
  await dm2.emit2('campaignEdit', { name: 'Kampanye Bulan', currencyName: 'Koin', currencyShort: 'K' });
  check('DM ganti nama & mata uang campaign-nya', D2().campaign.name === 'Kampanye Bulan' && D2().campaign.currencyName === 'Koin');
  check('nama campaign A tidak ikut berubah', dm1.last().campaign.name === 'DnD S0');
  check('DM tidak bisa mengarsipkan campaign', !!(await dm2.emit2('campaignEdit', { archived: true })).error);
  const idB = D2().campaign.id;

  // ===== Admin: kode DM & arsip =====
  // Login salah di bawah (3×) + sisa uji sebelumnya bisa melewati batas uji (5 salah / 1,5 detik) → tunggu jendelanya habis.
  await new Promise((r) => setTimeout(r, 1600));
  const add = await adm.emit2('dmCodeAdd', { id: idB });
  const codeB2 = add.data && add.data.code;
  check('Admin membuat kode DM tambahan', /^D[A-Z0-9]{5}$/.test(codeB2 || '') && (await t.login(codeB2)).body.role === 'DM');
  const nameOf = () => A().campaigns.find((c) => c.id === idB).dmNames[codeB2];
  check('nama kode DM: awalnya kosong, Admin memberi nama', nameOf() === '' && (await adm.emit2('dmCodeName', { code: codeB2, name: '  Bu   Dina ' })).ok && nameOf() === 'Bu Dina');
  check('nama kode DM hanya oleh Admin, maks. 40 huruf, bukan kode pemain', !!(await dm2.emit2('dmCodeName', { code: codeB2, name: 'X' })).error && !!(await adm.emit2('dmCodeName', { code: codeB2, name: 'x'.repeat(41) })).error && !!(await adm.emit2('dmCodeName', { code: beaCode, name: 'X' })).error && nameOf() === 'Bu Dina');
  check('Admin mencabut kode DM tambahan', (await adm.emit2('dmCodeRemove', { code: codeB2 })).ok && (await t.login(codeB2)).status === 401);
  check('kode DM terakhir tidak bisa dicabut', !!(await adm.emit2('dmCodeRemove', { code: codeB })).error);
  await adm.emit2('campaignEdit', { id: idB, archived: true });
  check('campaign diarsipkan → kode DM & pemain B ditolak', (await t.login(codeB)).status === 401 && (await t.login(beaCode)).status === 401);
  check('campaign A tetap bisa dipakai', (await t.login(codes.K1)).status === 200);
  await adm.emit2('campaignEdit', { id: idB, archived: false });
  check('campaign dipulihkan → kode berlaku lagi', (await t.login(beaCode)).status === 200);
};
