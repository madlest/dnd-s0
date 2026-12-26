// [[Bonus Action]]: istilah = judul "## Nama" di halaman berjudul "… Istilah"; teks [[…]] di Class Lists tidak bocor mentah ke kartu.
module.exports = async (t) => {
  const { codes, check, BASE } = t;
  const [dmC, k1C] = [(await t.login(codes.DM)).cookie, (await t.login(codes.K1)).cookie];
  const post = async (p, body, cookie = dmC) => (await fetch(`${BASE}${p}`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  const get = async (p, cookie = dmC) => (await fetch(`${BASE}${p}`, { headers: { cookie } })).json();
  const made = [];
  const page = async (title, body) => { const n = await post('/api/wiki-new', { title }); made.push(n.id); const s = await get(`/api/wiki-src/${encodeURIComponent(n.id)}`); await post('/api/wiki-save', { id: n.id, title, body, base: s.version }); return n.id; };
  const glos = await page('Uji Istilah', '# Aksi\n\n## Aksi Uji\nHanya kalau **diizinkan** [[Stun]].\n\nParagraf dua.\n\n:::dm\n## Istilah Rahasia\nRAHASIA-DM\n:::\n\n## Stun\nBukan ini.\n');
  const use = await page('Uji Pakai', '[[Aksi Uji]] lalu [[Aksi Uji|aksi itu]], [[Stun]], [[Istilah Rahasia]]');
  const html = (await get(`/api/wiki/${encodeURIComponent(use)}`, k1C)).html;
  check('istilah: link ke judulnya + keterangan dari paragraf pertama', html.includes(`href="/wiki#${encodeURIComponent(glos)}/Aksi-Uji" data-tip="Aksi Uji&#10;Hanya kalau diizinkan Stun."`) && html.includes('st-term') && html.includes('>aksi itu</a>'), html);
  check('status tetap didahulukan daripada istilah bernama sama', /href="\/wiki#status\/Stun"/.test(html), html);
  check('istilah di blok DM tidak bocor', !html.includes('RAHASIA') && !/Istilah-Rahasia/.test(html), html);
  const links = (await get('/api/wiki-links')).links;
  check('istilah ada di saran editor', links.some((l) => l.label === 'Aksi Uji' && l.kind === 'istilah') && !links.some((l) => l.label === 'Istilah Rahasia'));
  const { plain } = require('../src/classlist');
  check('teks kartu: [[…]] jadi teks biasa', plain('Target [[Stun]] / [[status:Mark|Marked]] / [[halaman:Aturan#Rest]] / ==[[Bonus Action]]== :upgradable:') === 'Target Stun / Marked / Rest / Bonus Action', plain('[[halaman:Aturan#Rest]]'));
  const dm = await t.as(codes.DM);
  for (const id of made) await dm.emit2('defDelete', { kind: 'wiki', id: dm.last().wikiPages.find((p) => p.noteId === id).id });
};
