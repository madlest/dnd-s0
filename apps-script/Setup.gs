/**
 * Setup.gs — membuat semua tab Google Sheets untuk DnD S0 Tracker.
 *
 * Cara pakai: buka Sheet → menu "DnD Tracker" → "Siapkan tab".
 * Aman dijalankan berulang: tab yang sudah ada TIDAK ditimpa, hanya tab yang belum ada yang dibuat.
 */

// ===== Struktur tab =====
// lock: true = data DM-only, tidak boleh pernah dikirim ke pemain.
var TABS_ = [
  // --- Data aturan ---
  { name: 'Class', headers: ['Nama', 'Grup', 'HP Max', 'MP Max', 'AC', 'INIT', 'ATK Melee', 'ATK Ranged', 'DEF', 'Gerakan (feet)', 'Jangkauan'] },
  { name: 'Skill', headers: ['Class', 'Slot', 'Nama', 'Biaya MP', 'Biaya HP', 'Deskripsi'] },
  // Bisa Diulang = TRUE untuk Boost "Per 10 MP" (pemain memilih jumlahnya).
  { name: 'Boost', headers: ['Class', 'Skill', 'Biaya MP', 'Bisa Diulang', 'Efek'] },
  { name: 'Feat', headers: ['Class', 'Skill', 'Level Buka', 'Efek'] },
  { name: 'ExtraSkill', lock: true, headers: ['Class', 'Level Buka', 'Nama', 'Biaya MP', 'Deskripsi'] },
  // Bisa Dipakai = FALSE untuk item yang tidak bisa "dipakai" (mis. Gold).
  { name: 'Item', headers: ['Nama', 'Efek', 'Pulih HP', 'Bisa Dipakai'] },
  // Maks Stack kosong = tidak bertumpuk. Class = status khusus class itu saja (kosong = semua).
  { name: 'Status', headers: ['Nama', 'Kategori', 'Deskripsi', 'Maks Stack', 'Class'] },
  // Note wiki yang tampil di tracker (menu Wiki). Link = alamat note HackMD (boleh beberapa, dipisah spasi).
  // Folder = menu bertingkat, mis. "DnD S0/Aturan".
  { name: 'Wiki', headers: ['Judul', 'Link', 'Urutan', 'Folder'] },
  // --- Data sesi: SALINAN dari tracker (ditulis ulang tiap 10 detik; editan di Sheet ditimpa). Ubah di dashboard DM. ---
  // Peran: DM, Pemain, atau Kontributor (khusus edit wiki, wajib isi Nama). Kode kosong = dibuatkan tracker.
  { name: 'Akses', lock: true, headers: ['ID', 'Kode', 'Peran', 'ID Karakter', 'Nama'] },
  { name: 'Karakter', headers: ['ID', 'Nama Pemain', 'Nama Karakter', 'Class', 'Level', 'HP', 'HP Max', 'MP', 'MP Max', 'Arsip', 'Dimainkan DM'] },
  { name: 'Inventori', headers: ['ID Karakter', 'Item', 'Jumlah'] },
  // Target: Karakter atau Musuh. Stack 0 / Sisa Turn 0 = status lepas.
  { name: 'StatusAktif', headers: ['ID', 'Target', 'ID Target', 'Status', 'Stack', 'Sisa Turn', 'Catatan'] },
  // Diisi tracker (jangan diedit).
  { name: 'Log', headers: ['Waktu', 'ID Karakter', 'Pelaku', 'Aksi', 'Perubahan'] },
  // MP Max kosong = musuh tidak punya MP. Encounter = ID encounter (kosong = tanpa encounter).
  { name: 'Musuh', lock: true, headers: ['ID', 'Nama', 'HP', 'HP Max', 'MP', 'MP Max', 'AC', 'Catatan', 'Encounter'] },
  { name: 'CatatanDM', lock: true, headers: ['Judul', 'Isi'] }
];

