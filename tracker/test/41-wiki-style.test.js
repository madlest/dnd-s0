// Gaya (CSS) wiki di luar markdown: per halaman + gaya dunia. Diperiksa (tanpa url()/@import), dibatasi ke isi halaman
// (.wiki-user-css), <style> di note HackMD dipindah ke kolom Gaya saat note dipindah ke tracker.
module.exports = async (t) => {
  const { check, codes, BASE, WIKI } = t;
  const dm = await t.as(codes.DM);
  const cookie = async (code) => (await t.login(code)).cookie;
  const [dmC, k1C] = [await cookie(codes.DM), await cookie(codes.K1)];
  const req = async (url, c, body) => {
    const r = await fetch(`${BASE}${url}`, body === undefined ? { headers: { cookie: c } }
      : { method: 'POST', headers: { cookie: c, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  };
  const rows = [];
  const rowOf = async (noteId) => {
    for (let i = 0; i < 50 && !dm.last().wikiPages.some((p) => p.noteId === noteId); i++) await new Promise((r) => setTimeout(r, 20));
    return dm.last().wikiPages.find((p) => p.noteId === noteId).id;
  };
  try {
    const a = await req('/api/wiki-new', dmC, { title: 'Gaya Uji' });
    rows.push(await rowOf(a.id));
    await req('/api/wiki-save', dmC, { id: a.id, title: 'Gaya Uji', body: '## Judul\nIsi.', base: 0 });
    const b = await req('/api/wiki-new', dmC, { title: 'Gaya Lain' });
    rows.push(await rowOf(b.id));

    check('awal: gaya kosong', JSON.stringify(await req(`/api/wiki-style/${a.id}`, dmC)).includes('"page":""'));
    check('pemain tidak bisa membaca/menyimpan gaya', (await req(`/api/wiki-style/${a.id}`, k1C)).status === 403
      && (await req('/api/wiki-style', k1C, { id: a.id, page: 'h2{color:red}' })).status === 403);
    for (const bad of ['h2{background:url(https://x.test/a.png)}', '@import "https://x.test/a.css";', 'h2{color:red', 'h2{content:"\\61"}', 'h2{color:red}</style><script>']) {
      check(`ditolak: ${bad.slice(0, 30)}`, (await req('/api/wiki-style', dmC, { id: a.id, page: bad })).status === 400);
    }
    const sv = await req('/api/wiki-style', dmC, { id: a.id, page: '.markdown-body h2 { color: rgb(1, 2, 3); }\nbody { line-height: 2 }', world: 'h3 { color: rgb(9, 9, 9) }' });
    check('simpan gaya halaman + dunia', sv.ok, JSON.stringify(sv));

    const pa = await req(`/api/wiki/${a.id}`, k1C);
    check('pemain menerima CSS terbatas ke isi halaman', /\.wiki-user-css h2\{color: rgb\(1, 2, 3\);\}/.test(pa.css) && /\.wiki-user-css\{line-height: 2\}/.test(pa.css)
      && /\.wiki-user-css h3\{color: rgb\(9, 9, 9\)\}/.test(pa.css), pa.css);
    check('setiap selektor dibatasi', pa.css.split('\n').filter(Boolean).every((l) => l.startsWith('.wiki-user-css')));
    const pb = await req(`/api/wiki/${b.id}`, k1C);
    check('halaman lain: gaya dunia saja', pb.css.includes('rgb(9, 9, 9)') && !pb.css.includes('rgb(1, 2, 3)'));
    check('halaman Kompendium ikut gaya dunia', (await req('/api/wiki/status', k1C)).css.includes('rgb(9, 9, 9)'));

    const pv = await req('/api/wiki-preview', dmC, { id: a.id, body: '## X', style: { page: 'h2{color:blue}', world: '' } });
    check('pratinjau memakai gaya yang sedang diketik', pv.css === '.wiki-user-css h2{color:blue}\n', pv.css);
    check('pratinjau: gaya salah → pesan, tanpa CSS', /url/.test((await req('/api/wiki-preview', dmC, { id: a.id, body: 'x', style: { page: 'a{background:url(x)}' } })).cssError || ''));

    // ===== <style> di note HackMD → kolom Gaya saat dipindah =====
    WIKI.notes['@tim/Bergaya'] = ['---', 'tags: gaya', '---', '<style>', '  .markdown-body h2 { color: rgb(4, 5, 6); }', '</style>', '', '# Bergaya', '## Bagian', 'ISI-BERGAYA'].join('\n');
    const reg = await dm.emit2('defSave', { kind: 'wiki', values: { title: 'Bergaya', linksText: `${WIKI.url}/@tim/Bergaya` } });
    rows.push(reg.data.id);
    const mv = await req('/api/wiki-move', dmC, { id: 'tim~Bergaya' });
    check('pindah note bergaya', mv.ok, JSON.stringify(mv));
    const src = await req('/api/wiki-src/tim~Bergaya', dmC);
    check('isi tanpa <style>, metadata tetap', !/<style/i.test(src.body) && src.body.startsWith('---\ntags: gaya') && src.body.includes('ISI-BERGAYA'), src.body);
    check('CSS pindah ke kolom Gaya', (await req('/api/wiki-style/tim~Bergaya', dmC)).page === '.markdown-body h2 { color: rgb(4, 5, 6); }');
    check('halaman memakai gaya itu', (await req('/api/wiki/tim~Bergaya', k1C)).css.includes('.wiki-user-css h2{color: rgb(4, 5, 6);}'));
  } finally {
    await req('/api/wiki-style', dmC, { id: 'gaya-uji', page: '', world: '' }).catch(() => {});
    for (const id of rows) await dm.emit2('defDelete', { kind: 'wiki', id });
    delete WIKI.notes['@tim/Bergaya'];
  }
};
