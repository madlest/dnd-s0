// Format Class Lists "Spell Charge" (MP dihapus, 2026-12-21) + bagian "Unlockable Skill" dilewati pembaca Class Lists. Tidak butuh server.
const { parseClassList } = require('../src/classlist');
const { noteWithoutExtra } = require('../src/classlist-export');
const { isSpoilerHead, hasSpoilerHead } = require('../src/spoiler-head');
const wiki = require('../src/wiki');

const NOTE = `---
title: Class Lists
---

---
tags: dnd-s0
---
# Class Lists
## Aturan Spell Charge
### Kapasitas
| Tier | Spell Charge |
| - | - |
| 1 | 5 |

# Melee
## Monk // Rahib
### Stats
| HP | 50/50 |
| AC | 12 |
### Default Skills
#### Battle High (Passive)
Pasif.
#### Cantrip 1: Haymaker
Pukul.
#### Cantrip 2: Steel Up (Gratis)
Keras.
#### Spell Tier 1: Leap
Mengorbankan ==15 HP==, lompat.
:::spoiler Uptier (pilih satu, buka di level 5)
* (Tier 2) Target terkena **Stun**.
* (Tier 4) tier tidak ada
:::
:::spoiler Feat (buka di Level 4)
- Key A (Satu): efek.
:::
#### Spell Tier 2: Echo (1 Charge)
Gema. Korbankan 25% HP maksimum.
#### Spell: Tanpa Tier
Bingung.
#### Spell Tier 9: Kejauhan
x
### Unlockable Skill (Beli Pakai Point)
:::spoiler Level 3
* **Jurus Rahasia** (Tier 1) : spoiler besar
* **Jurus Rahasia Ex** (Tier 2) : spoiler besar juga
:::
### Item
* 1x Purified Herb
`;

module.exports = async (t) => {
  const { check } = t;
  const r = parseClassList(NOTE);
  const sk = (n) => r.skills.find((s) => s.name === n);
  check('class tanpa baris MP terbaca', r.classes.length === 1 && r.classes[0].hpMax === 50 && r.classes[0].mpMax === 0);
  check('"### Default Skills" = bagian skill', r.skills.length === 6, String(r.skills.length));
  check('cantrip gratis, dengan/tanpa "(Gratis)"', sk('Haymaker').tier === 0 && sk('Steel Up').tier === 0 && sk('Steel Up').slot === 'Cantrip 2');
  check('spell memakai tier di judulnya', sk('Leap').tier === 1 && sk('Echo').tier === 2 && sk('Echo').slot === 'Spell Tier 2');
  check('biaya HP dibaca dari kalimat; persen tidak', sk('Leap').hp === 15 && sk('Echo').hp === 0);
  check('spell tanpa tier → Tier 1 + peringatan', sk('Tanpa Tier').tier === 1 && r.warnings.some((x) => x.includes('Tanpa Tier') && x.includes('belum punya tier')));
  check('tier di luar 1–3 ditolak', !sk('Kejauhan') && r.warnings.some((x) => x.includes('Kejauhan')));
  const up = r.boosts.filter((b) => b.skill === 'Monk/Leap');
  check('Uptier terbaca dengan tier, tanpa syarat buka', up.length === 1 && up[0].tier === 2 && up[0].mp === 0 && !JSON.stringify(up).includes('level 5'));
  check('Uptier tier salah → peringatan', r.warnings.some((x) => x.includes('tier tidak ada')));
  check('feat tetap terbaca', r.feats.length === 1 && r.feats[0].level === 4);

  check('Unlockable Skill tidak pernah terbaca', !JSON.stringify(r).includes('Rahasia'));
  check('judul Unlockable Skill dikenali', ['Unlockable Skill', 'Unlockable Skill (Beli Pakai Point)', 'unlockable skills', '**Unlockable Skill**', 'Extra Skill', 'Extra Skills'].every(isSpoilerHead)
    && !['Skills', 'Default Skills', 'Extra', 'Item'].some(isSpoilerHead));
  check('pemeriksaan sebelum simpan menemukannya', hasSpoilerHead(NOTE) && !hasSpoilerHead(noteWithoutExtra(NOTE)));
  const out = noteWithoutExtra(NOTE);
  check('ekspor: dibuang, bagian sesudahnya tetap', !out.includes('Rahasia') && out.includes('### Item'));
  for (const dm of [false, true]) {
    const html = wiki.render(NOTE, { map: new Map(), self: null }, { dm }).html;
    check(`halaman wiki (${dm ? 'DM' : 'pemain'}): tampil (bukan rahasia lagi)`, html.includes('Rahasia') && html.includes('Purified Herb'));
  }

  const lama = parseClassList('# Melee\n## A\n### Stats\n| HP | 5/5 |\n| MP | 9/9 |\n### Skills\n#### Spell Tier 3: B (20 MP + 5 HP)\nMengorbankan 7 HP.\n#### Rusak\n');
  check('format MP lama tetap terbaca', lama.skills.length === 1 && lama.skills[0].mp === 20 && lama.skills[0].hp === 5 && lama.skills[0].tier === 3 && lama.classes[0].mpMax === 9);
};
