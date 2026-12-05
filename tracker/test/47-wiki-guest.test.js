// Wiki tamu: /tamu/<alamat> tanpa login, hanya baca. Admin menyalakan per dunia (worldGuest).
module.exports = async (t) => {
  const { check, codes, BASE } = t;
  const raw = async (url, cookie, body) => fetch(`${BASE}${url}`, body === undefined ? { headers: cookie ? { cookie } : {}, redirect: 'manual' }
    : { method: 'POST', headers: { ...(cookie ? { cookie } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify(body), redirect: 'manual' });
  const req = async (url, cookie, body) => { const r = await raw(url, cookie, body); return { status: r.status, setCookie: r.headers.get('set-cookie') || '', ...(await r.json().catch(() => ({}))) }; };
  const admin = await t.as(codes.Admin);
  const dm = await t.as(codes.DM);
  const dmC = (await t.login(codes.DM)).cookie;
  const world = admin.last().worlds[0];

  check('tamu mati: /tamu/x → 404', (await raw('/tamu/coba-tamu')).status === 404);
  check('bukan Admin tidak bisa menyalakan', !!(await dm.emit2('worldGuest', { id: world.id, slug: 'coba-tamu' })).error);
  check('alamat tidak valid ditolak', !!(await admin.emit2('worldGuest', { id: world.id, slug: 'A B' })).error);
  check('Admin menyalakan', (await admin.emit2('worldGuest', { id: world.id, slug: 'coba-tamu' })).ok);
  check('state Admin berisi alamat', admin.last().worlds.find((w) => w.id === world.id).guestSlug === 'coba-tamu');

  const go = await raw('/tamu/coba-tamu');
  const gc = /wikitamu=[^;]*/.exec(go.headers.get('set-cookie') || '')?.[0];
  check('/tamu/<alamat> → cookie + ke /wiki', go.status === 302 && gc === 'wikitamu=coba-tamu' && go.headers.get('location') === '/wiki');
  check('noindex di semua jawaban', go.headers.get('x-robots-tag') === 'noindex, nofollow' && /Disallow: \//.test(await (await raw('/robots.txt')).text()));

  const w = await req('/api/wiki', gc);
  check('tamu: daftar wiki dunia itu', w.status === 200 && w.role === 'Tamu' && w.guestSlug === 'coba-tamu' && !w.chars && Array.isArray(w.tree));
  const flat = (nodes) => nodes.flatMap((n) => [...(n.id ? [n] : []), ...flat(n.children || [])]);
  const ids = flat(w.tree).map((n) => n.id);
  check('tamu: Kompendium & karakter terlihat', ids.includes('class-warrior') && ids.some((id) => id.startsWith('karakter-')));

  // Catatan DM & catatan khusus campaign tidak terlihat.
  const nw = await req('/api/wiki-new', dmC, { title: 'Catatan Tamu Uji' });
  const base = (await req(`/api/wiki-src/${nw.id}`, dmC)).version;
  await req('/api/wiki-save', dmC, { id: nw.id, title: 'Catatan Tamu Uji', body: 'Umum tamu.\n\n:::dm\nRAHASIA-DM-TAMU\n:::', base });
  for (let i = 0; i < 50 && !dm.last().wikiPages.some((p) => p.noteId === nw.id); i++) await new Promise((x) => setTimeout(x, 20));
  const row = dm.last().wikiPages.find((p) => p.noteId === nw.id);
  const pg = await req(`/api/wiki/${nw.id}`, gc);
  check('tamu: catatan umum terbaca tanpa blok DM', pg.status === 200 && pg.html.includes('Umum tamu') && !pg.html.includes('RAHASIA-DM-TAMU') && !pg.editUrl);
  await dm.emit2('defSave', { kind: 'wiki', id: row.id, values: { title: 'Catatan Tamu Uji', campaignId: dm.last().campaign.id } });
  check('tamu: catatan khusus campaign tidak terlihat', (await req(`/api/wiki/${nw.id}`, gc)).status === 404);
  await dm.emit2('defDelete', { kind: 'wiki', id: row.id });

  // Tidak bisa menulis apa pun.
  check('tamu: komentar ditolak', (await req('/api/wiki-comment', gc, { page: 'panduan', section: '', kind: 'umum', body: 'x' })).status === 401);
  check('tamu: panel server ditolak', (await req('/api/wiki-panel?page=panduan', gc)).status === 401);
  check('tamu: editor ditolak', (await req('/api/wiki-src/panduan', gc)).status === 401);
  check('tamu: halaman tracker ditolak', (await req('/api/me', gc)).status === 401);

  // Extra Skill: konfirmasi di cookie browser.
  const ex = dm.last().skillDefs.find((s) => s.source === 'extra' && s.cls === 'Warrior');
  check('tamu: Extra Skill tertutup', !(await req('/api/wiki/class-warrior', gc)).html.includes(ex.name));
  const sp = await req('/api/wiki-spoiler', gc, { cls: 'Warrior' });
  const spC = /wikispoil=[^;]*/.exec(sp.setCookie)?.[0];
  check('tamu: konfirmasi → cookie', sp.ok && !!spC);
  check('tamu: dengan cookie itu Extra Skill terbuka', (await req('/api/wiki/class-warrior', `${gc}; ${spC}`)).html.includes(ex.name));
  check('tamu: tidak tercatat di log DM', !dm.last().log.some((l) => l.action === 'Buka spoiler Extra Skill' && /Tamu/.test(l.actor)));

  // Dimatikan → cookie lama tidak berlaku.
  await admin.emit2('worldGuest', { id: world.id, slug: '' });
  check('dimatikan: cookie lama ditolak', (await req('/api/wiki', gc)).status === 401);
};
