// Wiki dari HackMD (lewat link download, tanpa kuota API): folder, link antar-note, Extra Skill dibuang,
// note privat, versi tersimpan saat HackMD gagal. Dijalankan di proses uji dengan HackMD palsu.
const http = require('http');
const path = require('path');

module.exports = async (t) => {
  const { check, WIKI } = t;
  const origin = `http://127.0.0.1:${WIKI.hackmdPort}`;
  let down = false;
  const NOTES = {
    '@tim/Home': `---\ntags: x, Rules\n---\n# Home\n[TOC]\nLihat [Kelas](${origin}/AbCdEf123#Warrior) dan [luar](https://example.com). Ke [bawah](#Bonus-Action).\n## Bonus Action\nx\n## Status Effects & Istilah\n### Melee\n#### Terlalu dalam\n### Melee\ny`,
    AbCdEf123: '# Class Lists\n## Warrior\nHP 50\n### Skills\nSkill umum\n### Extra Skill\n:::spoiler Level 3\n* Jurus Rahasia : bocor\n:::\n#### Sub rahasia\nmasih rahasia\n### Senjata\nPedang',
    '@tim/Privat': null,
  };
  const srv = http.createServer((req, res) => {
    const m = /^\/(.+)\/download$/.exec(req.url);
    const key = m && decodeURIComponent(m[1]);
    if (down) { res.writeHead(500); return res.end(); }
    if (key === '@tim/Privat') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!DOCTYPE html><html>login</html>'); }
    if (key in NOTES) { res.writeHead(200, { 'Content-Type': 'text/markdown' }); return res.end(NOTES[key]); }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => srv.listen(WIKI.hackmdPort, '127.0.0.1', r));
  const saved = { ...process.env };
  try {
    Object.assign(process.env, { HACKMD_ORIGIN: origin, HACKMD_CACHE_MS: '0' });
    delete process.env.OUTLINE_URL; delete process.env.OUTLINE_API_KEY;
    const rules = require('../src/rules');
    const { noteRef } = require('../src/sheet-tabs');
    delete require.cache[require.resolve(path.join(__dirname, '../src/wiki'))];
    const wiki = require('../src/wiki');
    check('mode daftar (bukan Outline)', wiki.MODE === 'hedgedoc');

    const entry = (title, links, folder, order) => {
      const refs = links.map(noteRef);
      return { id: refs[0].id, title, order, folder, src: refs[0].src, edit: refs[0].edit, aliases: refs.map((r) => r.url) };
    };
    const home = entry('Home', [`${origin}/@tim/Home`], 'DnD S0', 1);
    const cls = entry('Class Lists', [`${origin}/@tim/ClassLists`, `${origin}/AbCdEf123`], 'DnD S0/Aturan', 2);
    cls.src = `${origin}/AbCdEf123/download`; // isi diambil dari alamat kedua (lihat NOTES)
    const priv = entry('Privat', [`${origin}/@tim/Privat`], '', 3);
    rules.setRules({ ...rules.getRaw(), wiki: [home, cls, priv] });

    const tree = await wiki.tree();
    const dnd = tree[0].children.find((n) => n.title === 'DnD S0');
    check('folder bertingkat dari kolom Folder', dnd && dnd.children[0].id === home.id && dnd.children[1].title === 'Aturan' && dnd.children[1].children[0].id === cls.id);
    check('note tanpa folder di akar', tree[0].children.some((n) => n.id === priv.id));

    const h = await wiki.page(home.id, true);
    check('note HackMD tampil', h.status === 200 && h.html.includes('<h1 id="h-Home">Home</h1>') && !h.html.includes('tags: x'), h.error || '');
    check('link ke note lain (alamat kedua) → tracker + bagiannya', h.html.includes(`href="/wiki#${encodeURIComponent(cls.id)}/Warrior"`), h.html);
    check('link "#Bagian" di note yang sama → tracker', h.html.includes(`href="#${encodeURIComponent(home.id)}/Bonus-Action"`));
    check('id heading sama seperti HackMD', h.html.includes('id="h-Bonus-Action"') && h.html.includes('id="h-Status-Effects--Istilah"'));
    check('heading kembar → -1 (seperti HackMD)', h.html.includes('id="h-Melee"') && h.html.includes('id="h-Melee-1"'));
    check('daftar isi H1–H3 saja', JSON.stringify(h.toc.map((x) => `${x.level}${x.id}`)) === JSON.stringify(['1Home', '2Bonus-Action', '2Status-Effects--Istilah', '3Melee', '3Melee-1']), JSON.stringify(h.toc));
    check('==sorotan== boleh berisi "="', wiki.render('==DC = 8==').html.includes('<mark>DC = 8</mark>'));
    check('[TOC] → tempat daftar isi', h.html.includes('<div class="wiki-toc-inline"></div>') && !h.html.includes('[TOC]'));
    check('link luar tetap', h.html.includes('href="https://example.com"'));
    check('DM dapat link edit HackMD', h.editUrl === `${origin}/@tim/Home`);
    check('pemain tidak dapat link edit', (await wiki.page(home.id, false)).editUrl === null);

    const c = await wiki.page(cls.id);
    check('bagian "Extra Skill" (dan subjudulnya) SELALU dibuang', c.status === 200 && !/Rahasia|rahasia|bocor/.test(c.html), c.html);
    check('bagian setelahnya tetap tampil', c.html.includes('Senjata') && c.html.includes('Skill umum'));
    check('Extra Skill tidak masuk daftar isi', c.toc.every((x) => !/extra|rahasia/i.test(x.text)) && c.toc.some((x) => x.text === 'Senjata'));

    check('tag dari metadata note', JSON.stringify(h.tags) === '["x","rules"]', JSON.stringify(h.tags));
    check('format tag lain (daftar, [..], HackMD lama)', JSON.stringify(wiki.parseTags('---\ntags:\n  - a\n  - "#B"\ntitle: t\n---\nx')) === '["a","b"]'
      && JSON.stringify(wiki.parseTags('---\ntags: [a, b]\n---')) === '["a","b"]'
      && JSON.stringify(wiki.parseTags('# J\n###### tags: `sesi` `dnd`')) === '["sesi","dnd"]'
      && wiki.parseTags('# tanpa tag').length === 0);

    const idx = await wiki.index();
    const ih = idx.find((x) => x.id === home.id);
    const ic = idx.find((x) => x.id === cls.id);
    check('indeks: tag + bagian per heading', ih && ih.tags.includes('rules') && ih.sections.some((x) => x.id === 'Bonus-Action' && x.heading === 'Bonus Action' && x.text === 'x'), JSON.stringify(ih));
    check('indeks: Extra Skill TIDAK ikut (tidak bisa dicari)', ic && !/rahasia|bocor/i.test(JSON.stringify(ic)) && ic.sections.some((x) => x.heading === 'Senjata'));
    check('indeks: note privat ditandai, tidak menggagalkan yang lain', idx.find((x) => x.id === priv.id).error && ih);

    const p = await wiki.page(priv.id);
    check('note privat → pesan jelas', p.status === 502 && /privat/i.test(p.error), p.error);

    down = true;
    const s = await wiki.page(home.id);
    check('HackMD gagal → versi tersimpan + tanda', s.status === 200 && s.stale === true);
    check('note di luar daftar ditolak', (await wiki.page('tim~Lain')).status === 404);
    check('link situs lain ditolak di tab Wiki', noteRef('https://evil.example/@tim/x') === null);
  } finally {
    for (const k of ['HACKMD_ORIGIN', 'HACKMD_CACHE_MS', 'OUTLINE_URL', 'OUTLINE_API_KEY']) { if (k in saved) process.env[k] = saved[k]; else delete process.env[k]; }
    srv.close();
  }
};
