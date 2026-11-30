// Kolaborasi realtime editor wiki (Yjs, collab.js): beberapa DM mengedit bersamaan, simpan & terbit otomatis,
// perubahan dari luar ikut ke editor, "Simpan versi" seluruh wiki + kembalikan per halaman / seluruhnya.
const { editor, wait } = require('./collab-client');

module.exports = async (t) => {
  const { check, codes, BASE } = t;
  const dm = await t.as(codes.DM);
  const cookie = async (code) => (await t.login(code)).cookie;
  const [dmC, dmC2, k1C] = [await cookie(codes.DM), await cookie(codes.DM), await cookie(codes.K1)];
  const req = async (url, c, body) => {
    const r = await fetch(`${BASE}${url}`, body === undefined ? { headers: { cookie: c } }
      : { method: 'POST', headers: { cookie: c, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  };
  const html = async (id) => (await req(`/api/wiki/${id}`, k1C)).html || '';
  const open = [];
  let row = null;
  try {
    const nw = await req('/api/wiki-new', dmC, { title: 'Kolab Uji' });
    for (let i = 0; i < 50 && !dm.last().wikiPages.some((p) => p.noteId === nw.id); i++) await new Promise((r) => setTimeout(r, 20));
    row = dm.last().wikiPages.find((p) => p.noteId === nw.id).id;
    await req('/api/wiki-save', dmC, { id: nw.id, title: 'Kolab Uji', body: 'Awal.', base: 0 });

    const pl = await editor(BASE, k1C, nw.id); open.push(pl);
    check('pemain tidak bisa membuka editor bersama', !!pl.error);
    const nope = await editor(BASE, dmC, 'tidak-ada'); open.push(nope);
    check('halaman tidak dikenal ditolak', nope.joined && !!nope.joined.error);

    const a = await editor(BASE, dmC, nw.id); open.push(a);
    const b = await editor(BASE, dmC2, nw.id); open.push(b);
    check('dua DM membuka dokumen yang sama', a.joined.ok && b.joined.ok && a.text.toString() === 'Awal.' && b.text.toString() === 'Awal.');

    a.text.insert(a.text.length, ' Dari A.');
    check('ketikan A langsung muncul di B', await wait(() => b.text.toString() === 'Awal. Dari A.'), b.text.toString());
    check('tersimpan & terbit otomatis (pemain melihat)', await wait(() => a.saved.length > 0) && (await wait(async () => false, 150), (await html(nw.id)).includes('Dari A.')));

    a.text.insert(0, 'X');
    b.text.insert(b.text.length, 'Y');
    check('ketikan bersamaan digabung sama di kedua sisi', await wait(() => a.text.toString() === b.text.toString() && a.text.toString() === 'XAwal. Dari A.Y'), `${a.text} | ${b.text}`);
    await wait(() => false, 150);
    check('isi gabungan terbit', (await html(nw.id)).includes('XAwal. Dari A.Y'));
    const src = await req(`/api/wiki-src/${nw.id}`, dmC);
    check('simpan otomatis tidak membuat versi baru', src.version === 1 && src.updatedBy === 'DM', JSON.stringify({ v: src.version, by: src.updatedBy }));

    // Perubahan dari luar editor (API lama) → editor yang terbuka ikut berubah.
    await req('/api/wiki-save', dmC, { id: nw.id, title: 'Kolab Uji', body: 'Diganti dari luar.', base: src.version });
    check('perubahan dari luar masuk ke editor yang terbuka', await wait(() => a.text.toString() === 'Diganti dari luar.' && b.text.toString() === 'Diganti dari luar.'), a.text.toString());

    // ===== Simpan versi seluruh wiki =====
    check('pemain tidak bisa menyimpan versi', (await req('/api/wiki-snapshot', k1C, { name: 'x' })).status === 403);
    a.set('Isi saat versi.');
    const sv = await req('/api/wiki-snapshot', dmC, { name: 'Versi Uji' }); // ketikan terakhir ikut (flush)
    check('Simpan versi', sv.ok && sv.count >= 1, JSON.stringify(sv));
    const list = (await req(`/api/wiki-snapshots?id=${nw.id}`, dmC)).versions;
    check('versi tercantum di riwayat halaman', list.some((v) => v.id === sv.id && v.name === 'Versi Uji'));
    check('isi halaman di versi itu', (await req(`/api/wiki-snapshot/${sv.id}/${nw.id}`, dmC)).body === 'Isi saat versi.');
    check('versi seluruh wiki tercantum', (await req('/api/wiki-snapshots', dmC)).versions.some((v) => v.id === sv.id && v.n >= 1));

    a.set('Sesudah versi, diubah.');
    await wait(() => false, 150);
    const rs = await req('/api/wiki-snapshot-restore', dmC, { sid: sv.id, id: nw.id });
    check('kembalikan halaman → editor & halaman terbit ikut', rs.ok && await wait(() => b.text.toString() === 'Isi saat versi.') && (await html(nw.id)).includes('Isi saat versi.'), JSON.stringify(rs));
    a.set('Diubah lagi.');
    await wait(() => false, 150);
    const ra = await req('/api/wiki-snapshot-restore', dmC, { sid: sv.id });
    check('kembalikan seluruh wiki', ra.ok && await wait(() => a.text.toString() === 'Isi saat versi.'), JSON.stringify(ra));

    // Judul & sambung ulang.
    check('ganti judul', (await req('/api/wiki-title', dmC, { id: nw.id, title: 'Kolab Uji Baru' })).title === 'Kolab Uji Baru' && (await req(`/api/wiki/${nw.id}`, k1C)).title === 'Kolab Uji Baru');
    a.close(); b.close();
    const c = await editor(BASE, dmC, nw.id); open.push(c);
    check('dibuka lagi: isi terakhir', c.text.toString() === 'Isi saat versi.', c.text.toString());
  } finally {
    for (const e of open) e.close();
    if (row) await dm.emit2('defDelete', { kind: 'wiki', id: row });
  }
};
