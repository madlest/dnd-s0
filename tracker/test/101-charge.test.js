// Spell Charge menggantikan MP begitu Class Lists format baru dipakai: Cast, Uptier, Rest, item, undo, wiki, ekspor.
// Paling akhir: mengganti Class Lists server (setelah 99 & 100).
const NOTE = `# Melee
## Warrior // Petarung
### Stats
| HP | 50/50 |
| AC | 12 |
### Skills
#### Stance (Passive)
Pasif.
#### Cantrip 1: Shove
Dorong.
#### Spell Tier 1: Leap
Mengorbankan 5 HP, lompat.
:::spoiler Uptier (pilih satu, buka di level 5)
* (Tier 2) Target Stun.
* (Tier 3) Dua target.
:::
:::spoiler Feat (buka di Level 4)
- Key A: efek.
:::
#### Spell Tier 2: Echo
Gema.
### Unlockable Skill
* Jurus Rahasia (Tier 1) : spoiler
`;

module.exports = async (t) => {
  const { codes, check, BASE, WIKI, login } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  const p2 = await t.as(codes.K2);
  const me = () => p1.last().character;
  const left = () => [me().charge1, me().charge2, me().charge3].join('/');
  const skill = (n) => p1.last().rules.skills.find((s) => s.name === n);
  const cast = (n, boostId) => p1.emit2('cast', { charId: 'K1', skillId: skill(n).id, boostId });
  check('Class Lists format MP: belum memakai Charge, Rest ditolak', !p1.last().rules.charge && /belum memakai/.test((await p1.emit2('rest', { charId: 'K1', kind: 'long' })).error || ''));

  await fetch(`http://127.0.0.1:${WIKI.fakePort}/_classlist`, { method: 'PUT', body: NOTE });
  await dm.emit2('refreshSources', {});
  check('format baru → pindah ke Spell Charge (pemain & DM)', p1.last().rules.charge === true && dm.last().rules.charge === true, JSON.stringify(dm.last().classlist.error));
  check('Charge awal 5/3/3', left() === '5/3/3' && me().charge1_max === 5);
  check('Unlockable Skill tidak terkirim', !JSON.stringify([p1.last(), dm.last()]).includes('Jurus Rahasia'));
  await dm.emit2('adjust', { charId: 'K1', stat: 'hp', value: 50, mode: 'set' });
  const hp0 = me().hp;

  check('cantrip gratis', (await cast('Shove')).ok && left() === '5/3/3' && skill('Shove').tier === 0);
  check('spell Tier 1: −1 Charge T1 + biaya HP', (await cast('Leap')).ok && left() === '4/3/3' && me().hp === hp0 - 5);
  check('riwayat mencatat Charge', /-1 Charge T1 \(5 → 4\), -5 HP/.test(p1.last().log[0].change), p1.last().log[0].change);
  check('spell Tier 2: −1 Charge T2', (await cast('Echo')).ok && left() === '4/2/3');
  const up = p1.last().rules.boosts.filter((b) => b.skill === skill('Leap').id);
  check('Uptier memakai Charge tier-nya saja', up.length === 2 && (await cast('Leap', up.find((b) => b.tier === 3).id)).ok && left() === '4/2/2');
  check('Uptier skill lain ditolak', !!(await cast('Echo', up[0].id)).error);
  await p1.emit2('adjust', { charId: 'K1', stat: 'charge2', value: 0, mode: 'set' });
  check('Charge habis → Cast ditolak, tidak ada yang berkurang', /Tier 2 habis/.test((await cast('Echo')).error || '') && left() === '4/0/2');
  check('Uptier ke tier yang habis juga ditolak', /Tier 2 habis/.test((await cast('Leap', up.find((b) => b.tier === 2).id)).error || '') && left() === '4/0/2');

  check('Rest: +1 Charge di tier pilihan', (await p1.emit2('rest', { charId: 'K1', kind: 'rest', tier: 2 })).ok && left() === '4/1/2');
  check('Rest tanpa tier / tier salah ditolak', !!(await p1.emit2('rest', { charId: 'K1', kind: 'rest' })).error && !!(await p1.emit2('rest', { charId: 'K1', kind: 'rest', tier: 4 })).error);
  check('pemain lain tidak bisa', !!(await p2.emit2('rest', { charId: 'K1', kind: 'long' })).error && !!(await p2.emit2('adjust', { charId: 'K1', stat: 'charge1', value: -1, mode: 'delta' })).error);
  check('Long Rest: penuh semua', (await dm.emit2('rest', { charId: 'K1', kind: 'long' })).ok && left() === '5/3/3');
  check('Long Rest oleh DM bisa dibatalkan', (await dm.emit2('undo', {})).ok && left() === '4/1/2', left());
  check('Rest di tier penuh ditolak', (await p1.emit2('rest', { charId: 'K1', kind: 'rest', tier: 1 })).ok && /sudah penuh/.test((await p1.emit2('rest', { charId: 'K1', kind: 'rest', tier: 1 })).error || ''));
  await p1.emit2('adjust', { charId: 'K1', stat: 'charge1', value: 99, mode: 'delta' });
  check('tidak lewat maksimum; stat ngawur ditolak', left() === '5/1/2' && !!(await p1.emit2('adjust', { charId: 'K1', stat: 'charge4', value: 1 })).error);

  check('Efek Pakai tanpa tier ditolak', /tier Charge/.test((await dm.emit2('defSave', { kind: 'item', values: { name: 'Herb Uji Charge', useEffect: '+1 Charge' } })).error || ''));
  await dm.emit2('defSave', { kind: 'item', values: { name: 'Herb Uji Charge', useEffect: '+1 Charge T2; +2 HP', consumable: true, usable: true } });
  await dm.emit2('setItemQty', { charId: 'K1', item: 'Herb Uji Charge', qty: 1 });
  check('item: +1 Charge T2', (await p1.emit2('useItem', { charId: 'K1', item: 'Herb Uji Charge' })).ok && left() === '5/2/2', left());
  const mate = p2.last().party.find((x) => x.id === 'K1');
  check('tab Party: Charge teman terlihat', JSON.stringify(mate.charges) === '[[5,5],[2,3],[2,3]]');

  const cookie = (await login(codes.K1)).cookie;
  const page = await (await fetch(`${BASE}/api/wiki/class-warrior`, { headers: { cookie } })).json();
  check('wiki class: Uptier & Charge, tanpa MP', /Uptier/.test(page.html) && /Tier 3/.test(page.html) && /1 Charge T2/.test(page.html) && !/<small>MP|\d MP\b/.test(page.html) && !/Jurus Rahasia/.test(page.html));
  const { parseClassList } = require('../src/classlist');
  const ex = (await dm.emit2('classListExport', {})).data;
  const back = parseClassList(ex.db);
  check('ekspor dari database terbaca ulang sama', !/\bMP\b/.test(ex.db) && !back.warnings.length && back.skills.length === 4 && back.boosts.map((b) => b.tier).join() === '2,3' && back.skills.find((s) => s.name === 'Leap').hp === 5, back.warnings.join());
  check('ekspor teks asli memuat Unlockable Skill', /### Unlockable Skill\n\* Jurus Rahasia/.test(ex.note));
};
