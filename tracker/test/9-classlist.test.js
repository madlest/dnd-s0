// Pembaca note Class Lists → data aturan (tanpa penanda {{...}}). Tidak butuh server.
const { parseClassList } = require('../src/classlist');

const NOTE = `---
tags: dnd-s0
---
<style>.markdown-body h2 { color: red; }</style>
# Class Lists
## Melee
- [Warrior](#Warrior)

# Melee
## Warrior // Petarung
### Stats
| Stats | Nilai |
| - | - |
| HP | 50/50 |
| MP | 45/45 |
| AC | 12 |
| INIT | +3 |
| ATK | +10 (*Melee*) |
| DEF | -2 |
| Gerakan | +4 (*20 Feet*) |
| Jangkauan | 3x3 area (*Melee*) |

### Skills
#### Stance (Passive)
Pasif.

#### Cantrip 1: Battlecry (10 MP)
==**Teriak**== keras, [Stun](https://x/#Stun).

#### Spell Tier 1: Leap (20 MP + 15 HP)
Lompat.
:::spoiler Boost (pilih satu)
* (+10 MP) Target terkena **Stun**.
* (Per 10 MP) Tambah ==1 pukulan==.
* tulisan aneh
:::
:::spoiler Feat (buka di Level 3)
Musuh di sebelah ikut kena.
:::
:::spoiler Feat (buka di Level x)
To be cooked
:::

#### Judul Rusak
### Extra Skill
:::spoiler Level 3
* Jurus Rahasia : spoiler besar
:::
### Item
* 5x Healing Herb

# Ranged
## Archer // Pemanah
### Stats
| HP | 35/35 |
| MP | 65/65 |
| ATK | +3 (*Melee*), +8 (*Ranged*) |
### Skills
#### Cantrip 1: Aim (5 MP)
Bidik.

## Tanpa Stats
### Skills
`;

module.exports = async (t) => {
  const { check } = t;
  const r = parseClassList(NOTE);
  const w = r.classes.find((c) => c.name === 'Warrior');
  check('class & grup dari judul', w && w.group === 'Melee' && r.classes.find((c) => c.name === 'Archer').group === 'Ranged');
  check('daftar isi di bawah "# Class Lists" bukan class', !r.classes.some((c) => c.name === 'Melee'));
  check('tabel Stats', w.hpMax === 50 && w.mpMax === 45 && w.ac === 12 && w.init === 3 && w.atkMelee === 10 && w.atkRanged === null && w.def === -2 && w.moveFeet === 20 && w.reach === '3x3 area (Melee)');
  check('ATK melee & ranged', r.classes.find((c) => c.name === 'Archer').atkRanged === 8);
  check('class tanpa Stats dilewati + peringatan', !r.classes.some((c) => c.name === 'Tanpa Stats') && r.warnings.some((x) => x.includes('Tanpa Stats')));
  const sk = (n) => r.skills.find((s) => s.name === n);
  check('skill Passive', sk('Stance').slot === 'Passive' && sk('Stance').mp === 0);
  check('skill Cantrip + biaya MP', sk('Battlecry').slot === 'Cantrip 1' && sk('Battlecry').mp === 10);
  check('biaya MP + HP', sk('Leap').slot === 'Spell Tier 1' && sk('Leap').mp === 20 && sk('Leap').hp === 15);
  check('deskripsi jadi teks biasa', sk('Battlecry').desc === 'Teriak keras, Stun.', sk('Battlecry').desc);
  const bs = r.boosts.filter((b) => b.skill === 'Warrior/Leap');
  check('boost biasa & bisa diulang', bs.length === 2 && bs[0].mp === 10 && !bs[0].repeatable && bs[1].repeatable && bs[1].effect === 'Tambah 1 pukulan.');
  check('boost tak terbaca → peringatan', r.warnings.some((x) => x.includes('tulisan aneh')));
  check('feat dengan level; "To be cooked" dilewati', r.feats.length === 1 && r.feats[0].level === 3);
  check('judul skill rusak → peringatan', r.warnings.some((x) => x.includes('Judul Rusak')));
  check('Extra Skill TIDAK PERNAH terbaca', !JSON.stringify(r).includes('Rahasia') && !r.skills.some((s) => s.name.includes('Jurus')));
  check('bagian Item tidak jadi skill', !r.skills.some((s) => /Healing/.test(s.name)));

  const c = parseClassList(NOTE.replace('### Skills', '### Skills\n#### Cantrip 1: Komentar (5 MP)\nTampil. <!-- rahasia penulis -->\n<!--\n#### Spell Tier 9: Tersembunyi (1 MP)\nx\n-->'));
  check('komentar HTML dibuang (isi & skill di dalamnya)', !JSON.stringify(c).includes('rahasia penulis') && !c.skills.some((s) => s.name === 'Tersembunyi')
    && c.skills.some((s) => s.name === 'Komentar' && s.desc === 'Tampil.'));
};
