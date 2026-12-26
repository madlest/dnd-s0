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
    ...['Stealth', 'Temporary HP ⚠', 'Lifesteal', 'Guaranteed Hit']
      .map((n) => ({ name: n.replace(' ⚠', ''), category: 'Buff', desc: n.includes('⚠') ? 'Perlu dikonfirmasi.' : '', maxStack: null })),
    ...['Advantage', 'Disadvantage', 'Critical ⚠']
      .map((n) => ({ name: n.replace(' ⚠', ''), category: 'Kondisi', desc: n.includes('⚠') ? 'Perlu dikonfirmasi.' : '', maxStack: null })),
    // TODO(rules): Crest & Katalis belum punya batas stack di catatan; sementara bebas (999).
    // classes: status hanya boleh dipasang ke karakter class ini (dicek di server).
    { name: 'Tenet', category: 'Mekanik Class', desc: 'Stack Paladin, maks. 3.', maxStack: 3, classes: ['Paladin'] },
    { name: 'Crest', category: 'Mekanik Class', desc: 'Penanda Magician.', maxStack: 999, classes: ['Magician'] },
    { name: 'Katalis', category: 'Mekanik Class', desc: 'Bahan Alchemist (dibuat dengan Brew).', maxStack: 999, classes: ['Alchemist'] },
  ],
  // Daftar note wiki LAMA (dulu tab "Wiki" di Sheet). Sekarang hanya untuk impor sekali ke database (wiki-db.importLegacy).
  wiki: [
    { id: 'contoh-aturan', title: '[CONTOH] Aturan', order: 1, src: `${HACKMD}/contoh-aturan/download`, edit: `${HACKMD}/contoh-aturan`, aliases: [`${HACKMD}/contoh-aturan`] },
  ],
  // DM-ONLY. Tidak boleh pernah dikirim ke pemain.
  extraSkills: [
    { cls: 'Warrior', level: 3, name: '[CONTOH] Extra Skill Rahasia', mp: 25, desc: 'Contoh Unlockable Skill.' },
  ],
};

// Class/skill/boost/feat/Extra Skill disimpan di database per dunia (skills.js, tahap 3).
// Di sini hanya: data mentah terakhir dari Sheet (getRaw, untuk membandingkan & isi awal item/status lama),
// daftar wiki, dan penerus ke database.
const skills = require('./skills');
const unlockable = require('./unlockable'); // Unlockable Skill dari note → tab ExtraSkill Sheet tidak dipakai lagi

let currentRaw = { classes: CLASSES, ...SAMPLE };
let classListActive = false; // Class Lists (HackMD) sedang dipakai → tab Class/Skill/Boost/Feat Sheet diabaikan

const classPart = (raw) => ({ classes: raw.classes || [], skills: raw.skills || [], boosts: raw.boosts || [], feats: raw.feats || [] });

/** Ganti data mentah dari Sheet. Class/skill hanya ditulis ke database kalau Class Lists tidak dipakai. */
function setRules(raw) {
  const prev = currentRaw;
  currentRaw = raw;
  // Hanya bagian yang berubah yang ditulis (mis. ganti daftar wiki tidak menyentuh tabel skill).
  const changed = (f) => JSON.stringify(f(raw)) !== JSON.stringify(f(prev)) || !writtenOnce;
  if (!classListActive && raw.classes && raw.classes.length && changed(classPart)) skills.importClassList(skills.firstWorldId(), classPart(raw), { actor: 'Sheet' });
  if (raw.extraSkills && !unlockable.owned() && changed((r) => r.extraSkills)) skills.importExtra(skills.firstWorldId(), raw.extraSkills);
  writtenOnce = true;
}
let writtenOnce = false; // setRules pertama selalu menulis (data mentah awal = contoh, belum tentu ada di database)

/** Pakai data dari Class Lists (null = Class Lists belum ada; data lama di database tetap dipakai). */
function setClassListOverride(data) {
  classListActive = !!data;
  if (data) skills.importClassList(skills.firstWorldId(), classPart(data));
}

/** Data contoh (laptop / uji tanpa Sheet): isi dunia pertama kalau masih kosong. */
function seedSample() {
  const w = skills.firstWorldId();
  if (!classListActive && !skills.hasClassData(w)) skills.importClassList(w, classPart(currentRaw));
  if (!unlockable.owned() && !skills.bundle(w).extraSkills.length) skills.importExtra(w, currentRaw.extraSkills || []);
}

/** Class (nama persis) di dunia ini (kosong = dunia pertama). */
function getClass(name, worldId) {
  return skills.bundle(worldId).classes[name] || null;
}

const getSkill = (id) => skills.getSkill(id);
const getBoost = (id) => skills.getBoost(id);

/** Data aturan yang BOLEH dilihat pemain untuk class-nya. Tanpa Unlockable Skill class-nya (itu ada di wiki). */
function playerRulesFor(clsName, worldId) {
  const b = skills.bundle(worldId);
  const list = b.skills.filter((s) => s.cls === clsName);
  const ids = new Set(list.map((s) => s.id));
  return {
    cls: b.classes[clsName] || null,
    skills: list,
    boosts: b.boosts.filter((x) => ids.has(x.skill)),
    feats: b.feats.filter((x) => ids.has(x.skill)),
  };
}

/** Daftar note wiki lama dari Sheet (hanya untuk impor sekali ke database dunia pertama; lihat wiki-db.js). */
function wikiPages() {
  return currentRaw.wiki || [];
}

/** Data mentah terakhir dari Sheet (tanpa Class Lists). Dipakai sinkron Sheets untuk membandingkan. */
function getRaw() {
  return currentRaw;
}

/** Data aturan lengkap untuk DM, termasuk Extra Skill. */
function dmRules(worldId) {
  return { ...skills.bundle(worldId), hiddenClasses: [...skills.hiddenClasses(worldId)], wiki: wikiPages() };
}

module.exports = { setRules, setClassListOverride, seedSample, getRaw, wikiPages, getClass, getSkill, getBoost, playerRulesFor, dmRules };
