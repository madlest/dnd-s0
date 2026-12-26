// sheet-tabs.js — bentuk tiap tab Google Sheets.
//
// Tab salinan (tracker → Sheet): Karakter, Musuh, Akses, Inventori, StatusAktif, Item, Status, Bestiary, Wiki, Lore.
// Tab aturan (Sheet → tracker): ExtraSkill (+ Class, Skill, Boost, Feat kalau CLASSLIST_URL kosong).
// Tab Log: tracker → Sheet (ditambah di bawah).
const defs = require('./defs');
const charSheet = require('./char-sheet');
const bestiary = require('./bestiary');
const wikiDb = require('./wiki-db');
const rules = require('./rules');
const { db, stmt, firstCampaignId } = require('./db');

// Sheet hanya untuk SATU campaign (yang pertama, "DnD S0"). Data campaign lain tidak pernah ditulis ke Sheet.
const SC = () => firstCampaignId();

// ===== Alat bantu =====

/** Nilai sel → teks rapi. */
function norm(v) {
  if (v == null) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return String(v).trim();
}

/** Angka bulat dalam batas. Kosong → blank (kalau blank === undefined, kosong dianggap tidak valid). */
const intIn = (min, max, blank) => (s) => {
  if (s === '') return blank;
  if (!/^-?\d+$/.test(s)) return undefined;
  const n = Number(s);
  return n >= min && n <= max ? n : undefined;
};

const isTrue = (s) => /^(true|ya|y|1|iya)$/i.test(s);

// ===== Tab data sesi = SALINAN (tracker → Sheet saja) =====
//
// Sumber kebenaran = tracker (keputusan pemilik repo 2026-11-29, TODO 4). Isi tab ditulis ulang tiap sinkron kalau
// berbeda; editan langsung di Sheet ditimpa (dan diberi peringatan). Sheet privat (DM + service account saja), jadi
// catatan DM, kode login & data musuh boleh ada di sini.
//
// Setiap tab: headers() = judul kolom, numeric = kolom yang ditulis sebagai angka, rows() = baris (urut sesuai judul).

const yaKosong = (v) => (v ? 'Ya' : '');

// Karakter: kolom dasar + satu kolom per stat dunia (singkatan, mis. STR) + dompet, skill point, deskripsi, catatan DM.
const KARAKTER_BASE = ['ID', 'Nama Pemain', 'Nama Karakter', 'Class', 'Level', 'HP', 'HP Max', 'MP', 'MP Max', 'Arsip', 'Dimainkan DM'];
const KARAKTER_TAIL = ['Dompet', 'Skill Point', 'Charge T1', 'Charge T2', 'Charge T3', 'Temp HP', 'Saturation', 'Slot Tambahan', 'Deskripsi', 'Catatan DM'];
const statCols = () => {
  const seen = new Set(KARAKTER_BASE.concat(KARAKTER_TAIL));
  return charSheet.stats(defs.worldOfCampaign(SC())).map((s) => {
    let h = s.short || s.name;
    if (seen.has(h)) h = s.name; // singkatan bentrok dengan kolom lain → nama lengkap
    seen.add(h);
    return { id: s.id, h };
  });
};
const karakter = {
  headers: () => [...KARAKTER_BASE, ...statCols().map((c) => c.h), ...KARAKTER_TAIL],
  numeric: (h) => !['ID', 'Nama Pemain', 'Nama Karakter', 'Class', 'Arsip', 'Dimainkan DM', 'Deskripsi', 'Catatan DM'].includes(h),
  rows() {
    const cols = statCols();
    return stmt.allChars.all(SC()).map((c) => {
      const vals = new Map(charSheet.statsOf(c).map((s) => [s.id, s.value]));
      return [c.id, c.player_name, c.char_name, c.class, c.level, c.hp, c.hp_max, c.mp, c.mp_max, yaKosong(c.archived), yaKosong(c.dm_played),
        ...cols.map((col) => vals.get(col.id)), c.wallet, c.skill_points, c.charge1, c.charge2, c.charge3, c.temp_hp, c.saturation, c.inv_extra, c.descr, c.dm_notes];
    });
  },
};

