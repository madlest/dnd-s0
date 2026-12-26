// Ikon Tabler menggantikan emoji: :ic-nama: di wiki → <svg>, nama tak dikenal tetap teks; ikon menu Kompendium = nama ikon;
// vendor/icons.js tersaji untuk semua halaman.
module.exports = async (t) => {
  const { check, codes, BASE } = t;
  const dm = await t.as(codes.DM);
  const cookie = async (code) => (await t.login(code)).cookie;
  const [dmC, k1C] = [await cookie(codes.DM), await cookie(codes.K1)];
  const req = async (url, c, body) => {
    const r = await fetch(`${BASE}${url}`, body === undefined ? { headers: { cookie: c } }
      : { method: 'POST', headers: { cookie: c, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  };
  const js = await fetch(`${BASE}/vendor/icons.js`);
  const jsText = await js.text();
  check('vendor/icons.js tersaji + lisensi Tabler', js.status === 200 && /Tabler Icons \(MIT/.test(jsText) && jsText.includes('"pin"'));
  for (const page of ['/wiki', '/pemain', '/dm', '/']) {
    const html = await (await fetch(`${BASE}${page}`, { headers: { cookie: dmC } })).text();
    if (/<html/.test(html)) check(`${page} memuat vendor/icons.js sebelum theme.js`, html.indexOf('/vendor/icons.js') > 0 && html.indexOf('/vendor/icons.js') < html.indexOf('/theme.js'));
  }
  const guide = await req('/api/wiki/panduan', k1C);
  check('panduan: :ic-lock: jadi <svg>, tanpa emoji', /<svg[^>]*class="ic"/.test(guide.html) && !guide.html.includes(':ic-lock:')
    && !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(guide.html));
  const tree = await req('/api/wiki', k1C);
  const data = (tree.tree || []).find((n) => n.data);
  check('menu Kompendium: ikon = nama ikon', !data || data.children.every((c) => !c.icon || /^[a-z0-9-]+$/.test(c.icon)), JSON.stringify(data && data.children.map((c) => c.icon)));

  // Tombol Edit Kompendium → tab Data jenis itu; tiap entri punya pensil ke formnya (DM saja).
  const it = await req('/api/wiki/item', dmC);
  check('Edit halaman Item → /dm#data/item', it.editUrl === '/dm#data/item', it.editUrl);
  check('entri item: pensil ke form entri (DM)', /class="ent-edit" href="\/dm#data\/item\/[^"]+"/.test(it.html));
  check('pemain: tanpa pensil', !(await req('/api/wiki/item', k1C)).html.includes('ent-edit'));
  const st = await req('/api/wiki/status', dmC);
  check('Edit halaman Status → /dm#data/status + pensil', st.editUrl === '/dm#data/status' && st.html.includes('href="/dm#data/status/'));
  const kc = await req('/api/wiki/karakter-K1', dmC);
  check('Edit halaman karakter → kartunya', kc.editUrl === '/dm#karakter/K1', kc.editUrl);

  const { parseClassList } = require('../src/classlist');
  const cl = parseClassList('# Melee\n## Warrior\n### Skills\n#### Spell Tier 1: Leap :upgradable:\nLompat.\n');
  check('Class Lists: :upgradable: tidak ikut nama skill', cl.skills[0]?.name === 'Leap', JSON.stringify(cl.skills));
  let rowId = null;
  try {
    const nw = await req('/api/wiki-new', dmC, { title: 'Uji Ikon' });
    await req('/api/wiki-save', dmC, { id: nw.id, title: 'Uji Ikon', body: 'Kunci :ic-lock: dan :ic-tidak-ada: dan `kode`\n\n**Leap** :upgradable: dan `:upgradable:`\n\n## Shove :upgradable:\n\n++garis bawah++ ~~dicoret~~ C++ dan D++\n\n## Judul ++bawah++\n\n1. satu\n2. dua', base: 0 });
    const pg = await req(`/api/wiki/${nw.id}`, k1C);
    check(':ic-nama: dikenal → svg, tak dikenal tetap teks', /<svg[^>]*class="ic"[^]*<\/svg> dan :ic-tidak-ada:/.test(pg.html), pg.html);
    check(':upgradable: → penanda (bukan di dalam kode), judul & daftar isi bersih', (pg.html.match(/class="ex-star"[^>]*data-tip="Upgradable"/g) || []).length === 2 && pg.html.includes('<code>:upgradable:</code>') && pg.toc.some((h) => h.text === 'Shove'), pg.html);
    check('++teks++ → <ins>, ~~teks~~ → <s>, "C++ dan D++" tetap teks', pg.html.includes('<ins>garis bawah</ins>') && pg.html.includes('<s>dicoret</s>') && pg.html.includes('C++ dan D++'), pg.html);
    check('judul dengan ++…++: id & daftar isi tanpa token', pg.toc.some((h) => h.text === 'Judul bawah') && !/UL[0-9a-f]{8}/.test(pg.html), JSON.stringify(pg.toc));
    check('daftar bernomor', /<ol>\s*<li>satu<\/li>/.test(pg.html));
    for (let i = 0; i < 50 && !dm.last().wikiPages.some((p) => p.noteId === nw.id); i++) await new Promise((r) => setTimeout(r, 20));
    rowId = dm.last().wikiPages.find((p) => p.noteId === nw.id).id;
  } finally {
    if (rowId) await dm.emit2('defDelete', { kind: 'wiki', id: rowId });
  }
};
