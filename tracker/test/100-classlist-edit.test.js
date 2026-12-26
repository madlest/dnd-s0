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
  check('wiki class: Edit → editor tracker di class itu', (await req('/api/wiki/class-warrior', dmC)).editUrl === '/wiki-edit#classlist/Warrior');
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

  // ===== Edit per class: satu dokumen, editor hanya membuka bagian class itu (class-sections.js) =====
  {
    const { classSections, classSection } = require('../public/class-sections');
    const src = '---\ntitle: x\n---\n# Aturan\nUmum\n\n# Melee\n## Warrior // Petarung\n### Stats\nisi\n```\n## Bukan class\n```\n<!--\n## Tersembunyi\n-->\n## **Monk**\nb\n\n# Ranged\n## Archer\nc';
    const secs = classSections(src);
    check('bagian: aturan umum + tiap class', secs.map((s) => `${s.group}:${s.name}`).join() === ':Aturan umum,Melee:Warrior,Melee:Monk,Ranged:Archer', JSON.stringify(secs));
    check('bagian tidak tumpang tindih & utuh', secs.every((s, i) => !i || s.from > secs[i - 1].to) && src.slice(secs[1].from, secs[1].to).startsWith('## Warrior') && !src.slice(secs[1].from, secs[1].to).includes('Monk') && src.slice(secs[3].from, secs[3].to) === '## Archer\nc');
    check('class yang tidak ada', classSection(src, 'Bukan class') === null && classSection(src, 'warrior').name === 'Warrior');
    const body = `Umum\n\n${(await req('/api/wiki-src/classlist', dmC)).body}\n## Pemanah Uji\n### Stats\n| HP | 10/10 |\n### Base Skills\n#### Cantrip 1: Aneh (x MP)\nIsi.\n`;
    const w = classSection(body, 'Warrior');
    const one = await req('/api/wiki-preview', dmC, { id: 'classlist', body, section: w });
    check('pratinjau satu class: hanya class itu + jumlahnya', one.html.includes('Warrior') && !one.html.includes('Pemanah Uji') && one.parse.section && one.parse.found && one.parse.counts.classes === 1 && !one.parse.warnings.some((x) => /Pemanah|Aneh/.test(x)), JSON.stringify(one.parse));
    const u = classSection(body, 'Pemanah Uji');
    const two = await req('/api/wiki-preview', dmC, { id: 'classlist', body, section: u });
    check('peringatan class itu, nomor baris dari awal bagian', two.parse.warnings.some((x) => /^baris 5: Pemanah Uji/.test(x)), JSON.stringify(two.parse));
    const idx = await req('/api/wiki/class', dmC);
    check('halaman Class: Edit = aturan umum, tiap kartu punya Edit sendiri', idx.editUrl === '/wiki-edit#classlist/~aturan' && idx.html.includes('href="/wiki-edit#classlist/Warrior"'), idx.editUrl);
    check('pemain tidak melihat tombol Edit class', !(await req('/api/wiki/class', k1C)).html.includes('wiki-edit'));
  }

  // ===== Kolaborasi realtime (Yjs): ketikan langsung diterapkan; skill turun drastis ditahan; "Saya yakin" =====
  const { editor, wait } = require('./collab-client');
  const ce = await editor(BASE, dmC, 'classlist');
  check('Class Lists dibuka di editor bersama', ce.joined && ce.joined.ok && ce.text.toString().includes('Sapu Editor'), JSON.stringify(ce.joined && ce.joined.error));
  ce.set(ce.text.toString().replace('#### Cantrip 2: Sapu Editor (4 MP)', '#### Cantrip 2: Sapu Kolab (6 MP)'));
  check('ketikan diterapkan otomatis ke skill', await wait(() => (p1.last().rules.skills || []).some((s) => s.name === 'Sapu Kolab' && s.mp === 6)));
  const before = (await req('/api/wiki-history/classlist', dmC)).versions.length;
  ce.set(ce.text.toString().replace(/#### Cantrip 1[\s\S]*?(?=#### Spell)/, '').replace(/#### Cantrip 2[\s\S]*?(?=#### Spell)/, ''));
  check('skill turun drastis: ditahan + peringatan', await wait(() => ce.saved.some((x) => x.drastic)) && dm.last().rules.skills.some((s) => s.name === 'Sapu Kolab'));
  check('"Saya yakin" menerapkan', (await req('/api/collab-apply', dmC, { id: 'classlist' })).ok && await wait(() => !dm.last().rules.skills.some((s) => s.name === 'Sapu Kolab')));
  check('simpan otomatis tidak menambah riwayat Class Lists', (await req('/api/wiki-history/classlist', dmC)).versions.length === before);
  ce.close();

  // ===== Kembali ke HackMD (darurat) =====
  check('pemain tidak bisa', (await req('/api/classlist-hackmd', k1C, {})).status === 403);
  const back = await req('/api/classlist-hackmd', dmC, {});
  check('baca dari HackMD lagi', back.ok && await waitState(() => dm.last().classlist.owner === 'hackmd'
    && dm.last().rules.skills.find((s) => s.name === 'Pukul Baru')?.mp === 99), JSON.stringify(dm.last().classlist));
};
