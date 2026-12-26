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
  check('Charge awal 5/3/2', left() === '5/3/2' && me().charge1_max === 5);
  check('Unlockable Skill tidak terkirim', !JSON.stringify([p1.last(), dm.last()]).includes('Jurus Rahasia'));
  await dm.emit2('adjust', { charId: 'K1', stat: 'hp', value: 50, mode: 'set' });
  const hp0 = me().hp;

  check('cantrip gratis', (await cast('Shove')).ok && left() === '5/3/2' && skill('Shove').tier === 0);
  check('spell Tier 1: −1 Charge T1 + biaya HP', (await cast('Leap')).ok && left() === '4/3/2' && me().hp === hp0 - 5);
  check('riwayat mencatat Charge', /-1 Charge T1 \(5 → 4\), -5 HP/.test(p1.last().log[0].change), p1.last().log[0].change);
  check('spell Tier 2: −1 Charge T2', (await cast('Echo')).ok && left() === '4/2/2');
  const up = p1.last().rules.boosts.filter((b) => b.skill === skill('Leap').id);
  check('Uptier memakai Charge tier-nya saja', up.length === 2 && (await cast('Leap', up.find((b) => b.tier === 3).id)).ok && left() === '4/2/1');
  check('Uptier skill lain ditolak', !!(await cast('Echo', up[0].id)).error);
  await p1.emit2('adjust', { charId: 'K1', stat: 'charge2', value: 0, mode: 'set' });
  check('Charge habis → Cast ditolak, tidak ada yang berkurang', /Tier 2 habis/.test((await cast('Echo')).error || '') && left() === '4/0/1');
  check('Uptier ke tier yang habis juga ditolak', /Tier 2 habis/.test((await cast('Leap', up.find((b) => b.tier === 2).id)).error || '') && left() === '4/0/1');

  const restK1 = (give, tier) => p1.emit2('rest', { charId: 'K1', kind: 'rest', give, tier });
  check('Rest tanpa Saturation ditolak, tidak ada yang berubah', /Saturation kurang: Rest butuh 1, sekarang 0/.test((await restK1('charge', 1)).error || '') && left() === '4/0/1');
  await dm.emit2('defSave', { kind: 'item', values: { name: 'Roti Uji', useEffect: '+3 saturation', consumable: true, usable: true } });
  await dm.emit2('setItemQty', { charId: 'K1', item: 'Roti Uji', qty: 1 });
  check('item: +3 Saturation', (await p1.emit2('useItem', { charId: 'K1', item: 'Roti Uji' })).ok && me().saturation === 3 && /\+3 Saturation \(0 → 3\)/.test(p1.last().log[0].change), p1.last().log[0].change);
  check('Long Rest butuh 5 Saturation', /Long Rest butuh 5, sekarang 3/.test((await p1.emit2('rest', { charId: 'K1', kind: 'long' })).error || '') && me().saturation === 3);
  check('Rest Charge: hanya tier yang dipilih, −1 Saturation', (await restK1('charge', 2)).ok && left() === '4/1/1' && me().saturation === 2 && /-1 Saturation \(3 → 2\)/.test(p1.last().log[0].change), left());
  check('Saturation hanya diubah DM', !!(await p1.emit2('adjust', { charId: 'K1', stat: 'saturation', value: 9 })).error && (await dm.emit2('adjust', { charId: 'K1', stat: 'saturation', value: 60, mode: 'set' })).ok && me().saturation === 60);
  check('Rest tanpa pilihan / cara lama ditolak', !!(await restK1()).error && !!(await p1.emit2('rest', { charId: 'K1', kind: 'rest', tier: 2 })).error);
  check('Rest Charge tanpa tier / tier ngawur ditolak', /Pilih tier/.test((await restK1('charge')).error || '') && !!(await restK1('charge', 4)).error && !!(await restK1('charge', '1')).error && left() === '4/1/1' && me().saturation === 60);
  check('Rest T1 +2 tidak lewat maks; T3 +1; tier penuh ditolak tanpa membayar', (await restK1('charge', 1)).ok && (await restK1('charge', 3)).ok && left() === '5/1/2' && /Charge T1 sudah penuh/.test((await restK1('charge', 1)).error || '') && me().saturation === 58);
  await dm.emit2('adjust', { charId: 'K1', stat: 'hp', value: 33, mode: 'set' });
  check('Rest HP: hanya +10 HP, Charge tetap', (await restK1('hp')).ok && me().hp === 43 && left() === '5/1/2' && /\+10 HP \(33 → 43\)/.test(p1.last().log[0].change));
  check('Rest HP dibatasi maks; penuh ditolak', (await restK1('hp')).ok && me().hp === 50 && /penuh/.test((await restK1('hp')).error || '') && me().saturation === 56); // gagal = tidak membayar
  check('pemain lain tidak bisa', !!(await p2.emit2('rest', { charId: 'K1', kind: 'long' })).error && !!(await p2.emit2('adjust', { charId: 'K1', stat: 'charge1', value: -1, mode: 'delta' })).error);
  check('Long Rest: penuh semua', (await dm.emit2('rest', { charId: 'K1', kind: 'long' })).ok && left() === '5/3/2' && me().saturation === 51);
  check('Long Rest oleh DM bisa dibatalkan', (await dm.emit2('undo', {})).ok && left() === '5/1/2' && me().saturation === 56, left());
  check('Rest Charge saat semua penuh ditolak', (await dm.emit2('rest', { charId: 'K1', kind: 'long' })).ok && /sudah penuh/.test((await restK1('charge', 2)).error || ''));
  await dm.emit2('campaignEdit', { restCost: 0, longRestCost: 2 });
  await dm.emit2('adjust', { charId: 'K1', stat: 'charge1', value: 1, mode: 'set' });
  await dm.emit2('adjust', { charId: 'K1', stat: 'saturation', value: 2, mode: 'set' });
  check('harga istirahat bisa diubah per campaign (0 = gratis)', (await restK1('charge', 1)).ok && left() === '3/3/2' && me().saturation === 2 && (await p1.emit2('rest', { charId: 'K1', kind: 'long' })).ok && me().saturation === 0 && p1.last().campaign.longRestCost === 2);
  await dm.emit2('campaignEdit', { restCost: 1, longRestCost: 5 });
  await p1.emit2('adjust', { charId: 'K1', stat: 'charge2', value: 1, mode: 'set' });
  await p1.emit2('adjust', { charId: 'K1', stat: 'charge1', value: 99, mode: 'delta' });
  check('tidak lewat maksimum; stat ngawur ditolak', left() === '5/1/2' && !!(await p1.emit2('adjust', { charId: 'K1', stat: 'charge4', value: 1 })).error);

  check('Efek Pakai tanpa tier ditolak', /tier Charge/.test((await dm.emit2('defSave', { kind: 'item', values: { name: 'Herb Uji Charge', useEffect: '+1 Charge' } })).error || ''));
  await dm.emit2('defSave', { kind: 'item', values: { name: 'Herb Uji Charge', useEffect: '+1 Charge T2; +2 HP', consumable: true, usable: true } });
  await dm.emit2('setItemQty', { charId: 'K1', item: 'Herb Uji Charge', qty: 1 });
  check('item: +1 Charge T2', (await p1.emit2('useItem', { charId: 'K1', item: 'Herb Uji Charge' })).ok && left() === '5/2/2', left());
  const mate = p2.last().party.find((x) => x.id === 'K1');
  check('tab Party: Charge teman terlihat', JSON.stringify(mate.charges) === '[[5,5],[2,3],[2,2]]');

  const cookie = (await login(codes.K1)).cookie;
  const page = await (await fetch(`${BASE}/api/wiki/class-warrior`, { headers: { cookie } })).json();
  check('wiki class: Uptier & Charge, tanpa MP', /Uptier/.test(page.html) && /Tier 3/.test(page.html) && /1 Charge T2/.test(page.html) && !/<small>MP|\d MP\b/.test(page.html) && !/Jurus Rahasia/.test(page.html));
  const { parseClassList } = require('../src/classlist');
  const ex = (await dm.emit2('classListExport', {})).data;
  const back = parseClassList(ex.db);
  check('ekspor dari database terbaca ulang sama', !/\bMP\b/.test(ex.db) && !back.warnings.length && back.skills.length === 4 && back.boosts.map((b) => b.tier).join() === '2,3' && back.skills.find((s) => s.name === 'Leap').hp === 5, back.warnings.join());
  check('ekspor teks asli memuat Unlockable Skill', /### Unlockable Skill\n\* Jurus Rahasia/.test(ex.note));
};
