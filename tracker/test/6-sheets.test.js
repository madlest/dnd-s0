// Sinkron Google Sheets — memakai SHEET PALSU di memori (Sheet asli tidak pernah disentuh).
// Berjalan di proses uji sendiri dengan database sementara (bukan database server uji).
const fs = require('fs');
const os = require('os');
const path = require('path');

/** Sheet palsu dengan bentuk yang sama seperti src/sheets-client.js. */
function fakeSheet(tabs) {
  const data = {};
  let id = 100;
  for (const [n, v] of Object.entries(tabs)) data[n] = { sheetId: id++, values: v.map((r) => [...r]) };
  const trim = (vals) => {
    const out = vals.map((r) => [...r]);
    while (out.length && out[out.length - 1].every((c) => c === '' || c == null)) out.pop();
    return out;
  };
  return {
    data,
    async read(ranges) {
      const out = {};
      for (const n of Object.keys(ranges)) {
        if (!data[n]) continue;
        let vals = trim(data[n].values);
        if (ranges[n] === 'A1:Z1') vals = vals.slice(0, 1);
        out[n] = { sheetId: data[n].sheetId, values: vals };
      }
      return out;
    },
    async write(updates) {
      for (const u of updates) {
        const t = data[u.tab].values;
        while (t.length < u.row) t.push([]);
        const r = t[u.row - 1];
        u.values.forEach((v, i) => {
          while (r.length < u.col - 1 + i) r.push('');
          r[u.col - 1 + i] = v;
        });
      }
    },
    async deleteRows(rows) {
      for (const r of [...rows].sort((a, b) => b.row - a.row)) {
        Object.values(data).find((t) => t.sheetId === r.sheetId).values.splice(r.row - 1, 1);
      }
    },
    async append(tab, rows) {
      data[tab].values.push(...rows.map((r) => [...r]));
    },
    async addTabs(names) {
      for (const n of names) data[n] = { sheetId: id++, values: [] };
    },
    /** Baris tab sebagai objek {judul: nilai}. */
    rows(tab) {
      const [head, ...rest] = trim(data[tab].values);
      return rest.filter((r) => r.some((c) => c !== '' && c != null))
        .map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
    },
    /** Ubah satu sel berdasarkan judul kolom & baris yang cocok. */
    set(tab, match, header, value) {
      const [head, ...rest] = data[tab].values;
      const c = head.indexOf(header);
      const r = rest.find((row) => Object.entries(match).every(([h, v]) => String(row[head.indexOf(h)]) === String(v)));
      if (!r) throw new Error(`baris ${JSON.stringify(match)} tidak ada di ${tab}`);
      r[c] = value;
    },
  };
}

