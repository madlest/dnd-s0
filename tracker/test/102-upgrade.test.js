// Unlockable Skill dari note (impor DM) + upgrade skill per karakter. Berjalan setelah 101 (Class Lists format Spell Charge).
const BODY = `# Melee
## Warrior // Petarung
### Stats
| HP | 50/50 |
### Skills
#### Spell Tier 1: Leap
Lompat.
### Unlockable Skill (Beli Pakai Point)
:::spoiler Level 3
* **Rahasia Satu** (Tier 2) : ==efek satu==
* Rahasia Pasif (pasif) : efek pasif
:::
:::spoiler Level 6
* Rahasia Darah (25% HP, min. 10 HP) : ==Korbankan HP==
* **Rahasia Satu Ex** (Tier 3) : efek <ins>***lebih kuat***</ins>
* Rahasia Hantu Ex (Tier 2) : tanpa skill dasar
* Rahasia Bingung (dua ekor ayam) : aneh
:::
### Item
* Bukan Skill (Tier 1) : di luar bagian
`;
module.exports = async (t) => {
  const { codes, check, WIKI } = t;
  const dm = await t.as(codes.DM); const p1 = await t.as(codes.K1); const p2 = await t.as(codes.K2);
  const D = () => dm.last(); const extra = (n) => D().rules.extraSkills.find((s) => s.name === n);
  const mine = (n) => p1.last().rules.skills.find((s) => s.name === n);
  const imp = (p) => dm.emit2('unlockableImport', p);
  check('pemain tidak bisa impor', !!(await p1.emit2('unlockableImport', { text: BODY })).error);
  check('link selain HackMD ditolak', /hackmd/.test((await imp({ link: 'http://169.254.169.254/latest' })).error || ''));
  const pre = await imp({ text: BODY });
  check('periksa: ringkasan, belum tersimpan', pre.ok && pre.data.total === 3 && pre.data.upgrades.join() === 'Warrior/Rahasia Satu Ex' && pre.data.warnings.length === 2 && !extra('Rahasia Satu'), JSON.stringify(pre));
  WIKI.notes['note-unlock'] = BODY;
  const ap = await imp({ link: `${WIKI.url}/note-unlock`, apply: true });
  check('terapkan dari link', ap.ok && ap.data.applied && extra('Rahasia Satu')?.tier === 2 && extra('Rahasia Satu').level === 3 && extra('Rahasia Pasif').passive && extra('Rahasia Darah').hpPct === 25, JSON.stringify(ap));
  check('pemain tidak menerima satu pun', !JSON.stringify([p1.last(), p2.last()]).includes('Rahasia Satu') && !JSON.stringify(p1.last()).includes('Rahasia Darah'));
  check('penanda Upgradable: hanya skill yang punya versi Ex', extra('Rahasia Satu').ex?.name === 'Rahasia Satu Ex' && extra('Rahasia Satu').ex.tier === 3 && extra('Rahasia Satu').ex.level === 6 && !extra('Rahasia Darah').ex && !extra('Rahasia Satu Ex') && D().skillDefs.find((s) => s.name === 'Rahasia Satu').ex);
  const wikiHtml = async (code) => (await (await fetch(`${t.BASE}/api/wiki/class-warrior`, { headers: { cookie: (await t.login(code)).cookie } })).json()).html || '';
  const dmHtml = await wikiHtml(codes.DM); const k2Html = await wikiHtml(codes.K2);
  check('wiki: penanda = link ke kartu versi upgrade di halaman yang sama', (dmHtml.match(/<a class="ex-star" href="#class-warrior\/Rahasia-Satu-Ex"/g) || []).length === 1 && dmHtml.includes('id="h-Rahasia-Satu-Ex"') && dmHtml.includes('href="#class-warrior/Rahasia-Satu">butuh Rahasia Satu'), dmHtml.slice(-2500));
  check('wiki: <ins> di note → garis bawah', dmHtml.includes('<ins>') && !dmHtml.includes('&lt;ins'));
  check('wiki: pemain tanpa konfirmasi spoiler tidak menerima versi upgrade', !/ex-star|Rahasia Satu/.test(k2Html));
  await dm.emit2('defSave', { kind: 'skill', id: extra('Rahasia Satu').id, values: { wikiPublic: true } });
  const pub = await wikiHtml(codes.K2);
  check('Extra Skill terbuka untuk umum: penanda saja, versi upgrade tetap tertutup', pub.includes('Rahasia Satu') && /<span class="ex-star"/.test(pub) && !/Rahasia-Satu-Ex|efek lebih kuat/.test(pub), pub.slice(-1500));
  await dm.emit2('defSave', { kind: 'skill', id: extra('Rahasia Satu').id, values: { wikiPublic: false } });
  const wikiMod = async (code, body) => (await (await fetch(`${t.BASE}/api/wiki-preview`, { method: 'POST', headers: { cookie: (await t.login(code)).cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ body }) })).json()).html || '';
  const linked = await wikiMod(codes.DM, 'Rahasia Satu [[Rahasia Satu Ex|:upgradable:]] dan [[Tidak Ada|:upgradable:]]');
  check('catatan: [[Nama Ex|:upgradable:]] → penanda yang bisa diklik', /<a class="ex-star" href="\/wiki#class-warrior\/Rahasia-Satu-Ex"/.test(linked) && /ph bad/.test(linked), linked);
  const lvl = async (n) => dm.emit2('charLevel', { charId: 'K1', level: n });
  await lvl(2);
  check('beri ditolak kalau level kurang', /Level 3/.test((await dm.emit2('skillGrant', { charId: 'K1', skillId: extra('Rahasia Satu').id })).error || ''));

  // Beli dengan skill point: baru terlihat pemain class itu setelah DM mencentang.
  await lvl(6);
  await dm.emit2('defSave', { kind: 'skill', id: extra('Rahasia Satu').id, values: { learnable: true, learnCost: 2 } });
  check('ditandai "bisa dipelajari" → hanya class itu yang melihat', p1.last().learnable.some((s) => s.name === 'Rahasia Satu' && s.tier === 2) && !JSON.stringify(p2.last().learnable).includes('Rahasia Satu'));
  await dm.emit2('skillPoints', { charId: 'K1', value: 2, mode: 'set' });
  await p1.emit2('skillRequest', { skillIds: [extra('Rahasia Satu').id] });
  await dm.emit2('skillRequestResolve', { id: D().skillRequests[0].id, approve: true });
  check('dibeli → menempel, poin berkurang', mine('Rahasia Satu')?.origin === 'learn' && mine('Rahasia Satu').ex?.desc === 'efek lebih kuat' && !JSON.stringify(p2.last()).includes('efek lebih kuat') && p1.last().character.skill_points === 0);
  await p1.emit2('rest', { charId: 'K1', kind: 'long' });
  check('Cast memakai tier dari note', (await p1.emit2('cast', { charId: 'K1', skillId: mine('Rahasia Satu').id })).ok && p1.last().character.charge2 === 2);
  await dm.emit2('skillGrant', { charId: 'K1', skillId: extra('Rahasia Darah').id });
  await dm.emit2('skillGrant', { charId: 'K1', skillId: extra('Rahasia Pasif').id });
  await dm.emit2('adjust', { charId: 'K1', stat: 'hp', value: 999, mode: 'set' });
  // Versi upgrade (Ex): hanya kalau skill dasarnya sudah diambil + level cukup.
  const r1 = extra('Rahasia Satu').id; const ex = (v, id = r1, charId = 'K1') => dm.emit2('skillUpgrade', { charId, skillId: id, ex: v });
  const castEx = () => p1.emit2('cast', { charId: 'K1', skillId: r1, boostId: 'ex' });
  check('Ex: ditolak kalau skill dasar belum diambil', /belum punya Rahasia Satu\. Ambil itu dulu/.test((await ex(true, r1, 'K2')).error || ''));
  check('Ex: pemain tidak bisa mengambil sendiri; skill tanpa Ex ditolak', !!(await p1.emit2('skillUpgrade', { charId: 'K1', skillId: r1, ex: true })).error && !!(await ex(true, extra('Rahasia Darah').id)).error);
  check('Ex: belum diambil → tidak bisa di-cast', /belum diambil/.test((await castEx()).error || ''));
  await lvl(5);
  check('Ex: level kurang ditolak', /butuh Level 6/.test((await ex(true)).error || '') && !mine('Rahasia Satu').ex.taken);
  await lvl(6);
  check('Ex: diambil', (await ex(true)).ok && mine('Rahasia Satu').ex.taken && mine('Rahasia Satu').ex.active && /Rahasia Satu Ex/.test(p1.last().log[0].change), JSON.stringify(mine('Rahasia Satu').ex));
  const c3 = p1.last().character.charge3; const c2 = p1.last().character.charge2;
  check('Ex: Cast memakai tier-nya sendiri', (await castEx()).ok && p1.last().character.charge3 === c3 - 1 && p1.last().character.charge2 === c2 && /Cast Rahasia Satu Ex/.test(JSON.stringify(p1.last().log[0])), JSON.stringify(p1.last().log[0]));
  await lvl(5);
  check('Ex: level turun → tidak aktif', !mine('Rahasia Satu').ex.active && !!(await castEx()).error);
  await lvl(6);
  check('Ex: bisa dilepas & dibatalkan', (await ex(false)).ok && !mine('Rahasia Satu').ex.taken && (await dm.emit2('undo', {})).ok && mine('Rahasia Satu').ex.taken);
  await dm.emit2('skillRespec', { charId: 'K1', skillId: r1 });
  await dm.emit2('skillGrant', { charId: 'K1', skillId: r1 });
  check('Ex: skill dasar dilepas → Ex ikut lepas', mine('Rahasia Satu') && !mine('Rahasia Satu').ex.taken);
  await dm.emit2('skillRevoke', { charId: 'K1', skillId: r1 });
  await dm.emit2('skillPoints', { charId: 'K1', value: 2, mode: 'set' });
  await p1.emit2('skillRequest', { skillIds: [r1] });
  await dm.emit2('skillRequestResolve', { id: D().skillRequests[0].id, approve: true });
  const { hp, hp_max: max } = p1.last().character; const pay = Math.max(10, Math.ceil(max / 4));
  check('biaya % HP maksimum, tanpa Charge', (await p1.emit2('cast', { charId: 'K1', skillId: mine('Rahasia Darah').id })).ok && p1.last().character.hp === hp - pay && p1.last().character.charge1 === 5);
  await dm.emit2('adjust', { charId: 'K1', stat: 'hp', value: pay, mode: 'set' });
  check('ditolak kalau HP jadi 0', /HP akan menjadi 0/.test((await p1.emit2('cast', { charId: 'K1', skillId: mine('Rahasia Darah').id })).error || ''));
  check('unlockable pasif tidak bisa di-cast', /Passive/.test((await p1.emit2('cast', { charId: 'K1', skillId: mine('Rahasia Pasif').id })).error || ''));

  // Upgrade per karakter
  await fetch(`http://127.0.0.1:${WIKI.fakePort}/_classlist`, { method: 'PUT', body: BODY.replace('Lompat.\n', 'Lompat.\n:::spoiler Feat (buka di Level 4)\n- Key A (Satu): efek A.\n- Key B (Dua): efek B.\n:::\n#### Cantrip 1: Shove\nDorong.\n#### Spell Tier 2: Echo\nGema.\n') });
  await dm.emit2('refreshSources', {});
  const leap = mine('Leap').id; const up = (p, s = dm) => s.emit2('skillUpgrade', { charId: 'K1', skillId: leap, ...p });
  check('Feat terpisah per Key', p1.last().rules.feats.find((f) => f.skill === leap)?.keys.map((k) => `${k.key}${k.text}`).join('|') === 'A(Satu): efek A.|B(Dua): efek B.', JSON.stringify(p1.last().rules.feats));
  check('pemain tidak bisa meng-upgrade sendiri', !!(await up({ featKey: 'A' }, p1)).error && !!(await up({ text: 'curang' }, p1)).error);
  check('DM mengaktifkan Key A, lalu ganti ke B', (await up({ featKey: 'A' })).ok && mine('Leap').featKey === 'A' && (await up({ featKey: 'B' })).ok && mine('Leap').featKey === 'B');
  check('Key yang tidak ada ditolak', !!(await up({ featKey: 'Z' })).error && mine('Leap').featKey === 'B');
  check('upgrade bebas + riwayat', (await up({ text: '+1d6 damage' })).ok && mine('Leap').upgrades[0]?.text === '+1d6 damage' && p1.last().log[0].change === 'Leap: +1d6 damage');
  check('hanya karakter itu', !JSON.stringify(p2.last().rules.skills).includes('+1d6 damage'));
  check('bisa dibatalkan', (await dm.emit2('undo', {})).ok && mine('Leap').upgrades.length === 0 && mine('Leap').featKey === 'B');
  await up({ text: 'sementara' });
  check('dihapus DM; kosong ditolak', (await up({ removeId: mine('Leap').upgrades[0].id })).ok && !mine('Leap').upgrades.length && !!(await up({ text: '  ' })).error);
  check('skill yang tidak dimiliki ditolak', !!(await dm.emit2('skillUpgrade', { charId: 'K2', skillId: leap, text: 'x' })).error);
  check('impor ulang: kepemilikan tetap', (await imp({ text: BODY, apply: true })).ok && mine('Rahasia Satu')?.origin === 'learn' && mine('Leap').featKey === 'B');
  await imp({ text: BODY.replace(/.*Rahasia Satu Ex.*\n/, ''), apply: true });
  check('versi Ex hilang dari note → penanda hilang', mine('Rahasia Satu') && mine('Rahasia Satu').ex === null);
};
