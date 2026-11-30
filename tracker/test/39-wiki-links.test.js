// Tautan ala Obsidian: backlink "Ditautkan dari" (disaring per penonton), tujuan [[link]] (Ctrl+klik di editor),
// link ke halaman yang belum ada → DM bisa membuatnya (data-new), pemain teks biasa.
module.exports = async (t) => {
  const { check, codes, BASE } = t;
  const dm = await t.as(codes.DM);
  const cookie = async (code) => (await t.login(code)).cookie;
  const [dmC, k1C] = [await cookie(codes.DM), await cookie(codes.K1)];
  const req = async (url, c, body) => {
    const r = await fetch(`${BASE}${url}`, body === undefined ? { headers: { cookie: c } }
      : { method: 'POST', headers: { cookie: c, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  };
  const rows = [];
  const make = async (title, body) => {
    const nw = await req('/api/wiki-new', dmC, { title });
    await req('/api/wiki-save', dmC, { id: nw.id, title, body, base: 0 });
    for (let i = 0; i < 50 && !dm.last().wikiPages.some((p) => p.noteId === nw.id); i++) await new Promise((r) => setTimeout(r, 20));
    rows.push(dm.last().wikiPages.find((p) => p.noteId === nw.id).id);
    return nw.id;
  };
  try {
    const target = await make('Tujuan Uji', '# Tujuan\nIsi tujuan.');
    const open = await make('Sumber Umum', 'Lihat [[Tujuan Uji]] dan [[halaman:Tujuan Uji#Tujuan|bagian]].');
    const secret = await make('Sumber Rahasia', 'Biasa.\n:::dm\nRahasia ke [[Tujuan Uji]]\n:::');
    await make('Tanpa Link', 'Tidak menautkan apa pun.');

    const bd = (await req(`/api/wiki-backlinks/${target}`, dmC)).pages.map((p) => p.id).sort();
    check('backlink DM: kedua sumber', JSON.stringify(bd) === JSON.stringify([open, secret].sort()), JSON.stringify(bd));
    const bp = (await req(`/api/wiki-backlinks/${target}`, k1C)).pages;
    check('backlink pemain: link di blok :::dm tidak dihitung', bp.length === 1 && bp[0].id === open && bp[0].title === 'Sumber Umum', JSON.stringify(bp));
    check('backlink halaman tanpa tautan: kosong', (await req(`/api/wiki-backlinks/${open}`, dmC)).pages.length === 0);
    check('backlink tanpa login: 401', (await req(`/api/wiki-backlinks/${target}`, '')).status === 401);

    const rs = await req(`/api/wiki-resolve?ref=${encodeURIComponent('Tujuan Uji')}`, k1C);
    check('resolve [[Tujuan Uji]]', rs.status === 200 && rs.href === target, JSON.stringify(rs));
    check('resolve dengan bagian', (await req(`/api/wiki-resolve?ref=${encodeURIComponent('halaman:Tujuan Uji#Tujuan')}`, dmC)).href === `${target}/Tujuan`);
    check('resolve tidak ada → 404', (await req('/api/wiki-resolve?ref=Tidak%20Ada%20Sama%20Sekali', dmC)).status === 404);

    const body = 'Ke [[Halaman Belum Ada]] dan [[status:Tidak Ada]] dan [[Belum Ada#Bagian|teks]].';
    await req('/api/wiki-save', dmC, { id: open, title: 'Sumber Umum', body, base: 1 });
    const dp = await req(`/api/wiki/${open}`, dmC);
    check('DM: link halaman belum ada → data-new (bisa dibuat)', dp.html.includes('data-new="Halaman Belum Ada"') && dp.html.includes('data-new="Belum Ada"'), dp.html);
    check('DM: link jenis lain (status) tidak bisa dibuat', !dp.html.includes('data-new="Tidak Ada"'));
    const pp = await req(`/api/wiki/${open}`, k1C);
    check('pemain: tanpa data-new, teks biasa', !pp.html.includes('data-new') && pp.html.includes('Halaman Belum Ada'));
  } finally {
    for (const id of rows) await dm.emit2('defDelete', { kind: 'wiki', id });
  }
};