// ===== Data awal dari HackMD (Class Lists, Item List, Status Effects) =====
// ATK Ranged kosong = tidak tertulis di Class Lists.
var CLASS_DATA_ = [
  ['Warrior',    'Melee',  50, 45, 12, 3, 10, '',  2, 20, '3x3 (Melee)'],
  ['Barbarian',  'Melee',  55, 35, 12, 3, 10, '', -3, 20, '3x3 (Melee)'],
  ['Rogue',      'Melee',  40, 60, 13, 4,  8,  4,  0, 30, '3x3 (Melee), 4 kotak (Ranged)'],
  ['Monk',       'Melee',  45, 55, 12, 3, 10, '', -1, 25, '3x3 (Melee)'],
  ['Paladin',    'Melee',  50, 55, 13, 2,  8,  2,  2, 20, '3x3 (Melee), 4 kotak (Ranged)'],
  ['Archer',     'Ranged', 35, 65, 12, 4,  3,  8,  2, 30, '3x3 (Melee), 6 kotak (Ranged)'],
  ['Gunslinger', 'Ranged', 35, 60, 12, 4,  0, 10,  0, 25, '3x3 (Melee), 6 kotak (Ranged)'],
  ['Magician',   'Ranged', 30, 80, 12, 3, -5,  6,  0, 20, '3x3 (Melee), 6 kotak (Ranged)'],
  ['Jester',     'Ranged', 30, 67, 13, 4,  0,  6,  1, 35, '3x3 (Melee), 5 kotak (Ranged)'],
  ['Bardist',    'Extra',  35, 75, 13, 2,  0,  4,  0, 30, '3x3 (Melee), 4 kotak (Ranged)'],
  ['Alchemist',  'Extra',  40, 70, 12, 3,  3,  0,  0, 20, '3x3 (Melee), 6 kotak (Ranged)'],
  ['Clericist',  'Extra',  45, 65, 12, 1,  2,  5,  1, 20, '3x3 (Melee), 5 kotak (Ranged)'],
  ['Occultist',  'Extra',  35, 80, 12, 3,  3,  5,  1, 30, '3x3 (Melee), 5 kotak (Ranged)']
];

// Pulih HP diisi hanya untuk item yang langsung menambah HP saat dipakai.
var ITEM_DATA_ = [
  // TODO(rules): Healing Herb +15 atau +25 untuk class tertentu, belum diseragamkan.
  ['Healing Herb', '+15 HP (beberapa class +25 HP, perlu diseragamkan)', 15, true],
  ['Herb', 'To be cooked', '', true],
  ['Purified Herb', '+1 spell charge', '', true],
  ['Cursed Herb', 'To be cooked', '', true],
  ['Batu Asah', '+2 damage selama 3 turn berikutnya', '', true],
  ['Bom Asap', 'Membuat area 3x3 untuk bersembunyi', '', true],
  ['Bom Api', 'Area 3x3, 1d6 damage', '', true],
  ['Olesan Racun', 'Senjata: bonus 1d4 damage + racun untuk 1 serangan', '', true],
  ['Adrenalin', '+1 action tambahan di turn ini', '', true],
  ['Bandage Roll', 'Regen 20 HP selama 2 turn', '', true],
  ['Simbol Suci', 'Reroll 1 spell yang gagal (aktif hanya saat gagal)', '', true],
  ['Pisau Lempar', 'To be cooked', '', true],
  ['Suling', 'To be cooked', '', true],
  ['Gold', 'Mata uang', '', false]
];