// DM-ONLY: data musuh tidak pernah dikirim ke pemain (Sheet sendiri privat). Encounter = ID encounter.
const musuh = {
  headers: () => ['ID', 'Nama', 'HP', 'HP Max', 'MP', 'MP Max', 'AC', 'Catatan', 'Encounter', 'Bestiary'],
  numeric: (h) => !['Nama', 'Catatan', 'Bestiary'].includes(h),
  rows: () => {
    const names = new Map(bestiary.q.all.all(defs.worldOfCampaign(SC())).map((d) => [d.id, d.name]));
    return stmt.enemyAll.all(SC()).map((e) => [e.id, e.name, e.hp, e.hp_max, e.mp, e.mp_max, e.ac, e.notes, e.encounter_id, names.get(e.def_id) || '']);
  },
};

// Bestiary dunia campaign Sheet (DM-ONLY, Sheet privat). Kolom stat dunia di tengah; Skill = satu per baris.
const bestiaryTab = {
  headers: () => bestiary.headers(defs.worldOfCampaign(SC())),
  numeric: (h) => ['HP', 'MP', 'AC'].includes(h) || !['Nama', 'Kategori', 'Deskripsi', 'Visibilitas Deskripsi', 'Skill', 'Catatan DM', 'Link Wiki', 'Tag'].includes(h),
  rows: () => bestiary.exportRows(defs.worldOfCampaign(SC())),
};

// DM-ONLY (tab merah): kode login campaign Sheet. Admin tidak pernah ada di Sheet.
const accessAll = db.prepare("SELECT * FROM access WHERE campaign_id = ? AND role != 'Admin' ORDER BY id");
const akses = {
  headers: () => ['ID', 'Kode', 'Peran', 'ID Karakter', 'Nama'],
  numeric: (h) => h === 'ID',
  rows: () => accessAll.all(SC()).map((a) => [a.id, a.code, a.role, a.char_id, a.name]),
};

const inventori = {
  headers: () => ['ID Karakter', 'Item', 'Jumlah'],
  numeric: (h) => h === 'Jumlah',
  rows: () => stmt.invAll.all(SC()).map((r) => [r.char_id, r.item, r.qty]),
};

// Target Musuh = DM-only (tidak dikirim ke pemain).
const TARGET_OUT = { char: 'Karakter', enemy: 'Musuh' };
const statusAktif = {
  headers: () => ['ID', 'Target', 'ID Target', 'Status', 'Stack', 'Sisa Turn', 'Catatan'],
  numeric: (h) => ['ID', 'Stack', 'Sisa Turn'].includes(h),
  rows: () => [...stmt.statusCharsOf.all(SC()), ...stmt.statusEnemiesOf.all(SC())].sort((a, b) => a.id - b.id)
    .map((r) => [r.id, TARGET_OUT[r.target_type], r.target_id, r.status, r.stack, r.turns, r.note]),
};

const itemDefs = {
  headers: () => defs.ITEM_HEADERS,
  numeric: (h) => h === 'Harga' || h === 'Isi per Slot',
  rows: () => defs.exportRows('item', defs.worldOfCampaign(SC())),
};
const statusDefs = {
  headers: () => defs.STATUS_HEADERS,
  numeric: (h) => h === 'Maks Stack',
  rows: () => defs.exportRows('status', defs.worldOfCampaign(SC())),
};

// Wiki (TODO 6): daftar note dunia campaign Sheet (dulu tab aturan Sheet → tracker; sekarang diedit di tab Data → Wiki).
const wikiTab = {
  headers: () => wikiDb.HEADERS,
  numeric: (h) => h === 'Urutan',
  rows: () => wikiDb.exportRows(defs.worldOfCampaign(SC())),
};
// Lore wiki (DM-ONLY, Sheet privat): teks rahasia yang tidak ditulis di HackMD.
const loreTab = {
  headers: () => wikiDb.LORE_HEADERS,
  numeric: () => false,
  rows: () => wikiDb.exportLore(defs.worldOfCampaign(SC())),
};

