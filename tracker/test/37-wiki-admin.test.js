// TODO 9 tahap B4 — Admin membuka & mengedit wiki per dunia (dari /admin → /wiki?dunia=N).
module.exports = async (t) => {
  const { check, codes, BASE } = t;
  const dm = await t.as(codes.DM);
  const worldId = dm.last().campaign.world.id;
  const login = await t.login(codes.Admin);
  const adminC = login.cookie;
  const req = async (url, c, body) => {
    const r = await fetch(`${BASE}${url}`, body === undefined ? { headers: { cookie: c }, redirect: 'manual' }
      : { method: 'POST', headers: { cookie: c, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, headers: r.headers, ...(await r.json().catch(() => ({}))) };
  };
  const made = [];
  try {
    check('Admin tanpa dunia: wiki kosong', (await req('/api/wiki', adminC)).world === null);
    check('Admin tanpa dunia tidak bisa mengedit', (await req('/api/wiki-new', adminC, { title: 'X' })).status === 404);
    const pick = await req(`/wiki?dunia=${worldId}`, adminC);
    const set = (pick.headers.get('set-cookie') || '').split(';')[0];
    check('/wiki?dunia=N memilih dunia (cookie) lalu pindah ke /wiki', pick.status === 302 && /^wikiw=\d+$/.test(set));
    const c = `${adminC}; ${set}`;
    check('pemain tidak bisa memilih dunia lewat ?dunia', !((await req(`/wiki?dunia=${worldId}`, (await t.login(codes.K1)).cookie)).headers.get('set-cookie') || '').includes('wikiw'));
    check('dunia tak dikenal diabaikan', !((await req('/wiki?dunia=99999', adminC)).headers.get('set-cookie') || '').includes('wikiw'));

    // Note khusus campaign terlihat Admin (semua campaign di dunia itu).
    const camp = dm.last().campaign.id;
    const only = await dm.emit2('defSave', { kind: 'wiki', values: { title: 'Khusus Campaign', campaignId: String(camp) } });
    made.push(only.data.id);
    const tree = await req('/api/wiki', c);
    const flat = (nodes) => nodes.flatMap((n) => (n.id ? [n, ...flat(n.children || [])] : flat(n.children || [])));
    check('Admin melihat wiki dunia + note khusus campaign', tree.role === 'Admin' && !!tree.world && flat(tree.tree[0].children).some((n) => n.title === 'Khusus Campaign'));

    // Edit.
    const nw = await req('/api/wiki-new', c, { title: 'Halaman Admin' });
    check('Admin membuat halaman', nw.ok, JSON.stringify(nw));
    const sv = await req('/api/wiki-save', c, { id: nw.id, title: 'Halaman Admin', body: '# Dari Admin\nISI-ADMIN', base: 0 });
    check('Admin menyimpan; riwayat atas nama Admin', sv.ok && (await req(`/api/wiki-history/${nw.id}`, c)).versions[0].author === 'Admin');
    const dmC = (await t.login(codes.DM)).cookie;
    check('DM melihat halaman buatan Admin', (await req(`/api/wiki/${nw.id}`, dmC)).html.includes('ISI-ADMIN'));
    for (let i = 0; i < 50 && !dm.last().wikiPages.some((p) => p.noteId === nw.id); i++) await new Promise((r) => setTimeout(r, 20));
    made.push(dm.last().wikiPages.find((p) => p.noteId === nw.id).id);
    check('Admin: halaman wiki tanpa daftar karakter / tombol buka', (await req(`/api/wiki/${nw.id}`, c)).chars === undefined);

    // Admin tidak punya dashboard DM: halaman data tidak boleh menawarkan link /dm (dulu: /dm ↔ /pemain tanpa henti).
    const toDm = (p) => String(p.editUrl || '').startsWith('/dm') || String(p.html || '').includes('href="/dm');
    const bad = [];
    for (const id of ['class', 'skill', 'item', 'status', 'bestiary', 'karakter', 'karakter-K1']) {
      const p = await req(`/api/wiki/${id}`, c);
      if (!p.html || toDm(p)) bad.push(id);
    }
    check('Admin: Kompendium tanpa link ke dashboard DM', !bad.length, bad.join(', '));
    check('DM: Kompendium tetap punya link edit ke dashboard', toDm(await req('/api/wiki/item', dmC)) && toDm(await req('/api/wiki/status', dmC)));

    // Komentar & bookmark.
    const cm = await req('/api/wiki-comment', c, { page: nw.id, section: '', kind: 'umum', body: 'KOMENTAR-ADMIN' });
    check('Admin berkomentar', cm.ok && JSON.stringify(await req(`/api/wiki-panel?page=${nw.id}`, dmC)).includes('KOMENTAR-ADMIN'));
    check('Admin tidak bisa menyematkan (tanpa campaign)', (await req('/api/wiki-bookmark', c, { page: nw.id, kind: 'pin', on: true })).status === 400
      && (await req(`/api/wiki-panel?page=${nw.id}`, c)).canPin === false);
    check('Admin bisa favorit', (await req('/api/wiki-bookmark', c, { page: nw.id, kind: 'fav', on: true })).ok);
  } finally {
    for (const id of made) await dm.emit2('defDelete', { kind: 'wiki', id });
  }
};
