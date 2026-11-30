// Simpan draf: tulisan tersimpan di server tapi BELUM terbit (pemain tetap melihat versi terakhir). Terbit = draf terhapus.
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
  let row = null;
  try {
    const nw = await req('/api/wiki-new', dmC, { title: 'Draf Uji' });
    for (let i = 0; i < 50 && !dm.last().wikiPages.some((p) => p.noteId === nw.id); i++) await new Promise((r) => setTimeout(r, 20));
    row = dm.last().wikiPages.find((p) => p.noteId === nw.id).id;
    await req('/api/wiki-save', dmC, { id: nw.id, title: 'Draf Uji', body: 'ISI-TERBIT', base: 0 });

    check('pemain tidak bisa menyimpan draf', (await req('/api/wiki-draft', k1C, { id: nw.id, body: 'x', base: 1 })).status === 403);
    const d = await req('/api/wiki-draft', dmC, { id: nw.id, title: 'Draf Uji (baru)', body: 'ISI-DRAF', base: 1 });
    check('simpan draf', d.ok && d.draft.body === 'ISI-DRAF' && d.draft.base === 1 && d.draft.author, JSON.stringify(d));
    const pg = await req(`/api/wiki/${nw.id}`, k1C);
    check('pemain tetap melihat versi terbit', pg.html.includes('ISI-TERBIT') && !pg.html.includes('ISI-DRAF') && pg.title === 'Draf Uji');
    const src = await req(`/api/wiki-src/${nw.id}`, dmC);
    check('editor: isi terbit + draf terpisah', src.body === 'ISI-TERBIT' && src.version === 1 && src.draft && src.draft.body === 'ISI-DRAF' && src.draft.title === 'Draf Uji (baru)');
    check('draf ditimpa (satu per halaman)', (await req('/api/wiki-draft', dmC, { id: nw.id, title: 'Draf Uji', body: 'ISI-DRAF-2', base: 1 })).draft.body === 'ISI-DRAF-2');
    check('riwayat tidak bertambah karena draf', (await req(`/api/wiki-history/${nw.id}`, dmC)).versions.length === 1);

    const sv = await req('/api/wiki-save', dmC, { id: nw.id, title: 'Draf Uji', body: 'ISI-DRAF-2', base: 1 });
    check('terbit → draf hilang', sv.ok && (await req(`/api/wiki-src/${nw.id}`, dmC)).draft === null && (await req(`/api/wiki/${nw.id}`, k1C)).html.includes('ISI-DRAF-2'));

    await req('/api/wiki-draft', dmC, { id: nw.id, title: 'Draf Uji', body: 'DRAF-LAMA', base: 2 });
    await req('/api/wiki-save', dmC, { id: nw.id, title: 'Draf Uji', body: 'TERBIT-ORANG-LAIN', base: 2 });
    check('terbit oleh orang lain juga menghapus draf (satu draf per halaman)', (await req(`/api/wiki-src/${nw.id}`, dmC)).draft === null);
    await req('/api/wiki-draft', dmC, { id: nw.id, title: 'Draf Uji', body: 'DRAF-BASI', base: 1 });
    check('draf dari versi lama terlihat (base ≠ versi)', (await req(`/api/wiki-src/${nw.id}`, dmC)).draft.base === 1);
    check('buang draf', (await req('/api/wiki-draft-delete', dmC, { id: nw.id })).ok && (await req(`/api/wiki-src/${nw.id}`, dmC)).draft === null);
  } finally {
    if (row) await dm.emit2('defDelete', { kind: 'wiki', id: row });
  }
};
