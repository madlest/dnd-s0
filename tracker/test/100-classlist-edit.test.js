// TODO 9 tahap B2 — Class Lists dipindah ke tracker & diedit di editor wiki: simpan langsung mengganti class/skill,
// HackMD tidak dibaca lagi, bagian Unlockable Skill yang tidak terbaca = peringatan, skill turun drastis butuh "Saya yakin", riwayat, kembali ke HackMD.
// Jalan SETELAH 99-classlist-source (memakai note Class Lists palsu dari uji itu).
const NOTE = `# Melee
## Warrior // Petarung
### Stats
| HP | 60/60 |
| MP | 50/50 |
| AC | 13 |
### Skills
#### Cantrip 1: Pukul Baru (7 MP)
Pukul.
#### Spell Tier 1: Tebas (12 MP)
Tebas.
### Extra Skill
:::spoiler Level 3
* Jurus Rahasia Pindahan : spoiler
:::
`;

module.exports = async (t) => {
  const { codes, check, BASE, WIKI } = t;
  const put = (body) => fetch(`http://127.0.0.1:${WIKI.fakePort}/_classlist`, { method: 'PUT', body });
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  const cookie = async (code) => (await t.login(code)).cookie;
  const [dmC, k1C] = [await cookie(codes.DM), await cookie(codes.K1)];
  const req = async (url, c, body) => {
    const r = await fetch(`${BASE}${url}`, body === undefined ? { headers: { cookie: c } }
      : { method: 'POST', headers: { cookie: c, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  };
  const waitState = async (cond) => { for (let i = 0; i < 50 && !cond(); i++) await new Promise((r) => setTimeout(r, 20)); return cond(); };

  await put(NOTE);
  await dm.emit2('refreshSources', {});
  check('awal: Class Lists dari HackMD', dm.last().classlist.owner === 'hackmd' && dm.last().rules.skills.some((s) => s.name === 'Pukul Baru'));
  check('pemain tidak bisa membuka sumber Class Lists', (await req('/api/wiki-src/classlist', k1C)).status === 403);
  const s0 = await req('/api/wiki-src/classlist', dmC);
  check('sumber sebelum pindah: belum disimpan, isi kosong', s0.status === 200 && s0.kind === 'classlist' && !s0.stored && s0.body === '');
  check('wiki class: Edit → HackMD', /Class Lists di HackMD/.test((await req('/api/wiki/class-warrior', dmC)).editLabel));

  // ===== Pindah =====
  const mv = await req('/api/wiki-move', dmC, { id: 'classlist' });
  check('pindahkan Class Lists ke tracker', mv.ok, JSON.stringify(mv));
  const s1 = await req('/api/wiki-src/classlist', dmC);
  check('isi pindahan: bagian Extra Skill format lama (tidak terbaca) dibuang, judul jadi Base Skills', s1.stored && s1.version >= 1 && s1.body.includes('Pukul Baru') && !/Extra Skill|Jurus Rahasia/.test(s1.body) && s1.body.includes('### Base Skills') && !s1.body.includes('### Skills'));
  check('state DM: owner tracker', await waitState(() => dm.last().classlist.owner === 'tracker'));
  check('wiki class: Edit → editor tracker di class itu', (await req('/api/wiki/class-warrior', dmC)).editUrl === '/wiki-edit#class:Warrior');
  check('pindah lagi ditolak', (await req('/api/wiki-move', dmC, { id: 'classlist' })).status === 400);
  await put(NOTE.replace('Pukul Baru (7 MP)', 'Pukul Baru (99 MP)'));
  await dm.emit2('refreshSources', {});
  check('HackMD tidak dibaca lagi', dm.last().rules.skills.find((s) => s.name === 'Pukul Baru').mp === 7 && !dm.last().classlist.error);

  // ===== Pratinjau =====
  const pv = await req('/api/wiki-preview', dmC, { id: 'classlist', body: s1.body.replace('Tebas (12 MP)', 'Tebas (x MP)') });
  check('pratinjau: hasil baca class/skill', pv.parse && pv.parse.counts.classes === 1 && pv.html.includes('Petarung'), JSON.stringify(pv.parse));

  // ===== Simpan =====
  const v = s1.version;
  const added = s1.body.replace('#### Spell Tier 1: Tebas (12 MP)', '#### Cantrip 2: Sapu Editor (4 MP)\nSapu.\n#### Spell Tier 1: Tebas (12 MP)');
  const sv = await req('/api/wiki-save', dmC, { id: 'classlist', body: added, base: v });
  check('simpan → versi baru, skill langsung dipakai', sv.ok && sv.version === v + 1 && sv.counts.skills === 3, JSON.stringify(sv));
  check('pemain dapat skill dari editor', await waitState(() => (p1.last().rules.skills || []).some((s) => s.name === 'Sapu Editor' && s.mp === 4)));
  check('versi lama → bentrok 409', (await req('/api/wiki-save', dmC, { id: 'classlist', body: added + '\n', base: v })).status === 409);
  const nExtra = dm.last().rules.extraSkills.length;
  const ex = await req('/api/wiki-preview', dmC, { id: 'classlist', body: `${added}\n### Unlockable Skill\n* tanpa biaya\n` });
  check('Unlockable Skill yang tidak terbaca = peringatan, daftar lama tetap', ex.parse.warnings.some((w) => /Unlockable/.test(w)) && nExtra > 0 && dm.last().rules.extraSkills.length === nExtra, JSON.stringify(ex.parse));
  const broken = await req('/api/wiki-save', dmC, { id: 'classlist', body: 'tulisan acak', base: v + 1 });
  check('format rusak ditolak, aturan tetap', broken.status === 400 && dm.last().rules.skills.some((s) => s.name === 'Sapu Editor'));
  const oneSkill = added.replace(/#### Cantrip 1[\s\S]*?(?=#### Spell)/, '').replace(/#### Cantrip 2[\s\S]*?(?=#### Spell)/, '');
  const drop = await req('/api/wiki-save', dmC, { id: 'classlist', body: oneSkill, base: v + 1 });
  check('skill turun drastis ditolak tanpa "Saya yakin"', drop.status === 400 && /turun drastis/.test(drop.error), JSON.stringify(drop));
  const forced = await req('/api/wiki-save', dmC, { id: 'classlist', body: oneSkill, base: v + 1, force: true });
  check('dengan "Saya yakin" tersimpan', forced.ok && forced.counts.skills === 1);
  check('pemain tidak bisa menyimpan', (await req('/api/wiki-save', k1C, { id: 'classlist', body: added, base: v + 2 })).status === 403);

  // ===== Riwayat =====
  const hist = (await req('/api/wiki-history/classlist', dmC)).versions;
  check('riwayat Class Lists', hist[0].version === v + 2 && hist.some((h) => h.note === 'Dipindah dari HackMD'));
  const rs = await req('/api/wiki-restore', dmC, { id: 'classlist', version: v + 1, base: v + 2 });
  check('kembalikan versi → skill kembali', rs.ok && await waitState(() => dm.last().rules.skills.some((s) => s.name === 'Sapu Editor')));

  // ===== Satu dokumen per class (class-docs.js); Class Lists dirakit dari semuanya =====
  {
    const cd = require('../src/class-docs');
    const src = '# Judul\nUmum\n\n## Melee\n- [A](#A)\n\n# Melee\n\nCatatan grup\n## Warrior // Petarung\n### Stats\nisi\n```\n## Bukan class\n```\n<!--\n## Tersembunyi\n-->\n\n---\n## **Monk**\nb\n\n# Ranged\n## Archer\nc\n';
    const d = cd.split(src);
    check('pecah: aturan umum + satu dokumen per class', d.map((x) => `${x.id}:${x.group}:${x.title}`).join() === 'aturan::Aturan umum,c1:Melee:Warrior // Petarung,c2:Melee:**Monk**,c3:Ranged:Archer', JSON.stringify(d));
    check('isi utuh, pemisah & daftar link lama dibuang, catatan grup tidak hilang', d[1].body.endsWith('-->') && d[1].body.includes('## Bukan class') && d[0].body.includes('Catatan grup') && !d[0].body.includes('[A]') && d[3].body === 'c', JSON.stringify(d));
    const made = cd.compose(d);
    check('rakit → pecah lagi = sama (id tetap)', JSON.stringify(cd.split(made.text, d)) === JSON.stringify(d) && cd.compose(cd.split(made.text, d)).text === made.text);
    check('judul besar di dalam class ditolak', /terlalu besar/.test(cd.problem({ id: 'c1', body: 'x\n## Druid' })) && !cd.problem(d[1]) && /Melee/.test(cd.problem({ id: 'aturan', body: '# Melee' })));

    const w = await req('/api/wiki-src/class:Warrior', dmC);
    check('sumber halaman class: hanya isi class itu', w.kind === 'class' && w.title === 'Warrior // Petarung' && w.group === 'Melee' && w.body.startsWith('### Stats') && !/^##? /m.test(w.body) && w.docs.length === 2 && /^class:c\d+$/.test(w.id), JSON.stringify(w));
    check('pemain tidak bisa membuka / membuat / menghapus', (await req('/api/wiki-src/class:Warrior', k1C)).status === 403 && (await req('/api/class-new', k1C, { title: 'X', group: 'Melee' })).status === 403 && (await req('/api/class-remove', k1C, { id: w.id })).status === 403);
    const idx = await req('/api/wiki/class', dmC);
    check('halaman Class: Edit = aturan umum, tiap kartu punya Edit, ada Class baru', idx.editUrl === '/wiki-edit#class:aturan' && idx.html.includes('href="/wiki-edit#class:Warrior"') && idx.html.includes('data-new-class'), idx.editUrl);
    check('pemain tidak melihat tombol Edit / Class baru', !/wiki-edit|data-new-class/.test((await req('/api/wiki/class', k1C)).html));

    const nw = await req('/api/class-new', dmC, { title: 'Druid Uji // Penjaga', group: 'Extra' });
    check('class baru langsung ada (dengan tabel Stats contoh)', nw.ok && await waitState(() => !!dm.last().rules.classes['Druid Uji']), JSON.stringify(nw));
    check('nama kembar ditolak', (await req('/api/class-new', dmC, { title: 'druid uji', group: 'Melee' })).status === 400);
    const s = await req(`/api/wiki-src/${nw.id}`, dmC);
    const isi = `${s.body}\n### Base Skills\n#### Cantrip 1: Akar (3 MP)\nAkar.\n#### Cantrip 2: Aneh (x MP)\nIsi.\n`;
    const pv1 = await req('/api/wiki-preview', dmC, { id: nw.id, body: isi });
    const line = isi.split('\n').findIndex((l) => /Aneh/.test(l)) + 1;
    check('pratinjau: hanya class itu, nomor baris = baris di halamannya', pv1.parse.counts.skills === 1 && pv1.parse.warnings.length === 1 && pv1.parse.warnings[0].startsWith(`baris ${line}: Druid Uji`) && !pv1.html.includes('Pukul Baru') && pv1.html.includes('Akar'), JSON.stringify([line, pv1.parse]));
    const other = (await req('/api/wiki-src/class:Warrior', dmC)).body;
    const nSkill = dm.last().rules.skills.length;
    const same = await req('/api/wiki-preview', dmC, { id: 'class:Warrior', body: other });
    check('pratinjau = halaman class-nya persis', same.html === (await req('/api/wiki/class-warrior', dmC)).html && same.html.includes('ent-skill'), same.html.slice(0, 300));
    const draft = await req('/api/wiki-preview', dmC, { id: 'class:Warrior', body: other.replace('Sapu Editor', 'Sapu Coba') });
    check('pratinjau tidak menyimpan apa pun', draft.html.includes('Sapu Coba') && !(await req('/api/wiki/class-warrior', dmC)).html.includes('Sapu Coba') && dm.last().rules.skills.length === nSkill && !dm.last().rules.skills.some((x) => x.name === 'Sapu Coba'));
    const half = await req('/api/wiki-preview', dmC, { id: 'class:Warrior', body: 'Baru mulai' });
    check('pratinjau selagi Stats belum lengkap: teks biasa + pesan', /Stats/.test(half.parse.error) && half.html.includes('Baru mulai'), JSON.stringify(half.parse));
    const ru = await req('/api/wiki-preview', dmC, { id: 'class:aturan', body: '# Class Lists\n\n## Kapasitas Coba\nIsi' });
    check('pratinjau Aturan umum = kotak aturan di halaman Class', ru.html.includes('ent-rules') && ru.html.includes('Kapasitas Coba') && !/<h1/.test(ru.html), ru.html);
    const sd = await req('/api/wiki-save', dmC, { id: nw.id, body: isi.replace(/#### Cantrip 2[\s\S]*/, ''), base: s.version });
    check('simpan satu class: skillnya berlaku, class lain tidak berubah', sd.ok && await waitState(() => dm.last().rules.skills.some((x) => x.name === 'Akar')) && (await req('/api/wiki-src/class:Warrior', dmC)).body === other, JSON.stringify(sd));
    check('tabel Stats rusak ditolak (class tidak hilang)', /Stats/.test((await req('/api/wiki-save', dmC, { id: nw.id, body: 'kosong', force: true })).error || '') && !!dm.last().rules.classes['Druid Uji']);
    await req('/api/wiki-snapshot', dmC, { name: 'Uji class' });
    const sid = (await req('/api/wiki-snapshots', dmC)).versions[0].id;
    await req('/api/wiki-save', dmC, { id: nw.id, body: sd.ok ? isi.replace(/#### Cantrip 2[\s\S]*/, '').replace('Akar (3 MP)', 'Akar (8 MP)') : '' });
    const see = await req(`/api/wiki-snapshot/${sid}/${nw.id}`, dmC);
    const rb = await req('/api/wiki-snapshot-restore', dmC, { sid, id: nw.id });
    check('versi wiki: lihat & kembalikan satu class', see.body.includes('Akar (3 MP)') && !see.body.includes('Pukul Baru') && rb.ok && await waitState(() => dm.last().rules.skills.find((x) => x.name === 'Akar')?.mp === 3), JSON.stringify([see.error, rb]));
    check('riwayat class memuat isi class itu saja', await (async () => { const h = await req(`/api/wiki-history/${nw.id}`, dmC); const r = await req(`/api/wiki-history/${nw.id}/${h.versions[0].version}`, dmC); return r.body.includes('Akar') && !r.body.includes('Pukul Baru'); })());
    // Draf: hanya DM; yang terbit berubah saat diterbitkan
    const dr = (action, x = {}, c = dmC) => req('/api/wiki-draft', c, { id: nw.id, action, ...x });
    const live0 = (await req(`/api/wiki-src/${nw.id}`, dmC)).body;
    check('draf: pemain ditolak', (await dr('start', {}, k1C)).status === 403);
    check('draf dibuat dari isi terbit; dua kali ditolak', (await dr('start')).ok && !!(await dr('start')).error && (await req(`/api/wiki-src/${nw.id}`, dmC)).draft && (await req(`/api/wiki-src/${nw.id}`, dmC)).body === live0);
    await dr('drop');
    await dr('start', { body: live0.replace('Akar (3 MP)', 'Akar Draf (3 MP)') });
    const pub = JSON.stringify([await req('/api/wiki/class', k1C), await req('/api/wiki/class-druid-uji', k1C), await req('/api/wiki-index', k1C), dm.last().rules.skills]);
    check('isi & tanda draf tidak bocor ke pemain, aturan tidak berubah', !/Akar Draf|\(draf\)|Edit draf/.test(pub) && pub.includes('Akar'));
    check('DM melihat tanda draf', (await req('/api/wiki/class', dmC)).html.includes('Edit draf') && (await req('/api/wiki/class-druid-uji', dmC)).editLabel === 'Edit (draf)' && (await req('/api/wiki/class-warrior', dmC)).editLabel === 'Edit');
    await req('/api/wiki-save', dmC, { id: nw.id, body: live0.replace('Akar.', 'Akar lain.') });
    const st = await dr('publish');
    check('yang terbit berubah sejak draf dibuat → minta persetujuan', st.status === 400 && st.code === 'stale' && (await req(`/api/wiki-src/${nw.id}`, dmC)).draft.stale, JSON.stringify(st));
    const v0 = (await req(`/api/wiki-src/${nw.id}`, dmC)).version;
    check('terbitkan: aturan berubah, versi baru, draf hilang', (await dr('publish', { okStale: true })).ok && await waitState(() => dm.last().rules.skills.some((x) => x.name === 'Akar Draf')) && (await req(`/api/wiki-src/${nw.id}`, dmC)).version === v0 + 1 && !(await req(`/api/wiki-src/${nw.id}`, dmC)).draft);
    await dr('start', { body: 'setengah jadi' });
    const half2 = await dr('publish', { force: true });
    check('draf belum lengkap tidak bisa terbit, draf tetap ada', /Stats/.test(half2.error) && (await req(`/api/wiki-src/${nw.id}`, dmC)).body === 'setengah jadi', JSON.stringify(half2));
    check('buang draf → kembali ke isi terbit', (await dr('drop')).ok && (await req(`/api/wiki-src/${nw.id}`, dmC)).body.includes('Akar Draf'));
    await req('/api/wiki-save', dmC, { id: nw.id, body: live0 });
    {
      const { editor: open, wait: until } = require('./collab-client');
      const closed = [];
      const liveEd = await open(BASE, dmC, nw.id);
      liveEd.s.on('collab:closed', (x) => closed.push(x));
      await dr('start');
      check('editor isi terbit yang sedang terbuka diminta memuat ulang', await until(() => closed.length === 1) && closed[0].reload === true, JSON.stringify(closed));
      const e = await open(BASE, dmC, nw.id);
      e.set(live0.replace('Akar (3 MP)', 'Akar Bareng (3 MP)'));
      check('mengetik di draf: tersimpan sebagai draf saja', await until(() => e.saved.length > 0) && !e.saved[0].error && (await req(`/api/wiki-src/${nw.id}`, dmC)).body.includes('Akar Bareng') && !JSON.stringify(await req('/api/wiki/class-druid-uji', k1C)).includes('Akar Bareng'));
      e.set(live0.replace('Akar (3 MP)', 'Akar Akhir (3 MP)'));
      await new Promise((r) => setTimeout(r, 60));
      check('terbitkan ikut membawa ketikan terakhir', (await dr('publish')).ok && JSON.stringify(await req('/api/wiki/class-druid-uji', k1C)).includes('Akar Akhir'));
      liveEd.close(); e.close();
      await req('/api/wiki-save', dmC, { id: nw.id, body: live0 });
    }
    const mvg = await req('/api/class-group', dmC, { id: nw.id, group: 'ranged' });
    check('pindah grup', mvg.group === 'Ranged' && await waitState(() => dm.last().rules.classes['Druid Uji']?.group === 'Ranged'), JSON.stringify(mvg));
    const rl = await req('/api/class-roles', dmC, { id: nw.id, roles: ['Healer', 'DPS', 'Ngawur'] });
    const seen = await req('/api/wiki/class-druid-uji', k1C);
    check('kategori class: boleh lebih dari satu, urut tetap, yang tidak dikenal dibuang, tanpa versi baru', rl.roles.join() === 'DPS,Healer' && (await req(`/api/wiki-src/${nw.id}`, dmC)).roles.join() === 'DPS,Healer', JSON.stringify(rl));
    check('kategori tampil ke pemain di kartu & halaman class', /role-dps">DPS<[\s\S]*role-healer">Healer</.test((await req('/api/wiki/class', k1C)).html) && JSON.stringify(seen).includes('role role-healer') && seen.tags.includes('healer'), JSON.stringify([seen.tags, seen.head]));
    check('kategori: pemain ditolak; Aturan umum tidak punya', (await req('/api/class-roles', k1C, { id: nw.id, roles: [] })).status === 403 && (await req('/api/class-roles', dmC, { id: 'class:aturan', roles: ['DPS'] })).status === 400);
    await req('/api/class-roles', dmC, { id: 'class:Warrior', roles: ['Defend'] });
    check('karakter mengikuti kategori class-nya', [await req('/api/wiki/karakter', k1C), await req('/api/wiki/karakter-K1', k1C)].every((p) => p.html.includes('role-defend">Defend<')));
    await req('/api/class-roles', dmC, { id: 'class:Warrior', roles: [] });
    const rn = await req('/api/wiki-title', dmC, { id: nw.id, title: 'Druid Baru // Hutan' });
    check('ganti nama: kategori ikut', (await req(`/api/wiki-src/${nw.id}`, dmC)).roles.join() === 'DPS,Healer');
    check('ganti nama class yang belum dipakai; id tetap', rn.title === 'Druid Baru // Hutan' && (await req(`/api/wiki-src/${nw.id}`, dmC)).name === 'Druid Baru', JSON.stringify(rn));
    const no = await req('/api/wiki-title', dmC, { id: 'class:Warrior', title: 'Prajurit // Petarung' });
    check('nama class yang dipakai karakter tidak bisa diganti, julukannya bisa', no.status === 400 && /dipakai/.test(no.error) && (await req('/api/wiki-title', dmC, { id: 'class:Warrior', title: 'Warrior // Jagoan' })).ok && (await req('/api/wiki-title', dmC, { id: 'class:Warrior', title: 'Warrior // Petarung' })).ok, JSON.stringify(no));
    check('class yang dipakai karakter tidak bisa dihapus', /masih dipakai/.test((await req('/api/class-remove', dmC, { id: 'class:Warrior' })).error || ''));
    // Tampil untuk: DM saja (class) → tidak ada jejak apa pun ke pemain; DM tetap melihat & mengedit
    const cvis = (visibility, id = nw.id, c = dmC) => req('/api/wiki-visibility', c, { id, visibility });
    const traces = async (c) => {
      const all = await Promise.all(['/api/wiki', '/api/wiki/class', '/api/wiki/skill', '/api/wiki-index', '/api/wiki/class-druid-baru', '/api/wiki/panduan'].map((u) => req(u, c)));
      return JSON.stringify(all.slice(0, 4)).match(/druid/gi)?.length || (all[4].status === 404 ? 0 : -1);
    };
    check('class terlihat pemain sebelum disembunyikan', (await traces(k1C)) > 0);
    check('class DM saja: tersimpan', (await cvis('dm')).ok && (await req(`/api/wiki-src/${nw.id}`, dmC)).visibility === 'dm');
    check('class DM saja: hilang dari menu, daftar class, skill, pencarian, dan alamatnya untuk pemain', (await traces(k1C)) === 0, String(await traces(k1C)));
    const dmSees = await req('/api/wiki/class-druid-baru', dmC);
    check('class DM saja: DM tetap melihat, bertanda', dmSees.status !== 404 && dmSees.head.chips[0].text === 'DM saja' && /Druid Baru[\s\S]{0,200}DM saja/.test((await req('/api/wiki/class', dmC)).html));
    check('class DM saja: tidak bisa dipakai karakter baru', await waitState(() => dm.last().rules.hiddenClasses.includes('Druid Baru')) && /DM saja/.test((await dm.emit2('charAdd', { charName: 'Uji Tersembunyi', cls: 'Druid Baru' })).error || ''));
    check('pemain & nilai ngawur ditolak; Aturan umum & class yang dipakai karakter tidak bisa disembunyikan', (await cvis('semua', nw.id, k1C)).status === 403 && (await cvis('terkunci')).status === 400 && (await cvis('dm', 'class:aturan')).status === 400 && /dipakai/.test((await cvis('dm', 'class:Warrior')).error || ''));
    await req('/api/wiki-title', dmC, { id: nw.id, title: 'Druid Rahasia // Hutan' });
    check('ganti nama: tetap DM saja', (await traces(k1C)) <= 0 && !JSON.stringify(await req('/api/wiki/class', k1C)).includes('Druid') && (await req(`/api/wiki-src/${nw.id}`, dmC)).visibility === 'dm');
    await req('/api/class-remove', dmC, { id: nw.id });
    const back = await req('/api/class-new', dmC, { title: 'Druid Rahasia // Hutan', group: 'Extra' });
    check('dihapus lalu dibuat lagi: tetap DM saja', (await req(`/api/wiki-src/${back.id}`, dmC)).visibility === 'dm' && !JSON.stringify(await req('/api/wiki/class', k1C)).includes('Druid'));
    check('ditampilkan lagi', (await cvis('semua', back.id)).ok && JSON.stringify(await req('/api/wiki/class', k1C)).includes('Druid Rahasia'));
    await req('/api/class-remove', dmC, { id: back.id });
    const fresh = await req('/api/class-new', dmC, { title: 'Druid Dini', group: 'Extra', hidden: true });
    check('class baru "DM saja dulu"', (await req(`/api/wiki-src/${fresh.id}`, dmC)).visibility === 'dm' && !JSON.stringify(await req('/api/wiki/class', k1C)).includes('Druid Dini'));
    await req('/api/class-remove', dmC, { id: fresh.id });
    nw.id = (await req('/api/class-new', dmC, { title: 'Druid Baru // Hutan', group: 'Extra' })).id;
    check('hapus class', (await req('/api/class-remove', dmC, { id: nw.id })).ok && await waitState(() => !dm.last().rules.classes['Druid Baru']));
    const again = await req('/api/class-new', dmC, { title: 'Druid Baru // Hutan', group: 'Extra' });
    check('dibuat lagi → isinya kembali dari riwayat, id baru', again.ok && again.id !== nw.id && (await req(`/api/wiki-src/${again.id}`, dmC)).body.includes('Akar'), JSON.stringify(again));

    // Senjata & item awal: ditulis di dokumen class → langsung masuk inventory karakter baru.
    await dm.emit2('defSave', { kind: 'item', values: { name: 'Pedang Kit', category: 'Senjata', consumable: false } });
    const cur1 = await req(`/api/wiki-src/${again.id}`, dmC);
    const kitMd = '### Senjata Awal\n* pedang kit — Melee, 1d10.\n* Busur Tak Terdaftar — Ranged.\n\n### Item Awal\n* 7x Healing Herb (+15 HP)\n* 0x Herb\n* 20 Gold\n\n### Base Skills';
    const kb = cur1.body.replace(/### Senjata Awal[\s\S]*?### Base Skills/, kitMd);
    const ks = await req('/api/wiki-save', dmC, { id: again.id, body: kb });
    const kp = (await dm.emit2('kitPreview', { cls: 'Druid Baru' })).data;
    check('item awal: pratinjau (nama ikut tab Data, yang belum terdaftar ditandai, slot & uang)', ks.ok && kp && kp.items.map((i) => `${i.name}:${i.qty}:${i.known}`).join() === 'Pedang Kit:1:true,Busur Tak Terdaftar:1:false,Healing Herb:7:true' && kp.money === 20 && kp.slots === 4, JSON.stringify([ks.error, kp]));
    const hc = await req('/api/wiki/class-druid-baru', dmC);
    check('halaman class: judul "Senjata awal" tidak dobel', hc.html.includes('<small>Senjata awal</small>') && hc.html.includes('<small>Item awal</small>'));
    const mk = async (name, more) => { await dm.emit2('charAdd', { charName: name, cls: 'Druid Baru', dmPlayed: true, ...more }); await waitState(() => dm.last().characters.some((c) => c.char_name === name)); return dm.last().characters.find((c) => c.char_name === name); };
    const inv = (c) => (dm.last().inventory[c.id] || []).map((r) => `${r.item}:${r.qty}`).sort().join();
    const ka = await mk('Kit A'); const kn = await mk('Kit B', { kit: false });
    check('karakter baru: senjata, item, dan uang awal', inv(ka) === 'Busur Tak Terdaftar:1,Healing Herb:7,Pedang Kit:1' && ka.wallet === 20, `${inv(ka)} ${ka.wallet}`);
    check('tanpa centang: inventory kosong', inv(kn) === '' && kn.wallet === 0);
    const camp = dm.last().campaign;
    await dm.emit2('campaignEdit', { name: camp.name, currencyName: camp.currencyName, currencyShort: camp.currencyShort, invSlots: 2 });
    const fullR = await dm.emit2('charAdd', { charName: 'Kit C', cls: 'Druid Baru', dmPlayed: true });
    await waitState(() => dm.last().characters.some((c) => c.char_name === 'Kit C'));
    const kc = dm.last().characters.find((c) => c.char_name === 'Kit C');
    check('slot tidak cukup: karakter tetap jadi, sisanya disebutkan', /belum diberikan: Healing Herb/.test(fullR.message || '') && inv(kc) === 'Busur Tak Terdaftar:1,Pedang Kit:1', JSON.stringify([fullR, inv(kc)]));
    await dm.emit2('campaignEdit', { name: camp.name, currencyName: camp.currencyName, currencyShort: camp.currencyShort, invSlots: camp.invSlots });
    for (const c of [ka, kn, kc]) { await dm.emit2('charArchive', { id: c.id }); await dm.emit2('charDelete', { id: c.id }); }
    await waitState(() => !dm.last().characters.some((c) => /^Kit /.test(c.char_name)));
    check('hapus class sesudah uji item awal', (await req('/api/class-remove', dmC, { id: again.id })).ok);

    // Dua class dibuka bersamaan: ketikan yang belum terbit di satu class tidak tertimpa saat class lain disimpan.
    const { editor: open, wait: w8 } = require('./collab-client');
    const rules = await open(BASE, dmC, 'class:aturan');
    rules.set('## Aturan ketikan\n\n# Melee\n'); // ditahan
    check('Aturan umum: judul grup ditahan', await w8(() => rules.saved.some((x) => /Melee/.test(x.error || ''))), JSON.stringify(rules.saved));
    const cur = await req('/api/wiki-src/class:Warrior', dmC);
    await req('/api/wiki-save', dmC, { id: 'class:Warrior', body: cur.body.replace('Sapu.', 'Sapu bersih.') });
    check('ketikan di dokumen lain tidak hilang', rules.text.toString().includes('# Melee'));
    rules.set('## Aturan ketikan\nIsi aturan');
    check('Aturan umum terbit di halaman Class', await w8(() => rules.saved.some((x) => !x.error)) && /Aturan ketikan/.test((await req('/api/wiki/class', k1C)).html));
    rules.close();
    check('Class Lists utuh tidak lagi bisa dibuka di editor', /per class/.test((await open(BASE, dmC, 'classlist')).joined.error || ''));
  }

  // ===== Kolaborasi realtime (Yjs): ketikan langsung diterapkan; skill turun drastis ditahan; "Saya yakin" =====
  const { editor, wait } = require('./collab-client');
  const ce = await editor(BASE, dmC, 'class:Warrior');
  check('halaman class dibuka di editor bersama', ce.joined && ce.joined.ok && ce.text.toString().includes('Sapu Editor'), JSON.stringify(ce.joined && ce.joined.error));
  ce.set(ce.text.toString().replace('#### Cantrip 2: Sapu Editor (4 MP)', '#### Cantrip 2: Sapu Kolab (6 MP)'));
  check('ketikan diterapkan otomatis ke skill', await wait(() => (p1.last().rules.skills || []).some((s) => s.name === 'Sapu Kolab' && s.mp === 6)));
  const before = (await req('/api/wiki-history/classlist', dmC)).versions.length;
  ce.set(ce.text.toString().replace(/#### Cantrip 1[\s\S]*?(?=#### Spell)/, '').replace(/#### Cantrip 2[\s\S]*?(?=#### Spell)/, ''));
  check('skill turun drastis: ditahan + peringatan', await wait(() => ce.saved.some((x) => x.drastic)) && dm.last().rules.skills.some((s) => s.name === 'Sapu Kolab'));
  check('"Saya yakin" menerapkan', (await req('/api/collab-apply', dmC, { id: 'class:Warrior' })).ok && await wait(() => !dm.last().rules.skills.some((s) => s.name === 'Sapu Kolab')));
  check('simpan otomatis tidak menambah riwayat Class Lists', (await req('/api/wiki-history/classlist', dmC)).versions.length === before);
  ce.close();

  // ===== Kembali ke HackMD (darurat) =====
  check('pemain tidak bisa', (await req('/api/classlist-hackmd', k1C, {})).status === 403);
  const back = await req('/api/classlist-hackmd', dmC, {});
  check('baca dari HackMD lagi', back.ok && await waitState(() => dm.last().classlist.owner === 'hackmd'
    && dm.last().rules.skills.find((s) => s.name === 'Pukul Baru')?.mp === 99), JSON.stringify(dm.last().classlist));
};