module.exports = async (t) => {
  const { check } = t;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dnd-sheet-test-'));
  process.env.DATA_DIR = dir;
  try {
    const { stmt, db } = require('../src/db');
    const rules = require('../src/rules');
    const actions = require('../src/actions');
    const { createSync } = require('../src/sync');
    const { firstCampaignId } = require('../src/db');
    const C1 = firstCampaignId();
    const DM = { role: 'DM', campaign_id: C1 };

    // Data tracker lama (harus terhapus saat "mulai dari Sheet").
    stmt.insertChar.run({ id: 'X9', campaign_id: C1, player_name: '', char_name: 'Lama', class: 'Warrior', level: 1, hp: 1, hp_max: 50, mp: 1, mp_max: 45, dm_played: 0 });

    // Sheet seperti hasil Setup.gs versi lama (kolom belum lengkap).
    const sheet = fakeSheet({
      Class: [
        ['Nama', 'Grup', 'HP Max', 'MP Max', 'AC', 'INIT', 'ATK Melee', 'ATK Ranged', 'DEF', 'Gerakan (feet)', 'Jangkauan'],
        ['Warrior', 'Melee', 50, 45, 12, 3, 10, '', 2, 20, '3x3'],
        ['Magician', 'Ranged', 30, 80, 12, 3, -5, 6, 0, 20, '6 kotak'],
        ['Paladin', 'Melee', 50, 55, 13, 2, 8, 2, 2, 20, '3x3'],
      ],
      Skill: [['Class', 'Slot', 'Nama', 'Biaya MP', 'Biaya HP', 'Deskripsi'], ['Warrior', 'Spell Tier 1', 'Shield Slam', 20, '', 'Dorong']],
      Boost: [['Class', 'Skill', 'Biaya MP', 'Bisa Diulang', 'Efek'], ['Warrior', 'Shield Slam', 10, false, 'Stun']],
      Feat: [['Class', 'Skill', 'Level Buka', 'Efek']],
      ExtraSkill: [['Class', 'Level Buka', 'Nama', 'Biaya MP', 'Deskripsi'], ['Warrior', 3, 'Jurus Spoiler', 25, 'rahasia']],
      Item: [['Nama', 'Efek', 'Pulih HP'], ['Healing Herb', '+15 HP', 15], ['Gold', 'Uang', '']],
      Status: [['Nama', 'Kategori', 'Deskripsi'], ['Stun', 'Debuff', ''], ['Tenet', 'Mekanik Class', '']],
      Akses: [['Kode', 'Peran', 'ID Karakter'], ['DKODE1', 'DM', ''], ['', 'Pemain', 'K1']],
      Karakter: [['ID', 'Nama Pemain', 'Nama Karakter', 'Class', 'Level', 'HP', 'HP Max', 'MP', 'MP Max'], ['K1', 'Budi', 'Aldo', 'Warrior', '', '', '', '', ''], ['P1', 'Putri', 'Pala', 'Paladin', '', '', '', '', '']],
      Inventori: [['ID Karakter', 'Item', 'Jumlah']],
      StatusAktif: [['ID Karakter', 'Status', 'Stack', 'Sisa Turn', 'Catatan']],
      Log: [['Waktu', 'ID Karakter', 'Aksi', 'Perubahan']],
      Musuh: [['ID', 'Nama', 'HP', 'HP Max', 'MP', 'MP Max', 'AC', 'Catatan']],
    });

    let changes = 0;
    const sync = createSync({ client: sheet, onChange: () => changes++ });
    const run = async () => { await sync.runOnce(); return sync.status(); };

    // ===== Sinkron pertama =====
    let st = await run();
    check('sinkron pertama berhasil', !st.error, st.error || '');
    check('data lama tracker dihapus (mulai dari Sheet)', !stmt.getChar.get('X9'));
    const head = (tab) => sheet.data[tab].values[0];
    check('kolom baru ditambahkan', head('Akses').includes('ID') && head('Akses').includes('Nama') &&
      head('Log').includes('Pelaku'));
    check('tab kosong StatusAktif dapat judul baru', head('StatusAktif').join() === 'ID,Target,ID Target,Status,Stack,Sisa Turn,Catatan');
    // Tab Item & Status = SALINAN dari tracker (data master dunia; diedit di tab "Data").
    const defs = require('../src/defs');
    const W1 = defs.worldOfCampaign(C1);
    check('tab Item & Status ditulis ulang dari tracker', head('Item').join() === defs.ITEM_HEADERS.join() && head('Status').join() === defs.STATUS_HEADERS.join());
    check('salinan Status: Tenet → Paladin, maks 3', sheet.rows('Status').find((r) => r.Nama === 'Tenet').Class === 'Paladin' &&
      String(sheet.rows('Status').find((r) => r.Nama === 'Tenet')['Maks Stack']) === '3');
    check('salinan Item: Gold tidak bisa dipakai', sheet.rows('Item').find((r) => r.Nama === 'Gold')['Bisa Dipakai'] === 'Tidak');
    check('isi tab Item lama di Sheet tidak dibaca lagi', !sheet.rows('Item').some((r) => r.Deskripsi === 'Uang'));

    const k1 = stmt.getChar.get('K1');
    check('karakter dari Sheet masuk, kolom kosong diisi dari Class', k1 && k1.hp === 50 && k1.hp_max === 50 && k1.mp === 45 && k1.level === 1);
    check('angka yang diisi tracker ditulis balik ke Sheet', sheet.rows('Karakter')[0].HP === 50 && sheet.rows('Karakter')[0]['MP Max'] === 45);
    const sk = (name) => rules.dmRules().skills.find((s) => s.cls === 'Warrior' && s.name === name);
    check('aturan dari Sheet dipakai', sk('Shield Slam')?.mp === 20 && !sk('Battlecry'));
    check('skill dari Sheet tersimpan di database', db.prepare("SELECT mp FROM skill_defs WHERE name = 'Shield Slam' AND source = 'classlist'").get()?.mp === 20);
    check('Extra Skill hanya di aturan DM', rules.dmRules().extraSkills.some((e) => e.name === 'Jurus Spoiler') &&
      !JSON.stringify(rules.playerRulesFor('Warrior')).includes('Jurus Spoiler'));
    check('Gold tidak bisa dipakai', defs.getItem(W1, 'Gold').notUsable === true);
    sheet.set('Item', { Nama: 'Gold' }, 'Deskripsi', 'diubah di Sheet');
    st = await run();
    check('editan tab Item di Sheet ditimpa + peringatan', sheet.rows('Item').find((r) => r.Nama === 'Gold').Deskripsi !== 'diubah di Sheet' &&
      st.warnings.some((w) => w.includes('salinan dari tracker')));
    defs.save('item', W1, { name: 'Ramuan Uji', healHp: 5 });
    await run();
    check('item baru di tracker → muncul di tab Item', sheet.rows('Item').some((r) => r.Nama === 'Ramuan Uji'));

    const akses = sheet.rows('Akses');
    const pemain = akses.find((r) => r.Peran === 'Pemain');
    check('kode DM dari Sheet bisa dipakai', stmt.getAccess.get('DKODE1')?.role === 'DM');
    check('kode kosong dibuatkan & ditulis ke Sheet', /^P[A-Z0-9]{5}$/.test(pemain.Kode) && stmt.getAccess.get(pemain.Kode)?.char_id === 'K1');
    check('ID akses ditulis ke Sheet', akses.every((r) => Number.isInteger(r.ID)));
    check('onChange dipanggil', changes > 0);

    // ===== Tracker → Sheet =====
    actions.adjust(DM, { charId: 'K1', stat: 'hp', value: -10 });
    await run();
    check('HP diubah di tracker → Sheet', sheet.rows('Karakter')[0].HP === 40);
    const logRows = sheet.rows('Log');
    check('Log ditambahkan ke Sheet (dengan Pelaku)', logRows.some((r) => r.Pelaku === 'DM' && r.Aksi === 'Ubah HP' && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(r.Waktu)));
    const logCount = logRows.length;
    await run();
    check('Log tidak ditulis dua kali', sheet.rows('Log').length === logCount);

    // ===== Sheet → tracker =====
    sheet.set('Karakter', { ID: 'K1' }, 'MP', 30);
    await run();
    check('MP diubah di Sheet → tracker', stmt.getChar.get('K1').mp === 30);
    check('perubahan dari Sheet dicatat di log pemain', stmt.recentLogFor.all('K1', 5).some((l) => l.actor === 'DM (Sheet)' && l.change.includes('MP 45 → 30')));

    // Konflik: dua-duanya berubah → Sheet menang
    actions.adjust(DM, { charId: 'K1', stat: 'hp', value: -5 });
    sheet.set('Karakter', { ID: 'K1' }, 'HP', 20);
    await run();
    check('konflik: Sheet menang', stmt.getChar.get('K1').hp === 20 && sheet.rows('Karakter')[0].HP === 20);
    check('konflik dicatat di Log', stmt.recentLog.all(C1, 10).some((l) => l.action.startsWith('Konflik Karakter K1')));

    // Nilai tidak valid → tidak dipakai, ditulis ulang
    sheet.set('Karakter', { ID: 'K1' }, 'HP', 'abc');
    st = await run();
    check('nilai tidak valid tidak dipakai', stmt.getChar.get('K1').hp === 20 && sheet.rows('Karakter')[0].HP === 20);
    check('peringatan muncul di status', st.warnings.some((w) => w.includes('HP "abc"')));
    sheet.set('Karakter', { ID: 'K1' }, 'HP', 999);
    await run();
    check('HP di atas HP Max dibatasi', stmt.getChar.get('K1').hp === 50 && sheet.rows('Karakter')[0].HP === 50);

    // Baris dihapus di Sheet → data tracker tetap, baris ditulis ulang
    sheet.data.Karakter.values.splice(1, 1);
    await run();
    check('baris dihapus di Sheet: tracker tetap & baris kembali', !!stmt.getChar.get('K1') && sheet.rows('Karakter').some((r) => r.ID === 'K1'));

    // Karakter baru di Sheet tanpa ID
    sheet.data.Karakter.values.push(['', 'Citra', 'Cyra', 'Magician', 2, '', '', '', '']);
    await run();
    check('karakter baru tanpa ID → K2', stmt.getChar.get('K2')?.class === 'Magician' && sheet.rows('Karakter').some((r) => r.ID === 'K2'));
    sheet.data.Karakter.values.push(['K3', '', 'Salah', 'Ninja', '', '', '', '', '']);
    st = await run();
    check('class tidak dikenal ditolak, baris dibiarkan', !stmt.getChar.get('K3') && st.warnings.some((w) => w.includes('Class')) &&
      sheet.rows('Karakter').some((r) => r.ID === 'K3'));

    // ===== Inventori =====
    sheet.data.Inventori.values.push(['K1', 'Healing Herb', 3]);
    await run();
    check('item dari Sheet masuk', stmt.invGet.get('K1', 'Healing Herb')?.qty === 3);
    actions.setItemQty(DM, { charId: 'K1', item: 'Healing Herb', qty: 0 });
    await run();
    check('item habis di tracker → baris Sheet dihapus', !sheet.rows('Inventori').length);
    actions.setItemQty(DM, { charId: 'K2', item: 'Bom Api', qty: 2 });
    await run();
    check('item baru di tracker → Sheet', sheet.rows('Inventori').some((r) => r['ID Karakter'] === 'K2' && r.Jumlah === 2));
    sheet.set('Inventori', { 'ID Karakter': 'K2' }, 'Jumlah', 0);
    await run();
    check('Jumlah 0 di Sheet → item dihapus', !stmt.invGet.get('K2', 'Bom Api') && !sheet.rows('Inventori').length);

    // ===== Musuh & status (DM-only) =====
    actions.enemyAdd(DM, { name: 'Goblin', hpMax: 12 });
    await run();
    const gob = sheet.rows('Musuh')[0];
    check('musuh dari tracker → Sheet (ID angka, MP kosong)', gob && gob.Nama === 'Goblin' && Number.isInteger(gob.ID) && gob.MP === '');
    sheet.set('Musuh', { Nama: 'Goblin' }, 'HP', 5);
    sheet.data.StatusAktif.values.push(['', 'Musuh', String(gob.ID), 'Stun', '', 2, '']);
    sheet.data.StatusAktif.values.push(['', 'Karakter', 'P1', 'Tenet', 5, '', '']);
    sheet.data.StatusAktif.values.push(['', 'Karakter', 'K1', 'Tenet', 1, '', '']); // K1 = Warrior → ditolak
    st = await run();
    check('HP musuh dari Sheet', stmt.enemyGet.get(gob.ID).hp === 5);
    check('status musuh dari Sheet', stmt.statusFor.all('enemy', String(gob.ID)).some((s) => s.status === 'Stun' && s.turns === 2));
    check('stack dibatasi Maks Stack (Tenet 3)', stmt.statusFor.all('char', 'P1').find((s) => s.status === 'Tenet')?.stack === 3 &&
      sheet.rows('StatusAktif').find((r) => r.Status === 'Tenet' && r['ID Target'] === 'P1').Stack === 3);
    check('Tenet untuk Warrior dari Sheet ditolak + peringatan', !stmt.statusFor.all('char', 'K1').some((s) => s.status === 'Tenet') &&
      st.warnings.some((w) => w.includes('hanya untuk class Paladin')));
    sheet.data.StatusAktif.values = sheet.data.StatusAktif.values.filter((r) => !(r[2] === 'K1' && r[3] === 'Tenet'));
    const tenetId = sheet.rows('StatusAktif').find((r) => r.Status === 'Tenet').ID;
    sheet.set('StatusAktif', { ID: tenetId }, 'Stack', 0);
    await run();
    check('Stack 0 di Sheet → status lepas', !stmt.statusGet.get(tenetId) && !sheet.rows('StatusAktif').some((r) => r.Status === 'Tenet'));
    actions.enemyRemove(DM, { id: gob.ID });
    await run();
    check('musuh dihapus di tracker → baris musuh & statusnya hilang dari Sheet', !sheet.rows('Musuh').length && !sheet.rows('StatusAktif').length);

    // ===== Akses: kode diganti di Sheet, baris baru tanpa kode =====
    const oldK1 = sheet.rows('Akses').find((r) => r['ID Karakter'] === 'K1').Kode;
    sheet.set('Akses', { 'ID Karakter': 'K1' }, 'Kode', 'pkode1');
    await run();
    check('kode diganti di Sheet → tracker', stmt.getAccess.get('PKODE1')?.char_id === 'K1' && !stmt.getAccess.get(oldK1));
    check('kode ditulis ulang huruf besar', sheet.rows('Akses').find((r) => r['ID Karakter'] === 'K1').Kode === 'PKODE1');
    // Urutan kolom Akses sekarang: Kode, Peran, ID Karakter, ID, Nama (kolom baru ditambah di kanan).
    sheet.data.Akses.values.push(['', 'Pemain', 'P1', '', 'Baru']);
    sheet.data.Akses.values.push(['DKODE1', 'Pemain', 'P1', '', 'Dobel']);
    sheet.data.Akses.values.push(['', 'Kontributor', '', '', 'Lama']);
    st = await run();
    const nama = (n) => db.prepare('SELECT * FROM access WHERE name = ?').get(n);
    check('akses baru di Sheet (kode dibuatkan)', !!nama('Baru')?.code);
    check('kode dobel ditolak', !nama('Dobel') && stmt.getAccess.get('DKODE1').role === 'DM');
    sheet.data.Akses.values.push(['X12345', 'Pemain', 'P1', '', 'Salah']);
    sheet.data.Akses.values.push(['D11111', 'Pemain', 'P1', '', 'SalahPeran']);
    st = await run();
    check('kode Sheet harus sesuai format peran (P + 5)', !nama('Salah') && !nama('SalahPeran'));
    check('peran Kontributor sudah tidak ada', !nama('Lama') && st.warnings.some((w) => w.includes('Peran harus DM atau Pemain')));

    // ===== Arsip / Dimainkan DM / hapus permanen =====
    check('kolom Arsip & Dimainkan DM ditambahkan', head('Karakter').includes('Arsip') && head('Karakter').includes('Dimainkan DM'));
    const defEnc = () => stmt.encDefault.get(C1);
    const inDef = (id) => stmt.partOf.all(defEnc().id).some((p) => p.kind === 'char' && p.ref_id === id);
    sheet.set('Karakter', { ID: 'K2' }, 'Arsip', 'Ya');
    await run();
    check('Arsip = Ya di Sheet → diarsipkan & keluar giliran', stmt.getChar.get('K2').archived === 1 && !inDef('K2'));
    sheet.set('Karakter', { ID: 'K2' }, 'Arsip', '');
    sheet.set('Karakter', { ID: 'K2' }, 'Dimainkan DM', 'ya');
    await run();
    check('Arsip dikosongkan → dipulihkan; Dimainkan DM = ya', stmt.getChar.get('K2').archived === 0 && inDef('K2') && stmt.getChar.get('K2').dm_played === 1);
    check('nilai ditulis rapi ke Sheet ("Ya")', sheet.rows('Karakter').find((r) => r.ID === 'K2')['Dimainkan DM'] === 'Ya');
    actions.charArchive(DM, { id: 'K2', archived: true });
    await run();
    check('diarsipkan di tracker → Sheet "Ya"', sheet.rows('Karakter').find((r) => r.ID === 'K2').Arsip === 'Ya');
    actions.setItemQty(DM, { charId: 'K2', item: 'Healing Herb', qty: 1 });
    await run();
    check('baris inventori K2 ada', sheet.rows('Inventori').some((r) => r['ID Karakter'] === 'K2'));
    actions.charDelete(DM, { id: 'K2' });
    await run();
    check('hapus permanen → baris Karakter, Akses, Inventori ikut terhapus di Sheet',
      !sheet.rows('Karakter').some((r) => r.ID === 'K2') && !sheet.rows('Akses').some((r) => r['ID Karakter'] === 'K2') &&
      !sheet.rows('Inventori').some((r) => r['ID Karakter'] === 'K2'));
    await run();
    check('tidak dibuat ulang dari Sheet', !stmt.getChar.get('K2'));

    // ===== Google tidak bisa dihubungi =====
    const realRead = sheet.read;
    sheet.read = async () => { throw new Error('jaringan putus'); };
    st = await run();
    check('gagal sinkron: error dilaporkan, tracker tetap jalan', st.error === 'jaringan putus' && !!stmt.getChar.get('K1'));
    sheet.read = realRead;
    st = await run();
    check('pulih setelah jaringan kembali', !st.error);

    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};
