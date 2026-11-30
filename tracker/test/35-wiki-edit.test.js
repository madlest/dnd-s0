// TODO 9 tahap B1 — editor wiki di tracker: halaman tracker (isi di database), riwayat versi, bentrok, pratinjau,
// link [[…]], pindahkan note HackMD sekali (Extra Skill dibuang).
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
  const flat = (nodes) => nodes.flatMap((n) => (n.id ? [n, ...flat(n.children || [])] : flat(n.children || [])));
  const made = [];
  // State DM dikirim sesudah jawaban HTTP → tunggu sebentar sampai halaman muncul.
  const pageRow = async (cond) => {
    for (let i = 0; i < 50; i++) { const r = dm.last().wikiPages.find(cond); if (r) return r; await new Promise((x) => setTimeout(x, 20)); }
    return null;
  };
  try {
    // ===== Hak akses =====
    check('pemain tidak bisa membuat halaman', (await req('/api/wiki-new', k1C, { title: 'X' })).status === 403);
    check('pemain tidak bisa pratinjau / baca sumber', (await req('/api/wiki-preview', k1C, { body: 'x' })).status === 403
      && (await req('/api/wiki-src/panduan', k1C)).status === 403);
    check('tanpa login 401', (await req('/api/wiki-save', '', { id: 'x' })).status === 401);

    // ===== Halaman baru =====
    const nw = await req('/api/wiki-new', dmC, { title: 'Kota Baru', folder: 'Lore' });
    check('DM membuat halaman tracker', nw.ok && nw.id === 'kota-baru', JSON.stringify(nw));
    const row = await pageRow((p) => p.noteId === 'kota-baru');
    if (row) made.push(row.id);
    check('halaman tracker di state DM: tanpa link, stored, versi 0', row && row.stored && row.version === 0 && !row.link);
    check('judul sama → alamat lain', (await req('/api/wiki-new', dmC, { title: 'Kota Baru' })).id === 'kota-baru-2');
    made.push((await pageRow((p) => p.noteId === 'kota-baru-2')).id);
    check('nama halaman tracker (class) tidak dipakai', (await req('/api/wiki-new', dmC, { title: 'Class' })).id === 'catatan-class');
    made.push((await pageRow((p) => p.noteId === 'catatan-class')).id);
    const src0 = await req('/api/wiki-src/kota-baru', dmC);
    check('sumber halaman baru kosong', src0.status === 200 && src0.body === '' && src0.version === 0 && src0.stored);

    // ===== Simpan + bentrok =====
    const body1 = ['# Kota Baru', 'Kena [[Tenet]] dan [[status:Tenet|tanda tenet]], lihat [[halaman:Cara pakai tracker]].',
      'Salah: [[Tidak Ada Sama Sekali]].', '`[[bukan link]]`', ':::dm', 'RAHASIA-EDITOR', ':::', '## Pasar', 'Ramai.'].join('\n');
    const s1 = await req('/api/wiki-save', dmC, { id: 'kota-baru', title: 'Kota Baru', body: body1, base: 0 });
    check('simpan → versi 1', s1.ok && s1.version === 1, JSON.stringify(s1));
    const s1b = await req('/api/wiki-save', dmC, { id: 'kota-baru', title: 'Kota Baru', body: 'tulisan lain', base: 0 });
    check('simpan dengan versi lama → 409 + versi terbaru', s1b.status === 409 && s1b.current.version === 1 && s1b.current.body === body1);
    check('tanpa perubahan → versi tetap', (await req('/api/wiki-save', dmC, { id: 'kota-baru', title: 'Kota Baru', body: body1, base: 1 })).unchanged);

    // ===== Tampil di wiki =====
    const pp = await req('/api/wiki/kota-baru', k1C);
    check('pemain melihat isi halaman tracker', pp.status === 200 && pp.html.includes('Ramai.') && !pp.html.includes('RAHASIA-EDITOR'));
    check('[[Tenet]] → link status + keterangan', /<a class="wl stl [^"]*" href="\/wiki#status\/Tenet" data-tip="[^"]+">Tenet<\/a>/.test(pp.html), pp.html.slice(0, 600));
    check('[[status:Tenet|teks]] → teks lain', pp.html.includes('>tanda tenet</a>'));
    check('[[halaman:…]] → halaman panduan', pp.html.includes('href="/wiki#panduan"'));
    check('link tak dikenal: pemain teks biasa', pp.html.includes('Salah: Tidak Ada Sama Sekali.') && !pp.html.includes('class="ph bad"'));
    check('[[…]] di dalam `kode` tidak diubah', pp.html.includes('<code>[[bukan link]]</code>'));
    check('pemain tidak dapat tombol edit', !pp.editUrl && !pp.canMove);
    const dp = await req('/api/wiki/kota-baru', dmC);
    check('DM: link tak dikenal ⚠ + daftar', /class="ph bad[^"]*"[^>]*><svg[^]*?<\/svg>Tidak Ada Sama Sekali/.test(dp.html) && dp.unresolved.includes('[[Tidak Ada Sama Sekali]]'));
    check('DM: edit → editor tracker', dp.editUrl === '/wiki-edit#kota-baru' && dp.stored && dp.version === 1);
    const idx = JSON.stringify((await req('/api/wiki-index', k1C)).pages.find((p) => p.id === 'kota-baru'));
    check('halaman tracker bisa dicari, tanpa blok DM', idx && idx.includes('Ramai') && !idx.includes('RAHASIA-EDITOR'));
    const tree = flat((await req('/api/wiki', k1C)).tree[0].children);
    check('halaman tracker di menu (folder Lore)', tree.some((n) => n.id === 'kota-baru'));

    // ===== Pratinjau =====
    const pv = await req('/api/wiki-preview', dmC, { id: 'kota-baru', body: '## Coba\n[[Tenet]] ==sorot==' });
    check('pratinjau = HTML wiki', pv.status === 200 && pv.html.includes('<mark>sorot</mark>') && pv.html.includes('href="/wiki#status/Tenet"') && pv.toc[0].text === 'Coba');
    const bigBody = `# Besar\n${'Baris panjang untuk menguji ukuran isi. '.repeat(1500)}`;
    const sBig = await req('/api/wiki-save', dmC, { id: 'kota-baru', title: 'Kota Baru (besar)', body: bigBody, base: 1 });
    check('isi > 10 KB bisa disimpan (versi 2)', sBig.ok && sBig.version === 2, JSON.stringify(sBig).slice(0, 200));
    check('jalur lain tetap dibatasi 10 KB', (await req('/api/wiki-new', dmC, { title: 'x'.repeat(20000) })).status === 413);

    // ===== Riwayat =====
    const hist = await req('/api/wiki-history/kota-baru', dmC);
    check('riwayat: 2 versi, terbaru dulu', hist.versions.length === 2 && hist.versions[0].version === 2 && hist.versions[0].title === 'Kota Baru (besar)');
    check('isi versi lama', (await req('/api/wiki-history/kota-baru/1', dmC)).body === body1);
    check('pemain tidak bisa melihat riwayat', (await req('/api/wiki-history/kota-baru', k1C)).status === 403);
    const rs = await req('/api/wiki-restore', dmC, { id: 'kota-baru', version: 1, base: 2 });
    check('kembalikan versi 1 → versi 3', rs.ok && rs.version === 3);
    const src3 = await req('/api/wiki-src/kota-baru', dmC);
    check('isi & judul kembali, riwayat 3 versi dengan catatan', src3.body === body1 && src3.title === 'Kota Baru'
      && (await req('/api/wiki-history/kota-baru', dmC)).versions[0].note === 'Dikembalikan ke versi 1');

    // ===== Saran link =====
    const links = (await req('/api/wiki-links', dmC)).links;
    check('saran link: status, halaman, class', ['status', 'halaman', 'class'].every((k) => links.some((l) => l.kind.startsWith(k)))
      && links.some((l) => l.label === 'Kota Baru'));

    // ===== Pindahkan note HackMD =====
    const origin = WIKI.url;
    WIKI.notes['@tim/Pindah'] = ['---', 'tags: pindah', '---', '# Pindah', 'ISI-HACKMD-LAMA', '## Extra Skill', 'SPOILER-EXTRA', '## Sesudah', 'Tetap ada.'].join('\n');
    WIKI.notes['@tim/Penunjuk'] = `# Penunjuk\n[ke note pindah](${origin}/@tim/Pindah#Sesudah)`;
    const a = await dm.emit2('defSave', { kind: 'wiki', values: { title: 'Pindah', linksText: `${origin}/@tim/Pindah` } });
    const b = await dm.emit2('defSave', { kind: 'wiki', values: { title: 'Penunjuk', linksText: `${origin}/@tim/Penunjuk` } });
    made.push(a.data.id, b.data.id);
    const before = await req('/api/wiki/tim~Pindah', dmC);
    check('note HackMD: DM dapat tombol pindah', before.canMove && !before.stored && /\/@tim\/Pindah$/.test(before.editUrl));
    check('menu DM menandai note HackMD', flat((await req('/api/wiki', dmC)).tree[0].children).find((n) => n.id === 'tim~Pindah').hackmd === true);
    check('simpan ke note HackMD ditolak (belum dipindah)', (await req('/api/wiki-save', dmC, { id: 'tim~Pindah', body: 'x', base: 0 })).status === 400);
    check('pemain tidak bisa memindah', (await req('/api/wiki-move', k1C, { id: 'tim~Pindah' })).status === 403);
    const mv = await req('/api/wiki-move', dmC, { id: 'tim~Pindah' });
    check('pindahkan ke tracker', mv.ok && mv.moved[0] === 'Pindah', JSON.stringify(mv));
    const msrc = await req('/api/wiki-src/tim~Pindah', dmC);
    check('isi pindahan: Extra Skill dibuang, tag tetap, versi 1', msrc.stored && msrc.version === 1 && msrc.body.includes('ISI-HACKMD-LAMA')
      && !msrc.body.includes('SPOILER-EXTRA') && msrc.body.includes('tags: pindah') && msrc.body.includes('Tetap ada.'));
    check('riwayat: "Dipindah dari HackMD"', (await req('/api/wiki-history/tim~Pindah', dmC)).versions[0].note === 'Dipindah dari HackMD');
    WIKI.notes['@tim/Pindah'] = '# Pindah\nISI-HACKMD-BARU';
    const after = await req('/api/wiki/tim~Pindah', k1C);
    check('setelah pindah: HackMD tidak dibaca lagi', after.html.includes('ISI-HACKMD-LAMA') && !after.html.includes('ISI-HACKMD-BARU'));
    check('alamat halaman tetap + edit → tracker', (await req('/api/wiki/tim~Pindah', dmC)).editUrl === '/wiki-edit#tim~Pindah');
    check('link HackMD lama di note lain → halaman tracker', (await req('/api/wiki/tim~Penunjuk', k1C)).html.includes('href="/wiki#tim~Pindah/Sesudah"'));
    check('pindah lagi ditolak', (await req('/api/wiki-move', dmC, { id: 'tim~Pindah' })).status === 400);
    const all = await req('/api/wiki-move', dmC, { all: true });
    check('pindahkan semua: sisa note HackMD ikut', all.ok && all.moved.includes('Penunjuk'), JSON.stringify(all).slice(0, 300));
    // Form tab Data: halaman tracker boleh tanpa link; judul tetap bisa diganti.
    const ed = await dm.emit2('defSave', { kind: 'wiki', id: a.data.id, values: { title: 'Pindah (baru)', folder: 'Arsip', linksText: '' } });
    const pr = dm.last().wikiPages.find((p) => p.id === a.data.id);
    check('form Data: link dikosongkan, alamat tetap', !ed.error && pr.noteId === 'tim~Pindah' && pr.title === 'Pindah (baru)' && pr.links.length === 0, ed.error || '');
    check('form Data: note HackMD baru tetap wajib link? (tanpa link = halaman tracker)', !(await dm.emit2('defSave', { kind: 'wiki', values: { title: 'Dari form' } })).error);
    made.push((await pageRow((p) => p.title === 'Dari form')).id);
  } finally {
    for (const id of made) await dm.emit2('defDelete', { kind: 'wiki', id });
    delete WIKI.notes['@tim/Pindah'];
    delete WIKI.notes['@tim/Penunjuk'];
  }
  check('halaman dihapus beserta riwayatnya', !dm.last().wikiPages.some((p) => /^kota-baru/.test(p.noteId)) && (await req('/api/wiki-history/kota-baru', dmC)).status === 400);
};