/** Semua tab salinan (tracker → Sheet). Item, Status, Bestiary, Wiki, Lore = data master dunia campaign Sheet (tab "Data"). */
const COPY_TABS = {
  Karakter: karakter, Musuh: musuh, Akses: akses, Inventori: inventori, StatusAktif: statusAktif, Item: itemDefs, Status: statusDefs, Bestiary: bestiaryTab,
  Wiki: wikiTab, Lore: loreTab,
};

// ===== Tab aturan (Sheet → tracker) =====

const RULE_HEADERS = {
  Class: ['Nama', 'Grup', 'HP Max', 'MP Max', 'AC', 'INIT', 'ATK Melee', 'ATK Ranged', 'DEF', 'Gerakan (feet)', 'Jangkauan'],
  Skill: ['Class', 'Slot', 'Nama', 'Biaya MP', 'Biaya HP', 'Deskripsi'],
  Boost: ['Class', 'Skill', 'Biaya MP', 'Bisa Diulang', 'Efek'],
  Feat: ['Class', 'Skill', 'Level Buka', 'Efek'],
  // Unlockable Skill (nama lama): hanya dipakai kalau belum pernah "Impor Unlockable Skill".
  ExtraSkill: ['Class', 'Level Buka', 'Nama', 'Biaya MP', 'Deskripsi'],
};

const LOG_HEADERS = ['Waktu', 'ID Karakter', 'Pelaku', 'Aksi', 'Perubahan'];

/** Baca baris tab sebagai objek {judul: nilai}. Baris kosong dilewati. */
function readRows(tabData, headers) {
  const head = (tabData.values[0] || []).map(norm);
  const col = {};
  head.forEach((h, i) => { if (h && !(h in col)) col[h] = i; });
  if (headers.some((h) => !(h in col))) return null;
  const rows = [];
  for (let i = 1; i < tabData.values.length; i++) {
    const r = tabData.values[i] || [];
    const o = {};
    let any = false;
    for (const h of headers) { o[h] = norm(r[col[h]]); if (o[h] !== '') any = true; }
    if (any) rows.push({ row: i + 1, o });
  }
  return rows;
}

const num = (s) => (s === '' || !Number.isFinite(Number(s)) ? null : Number(s));

/**
 * Bentuk data aturan dari tab-tab Sheet. Tab yang tidak ada / kolomnya kurang → pakai data lama.
 * @returns {object} data mentah untuk rules.setRules
 */
