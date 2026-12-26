// Kenyamanan tab Data & editor: ubah massal (defBulk) + saran {{…}} (/api/wiki-tokens).
module.exports = async (t) => {
  const { codes, check, BASE } = t;
  const dm = await t.as(codes.DM); const p1 = await t.as(codes.K1);
  const D = () => dm.last();
  const item = (n) => D().rules.items.find((i) => i.name === n);
  const bulk = (p, s = dm) => s.emit2('defBulk', p);
  for (const n of ['Massal A', 'Massal B', 'Massal C']) await dm.emit2('defSave', { kind: 'item', values: { name: n, effect: `isi ${n}`, category: 'Uji', tags: 'lama', price: 5 } });
  const ids = ['Massal A', 'Massal B'].map((n) => item(n).id);

  check('massal: pemain ditolak', !!(await bulk({ kind: 'item', ids, values: { price: 1 } }, p1)).error && item('Massal A').price === 5);
  const r = await bulk({ kind: 'item', ids: [...ids, ids[0]], values: { price: 40 } });
  check('massal: hanya yang dipilih & kolom itu yang berubah', r.ok && item('Massal A').price === 40 && item('Massal B').price === 40 && item('Massal C').price === 5
    && item('Massal A').effect === 'isi Massal A' && item('Massal A').category === 'Uji', JSON.stringify(r));
  check('massal: satu log', D().log.filter((l) => /diubah massal/.test(l.field || l.action || JSON.stringify(l))).length === 1);
  await bulk({ kind: 'item', ids, tagMode: 'add', tags: 'baru, LAMA' });
  check('massal: tambah tag tanpa dobel', (item('Massal A').tags || []).map((x) => x.toLowerCase()).sort().join() === 'baru,lama', JSON.stringify(item('Massal A').tags));
  await bulk({ kind: 'item', ids, tagMode: 'remove', tags: 'Baru' });
  check('massal: buang tag', (item('Massal A').tags || []).map((x) => x.toLowerCase()).join() === 'lama' && item('Massal C').tags.join() === 'lama');
  check('massal: nama & kolom tidak dikenal ditolak', !!(await bulk({ kind: 'item', ids, values: { name: 'Sama' } })).error && !!(await bulk({ kind: 'item', ids: [], values: { price: 1 } })).error
    && !!(await bulk({ kind: '__proto__', ids, values: { price: 1 } })).error && !!(await bulk({ kind: 'lore', ids, values: { body: 'x' } })).error);
  const bad = await bulk({ kind: 'item', ids: [ids[0], 99999999], values: { price: 77 } });
  check('massal: satu gagal → semua batal', !!bad.error && item('Massal A').price === 40, JSON.stringify(bad));

  const extra = D().skillDefs.filter((s) => s.source === 'extra' && !s.missing).slice(0, 2);
  const b = await bulk({ kind: 'skill', ids: extra.map((s) => s.id), values: { learnable: true, learnCost: 3 } });
  const now = () => D().skillDefs.filter((s) => extra.some((x) => x.id === s.id));
  check('massal: skill "bisa dipelajari" + harga', b.ok && now().every((s) => s.learnable && s.learnCost === 3), JSON.stringify(b));
  check('massal: "Tampil di wiki" tidak bisa massal (spoiler)', !!(await bulk({ kind: 'skill', ids: extra.map((s) => s.id), values: { wikiPublic: true } })).error && now().every((s) => !s.wikiPublic));
  for (const s of extra) await dm.emit2('defSave', { kind: 'skill', id: s.id, values: { learnable: s.learnable, learnCost: s.learnCost } });

  await dm.emit2('defSave', { kind: 'lore', values: { name: 'Lore Massal', body: 'rahasia', visibility: 'dm' } });
  const get = async (code) => { const res = await fetch(`${BASE}/api/wiki-tokens`, { headers: { cookie: (await t.login(code)).cookie } }); return { status: res.status, body: await res.text() }; };
  const tk = await get(codes.DM);
  check('saran {{: lore, daftar, keterangan (tanpa isi lore)', ['lore:Lore Massal', 'daftar:Item:Uji', 'Item.Massal A.Deskripsi', 'daftar:Status'].every((x) => tk.body.includes(`"${x}"`)) && !tk.body.includes('rahasia'), tk.body.slice(0, 400));
  const pv = await (await fetch(`${BASE}/api/wiki-preview`, { method: 'POST', headers: { cookie: (await t.login(codes.DM)).cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ body: 'A {{Item.Massal A.Deskripsi}}\n\n{{daftar:Item:Uji}}' }) })).json();
  check('saran {{ memang dikenal wiki', pv.html.includes('isi Massal A') && pv.html.includes('Massal C') && !/ph bad/.test(pv.html), pv.html);
  const pl = await get(codes.K1);
  check('saran {{ hanya untuk DM/Admin', pl.status >= 400 && !pl.body.includes('Lore Massal'), String(pl.status));
  for (const n of ['Massal A', 'Massal B', 'Massal C']) await dm.emit2('defDelete', { kind: 'item', id: item(n).id });
  await dm.emit2('defDelete', { kind: 'lore', id: D().wikiLore.find((l) => l.name === 'Lore Massal').id });
};
