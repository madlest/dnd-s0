// rules.js — data aturan (class, skill, boost, feat, Extra Skill).
//
// Kalau sinkron Google Sheets aktif (SHEET_ID diisi), data di bawah diganti isi Sheet
// lewat setRules (lihat sheet-tabs.js). Data contoh di bawah hanya untuk uji coba di laptop.
//
// Data class diambil dari HackMD "Class Lists". Skill di sini HANYA CONTOH untuk uji coba;
// yang bertanda [CONTOH] bukan aturan asli.

const CLASSES = [
  // nama, grup, HP max, MP max, AC, INIT, ATK melee, ATK ranged, DEF, gerakan (feet), jangkauan
  ['Warrior',    'Melee',  50, 45, 12, 3, 10, null,  2, 20, '3x3 (Melee)'],
  ['Barbarian',  'Melee',  55, 35, 12, 3, 10, null, -3, 20, '3x3 (Melee)'],
  ['Rogue',      'Melee',  40, 60, 13, 4,  8,    4,  0, 30, '3x3 (Melee), 4 kotak (Ranged)'],
  ['Monk',       'Melee',  45, 55, 12, 3, 10, null, -1, 25, '3x3 (Melee)'],
  ['Paladin',    'Melee',  50, 55, 13, 2,  8,    2,  2, 20, '3x3 (Melee), 4 kotak (Ranged)'],
  ['Archer',     'Ranged', 35, 65, 12, 4,  3,    8,  2, 30, '3x3 (Melee), 6 kotak (Ranged)'],
  ['Gunslinger', 'Ranged', 35, 60, 12, 4,  0,   10,  0, 25, '3x3 (Melee), 6 kotak (Ranged)'],
  ['Magician',   'Ranged', 30, 80, 12, 3, -5,    6,  0, 20, '3x3 (Melee), 6 kotak (Ranged)'],
  ['Jester',     'Ranged', 30, 67, 13, 4,  0,    6,  1, 35, '3x3 (Melee), 5 kotak (Ranged)'],
  ['Bardist',    'Extra',  35, 75, 13, 2,  0,    4,  0, 30, '3x3 (Melee), 4 kotak (Ranged)'],
  ['Alchemist',  'Extra',  40, 70, 12, 3,  3,    0,  0, 20, '3x3 (Melee), 6 kotak (Ranged)'],
  ['Clericist',  'Extra',  45, 65, 12, 1,  2,    5,  1, 20, '3x3 (Melee), 5 kotak (Ranged)'],
  ['Occultist',  'Extra',  35, 80, 12, 3,  3,    5,  1, 30, '3x3 (Melee), 5 kotak (Ranged)'],
].map(([name, group, hpMax, mpMax, ac, init, atkMelee, atkRanged, def, moveFeet, reach]) =>
  ({ name, group, hpMax, mpMax, ac, init, atkMelee, atkRanged, def, moveFeet, reach }));

// slot: 'Passive' | 'Cantrip 1' | 'Cantrip 2' | 'Spell Tier 1' | 'Spell Tier 2' | 'Spell Tier 3'
// Alamat HackMD (di uji diganti HackMD palsu lewat HACKMD_ORIGIN).
const HACKMD = (process.env.HACKMD_ORIGIN || 'https://hackmd.io').replace(/\/+$/, '');