function parseRules(data, warn) {
  const old = rules.getRaw();
  const rowsOf = (tab) => {
    if (!data[tab]) { warn(tab, 0, 'tab tidak ditemukan, aturan lama dipakai'); return null; }
    const rows = readRows(data[tab], RULE_HEADERS[tab]);
    if (!rows) warn(tab, 0, 'kolom kurang, aturan lama dipakai');
    return rows;
  };

  let classes = old.classes;
  const classRows = rowsOf('Class');
  if (classRows) {
    classes = [];
    for (const { row, o } of classRows) {
      const hpMax = intIn(1, 99999)(o['HP Max']);
      const mpMax = intIn(0, 99999)(o['MP Max']);
      if (!o.Nama || hpMax === undefined || mpMax === undefined) { warn('Class', row, 'Nama/HP Max/MP Max tidak valid, baris dilewati'); continue; }
      if (classes.some((c) => c.name === o.Nama)) { warn('Class', row, `${o.Nama} dobel, baris dilewati`); continue; }
      classes.push({
        name: o.Nama, group: o.Grup, hpMax, mpMax, ac: num(o.AC), init: num(o.INIT),
        atkMelee: num(o['ATK Melee']), atkRanged: num(o['ATK Ranged']), def: num(o.DEF),
        moveFeet: num(o['Gerakan (feet)']), reach: o.Jangkauan,
      });
    }
  }
  const classNames = new Set(classes.map((c) => c.name));

  let skills = old.skills;
  const skillRows = rowsOf('Skill');
  if (skillRows) {
    skills = [];
    for (const { row, o } of skillRows) {
      const mp = intIn(0, 99999, 0)(o['Biaya MP']);
      const hp = intIn(0, 99999, 0)(o['Biaya HP']);
      if (!classNames.has(o.Class)) { warn('Skill', row, `Class "${o.Class}" tidak ada, baris dilewati`); continue; }
      if (!o.Nama || mp === undefined || hp === undefined) { warn('Skill', row, 'Nama/Biaya tidak valid, baris dilewati'); continue; }
      if (skills.some((s) => s.cls === o.Class && s.name === o.Nama)) { warn('Skill', row, `${o.Class}/${o.Nama} dobel, baris dilewati`); continue; }
      skills.push({ cls: o.Class, slot: o.Slot, name: o.Nama, mp, hp, desc: o.Deskripsi });
    }
  }
  const skillIds = new Set(skills.map((s) => `${s.cls}/${s.name}`));

  let boosts = old.boosts;
  const boostRows = rowsOf('Boost');
  if (boostRows) {
    boosts = [];
    for (const { row, o } of boostRows) {
      const skill = `${o.Class}/${o.Skill}`;
      const mp = intIn(0, 99999)(o['Biaya MP']);
      if (!skillIds.has(skill)) { warn('Boost', row, `Skill "${skill}" tidak ada di tab Skill, baris dilewati`); continue; }
      if (mp === undefined) { warn('Boost', row, 'Biaya MP tidak valid, baris dilewati'); continue; }
      boosts.push({ skill, mp, repeatable: isTrue(o['Bisa Diulang']), effect: o.Efek });
    }
  }

  let feats = old.feats;
  const featRows = rowsOf('Feat');
  if (featRows) {
    feats = [];
    for (const { row, o } of featRows) {
      const skill = `${o.Class}/${o.Skill}`;
      const level = intIn(1, 99, null)(o['Level Buka']);
      if (!skillIds.has(skill)) { warn('Feat', row, `Skill "${skill}" tidak ada di tab Skill, baris dilewati`); continue; }
      if (level === undefined) { warn('Feat', row, 'Level Buka tidak valid, baris dilewati'); continue; }
      feats.push({ skill, level, effect: o.Efek });
    }
  }

  let extraSkills = old.extraSkills;
  const extraRows = rowsOf('ExtraSkill');
  if (extraRows) {
    extraSkills = [];
    for (const { row, o } of extraRows) {
      const level = intIn(1, 99, null)(o['Level Buka']);
      const mp = intIn(0, 99999, 0)(o['Biaya MP']);
      if (!classNames.has(o.Class) || !o.Nama || level === undefined || mp === undefined) {
        warn('ExtraSkill', row, 'Class/Nama/Level/Biaya tidak valid, baris dilewati');
        continue;
      }
      extraSkills.push({ cls: o.Class, level, name: o.Nama, mp, desc: o.Deskripsi });
    }
  }

  // Item & Status: sekarang milik dunia di database (tab "Data"); tab Sheet hanya salinan (lihat EXPORT_TABS).
  const items = old.items;
  const statuses = old.statuses;

  // Wiki: sekarang milik dunia di database (tab Data → Wiki); daftar lama tetap dibawa untuk impor sekali (wiki-db.importLegacy).
  const wiki = old.wiki || [];

  return { classes, skills, boosts, feats, items, statuses, extraSkills, wiki };
}

const { noteRef, noteIdFrom } = wikiDb; // dulu di sini; dipakai uji & kode lama

module.exports = {
  COPY_TABS, RULE_HEADERS, LOG_HEADERS, norm, readRows, parseRules, noteIdFrom, noteRef };
