// Extra Skill di halaman class wiki di balik konfirmasi spoiler (per class, per karakter, terbuka seterusnya).
module.exports = async (t) => {
  const { check, codes, BASE } = t;
  const cookie = async (code) => (await t.login(code)).cookie;
  const [dmC, k1C, k2C] = [await cookie(codes.DM), await cookie(codes.K1), await cookie(codes.K2)];
  const req = async (url, c, body) => {
    const r = await fetch(`${BASE}${url}`, body === undefined ? { headers: { cookie: c } }
      : { method: 'POST', headers: { cookie: c, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  };
  const dm = await t.as(codes.DM);
  const ex = dm.last().skillDefs.find((s) => s.source === 'extra' && s.cls === 'Warrior');
  if (!ex) { check('ada Extra Skill Warrior contoh', false); return; }
  const page = (c) => req('/api/wiki/class-warrior', c);

  const p1 = await page(k1C);
  check('pemain sebelum konfirmasi: kotak spoiler, tanpa nama Extra Skill', p1.status === 200 && p1.html.includes('data-spoiler-cls="Warrior"')
    && !p1.html.includes(ex.name) && !JSON.stringify(p1.toc).includes(ex.name));
  // (catatan uji contoh-aturan sengaja memuat penanda {{Warrior.<nama>.MP}} mentah → hanya halaman class yang diperiksa)
  const classIdx = async (c) => JSON.stringify((await req('/api/wiki-index', c)).pages.filter((p) => p.id.startsWith('class')));
  check('indeks pencarian tanpa Extra Skill', !(await classIdx(k1C)).includes(ex.name));
  const d1 = await page(dmC);
  check('DM melihat Extra Skill + belum ada yang membuka', d1.html.includes(ex.name) && d1.html.includes('Belum ada pemain') && !d1.html.includes('data-spoiler-cls'));

  // Lihat sebagai (DM, hanya baca) tidak bisa mengonfirmasi.
  check('lihat sebagai: konfirmasi ditolak', (await req('/api/wiki-spoiler', `${dmC}; wikias=K1`, { cls: 'Warrior' })).status === 403);
  check('DM tidak perlu konfirmasi', (await req('/api/wiki-spoiler', dmC, { cls: 'Warrior' })).status === 400);
  check('class tanpa Extra Skill ditolak', (await req('/api/wiki-spoiler', k1C, { cls: 'Tidak Ada' })).status === 400);

  check('pemain mengonfirmasi', (await req('/api/wiki-spoiler', k1C, { cls: 'Warrior' })).ok === true);
  const p2 = await page(k1C);
  check('sesudah konfirmasi: Extra Skill tampil, tanpa kotak spoiler', p2.html.includes(ex.name) && !p2.html.includes('data-spoiler-cls') && p2.toc.some((h) => h.text === ex.name));
  check('tetap terbuka (dimuat ulang)', (await page(k1C)).html.includes(ex.name));
  check('karakter lain tetap tertutup', !(await page(k2C)).html.includes(ex.name));
  check('indeks pencarian K1 berisi Extra Skill', (await classIdx(k1C)).includes(ex.name));
  check('DM melihat siapa yang membuka', /Sudah dibuka oleh: [^<]*Aldric/.test((await page(dmC)).html));
  check('log DM-only tercatat', dm.last().log.some((l) => l.action === 'Buka spoiler Extra Skill' && l.change === 'Warrior' && !l.char_id));
  check('konfirmasi ulang tidak dobel', (await req('/api/wiki-spoiler', k1C, { cls: 'Warrior' })).ok
    && dm.last().log.filter((l) => l.action === 'Buka spoiler Extra Skill').length === 1);
  // State pemain lewat socket tetap tanpa Extra Skill (aturan lama untuk kartu/Cast tidak berubah).
  const k1 = await t.as(codes.K1);
  check('state socket pemain tetap tanpa Extra Skill', !JSON.stringify(k1.last()).includes(ex.name));

  // "Tampilkan di wiki" = terbuka untuk semua tanpa konfirmasi.
  await dm.emit2('defSave', { kind: 'skill', id: ex.id, values: { wikiPublic: true } });
  check('Extra Skill publik terlihat K2 tanpa konfirmasi', (await page(k2C)).html.includes(ex.name));
  await dm.emit2('defSave', { kind: 'skill', id: ex.id, values: { wikiPublic: false } });
};