const SAMPLE = {
  skills: [
    { cls: 'Warrior', slot: 'Cantrip 1', name: 'Battlecry', mp: 10, hp: 0, desc: '[CONTOH] Deskripsi singkat.' },
    { cls: 'Warrior', slot: 'Spell Tier 1', name: 'Shield Slam', mp: 20, hp: 0,
      desc: 'Weapon + 1d6 damage. Target Strength Saving Throw (DC = 8 + Proficiency); gagal: gerakan 0 dan terdorong 5 Feet.' },
    { cls: 'Barbarian', slot: 'Cantrip 1', name: 'Reckless Swing', mp: 10, hp: 0,
      desc: 'Serangan +1d12 damage, tapi pengguna Vulnerable terhadap serangan musuh berikutnya.' },
    { cls: 'Magician', slot: 'Spell Tier 3', name: 'Etheric Expansion', mp: 30, hp: 20, desc: '[CONTOH] Deskripsi singkat.' },
    { cls: 'Magician', slot: 'Cantrip 1', name: 'Uji Hit Beruntun', mp: 5, hp: 0, desc: '[CONTOH] Untuk menguji Boost yang bisa diulang.' },
  ],
  boosts: [
    { skill: 'Warrior/Shield Slam', mp: 10, repeatable: false, effect: 'Target terkena Stun.' },
    { skill: 'Warrior/Shield Slam', mp: 10, repeatable: false, effect: 'Target besar tetap bisa terdorong.' },
    { skill: 'Magician/Uji Hit Beruntun', mp: 10, repeatable: true, effect: '[CONTOH] +1 hit per 10 MP.' },
  ],
  feats: [
    { skill: 'Warrior/Shield Slam', level: null, effect: '[CONTOH] Efek feat.' },
  ],
  // Dari HackMD "Item List". healHp diisi hanya untuk item yang langsung menambah HP.
  items: [
    // TODO(rules): Healing Herb +15 atau +25 untuk class tertentu, belum diseragamkan.
    { name: 'Healing Herb', effect: '+15 HP (beberapa class +25 HP, perlu diseragamkan)', healHp: 15 },
    { name: 'Herb', effect: 'To be cooked', healHp: 0 },
    { name: 'Purified Herb', effect: '+1 spell charge', healHp: 0 },
    { name: 'Cursed Herb', effect: 'To be cooked', healHp: 0 },
    { name: 'Batu Asah', effect: '+2 damage selama 3 turn berikutnya', healHp: 0 },
    { name: 'Bom Asap', effect: 'Membuat area 3x3 untuk bersembunyi', healHp: 0 },
    { name: 'Bom Api', effect: 'Area 3x3, 1d6 damage', healHp: 0 },
    { name: 'Olesan Racun', effect: 'Senjata: bonus 1d4 damage + racun untuk 1 serangan', healHp: 0 },
    { name: 'Adrenalin', effect: '+1 action tambahan di turn ini', healHp: 0 },
    // TODO(rules): regen per turn belum dilacak otomatis (aturan turn belum ada).
    { name: 'Bandage Roll', effect: 'Regen 20 HP selama 2 turn', healHp: 0 },
    { name: 'Simbol Suci', effect: 'Reroll 1 spell yang gagal (aktif hanya saat gagal)', healHp: 0 },
    { name: 'Pisau Lempar', effect: 'To be cooked', healHp: 0 },
    { name: 'Suling', effect: 'To be cooked', healHp: 0 },
    { name: 'Gold', effect: 'Mata uang', healHp: 0, notUsable: true },
  ],
  // Dari HackMD "Status Effects & Istilah" (kategori Aksi tidak dimasukkan; itu bukan status).
  // maxStack: hanya Tenet yang punya batas tertulis (maks. 3). null = tidak bertumpuk.
  // ⚠ = di HackMD masih "perlu dikonfirmasi". Deskripsi lengkap menyusul dari Sheet.
  statuses: [
    ...['Stun ⚠', 'Silenced ⚠', 'Weakened', 'Vulnerable', 'Slowed', 'Dazed', 'Shaken', 'Frightened ⚠', 'Charmed ⚠', 'Knockback', 'Mark']
      .map((n) => ({ name: n.replace(' ⚠', ''), category: 'Debuff', desc: n.includes('⚠') ? 'Perlu dikonfirmasi.' : '', maxStack: null })),
    ...['Stealth', 'Temporary HP ⚠', 'Lifesteal', 'Guaranteed Hit', 'Advantage', 'Disadvantage', 'Critical ⚠']
      .map((n) => ({ name: n.replace(' ⚠', ''), category: 'Buff & Kondisi', desc: n.includes('⚠') ? 'Perlu dikonfirmasi.' : '', maxStack: null })),
    // TODO(rules): Crest & Katalis belum punya batas stack di catatan; sementara bebas (999).
    // classes: status hanya boleh dipasang ke karakter class ini (dicek di server).
    { name: 'Tenet', category: 'Mekanik Class', desc: 'Stack Paladin, maks. 3.', maxStack: 3, classes: ['Paladin'] },
    { name: 'Crest', category: 'Mekanik Class', desc: 'Penanda Magician.', maxStack: 999, classes: ['Magician'] },
    { name: 'Katalis', category: 'Mekanik Class', desc: 'Bahan Alchemist (dibuat dengan Brew).', maxStack: 999, classes: ['Alchemist'] },
  ],
  // Daftar note wiki (HackMD) yang tampil di tracker. Dari tab "Wiki" di Sheet.
  wiki: [
    { id: 'contoh-aturan', title: '[CONTOH] Aturan', order: 1, src: `${HACKMD}/contoh-aturan/download`, edit: `${HACKMD}/contoh-aturan`, aliases: [`${HACKMD}/contoh-aturan`] },
  ],
  // DM-ONLY. Tidak boleh pernah dikirim ke pemain.
  extraSkills: [
    { cls: 'Warrior', level: 3, name: '[CONTOH] Extra Skill Rahasia', mp: 25, desc: 'Kalau pemain bisa melihat ini, ada bug kebocoran spoiler.' },
  ],
};

