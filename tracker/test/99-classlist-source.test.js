// Class Lists (note) → aturan di server: dibaca, dipakai Cast, note rusak ditolak, tombol Segarkan DM.
// Harus berjalan PALING AKHIR (mengganti aturan server).
const NOTE = `# Melee
## Warrior // Petarung
### Stats
| HP | 60/60 |
| MP | 50/50 |
| AC | 13 |
### Skills
#### Cantrip 1: Pukul Dari Note (7 MP)
Pukul ==keras==.
:::spoiler Boost (pilih satu)
* (+3 MP) Lebih **keras**.
:::
#### Spell Tier 1: Tebas (12 MP)
Tebas. <!-- catatan penulis tersembunyi -->
### Senjata
* Pedang Note — 1d10.
### Extra Skill
:::spoiler Level 3
* Jurus Note Rahasia : spoiler
:::
`;

module.exports = async (t) => {
  const { codes, check, BASE, WIKI } = t;
  const put = (body) => fetch(`http://127.0.0.1:${WIKI.fakePort}/_classlist`, { method: 'PUT', body });
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1); // Warrior
  check('awal: note belum ada → status error, aturan contoh tetap', !!dm.last().classlist.error && dm.last().rules.skills.some((s) => s.name === 'Battlecry'));

  check('pemain tidak bisa Segarkan', !!(await p1.emit2('refreshSources', {})).error);
  const ex0 = await dm.emit2('classListExport', {});
  check('ekspor sebelum note terbaca: note asli kosong, dari database ada', ex0.ok && ex0.data.note === null && /## Warrior/.test(ex0.data.db));
  await put(NOTE);
  await dm.emit2('refreshSources', {});
  const st = dm.last();
  check('Class Lists dipakai: skill dari note', st.rules.skills.some((s) => s.name === 'Pukul Dari Note' && s.mp === 7) && !st.rules.skills.some((s) => s.name === 'Battlecry'));
  check('status Class Lists OK + jumlah', !st.classlist.error && st.classlist.counts.skills === 2);
  check('Extra Skill dari note TIDAK ikut', !JSON.stringify(st.rules).includes('Note Rahasia'));
  const pr = p1.last().rules;
  // Ekspor Class Lists → markdown (tanpa token API): note asli tanpa Extra Skill + dari database.
  check('pemain tidak bisa ekspor Class Lists', !!(await p1.emit2('classListExport', {})).error);
  const ex = (await dm.emit2('classListExport', {})).data;
  check('ekspor note asli: format utuh, Extra Skill dibuang', ex.note.includes('## Warrior // Petarung') && ex.note.includes('* (+3 MP) Lebih **keras**.') &&
    !/Extra Skill|Note Rahasia|Level 3/.test(ex.note));
  const { parseClassList } = require('../src/classlist');
  const back = parseClassList(ex.db);
  const sameSkills = back.skills.map((s) => [s.cls, s.slot, s.name, s.mp, s.hp, s.desc]);
  const dbSkills = st.rules.skills.filter((s) => s.source === 'classlist').map((s) => [s.cls, s.slot, s.name, s.mp, s.hp, s.desc]);
  check('ekspor dari database terbaca lagi sama persis', !back.warnings.length && JSON.stringify(sameSkills) === JSON.stringify(dbSkills) &&
    back.classes[0].hpMax === 60 && back.classes[0].ac === 13 && back.boosts.length === 1 && back.boosts[0].mp === 3, `${back.skills.length} skill, ${back.warnings.length} peringatan`);
  check('ekspor dari database tanpa Extra Skill', !/Extra Skill|Note Rahasia|Battlecry/.test(ex.db.replace('tanpa Extra Skill', '')));
  // Wiki dari database (TODO 9): format markdown tetap, alias & Senjata tampil, Extra Skill & komentar tidak.
  const { cookie } = await t.login(codes.K1);
  const wk = await (await fetch(`${BASE}/api/wiki/class-warrior`, { headers: { cookie } })).json();
  check('wiki class dari database: format tetap (sorotan, tebal)', wk.data && wk.html.includes('<mark>keras</mark>') && wk.html.includes('<strong>keras</strong>'));
  check('wiki class: alias + bagian Senjata', wk.head.alias === 'Petarung' && wk.html.includes('Pedang Note'));
  check('wiki class: tanpa Extra Skill & komentar penulis', !/Note Rahasia|Jurus|catatan penulis/.test(JSON.stringify(wk)));
  check('pemain dapat skill baru', pr.skills.some((s) => s.name === 'Pukul Dari Note') && !JSON.stringify(p1.states).includes('Note Rahasia'));

  const sk = pr.skills.find((s) => s.name === 'Pukul Dari Note');
  const boost = pr.boosts.find((b) => b.skill === sk.id);
  await dm.emit2('adjust', { charId: 'K1', stat: 'mp', mode: 'set', value: 40 });
  const before = p1.last().character.mp;
  await p1.emit2('cast', { charId: 'K1', skillId: sk.id, boostId: boost.id });
  check('Cast memakai biaya dari note (7 + Boost 3)', p1.last().character.mp === before - 10, `${before} → ${p1.last().character.mp}`);

  // Tahap 3a: isi Class Lists disimpan di database; perubahan dicatat di log DM; skill hilang ditandai, bukan dihapus.
  const tebasId = st.rules.skills.find((s) => s.name === 'Tebas').id;
  await put(NOTE.replace('Tebas (12 MP)', 'Tebas (15 MP)').replace(/#### Cantrip 1: Pukul[\s\S]*?:::\n/, ''));
  await dm.emit2('refreshSources', {});
  const s2 = dm.last();
  const logText = s2.log.filter((l) => l.actor === 'Class Lists').map((l) => l.change).join(' | ');
  check('perubahan biaya dicatat di log DM', logText.includes('Warrior/Tebas: 12 MP → 15 MP'), logText);
  check('skill yang hilang dicatat & tidak dipakai lagi', logText.includes('Skill hilang: Warrior/Pukul Dari Note') && !s2.rules.skills.some((s) => s.name === 'Pukul Dari Note'));
  check('id skill tetap sama walau isinya berubah', s2.rules.skills.find((s) => s.name === 'Tebas')?.id === tebasId && s2.rules.skills.find((s) => s.name === 'Tebas').mp === 15);
  check('log perubahan skill tidak terlihat pemain', !JSON.stringify(p1.last().log).includes('Skill hilang'));
  check('skill hilang tidak bisa di-cast', !!(await p1.emit2('cast', { charId: 'K1', skillId: sk.id })).error);
  await put(NOTE);
  await dm.emit2('refreshSources', {});
  check('skill kembali dengan id lama (boost juga)', dm.last().rules.skills.find((s) => s.name === 'Pukul Dari Note')?.id === sk.id &&
    dm.last().rules.boosts.some((b) => b.id === boost.id) && dm.last().log.some((l) => /Skill kembali: Warrior\/Pukul Dari Note/.test(l.change)));

  // Ganti nama di HackMD → skill lama hilang → DM "Sambungkan": kolom milik tracker pindah ke skill baru.
  await dm.emit2('defSave', { kind: 'skill', id: sk.id, values: { learnCost: '4', levelReq: '2' } });
  await put(NOTE.replace('Pukul Dari Note', 'Pukul Baru'));
  await dm.emit2('refreshSources', {});
  const baru = dm.last().skillDefs.find((s) => s.name === 'Pukul Baru');
  check('skill lama ditandai hilang di tab Data', dm.last().skillDefs.find((s) => s.id === sk.id)?.missing === true && baru && !baru.missing);
  const ln = await dm.emit2('skillLink', { fromId: sk.id, toId: baru.id });
  const after = dm.last().skillDefs.find((s) => s.id === baru.id);
  check('Sambungkan: kolom tracker pindah, skill lama terhapus', ln.ok && after.learnCost === 4 && after.levelReq === 2 && !dm.last().skillDefs.some((s) => s.id === sk.id));

  await put('# Melee\n## Warrior\n### Stats\n| HP | 1/1 |\n| MP | 1/1 |\n### Skills\n');
  await dm.emit2('refreshSources', {});
  check('note rusak (skill hilang) ditolak, versi lama tetap', dm.last().rules.skills.some((s) => s.name === 'Tebas') && /Versi lama|versi lama/.test(dm.last().classlist.error || ''));
  check('halaman /api/wiki tetap jalan', (await fetch(`${BASE}/api/wiki`)).status === 401);
};
