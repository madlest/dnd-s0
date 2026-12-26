// {{daftar:Item}} / {{daftar:Status}}: tabel di catatan wiki yang mengikuti tab Data, disaring per penonton.
module.exports = async (t) => {
  const { codes, check, BASE } = t;
  const dm = await t.as(codes.DM);
  const player = (await t.login(codes.K2)).cookie;
  const dmC = (await t.login(codes.DM)).cookie;
  const preview = async (body) => {
    const r = await fetch(`${BASE}/api/wiki-preview`, { method: 'POST', headers: { cookie: dmC, 'Content-Type': 'application/json' }, body: JSON.stringify({ body }) });
    return (await r.json()).html || '';
  };
  const made = [];
  const save = async (kind, values) => { await dm.emit2('defSave', { kind, values }); };
  await save('item', { name: 'Barang Daftar', category: 'Uji Daftar', effect: 'Teks **polos** | [[Rahasia]] {{Warrior.HPMax}}', lore: 'LORE-RAHASIA', loreVisibility: 'dm' });
  await save('status', { name: 'Status Daftar', category: 'Debuff', desc: 'Keterangan awal' });

  const items = await preview('{{daftar:Item}}');
  check('daftar item: tabel dari tab Data', items.includes('<table>') && items.includes('Barang Daftar'));
  check('daftar item: teks database tidak diproses sebagai format/penanda', items.includes('Teks **polos** | [[Rahasia]] {{Warrior.HPMax}}'), (items.split('Barang Daftar</a>')[1] || items).slice(0, 300));
  check('daftar item: tanpa lore', !items.includes('LORE-RAHASIA'));
  const one = await preview('{{daftar:Item:uji daftar}}');
  check('daftar item bisa disaring kategori', one.includes('Barang Daftar') && (one.match(/<tr>/g) || []).length === 2);
  const st = await preview('{{daftar:Status:Debuff}}');
  check('daftar status disaring kelompok', st.includes('Status Daftar') && st.includes('Keterangan awal'));
  const rin = await preview('# X\n\n{{rincian:Status:Debuff}}');
  check('rincian status: judul sendiri (id tetap) + keterangan', /<h2 id="h-Status-Daftar">Status Daftar<\/h2>\s*<p>Keterangan awal<\/p>/.test(rin), rin.slice(0, 400));
  const stun = rin.split('id="h-Stun"')[1]?.split('<h2')[0] || '';
  check('rincian status: skill yang menyebutnya, dengan link', /Disebut di skill/.test(stun) && /href="[^"]*#?class-/.test(stun), stun.slice(0, 500));
  check('rincian: jenis lain / kategori kosong ditandai', (await preview('{{rincian:Item}}')).includes('ph bad') && (await preview('{{rincian:Status:Tidak Ada}}')).includes('ph bad'));
  check('kategori / jenis tak dikenal ditandai', (await preview('{{daftar:Item:Tidak Ada}}')).includes('ph bad') && (await preview('{{daftar:Hantu}}')).includes('ph bad'));
  check('di dalam blok kode tidak diganti', (await preview('```\n{{daftar:Item}}\n```')).includes('{{daftar:Item}}'));

  const nw = await (await fetch(`${BASE}/api/wiki-new`, { method: 'POST', headers: { cookie: dmC, 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Halaman Daftar' }) })).json();
  const sv = await fetch(`${BASE}/api/wiki-save`, { method: 'POST', headers: { cookie: dmC, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: nw.id, title: 'Halaman Daftar', body: '# A\n{{daftar:Status}}\n\n:::dm\n{{daftar:Item}}\n:::', base: 0 }) });
  const page = async () => (await (await fetch(`${BASE}/api/wiki/${nw.id}`, { headers: { cookie: player } })).json()).html || '';
  const first = await page();
  check('halaman tersimpan: status ditandai untuk pemain', /class="(wl )?stl st-/.test(first));
  check('pemain melihat daftar; daftar di blok :::dm tidak terkirim', sv.ok && first.includes('Keterangan awal') && !first.includes('Barang Daftar'));
  const marks = await preview('## Status Daftar\n\nKena Status Daftar. `Status Daftar`');
  check('catatan: nama status ditandai + keterangan', (marks.match(/class="stl st-debuff"/g) || []).length === 1 && marks.includes('data-tip="Status Daftar · Debuff&#10;Keterangan awal"'), marks);
  check('catatan: judul & kode tidak ditandai', /<h2[^>]*>Status Daftar<\/h2>/.test(marks) && marks.includes('<code>Status Daftar</code>'));

  const row = dm.last().rules.statuses.find((s) => s.name === 'Status Daftar');
  await dm.emit2('defSave', { kind: 'status', id: row.id, values: { name: 'Status Daftar', category: 'Debuff', desc: 'Keterangan baru' } });
  check('tab Data diubah → catatan ikut berubah', (await page()).includes('Keterangan baru'));

  for (let i = 0; i < 50 && !dm.last().wikiPages.some((p) => p.noteId === nw.id); i++) await new Promise((r) => setTimeout(r, 20));
  made.push(['wiki', dm.last().wikiPages.find((p) => p.noteId === nw.id).id], ['status', row.id], ['item', dm.last().rules.items.find((i) => i.name === 'Barang Daftar').id]);
  for (const [kind, id] of made) await dm.emit2('defDelete', { kind, id });
};