// Deskripsi dikosongkan: salin dari note Status Effects. ⚠ = di HackMD masih perlu dikonfirmasi.
// TODO(rules): Crest & Katalis belum punya batas stack di catatan; sementara 999.
var STATUS_DATA_ = [
  ['Stun', 'Debuff', '⚠ perlu dikonfirmasi', '', ''],
  ['Silenced', 'Debuff', '⚠ perlu dikonfirmasi', '', ''],
  ['Weakened', 'Debuff', '', '', ''],
  ['Vulnerable', 'Debuff', '', '', ''],
  ['Slowed', 'Debuff', '', '', ''],
  ['Dazed', 'Debuff', '', '', ''],
  ['Shaken', 'Debuff', '', '', ''],
  ['Frightened', 'Debuff', '⚠ perlu dikonfirmasi', '', ''],
  ['Charmed', 'Debuff', '⚠ perlu dikonfirmasi', '', ''],
  ['Knockback', 'Debuff', '', '', ''],
  ['Mark', 'Debuff', '', '', ''],
  ['Stealth', 'Buff & Kondisi', '', '', ''],
  ['Temporary HP', 'Buff & Kondisi', '⚠ perlu dikonfirmasi', '', ''],
  ['Lifesteal', 'Buff & Kondisi', '', '', ''],
  ['Guaranteed Hit', 'Buff & Kondisi', '', '', ''],
  ['Advantage', 'Buff & Kondisi', '', '', ''],
  ['Disadvantage', 'Buff & Kondisi', '', '', ''],
  ['Critical', 'Buff & Kondisi', '⚠ perlu dikonfirmasi', '', ''],
  ['Tenet', 'Mekanik Class', 'Paladin, maks. 3 stack', 3, 'Paladin'],
  ['Crest', 'Mekanik Class', 'Magician', 999, 'Magician'],
  ['Katalis', 'Mekanik Class', 'Alchemist', 999, 'Alchemist']
];

var INITIAL_DATA_ = {
  Class: CLASS_DATA_,
  Item: ITEM_DATA_,
  Status: STATUS_DATA_
};

// ===== Menu di Sheet =====
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('DnD Tracker')
    .addItem('Siapkan tab', 'setupSheets')
    .addToUi();
}

/**
 * Fungsi publik (tanpa "_") karena dipanggil dari menu.
 * Dijaga assertOwner_ supaya tidak bisa dipanggil pemain lewat web app.
 */
function setupSheets() {
  assertOwner_();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var dibuat = [];
  var dilewati = [];

  TABS_.forEach(function (tab) {
    if (ss.getSheetByName(tab.name)) {
      dilewati.push(tab.name);
      return;
    }
    var sh = ss.insertSheet(tab.name);
    sh.getRange(1, 1, 1, tab.headers.length)
      .setValues([tab.headers])
      .setFontWeight('bold')
      .setBackground(tab.lock ? '#f4cccc' : '#d9ead3');
    sh.setFrozenRows(1);

    var rows = INITIAL_DATA_[tab.name];
    if (rows && rows.length) {
      sh.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
    }
    if (tab.name === 'Akses') {
      // Kode DM pertama, dibuat acak. DM bisa menggantinya.
      sh.getRange(2, 1, 1, 5).setValues([['', randomCode_(), 'DM', '', '']]);
    }
    if (tab.lock) sh.setTabColor('#cc0000');
    sh.autoResizeColumns(1, tab.headers.length);
    dibuat.push(tab.name);
  });

  // Hapus "Sheet1"/"Lembar1" bawaan kalau masih kosong.
  ['Sheet1', 'Lembar1'].forEach(function (n) {
    var s = ss.getSheetByName(n);
    if (s && s.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s);
  });

  SpreadsheetApp.getUi().alert(
    'Selesai.\n\nDibuat: ' + (dibuat.join(', ') || '-') +
    '\nSudah ada (tidak diubah): ' + (dilewati.join(', ') || '-') +
    '\n\nTab merah = DM-only. Kode DM ada di tab Akses.'
  );
}

// ===== Helper (privat, tidak bisa dipanggil dari browser) =====

/** Tolak kalau yang menjalankan bukan pemilik script (misal: pemain lewat web app). */
function assertOwner_() {
  var active = Session.getActiveUser().getEmail();
  var owner = Session.getEffectiveUser().getEmail();
  if (!active || active !== owner) {
    throw new Error('Hanya pemilik sheet yang boleh menjalankan ini.');
  }
}

/** Kode acak 8 karakter, tanpa huruf yang mirip (0/O, 1/I/l). */
function randomCode_() {
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var out = '';
  for (var i = 0; i < 8; i++) out += chars.charAt(Math.floor(Math.random() * chars.length));
  return out;
}
