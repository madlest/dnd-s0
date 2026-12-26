// Susunan dokumen class: Upgraded Skill, senjata & item awal: pembaca bagian "### Senjata Awal" / "### Item Awal" + letaknya di dokumen class (alur penuh: 100-classlist-edit).
const { parse } = require('../src/starter-kit');
const { kitFirst, upgradesApart, TEMPLATE } = require('../src/class-docs');
const { hasSpoilerHead } = require('../src/spoiler-head');
module.exports = async (t) => {
  const unlockable = require('../src/unlockable');
  const { check, codes } = t;
  const list = (md) => parse(md).map((e) => `${e.qty}${e.times ? 'x' : ''} ${e.name}`).join('|');
  const md = '### Senjata\n* **Great-Sword** — Melee, 2d10.\n* Crossbow Kecil - Ranged, 8 bolts.\n  * anak butir\n### Item Awal\n* 5x Healing Herb (+15 HP)\n* 0x Herb\n* 1× [Bom Api](https://x.y "area")\n* 20 Gold\n### Catatan\n* 3x Bukan Item';
  check('baca nama & jumlah, keterangan dibuang', list(md) === '1 Great-Sword|1 Crossbow Kecil|5x Healing Herb|0x Herb|1x Bom Api|20 Gold', list(md));
  check('contoh di template class baru tidak terbaca', list(TEMPLATE.replace(/<!--[\s\S]*?-->/g, '')) === '');
  const old = '### Stats\n| HP | 1/1 |\n\n### Base Skills\n#### Cantrip 1: A\nIsi.\n\n---\n\n### Senjata\n* Pedang\n\n### Item\n* 2x Herb\n\n---';
  const now = kitFirst(old);
  check('Senjata & Item pindah ke bawah Stats', (now.match(/^### .*/gm) || []).join() === '### Stats,### Senjata Awal,### Item Awal,### Base Skills' && /\* Pedang\n\n### Item Awal\n\* 2x Herb\n\n### Base Skills\n#### Cantrip 1: A\nIsi\./.test(now), now);
  check('dijalankan lagi = tidak berubah; tanpa Stats dibiarkan', kitFirst(now) === now && kitFirst('### Item\n* x') === '### Item\n* x');

  // ===== Upgraded Skill = bagian sendiri =====
  const un = '### Unlockable Skill\n:::spoiler Level 3\n* **Tebas\\*** (Tier 1) : satu\n* Lompat (Gratis) : dua\n:::\n:::spoiler Level 6\n* **Tebas \\*Ex** (Tier 2) : tiga\n  lanjutan\n:::\n<!-- :::spoiler Kunci\n* Rahasia Ex (Tier 1) : x\n::: -->';
  const doc = `### Stats\n| HP | 1/1 |\n\n${un}\n\n### Catatan\nIsi`;
  const apart = upgradesApart(doc);
  const wrap = (b) => unlockable.parse(`# Melee\n## Uji\n${b}`);
  check('versi Ex pindah ke "### Upgraded Skill", kotak kosong dibuang, komentar & bagian lain tetap', (apart.match(/^### .*/gm) || []).join() === '### Stats,### Unlockable Skill,### Upgraded Skill,### Catatan'
    && /### Upgraded Skill\n\n:::spoiler Level 6\n\* \*\*Tebas \\\*Ex\*\* \(Tier 2\) : tiga\n  lanjutan\n:::/.test(apart) && (apart.match(/Level 6/g) || []).length === 1 && apart.includes('Rahasia Ex'), apart);
  check('hasil baca sama persis sebelum & sesudah dipisah', JSON.stringify(wrap(apart).list) === JSON.stringify(wrap(doc).list) && wrap(apart).list[0].ex.level === 6 && upgradesApart(apart) === apart);
  const tambah = upgradesApart(apart.replace('* Lompat (Gratis) : dua', '* Lompat (Gratis) : dua\n* Lompat Ex (Tier 1) : lagi'));
  check('Ex yang ditulis di Unlockable masuk ke bagian Upgraded yang sudah ada', (tambah.match(/### Upgraded Skill/g) || []).length === 1 && wrap(tambah).list[1].ex.level === 3 && tambah.indexOf('Lompat Ex') > tambah.indexOf('### Upgraded'), tambah);
  check('di bagian Upgraded, akhiran Ex boleh tidak ditulis', wrap('### Unlockable Skill\n:::spoiler Level 3\n* Tebas (Tier 1) : a\n:::\n### Upgraded Skill\n:::spoiler Level 9\n* Tebas (Tier 3) : b\n:::').list[0].ex?.name === 'Tebas Ex');
  const base = '# Melee\n## Uji\n### Base Skills\n#### Cantrip 1: A\nIsi\n';
  const mg = unlockable.mergeText(base, `# Melee\n## Uji\n${apart}`);
  check('impor menyalin kedua bagian', (mg.match(/^### .*/gm) || []).join() === '### Base Skills,### Unlockable Skill,### Upgraded Skill' && unlockable.mergeText(mg, `# Melee\n## Uji\n${apart}`) === mg, mg);
  check('contoh di template tidak dianggap bagian Unlockable', !hasSpoilerHead(TEMPLATE));

  const p1 = await t.as(codes.K1);
  check('pemain tidak bisa melihat pratinjau item awal', !!(await p1.emit2('kitPreview', { cls: 'Warrior' })).error);
};
