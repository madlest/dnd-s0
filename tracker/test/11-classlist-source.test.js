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
Pukul.
:::spoiler Boost (pilih satu)
* (+3 MP) Lebih keras.
:::
#### Spell Tier 1: Tebas (12 MP)
Tebas.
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
  await put(NOTE);
  await dm.emit2('refreshSources', {});
  const st = dm.last();
  check('Class Lists dipakai: skill dari note', st.rules.skills.some((s) => s.name === 'Pukul Dari Note' && s.mp === 7) && !st.rules.skills.some((s) => s.name === 'Battlecry'));
  check('status Class Lists OK + jumlah', !st.classlist.error && st.classlist.counts.skills === 2);
  check('Extra Skill dari note TIDAK ikut', !JSON.stringify(st.rules).includes('Note Rahasia'));
  const pr = p1.last().rules;
  check('pemain dapat skill baru', pr.skills.some((s) => s.name === 'Pukul Dari Note') && !JSON.stringify(p1.states).includes('Note Rahasia'));

  const sk = pr.skills.find((s) => s.name === 'Pukul Dari Note');
  const boost = pr.boosts.find((b) => b.skill === sk.id);
  await dm.emit2('adjust', { charId: 'K1', stat: 'mp', mode: 'set', value: 40 });
  const before = p1.last().character.mp;
  await p1.emit2('cast', { charId: 'K1', skillId: sk.id, boostId: boost.id });
  check('Cast memakai biaya dari note (7 + Boost 3)', p1.last().character.mp === before - 10, `${before} → ${p1.last().character.mp}`);

  await put('# Melee\n## Warrior\n### Stats\n| HP | 1/1 |\n| MP | 1/1 |\n### Skills\n');
  await dm.emit2('refreshSources', {});
  check('note rusak (skill hilang) ditolak, versi lama tetap', dm.last().rules.skills.some((s) => s.name === 'Tebas') && /Versi lama|versi lama/.test(dm.last().classlist.error || ''));
  check('halaman /api/wiki tetap jalan', (await fetch(`${BASE}/api/wiki`)).status === 401);
};