let current = null;
let currentRaw = null;

/** Ganti seluruh data aturan (dipakai nanti oleh sinkron Google Sheets). */
function setRules(raw) {
  currentRaw = raw;
  rebuild();
}

// Data dari note Class Lists (class, skill, boost, feat) menimpa bagian yang sama dari Sheet.
let override = null;

/** Pakai (atau lepas dengan null) data dari Class Lists. */
function setClassListOverride(data) {
  override = data ? { classes: data.classes, skills: data.skills, boosts: data.boosts, feats: data.feats } : null;
  rebuild();
}

function rebuild() {
  const raw = override ? { ...currentRaw, ...override } : currentRaw;
  const skills = raw.skills.map((s) => ({ ...s, id: `${s.cls}/${s.name}` }));
  const boosts = raw.boosts.map((b, i) => ({ ...b, id: `${b.skill}#${i}` }));
  current = {
    classes: Object.fromEntries(raw.classes.map((c) => [c.name, c])),
    skills,
    boosts,
    feats: raw.feats,
    items: raw.items,
    statuses: raw.statuses,
    extraSkills: raw.extraSkills,
    wiki: raw.wiki || [],
  };
}

setRules({ classes: CLASSES, ...SAMPLE });

function getClass(name) {
  return current.classes[name] || null;
}

function getSkill(id) {
  return current.skills.find((s) => s.id === id) || null;
}

function getBoost(id) {
  return current.boosts.find((b) => b.id === id) || null;
}

function getStatus(name) {
  return current.statuses.find((s) => s.name === name) || null;
}

function getItem(name) {
  return current.items.find((i) => i.name === name) || null;
}

/** Data aturan yang BOLEH dilihat pemain untuk class-nya. Tanpa Extra Skill. */
function playerRulesFor(clsName) {
  const skills = current.skills.filter((s) => s.cls === clsName);
  const ids = new Set(skills.map((s) => s.id));
  return {
    cls: getClass(clsName),
    skills,
    boosts: current.boosts.filter((b) => ids.has(b.skill)),
    feats: current.feats.filter((f) => ids.has(f.skill)),
    items: current.items, // daftar item umum (bukan rahasia)
    statuses: current.statuses, // daftar status umum (bukan rahasia)
  };
}

/** Daftar note wiki (id + judul + link HackMD), urut. Bukan rahasia. */
function wikiPages() {
  return current.wiki;
}

/** Data mentah terakhir dari Sheet (tanpa Class Lists). Dipakai sinkron Sheets untuk membandingkan. */
function getRaw() {
  return currentRaw;
}

/** Data aturan lengkap untuk DM, termasuk Extra Skill. */
function dmRules() {
  return current;
}

module.exports = { setRules, setClassListOverride, getRaw, wikiPages, getClass, getSkill, getBoost, getItem, getStatus, playerRulesFor, dmRules };
