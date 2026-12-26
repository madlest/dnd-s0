// Wiki 2026-12-05: Perawatan wiki (DM), "Lihat sebagai" karakter (DM, hanya baca), Balasan untukmu (komentar).
module.exports = async (t) => {
  const { check, codes, BASE } = t;
  const cookie = async (code) => (await t.login(code)).cookie;
  const [dmC, k1C, k2C] = [await cookie(codes.DM), await cookie(codes.K1), await cookie(codes.K2)];
  const req = async (url, c, body) => {
    const r = await fetch(`${BASE}${url}`, body === undefined ? { headers: { cookie: c }, redirect: 'manual' }
      : { method: 'POST', headers: { cookie: c, 'Content-Type': 'application/json' }, body: JSON.stringify(body), redirect: 'manual' });
    return { status: r.status, setCookie: r.headers.get('set-cookie') || '', ...(await r.json().catch(() => ({}))) };
  };
  const dm = await t.as(codes.DM);
  const made = [];
  try {
    // ===== Perawatan wiki =====
    const nw = await req('/api/wiki-new', dmC, { title: 'Catatan Rawat' });
    const base = (await req(`/api/wiki-src/${nw.id}`, dmC)).version;
    await req('/api/wiki-save', dmC, { id: nw.id, title: 'Catatan Rawat', body: 'Lihat [[Halaman Hilang Rawat]] dan [[halaman:Panduan penggunaan tracker]].\n\n:::dm\n[[Rahasia Hilang Rawat]]\n:::', base });
    for (let i = 0; i < 50 && !dm.last().wikiPages.some((p) => p.noteId === nw.id); i++) await new Promise((x) => setTimeout(x, 20));
    made.push(dm.last().wikiPages.find((p) => p.noteId === nw.id).id);
    check('perawatan: pemain ditolak', (await req('/api/wiki-maintenance', k1C)).status === 403);
    const m = await req('/api/wiki-maintenance', dmC);
    const b = (m.broken || []).find((x) => x.id === nw.id);
    check('perawatan: link rusak (juga di blok DM) terdaftar', m.status === 200 && b && b.items.includes('[[Halaman Hilang Rawat]]') && b.items.includes('[[Rahasia Hilang Rawat]]'), JSON.stringify(m));
    check('perawatan: contoh penanda di dalam kode (Panduan) tidak dianggap rusak', !m.broken.some((x) => x.id === 'panduan'), JSON.stringify(m.broken));
    check('perawatan: catatan tanpa tautan masuk terdaftar', m.orphans.some((x) => x.id === nw.id));
    check('perawatan: link lama "Cara pakai tracker" tetap jalan', !b.items.some((x) => /Panduan|Cara pakai/.test(x)));

    // ===== Lihat sebagai =====
    const set = await req('/wiki?sebagai=K1', dmC);
    const asC = /wikias=[^;]*/.exec(set.setCookie)[0];
    check('lihat sebagai: cookie + kembali ke /wiki', set.status === 302 && asC === 'wikias=K1');
    const both = `${dmC}; ${asC}`;
    const w = await req('/api/wiki', both);
    check('lihat sebagai: daftar karakter + karakter terpilih', w.viewAs && w.viewAs.id === 'K1' && w.chars.some((c) => c.id === 'K2'));
    const pg = await req(`/api/wiki/${nw.id}`, both);
    check('lihat sebagai: versi pemain (tanpa blok DM, tanpa tombol edit)', pg.status === 200 && !pg.html.includes('Rahasia Hilang Rawat') && !pg.editUrl && !pg.chars);
    check('lihat sebagai: menulis komentar ditolak', (await req('/api/wiki-comment', both, { page: nw.id, section: '', kind: 'umum', body: 'x' })).status === 403);
    check('lihat sebagai: perawatan & editor tetap versi DM', (await req('/api/wiki-maintenance', both)).status === 200
      && (await req(`/api/wiki-src/${nw.id}`, both)).status === 200);
    check('lihat sebagai karakter lain campaign → ditolak (cookie dihapus)', /wikias=;.*Max-Age=0/.test((await req('/wiki?sebagai=K999', dmC)).setCookie));
    const pl = await req('/api/wiki', `${k2C}; wikias=K1`);
    check('pemain dengan cookie wikias palsu tetap dirinya sendiri', !pl.viewAs && !pl.chars && /^Pemain:K2:/.test(pl.me));

    // ===== Balasan untukmu =====
    const c1 = await req('/api/wiki-comment', k1C, { page: nw.id, section: '', kind: 'umum', body: 'Pertanyaan K1' });
    await req('/api/wiki-comment', k2C, { page: nw.id, section: '', kind: 'umum', body: 'Jawaban K2', parent: c1.id });
    await req('/api/wiki-comment', k1C, { page: nw.id, section: '', kind: 'umum', body: 'Terima kasih (K1 sendiri)', parent: c1.id });
    const r1 = await req('/api/wiki-replies', k1C);
    check('balasan: K1 melihat balasan K2 (bukan balasannya sendiri)', r1.replies.some((x) => x.body === 'Jawaban K2' && x.author) && !r1.replies.some((x) => /K1 sendiri/.test(x.body)));
    check('balasan: K2 tidak mendapat apa-apa', (await req('/api/wiki-replies', k2C)).replies.every((x) => x.page !== nw.id));
    // Halaman jadi DM saja → balasannya tidak terkirim lagi ke pemain.
    await dm.emit2('defSave', { kind: 'wiki', id: made[0], values: { title: 'Catatan Rawat', visibility: 'dm' } });
    check('balasan: halaman yang tidak boleh dilihat tidak ikut', (await req('/api/wiki-replies', k1C)).replies.every((x) => x.page !== nw.id));

    // ===== Template halaman =====
    const rowOf = async (noteId) => {
      for (let i = 0; i < 50 && !dm.last().wikiPages.some((p) => p.noteId === noteId); i++) await new Promise((x) => setTimeout(x, 20));
      return dm.last().wikiPages.find((p) => p.noteId === noteId);
    };
    check('template: pemain ditolak', (await req('/api/wiki-templates', k1C)).status === 403);
    const tl = await req('/api/wiki-templates', dmC);
    check('template: bawaan tersedia', ['b:sesi', 'b:npc', 'b:lokasi', 'b:faksi'].every((id) => tl.templates.some((x) => x.id === id)));
    const s1 = await req('/api/wiki-new', dmC, { title: 'Sesi Uji 7', template: 'b:sesi' });
    made.push((await rowOf(s1.id)).id);
    const src1 = await req(`/api/wiki-src/${s1.id}`, dmC);
    check('template bawaan: judul & tanggal terisi, versi 1', src1.version === 1 && src1.body.includes('# Sesi Uji 7') && !/\{\{\s*(judul|tanggal)/.test(src1.body) && /20\d\d/.test(src1.body), src1.body.slice(0, 120));
    const tp = await req('/api/wiki-new', dmC, { title: 'Template Kota', folder: 'Template' });
    const tpRow = await rowOf(tp.id);
    made.push(tpRow.id);
    check('catatan di folder Template otomatis DM saja', tpRow.visibility === 'dm');
    await req('/api/wiki-save', dmC, { id: tp.id, title: 'Template Kota', body: '# {{judul}}\nDibuat {{tanggal}}. [[Belum Ada]]', base: 0 });
    const tl2 = await req('/api/wiki-templates', dmC);
    const own = tl2.templates.find((x) => x.own && x.title === 'Template Kota');
    check('template sendiri muncul di daftar', !!own);
    const k = await req('/api/wiki-new', dmC, { title: 'Kota Dari Template', template: own && own.id });
    made.push((await rowOf(k.id)).id);
    const ksrc = await req(`/api/wiki-src/${k.id}`, dmC);
    check('halaman dari template sendiri', ksrc.body.startsWith('# Kota Dari Template\nDibuat ') && (await rowOf(k.id)).visibility === 'semua');
    check('template tidak dikenal ditolak', (await req('/api/wiki-new', dmC, { title: 'X', template: 'b:tidak-ada' })).status === 400);
    const m2 = await req('/api/wiki-maintenance', dmC);
    check('perawatan: penanda di template tidak dianggap rusak', !m2.broken.some((x) => x.id === tp.id));

    // ===== Admin: pilihan dunia di wiki =====
    const adC = await cookie(codes.Admin);
    const aw = await req('/api/wiki', adC);
    check('Admin: daftar dunia untuk pindah dunia', Array.isArray(aw.worlds) && aw.worlds.length >= 1 && !aw.chars);
    const sw = await req(`/wiki?dunia=${aw.worlds[0].id}`, adC);
    const aw2 = await req('/api/wiki', `${adC}; ${/wikiw=[^;]*/.exec(sw.setCookie)[0]}`);
    check('Admin: dunia terpilih ditandai', aw2.worldId === aw.worlds[0].id);
    check('DM tidak mendapat daftar dunia', !(await req('/api/wiki', dmC)).worlds);
  } finally {
    for (const id of made) await dm.emit2('defDelete', { kind: 'wiki', id });
  }
};
