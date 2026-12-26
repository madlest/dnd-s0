// Editor wiki: pindah folder, hapus halaman (masuk "Baru dihapus"), pulihkan.
module.exports = async (t) => {
  const { codes, check, BASE } = t;
  const cookie = async (c) => (await t.login(c)).cookie;
  const [dmC, k1C] = [await cookie(codes.DM), await cookie(codes.K1)];
  const req = async (p, c, body) => {
    const r = await fetch(`${BASE}${p}`, { headers: { cookie: c, 'Content-Type': 'application/json' }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  };
  const nw = await req('/api/wiki-new', dmC, { title: 'Hapus Uji' });
  const src = () => req(`/api/wiki-src/${nw.id}`, dmC);
  await req('/api/wiki-save', dmC, { id: nw.id, title: 'Hapus Uji', body: 'Isi penting', base: (await src()).version });

  const mv = await req('/api/wiki-folder', dmC, { id: nw.id, folder: ' Uji Folder / Dalam ' });
  check('pindah ke folder baru (nama dirapikan)', mv.folder === 'Uji Folder/Dalam' && mv.folders.includes('Uji Folder/Dalam') && (await src()).folder === 'Uji Folder/Dalam', JSON.stringify(mv));
  check('isi & judul tidak ikut berubah', (await src()).body === 'Isi penting' && (await src()).title === 'Hapus Uji');
  check('pemain tidak bisa pindah / hapus / melihat yang dihapus', (await req('/api/wiki-folder', k1C, { id: nw.id, folder: 'X' })).status === 403 && (await req('/api/wiki-remove', k1C, { id: nw.id })).status === 403 && (await req('/api/wiki-trash', k1C)).status === 403);

  const { version } = await src();
  check('hapus halaman', (await req('/api/wiki-remove', dmC, { id: nw.id })).ok && (await src()).status === 400 && !JSON.stringify(await req('/api/wiki', k1C)).includes('Hapus Uji'));
  const it = (await req('/api/wiki-trash', dmC)).items.find((x) => x.title === 'Hapus Uji');
  check('masuk daftar yang dihapus', it && it.folder === 'Uji Folder/Dalam' && it.size === 11, JSON.stringify(it));
  check('pemain tidak bisa memulihkan', (await req('/api/wiki-untrash', k1C, { tid: it.tid })).status === 403);
  const back = await req('/api/wiki-untrash', dmC, { tid: it.tid });
  const s = await src();
  check('dipulihkan: alamat, isi, folder, versi, riwayat sama', back.id === nw.id && s.body === 'Isi penting' && s.folder === 'Uji Folder/Dalam' && s.version === version && (await req(`/api/wiki-history/${nw.id}`, dmC)).versions.length === 1, JSON.stringify([back, s]));
  check('tidak bisa dipulihkan dua kali', (await req('/api/wiki-untrash', dmC, { tid: it.tid })).status === 400);

  // Draf halaman biasa & Tampil untuk
  const dr = (action, x = {}, c = dmC) => req('/api/wiki-draft', c, { id: nw.id, action, ...x });
  const seen = async (c) => JSON.stringify([await req(`/api/wiki/${nw.id}`, c), await req('/api/wiki-index', c)]);
  check('draf halaman: pemain ditolak', (await dr('start', {}, k1C)).status === 403);
  await dr('start', { body: 'Isi draf-rahasia' });
  check('draf halaman: editor = draf, pemain tetap melihat yang terbit', (await src()).body === 'Isi draf-rahasia' && !(await seen(k1C)).includes('draf') && (await seen(k1C)).includes('Isi penting') && (await req(`/api/wiki/${nw.id}`, dmC)).editLabel === 'Edit (draf)');
  await req('/api/wiki-remove', dmC, { id: nw.id });
  await req('/api/wiki-untrash', dmC, { tid: (await req('/api/wiki-trash', dmC)).items[0].tid });
  check('draf ikut kembali saat halaman dipulihkan', (await src()).body === 'Isi draf-rahasia' && !!(await src()).draft);
  await req('/api/wiki-save', dmC, { id: nw.id, title: 'Hapus Uji', body: 'Isi penting baru', base: (await src()).version });
  check('draf halaman: yang terbit berubah → minta persetujuan', (await dr('publish')).code === 'stale');
  check('draf halaman diterbitkan', (await dr('publish', { okStale: true })).ok && !(await src()).draft && (await seen(k1C)).includes('Isi draf-rahasia'));
  check('tidak ada draf → terbitkan ditolak', (await dr('publish')).status === 400);
  const vis = (visibility, c = dmC) => req('/api/wiki-visibility', c, { id: nw.id, visibility });
  check('Tampil untuk: DM saja → hilang dari pemain; pemain & nilai ngawur ditolak', (await vis('dm')).ok && !(await seen(k1C)).includes('Isi draf-rahasia') && (await src()).visibility === 'dm' && (await vis('semua', k1C)).status === 403 && (await vis('x')).status === 400);
  await vis('semua');
  await req('/api/wiki-save', dmC, { id: nw.id, title: 'Hapus Uji', body: 'Isi penting', base: (await src()).version });

  await req('/api/wiki-remove', dmC, { id: nw.id });
  const twin = await req('/api/wiki-new', dmC, { title: 'Hapus Uji' });
  const b2 = await req('/api/wiki-untrash', dmC, { tid: (await req('/api/wiki-trash', dmC)).items.find((x) => x.title === 'Hapus Uji').tid });
  check('alamat sudah dipakai → alamat baru, halaman lain tidak tertimpa', twin.id === nw.id && b2.ok && b2.id !== nw.id && (await req(`/api/wiki-src/${b2.id}`, dmC)).body === 'Isi penting' && (await src()).body === '', JSON.stringify([twin, b2]));
  check('catatan Class / class tidak bisa dihapus lewat sini', (await req('/api/wiki-remove', dmC, { id: 'class:Warrior' })).status === 400);
  for (const id of [nw.id, b2.id]) await req('/api/wiki-remove', dmC, { id });
};
