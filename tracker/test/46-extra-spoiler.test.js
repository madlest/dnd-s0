// Unlockable Skill (dulu "Extra Skill") terbuka untuk semua orang di wiki (keputusan DM 2026-12-26): tanpa konfirmasi spoiler.
module.exports = async (t) => {
  const { check, codes, BASE } = t;
  const cookie = async (code) => (await t.login(code)).cookie;
  const [dmC, k1C, k3C] = [await cookie(codes.DM), await cookie(codes.K1), await cookie(codes.K3)];
  const get = async (url, c) => { const r = await fetch(`${BASE}${url}`, { headers: { cookie: c } }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
  const dm = await t.as(codes.DM);
  const ex = dm.last().skillDefs.find((s) => s.source === 'extra' && s.cls === 'Warrior');
  if (!ex) { check('ada Unlockable Skill Warrior contoh', false); return; }

  for (const [who, c] of [['pemain class itu', k1C], ['pemain class lain', k3C], ['DM', dmC], ['DM lihat sebagai pemain', `${dmC}; wikias=K1`]]) {
    const p = await get('/api/wiki/class-warrior', c);
    check(`halaman class: Unlockable Skill terbuka untuk ${who}`, p.html.includes(ex.name) && p.html.includes('id="h-Unlockable-Skill"') && (!ex.ex || p.html.indexOf('id="h-Upgraded-Skill"') > p.html.indexOf('id="h-Unlockable-Skill"')) && !/data-spoiler|Extra Skill<\/h2>/.test(p.html)
      && p.toc.some((h) => h.text === ex.name));
  }
  const sk = await get('/api/wiki/skill', k1C);
  check('halaman Skill: Unlockable Skill ikut, dengan level', sk.html.includes(ex.name) && sk.html.includes('UNLOCK') && sk.head.chips.some((c) => /Unlockable/.test(c.text)));
  const idx = (await get('/api/wiki-index', k3C)).pages.filter((p) => p.id.startsWith('class'));
  check('pencarian wiki menemukannya', JSON.stringify(idx).includes(ex.name));
  check('jalur konfirmasi spoiler sudah tidak ada', (await fetch(`${BASE}/api/wiki-spoiler`, { method: 'POST', headers: { cookie: k1C, 'Content-Type': 'application/json' }, body: '{"cls":"Warrior"}' })).status === 404);
  // Terbuka untuk DIBACA; memilikinya tetap lewat DM / skill point.
  const k1 = await t.as(codes.K1);
  check('kartu pemain: hanya skill miliknya', !JSON.stringify(k1.last().rules).includes(ex.name) && !!(await k1.emit2('cast', { charId: 'K1', skillId: ex.id })).error);
};
