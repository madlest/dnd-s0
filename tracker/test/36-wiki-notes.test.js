// TODO 9 tahap B3 — panel wiki: komentar per bagian (umum = satu dunia / pribadi = penulis saja) & bookmark
// (favorit pribadi, sematan DM per campaign). Komentar/bookmark di bagian rahasia tidak pernah sampai ke yang tidak boleh.
module.exports = async (t) => {
  const { check, codes, BASE } = t;
  const dm = await t.as(codes.DM);
  const cookie = async (code) => (await t.login(code)).cookie;
  const [dmC, k1C, k2C] = [await cookie(codes.DM), await cookie(codes.K1), await cookie(codes.K2)];
  const req = async (url, c, body) => {
    const r = await fetch(`${BASE}${url}`, body === undefined ? { headers: { cookie: c } }
      : { method: 'POST', headers: { cookie: c, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  };
  const panel = (c, page) => req(`/api/wiki-panel?page=${encodeURIComponent(page)}`, c);
  const say = (c, body) => req('/api/wiki-comment', c, body);
  let pageRowId = null;
  let dmPageId = null;
  try {
    // Halaman uji: bagian umum, bagian DM, bagian terkunci.
    const nw = await req('/api/wiki-new', dmC, { title: 'Panel Uji' });
    const body = ['# Panel Uji', '## Umum', 'teks', ':::dm', '## Rahasia DM', 'x', ':::', ':::terkunci Gua', '## Gua Tersembunyi', 'y', ':::', '## Akhir'].join('\n');
    await req('/api/wiki-save', dmC, { id: nw.id, title: 'Panel Uji', body, base: 0 });
    const dmNote = await dm.emit2('defSave', { kind: 'wiki', values: { title: 'Catatan DM Panel', visibility: 'dm' } });
    dmPageId = dmNote.data.id;
    for (let i = 0; i < 50 && !dm.last().wikiPages.some((p) => p.noteId === nw.id); i++) await new Promise((r) => setTimeout(r, 20));
    pageRowId = dm.last().wikiPages.find((p) => p.noteId === nw.id).id;
    const page = nw.id;
    const dmPage = dm.last().wikiPages.find((p) => p.id === dmPageId)?.noteId || 'catatan-dm-panel';

    // ===== Komentar =====
    const c1 = await say(k1C, { page, section: 'Umum', kind: 'umum', body: 'KOMENTAR-UMUM-K1' });
    check('pemain berkomentar di bagian umum', c1.ok && c1.id);
    const c2 = await say(k1C, { page, section: 'Umum', kind: 'pribadi', body: 'CATATAN-PRIBADI-K1' });
    check('catatan pribadi', c2.ok);
    check('pemain tidak bisa berkomentar di bagian DM', (await say(k1C, { page, section: 'Rahasia-DM', kind: 'umum', body: 'x' })).status === 400);
    check('pemain tidak bisa berkomentar di bagian terkunci', (await say(k1C, { page, section: 'Gua-Tersembunyi', kind: 'umum', body: 'x' })).status === 400);
    check('pemain tidak bisa berkomentar di note DM', (await say(k1C, { page: dmPage, section: '', kind: 'umum', body: 'x' })).status === 400);
    check('komentar kosong ditolak', (await say(k1C, { page, kind: 'umum', body: '  ' })).status === 400);
    const d1 = await say(dmC, { page, section: 'Rahasia-DM', kind: 'umum', body: 'KOMENTAR-DI-BAGIAN-DM' });
    const d2 = await say(dmC, { page, section: 'Gua-Tersembunyi', kind: 'umum', body: 'KOMENTAR-DI-GUA' });
    const d3 = await say(dmC, { page, section: '', kind: 'pribadi', body: 'CATATAN-PRIBADI-DM' });
    check('DM berkomentar di bagian DM / terkunci', d1.ok && d2.ok && d3.ok);

    const p1 = await panel(k1C, page);
    const t1 = JSON.stringify(p1);
    check('K1 melihat komentar umum & catatan pribadinya', t1.includes('KOMENTAR-UMUM-K1') && t1.includes('CATATAN-PRIBADI-K1'));
    check('K1 tidak melihat komentar di bagian DM / terkunci / pribadi DM', !/KOMENTAR-DI-BAGIAN-DM|KOMENTAR-DI-GUA|CATATAN-PRIBADI-DM/.test(t1), t1.slice(0, 300));
    check('jumlah per bagian (pemain)', p1.counts.Umum === 2 && !('Rahasia-DM' in p1.counts));
    const p2 = JSON.stringify(await panel(k2C, page));
    check('K2 melihat komentar umum K1, bukan catatan pribadinya', p2.includes('KOMENTAR-UMUM-K1') && !p2.includes('CATATAN-PRIBADI-K1'));
    const pd = JSON.stringify(await panel(dmC, page));
    check('DM melihat semua komentar umum, tidak melihat catatan pribadi pemain', pd.includes('KOMENTAR-DI-GUA') && pd.includes('KOMENTAR-UMUM-K1') && !pd.includes('CATATAN-PRIBADI-K1') && pd.includes('CATATAN-PRIBADI-DM'));
    check('komentar note DM tidak ada untuk pemain', (await panel(k1C, dmPage)).comments.length === 0);

    // Buka blok terkunci untuk K1 → komentar di sana terlihat K1 (tidak untuk K2).
    await dm.emit2('wikiUnlock', { lock: 'Gua', scope: 'char', charId: 'K1' });
    check('setelah dibuka: K1 melihat komentar di bagian terkunci', JSON.stringify(await panel(k1C, page)).includes('KOMENTAR-DI-GUA')
      && !JSON.stringify(await panel(k2C, page)).includes('KOMENTAR-DI-GUA'));

    // Balas, ubah, hapus.
    const r1 = await say(k2C, { page, parent: c1.id, body: 'BALASAN-K2', kind: 'pribadi' });
    const pr = (await panel(k1C, page)).comments.find((c) => c.body === 'BALASAN-K2');
    check('balasan ikut jenis & bagian induknya', r1.ok && pr && pr.kind === 'umum' && pr.section === 'Umum' && pr.parent === c1.id);
    check('catatan pribadi orang lain tidak bisa dibalas', (await say(k2C, { page, parent: c2.id, body: 'x' })).status === 400);
    check('tidak bisa mengubah komentar orang lain', (await req('/api/wiki-comment-edit', k2C, { id: c1.id, body: 'ubah' })).status === 400);
    check('ubah komentar sendiri', (await req('/api/wiki-comment-edit', k1C, { id: c1.id, body: 'KOMENTAR-DIUBAH' })).ok
      && (await panel(k2C, page)).comments.some((c) => c.body === 'KOMENTAR-DIUBAH' && c.edited));
    check('pemain tidak bisa menghapus komentar orang lain', (await req('/api/wiki-comment-delete', k2C, { id: c1.id })).status === 400);
    check('DM tidak bisa menghapus catatan pribadi pemain', (await req('/api/wiki-comment-delete', dmC, { id: c2.id })).status === 400);

    // Judul bagian dihapus → komentar umum pindah ke tingkat halaman; komentar di blok DM yang dihapus tetap tersembunyi.
    const cur = await req(`/api/wiki-src/${page}`, dmC);
    await req('/api/wiki-save', dmC, { id: page, title: 'Panel Uji', body: body.replace('## Umum', '## Umum Baru').replace(':::dm\n## Rahasia DM\nx\n:::\n', ''), base: cur.version });
    const after = await panel(k2C, page);
    const moved = after.comments.find((c) => c.body === 'KOMENTAR-DIUBAH');
    check('bagian diganti: komentar ke tingkat halaman + judul lama', moved && moved.section === '' && moved.orphan && moved.sectionTitle === 'Umum');
    check('bagian DM dihapus: komentarnya tetap tidak terlihat pemain', !JSON.stringify(after).includes('KOMENTAR-DI-BAGIAN-DM'));
    check('… tapi DM masih melihatnya', JSON.stringify(await panel(dmC, page)).includes('KOMENTAR-DI-BAGIAN-DM'));
    check('DM bisa menghapus komentar umum pemain (+ balasannya)', (await req('/api/wiki-comment-delete', dmC, { id: c1.id })).ok
      && !JSON.stringify(await panel(k2C, page)).includes('BALASAN-K2'));

    // ===== Bookmark =====
    check('favorit halaman', (await req('/api/wiki-bookmark', k1C, { page, section: '', kind: 'fav', on: true })).ok);
    check('favorit bagian', (await req('/api/wiki-bookmark', k1C, { page, section: 'Akhir', kind: 'fav', on: true })).ok);
    check('favorit bagian rahasia ditolak', (await req('/api/wiki-bookmark', k2C, { page, section: 'Gua-Tersembunyi', kind: 'fav', on: true })).status === 400);
    const f1 = await panel(k1C, page);
    check('favorit K1 terlihat dengan judul', f1.favs.length === 2 && f1.favs.some((b) => b.section === 'Akhir' && b.sectionTitle === 'Akhir' && b.title === 'Panel Uji'));
    check('favorit K1 tidak terlihat K2', (await panel(k2C, page)).favs.length === 0);
    check('pemain tidak bisa menyematkan', (await req('/api/wiki-bookmark', k1C, { page, kind: 'pin', on: true })).status === 400);
    check('DM menyematkan bagian terkunci (yang sudah dibuka untuk K1)', (await req('/api/wiki-bookmark', dmC, { page, section: 'Gua-Tersembunyi', kind: 'pin', on: true })).ok);
    await req('/api/wiki-bookmark', dmC, { page, section: '', kind: 'pin', on: true });
    const pins1 = (await panel(k1C, page)).pins;
    const pins2 = (await panel(k2C, page)).pins;
    check('sematan: K1 melihat keduanya, K2 hanya yang bisa dibacanya', pins1.length === 2 && pins2.length === 1 && pins2[0].section === '');
    check('canPin hanya DM', (await panel(dmC, page)).canPin === true && (await panel(k1C, page)).canPin === false);
    await req('/api/wiki-bookmark', k1C, { page, section: 'Akhir', kind: 'fav', on: false });
    check('hapus favorit', (await panel(k1C, page)).favs.length === 1);
  } finally {
    if (pageRowId) await dm.emit2('defDelete', { kind: 'wiki', id: pageRowId });
    if (dmPageId) await dm.emit2('defDelete', { kind: 'wiki', id: dmPageId });
    await dm.emit2('wikiUnlock', { lock: 'Gua', scope: 'char', charId: 'K1', unlock: false });
  }
};
