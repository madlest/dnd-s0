// TODO 6 — Wiki per dunia: note milik dunia / khusus campaign, visibilitas note (semua/terkunci/dm), blok :::dm &
// :::terkunci di note HackMD, lore tracker {{lore:Nama}}, buka per karakter / campaign / seluruh dunia.
module.exports = async (t) => {
  const { check, codes, BASE, WIKI } = t;
  const origin = WIKI.url;
  const dm = await t.as(codes.DM);
  const D = () => dm.last();
  const cookie = async (code) => (await t.login(code)).cookie;
  const [dmC, k1C, k2C] = [await cookie(codes.DM), await cookie(codes.K1), await cookie(codes.K2)];
  const get = async (url, c) => { const r = await fetch(`${BASE}${url}`, { headers: { cookie: c } }); return { status: r.status, ...(await r.json()) }; };
  const flat = (nodes) => nodes.flatMap((n) => (n.id ? [n, ...flat(n.children || [])] : flat(n.children || [])));
  const ids = (tree) => flat(tree[0].children).map((n) => n.id);
  const unlock = (c, body) => fetch(`${BASE}/api/wiki-unlock`, { method: 'POST', headers: { cookie: c, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  Object.assign(WIKI.notes, {
    '@tim/Dunia': [
      '# Dunia', 'Umum terlihat.',
      ':::dm', 'RAHASIA-DM-BLOK', '## Judul DM', ':::info', 'dalam', ':::', '```', ':::', 'KODE-DALAM-DM', '```', ':::',
      'Setelah blok DM.',
      ':::terkunci Kota Hilang', '## Kota Hilang', 'RAHASIA-KOTA', ':::',
      ':::terkunci', 'TANPA-NAMA', ':::',
      '{{lore:Ramalan}}', '{{lore:Catatan Raja}}', '{{lore:Peta Umum}}', '{{lore:Tidak Ada}}',
      'Akhir.',
    ].join('\n'),
    '@tim/Terkunci': '# Terkunci\nRAHASIA-NOTE-TERKUNCI',
    '@tim/KhususDM': '# Khusus DM\nRAHASIA-NOTE-DM',
    '@tim/Oneshot': '# Oneshot\nISI-ONESHOT',
  });
  const save = async (kind, values, id) => {
    const r = await dm.emit2('defSave', { kind, values, id });
    if (r.error) throw new Error(`${kind}: ${r.error}`);
    return r.data.id;
  };
  const made = { wiki: [], lore: [] };
  try {
    made.wiki.push(await save('wiki', { title: 'Dunia', linksText: `${origin}/@tim/Dunia`, folder: 'Lore', sort: 10 }));
    made.wiki.push(await save('wiki', { title: 'Terkunci', linksText: `${origin}/@tim/Terkunci`, folder: 'Lore', sort: 11, visibility: 'terkunci' }));
    made.wiki.push(await save('wiki', { title: 'Khusus DM', linksText: `${origin}/@tim/KhususDM`, folder: 'Lore', sort: 12, visibility: 'dm' }));
    made.lore.push(await save('lore', { name: 'Ramalan', body: 'RAHASIA-RAMALAN\n## Bait', visibility: 'terkunci' }));
    made.lore.push(await save('lore', { name: 'Catatan Raja', body: 'RAHASIA-RAJA', visibility: 'dm' }));
    made.lore.push(await save('lore', { name: 'Peta Umum', body: 'PETA-TERBUKA', visibility: 'semua' }));
    check('lore dobel ditolak', !!(await dm.emit2('defSave', { kind: 'lore', values: { name: 'ramalan', body: 'x' } })).error);
    check('DM: wikiPages, wikiLore & campaign dunia di state', D().wikiPages.some((p) => p.title === 'Khusus DM') && D().wikiLore.length >= 3 && D().worldCampaigns.length >= 1);

    // ===== Visibilitas note =====
    const pTree = (await get('/api/wiki', k1C)).tree;
    check('note DM tidak ada di menu pemain', !ids(pTree).includes('tim~KhususDM') && ids((await get('/api/wiki', dmC)).tree).includes('tim~KhususDM'));
    check('note DM: pemain 404, DM bisa', (await get('/api/wiki/tim~KhususDM', k1C)).status === 404 && (await get('/api/wiki/tim~KhususDM', dmC)).html.includes('RAHASIA-NOTE-DM'));
    const lockedNode = flat(pTree[0].children).find((n) => n.id === 'tim~Terkunci');
    check('note terkunci: judul terlihat + tanda terkunci', lockedNode && lockedNode.locked === true);
    const lp = await get('/api/wiki/tim~Terkunci', k1C);
    check('note terkunci: isi "???" (tidak diambil)', lp.locked && lp.html.includes('???') && !lp.html.includes('RAHASIA-NOTE-TERKUNCI'));
    const pIdx = JSON.stringify((await get('/api/wiki-index', k1C)).pages);
    check('indeks pemain: tanpa note DM / note terkunci / blok rahasia', !/RAHASIA/.test(pIdx) && !pIdx.includes('KODE-DALAM-DM') && !pIdx.includes('Judul DM'), pIdx.slice(0, 300));
    check('indeks DM: semua bisa dicari', /RAHASIA-NOTE-DM/.test(JSON.stringify((await get('/api/wiki-index', dmC)).pages)));

    // ===== Blok di note HackMD =====
    const pp = await get('/api/wiki/tim~Dunia', k1C);
    check('blok :::dm dibuang untuk pemain (termasuk ::: & kode di dalamnya)', !pp.html.includes('RAHASIA-DM-BLOK') && !pp.html.includes('KODE-DALAM-DM') && !pp.html.includes('Judul DM') && pp.html.includes('Setelah blok DM.'), pp.html);
    check('blok :::terkunci → "???" untuk pemain, judul di dalamnya tidak masuk daftar isi', !pp.html.includes('RAHASIA-KOTA') && pp.html.includes('wiki-locked') && !pp.toc.some((x) => x.text === 'Kota Hilang'));
    check('blok terkunci tanpa nama tetap tersembunyi', !pp.html.includes('TANPA-NAMA'));
    check('lore terkunci "???", lore DM hilang, lore semua tampil, lore tak dikenal hilang', !pp.html.includes('RAHASIA-RAMALAN') && !pp.html.includes('RAHASIA-RAJA')
      && pp.html.includes('PETA-TERBUKA') && !pp.html.includes('Tidak Ada') && pp.html.includes('Akhir.'));
    check('pemain tidak dapat daftar kunci', pp.locks === undefined && pp.chars === undefined);
    const dp = await get('/api/wiki/tim~Dunia', dmC);
    check('DM melihat blok DM & terkunci (diberi tanda)', dp.html.includes('box-dm') && dp.html.includes('RAHASIA-DM-BLOK') && dp.html.includes('data-lock="Kota Hilang"') && dp.html.includes('RAHASIA-KOTA'));
    check('DM melihat lore (terkunci/DM) + ⚠ lore tak dikenal', dp.html.includes('RAHASIA-RAMALAN') && dp.html.includes('RAHASIA-RAJA') && dp.unresolved.includes('lore:Tidak Ada'));
    check('DM dapat daftar kunci + karakter campaign', ['Kota Hilang', 'Ramalan'].every((n) => dp.locks.some((l) => l.name === n && !l.world && !l.campaign)) && dp.chars.some((c) => c.id === 'K1'));

    // ===== Buka =====
    check('pemain tidak bisa membuka', (await unlock(k1C, { lock: 'Kota Hilang', scope: 'campaign' })).status === 401
      || !!(await (await t.as(codes.K1)).emit2('wikiUnlock', { lock: 'Kota Hilang', scope: 'campaign' })).error);
    check('pemain tidak bisa lewat socket', !!(await (await t.as(codes.K1)).emit2('wikiUnlock', { lock: 'Kota Hilang' })).error);
    const r1 = await unlock(dmC, { lock: 'kota  hilang', scope: 'char', charId: 'K1' });
    check('DM membuka untuk satu karakter (HTTP, nama tidak peka huruf/spasi)', r1.status === 200, String(r1.status));
    check('K1 melihat, K2 belum', (await get('/api/wiki/tim~Dunia', k1C)).html.includes('RAHASIA-KOTA') && !(await get('/api/wiki/tim~Dunia', k2C)).html.includes('RAHASIA-KOTA'));
    check('bagian terbuka ditandai + masuk daftar isi', (await get('/api/wiki/tim~Dunia', k1C)).html.includes('box-open') && (await get('/api/wiki/tim~Dunia', k1C)).toc.some((x) => x.text === 'Kota Hilang'));
    check('log riwayat pemain', D().log.some((l) => l.char_id === 'K1' && /Terbuka · Lore wiki: kota hilang/i.test(l.action)));
    await dm.emit2('wikiUnlock', { lock: 'Ramalan', scope: 'campaign' });
    check('buka untuk campaign → semua karakter campaign', (await get('/api/wiki/tim~Dunia', k2C)).html.includes('RAHASIA-RAMALAN'));
    check('keadaan buka di state DM', D().wikiUnlocks['k:ramalan'] && D().wikiUnlocks['k:ramalan'].campaign === true);
    check('note terkunci tidak bisa dibuka dengan nama blok (harus page)', (await dm.emit2('wikiUnlock', { page: 'tim~Dunia' })).error);
    await dm.emit2('wikiUnlock', { page: 'tim~Terkunci', scope: 'char', charId: 'K2' });
    check('note terkunci dibuka untuk K2', (await get('/api/wiki/tim~Terkunci', k2C)).html.includes('RAHASIA-NOTE-TERKUNCI') && (await get('/api/wiki/tim~Terkunci', k1C)).locked);

    // Ganti nama lore → yang sudah dibuka ikut.
    await save('lore', { name: 'Ramalan Tua' }, made.lore[0]);
    WIKI.notes['@tim/Dunia'] = WIKI.notes['@tim/Dunia'].replace('{{lore:Ramalan}}', '{{lore:Ramalan Tua}}');
    check('ganti nama lore: tetap terbuka', (await get('/api/wiki/tim~Dunia', k2C)).html.includes('RAHASIA-RAMALAN'));
    await dm.emit2('wikiUnlock', { lock: 'Ramalan Tua', scope: 'campaign', unlock: false });
    check('kunci lagi', !(await get('/api/wiki/tim~Dunia', k2C)).html.includes('RAHASIA-RAMALAN'));

    // ===== Campaign lain di dunia yang sama =====
    const madeB = await dm.emit2('campaignCreate', { name: 'Uji Wiki Dunia' });
    const dmB = await t.as(madeB.data.code);
    await dmB.emit2('charAdd', { charName: 'Zed', cls: 'Warrior' });
    const zed = dmB.last().characters.find((c) => c.char_name === 'Zed');
    const zedC = zed && await cookie(dmB.last().playerCodes[zed.id]);
    check('campaign lain di dunia sama: karakter + kode', !!zedC);
    made.wiki.push(await save('wiki', { title: 'Oneshot', linksText: `${origin}/@tim/Oneshot`, campaignId: dmB.last().campaign.id }));
    check('note khusus campaign: tidak terlihat campaign lain', !ids((await get('/api/wiki', k1C)).tree).includes('tim~Oneshot') && (await get('/api/wiki/tim~Oneshot', k1C)).status === 404);
    check('note khusus campaign: terlihat campaign itu', ids((await get('/api/wiki', zedC)).tree).includes('tim~Oneshot') && (await get('/api/wiki/tim~Oneshot', zedC)).html.includes('ISI-ONESHOT'));
    check('DM campaign lain tidak bisa membuka note campaign lain', !!(await dm.emit2('wikiUnlock', { page: 'tim~Oneshot' })).error);
    check('buka per karakter campaign A tidak berlaku di campaign B', !(await get('/api/wiki/tim~Dunia', zedC)).html.includes('RAHASIA-KOTA'));
    check('DM tidak bisa membuka untuk karakter campaign lain', !!(await dm.emit2('wikiUnlock', { lock: 'Kota Hilang', scope: 'char', charId: zed.id })).error);
    await dm.emit2('wikiUnlock', { lock: 'Kota Hilang', scope: 'world' });
    check('buka seluruh dunia → campaign lain juga', (await get('/api/wiki/tim~Dunia', zedC)).html.includes('RAHASIA-KOTA') && (await get('/api/wiki/tim~Dunia', k2C)).html.includes('RAHASIA-KOTA'));
    check('log seluruh dunia sampai ke campaign lain', dmB.last().log.some((l) => /Kota Hilang/.test(l.action)));
    await dm.emit2('wikiUnlock', { lock: 'Kota Hilang', scope: 'world', unlock: false });
    check('kunci lagi seluruh dunia (per karakter tetap)', !(await get('/api/wiki/tim~Dunia', zedC)).html.includes('RAHASIA-KOTA') && (await get('/api/wiki/tim~Dunia', k1C)).html.includes('RAHASIA-KOTA'));

    // ===== Dunia lain tidak melihat apa pun =====
    const other = await dm.emit2('campaignCreate', { name: 'Dunia Lain W', world: 'new', worldName: 'Dunia Uji Wiki' });
    const dmW = other.data && await t.as(other.data.code);
    if (dmW) {
      check('dunia lain: wiki kosong (hanya panduan)', (await get('/api/wiki', await cookie(other.data.code))).tree[0].children.map((x) => x.id).join() === 'panduan');
      check('dunia lain: tidak bisa menambah note ke dunia ini', !(dmW.last().wikiPages || []).length);
    } else check('campaign dunia baru dibuat', false, JSON.stringify(other));

    // ===== CSV =====
    const imp = await dm.emit2('defImport', { kind: 'wiki', rows: [{ Judul: 'Dunia (ubah)', Link: `${origin}/@tim/Dunia`, Urutan: '' }, { Judul: 'Salah', Link: 'bukan link' }] });
    check('impor CSV wiki: cocok dengan link, sel kosong = tetap, baris salah dilewati', imp.ok && imp.data.updated === 1 && imp.data.errors.length === 1
      && D().wikiPages.find((p) => p.noteId === 'tim~Dunia').title === 'Dunia (ubah)' && D().wikiPages.find((p) => p.noteId === 'tim~Dunia').sort === 10);
    const impL = await dm.emit2('defImport', { kind: 'lore', rows: [{ Nama: 'Lore CSV', Visibilitas: 'DM', Isi: 'x' }] });
    check('impor CSV lore', impL.ok && D().wikiLore.some((l) => l.name === 'Lore CSV' && l.visibility === 'dm'));
    const csvLore = D().wikiLore.find((l) => l.name === 'Lore CSV');
    if (csvLore) made.lore.push(csvLore.id);
  } finally {
    for (const id of made.wiki) await dm.emit2('defDelete', { kind: 'wiki', id });
    for (const id of made.lore) await dm.emit2('defDelete', { kind: 'lore', id });
  }
  check('hapus note & lore', !D().wikiPages.some((p) => p.noteId === 'tim~Dunia') && !D().wikiLore.some((l) => l.name === 'Peta Umum'));
};
