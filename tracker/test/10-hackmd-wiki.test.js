// Wiki dari HackMD (lewat link download, tanpa kuota API): folder, link antar-note, Extra Skill dibuang,
// note privat, versi tersimpan saat HackMD gagal. Note didaftarkan lewat tab Data → Wiki (DM), dibaca lewat server.
module.exports = async (t) => {
  const { check, codes, BASE, WIKI } = t;
  const origin = WIKI.url;
  Object.assign(WIKI.notes, {
    '@tim/Home': `---\ntags: x, Rules\n---\n# Home\n[TOC]\nLihat [Kelas](${origin}/AbCdEf123#Warrior) dan [luar](https://example.com). Ke [bawah](#Bonus-Action).\n## Bonus Action\nx\n## Status Effects & Istilah\n### Melee\n#### Terlalu dalam\n### Melee\ny`,
    '@tim/Kelas': '# Class Lists\n## Warrior\nHP 50\n### Skills\nSkill umum\n### Extra Skill\n:::spoiler Level 3\n* Jurus Rahasia : bocor\n:::\n#### Sub rahasia\nmasih rahasia\n### Senjata\nPedang',
  });
  const dm = await t.as(codes.DM);
  const dmCookie = (await t.login(codes.DM)).cookie;
  const pCookie = (await t.login(codes.K1)).cookie;
  const get = async (url, cookie = pCookie) => { const r = await fetch(`${BASE}${url}`, { headers: { cookie } }); return { status: r.status, ...(await r.json()) }; };
  const add = async (values) => (await dm.emit2('defSave', { kind: 'wiki', values })).data.id;

  const ids = [
    await add({ title: 'Home', linksText: `${origin}/@tim/Home`, folder: 'DnD S0', sort: 2 }),
    await add({ title: 'Class Lists', linksText: `${origin}/@tim/Kelas\n${origin}/AbCdEf123`, folder: ' DnD S0 / Aturan ', sort: 3 }),
    await add({ title: 'Privat', linksText: `${origin}/@tim/Privat`, sort: 4 }),
  ];
  check('note wiki ditambah DM (tab Data → Wiki)', ids.every(Boolean) && dm.last().wikiPages.length >= 4);
  check('link bukan HackMD ditolak', !!(await dm.emit2('defSave', { kind: 'wiki', values: { title: 'X', linksText: 'https://evil.example/@tim/x' } })).error);
  check('note dobel ditolak', !!(await dm.emit2('defSave', { kind: 'wiki', values: { title: 'Lagi', linksText: `${origin}/@tim/Home?view` } })).error);
  check('pemain tidak bisa menambah note', !!(await (await t.as(codes.K1)).emit2('defSave', { kind: 'wiki', values: { title: 'P', linksText: `${origin}/@tim/P` } })).error);

  try {
    const tree = (await get('/api/wiki')).tree;
    const dnd = tree[0].children.find((n) => n.title === 'DnD S0');
    check('folder bertingkat dari kolom Folder', dnd && dnd.children[0].id === 'tim~Home' && dnd.children[1].title === 'Aturan' && dnd.children[1].children[0].id === 'tim~Kelas', JSON.stringify(tree));
    check('note tanpa folder di akar', tree[0].children.some((n) => n.id === 'tim~Privat'));

    const h = await get('/api/wiki/tim~Home', dmCookie);
    check('note HackMD tampil', h.status === 200 && h.html.includes('<h1 id="h-Home">Home</h1>') && !h.html.includes('tags: x'), h.error || '');
    check('link ke note lain (alamat kedua) → tracker + bagiannya', h.html.includes('href="/wiki#tim~Kelas/Warrior"'), h.html);
    check('link "#Bagian" di note yang sama → tracker', h.html.includes(`href="#${encodeURIComponent('tim~Home')}/Bonus-Action"`));
    check('id heading sama seperti HackMD', h.html.includes('id="h-Bonus-Action"') && h.html.includes('id="h-Status-Effects--Istilah"'));
    check('heading kembar → -1 (seperti HackMD)', h.html.includes('id="h-Melee"') && h.html.includes('id="h-Melee-1"'));
    check('daftar isi H1–H3 saja', JSON.stringify(h.toc.map((x) => `${x.level}${x.id}`)) === JSON.stringify(['1Home', '2Bonus-Action', '2Status-Effects--Istilah', '3Melee', '3Melee-1']), JSON.stringify(h.toc));
    check('[TOC] → tempat daftar isi', h.html.includes('<div class="wiki-toc-inline"></div>') && !h.html.includes('[TOC]'));
    check('link luar tetap', h.html.includes('href="https://example.com"'));
    check('DM dapat link edit HackMD', h.editUrl === `${origin}/@tim/Home`);
    check('pemain tidak dapat link edit', (await get('/api/wiki/tim~Home')).editUrl === null);

    const c = await get('/api/wiki/tim~Kelas');
    check('bagian "Extra Skill" (dan subjudulnya) SELALU dibuang', c.status === 200 && !/Rahasia|rahasia|bocor/.test(c.html), c.html);
    check('bagian setelahnya tetap tampil', c.html.includes('Senjata') && c.html.includes('Skill umum'));
    check('Extra Skill tidak masuk daftar isi', c.toc.every((x) => !/extra|rahasia/i.test(x.text)) && c.toc.some((x) => x.text === 'Senjata'));
    check('tag dari metadata note', JSON.stringify(h.tags) === '["x","rules"]', JSON.stringify(h.tags));

    const idx = (await get('/api/wiki-index')).pages;
    const ih = idx.find((x) => x.id === 'tim~Home');
    const ic = idx.find((x) => x.id === 'tim~Kelas');
    check('indeks: tag + bagian per heading', ih && ih.tags.includes('rules') && ih.sections.some((x) => x.id === 'Bonus-Action' && x.heading === 'Bonus Action' && x.text === 'x'), JSON.stringify(ih));
    check('indeks: Extra Skill TIDAK ikut (tidak bisa dicari)', ic && !/rahasia|bocor/i.test(JSON.stringify(ic)) && ic.sections.some((x) => x.heading === 'Senjata'));
    check('indeks: note privat ditandai, tidak menggagalkan yang lain', idx.find((x) => x.id === 'tim~Privat').error && ih);

    const p = await get('/api/wiki/tim~Privat');
    check('note privat → pesan jelas', p.status === 502 && /privat/i.test(p.error), p.error);

    WIKI.down = true;
    const s = await get('/api/wiki/tim~Home');
    check('HackMD gagal → versi tersimpan + tanda', s.status === 200 && s.stale === true);
    WIKI.down = false;
    check('note di luar daftar ditolak', (await get('/api/wiki/tim~Lain')).status === 404);

    // Unit kecil (tanpa server).
    const wiki = require('../src/wiki');
    check('==sorotan== boleh berisi "="', wiki.render('==DC = 8==').html.includes('<mark>DC = 8</mark>'));
    check('format tag lain (daftar, [..], HackMD lama)', JSON.stringify(wiki.parseTags('---\ntags:\n  - a\n  - "#B"\ntitle: t\n---\nx')) === '["a","b"]'
      && JSON.stringify(wiki.parseTags('---\ntags: [a, b]\n---')) === '["a","b"]'
      && JSON.stringify(wiki.parseTags('# J\n###### tags: `sesi` `dnd`')) === '["sesi","dnd"]'
      && wiki.parseTags('# tanpa tag').length === 0);
  } finally {
    WIKI.down = false;
    for (const id of ids) if (id) await dm.emit2('defDelete', { kind: 'wiki', id });
  }
};
