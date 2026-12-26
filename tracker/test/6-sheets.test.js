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
    const charSheet = require('../src/char-sheet');
    const { createSync } = require('../src/sync');
    const { firstCampaignId } = require('../src/db');
    const C1 = firstCampaignId();
    const DM = { role: 'DM', campaign_id: C1 };

    // Data tracker yang sudah ada: TIDAK boleh terhapus (Sheet hanya salinan, tidak ada lagi "mulai dari Sheet").
    stmt.insertChar.run({ id: 'X9', campaign_id: C1, player_name: '', char_name: 'Lama', class: 'Warrior', level: 1, hp: 1, hp_max: 50, mp: 1, mp_max: 45, dm_played: 0 });

    // Sheet seperti versi lama (sinkron dua arah): tab data sesi masih berisi baris buatan DM.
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
      Karakter: [['ID', 'Nama Pemain', 'Nama Karakter', 'Class', 'Level', 'HP', 'HP Max', 'MP', 'MP Max'], ['K1', 'Budi', 'Aldo', 'Warrior', '', '', '', '', '']],
      Inventori: [['ID Karakter', 'Item', 'Jumlah'], ['K1', 'Healing Herb', 3]],
      StatusAktif: [['ID Karakter', 'Status', 'Stack', 'Sisa Turn', 'Catatan']],
      Log: [['Waktu', 'ID Karakter', 'Aksi', 'Perubahan']],
      // tab Musuh belum ada → dibuat otomatis
    });

    let changes = 0;
    const sync = createSync({ client: sheet, onChange: () => changes++ });
    const run = async () => { await sync.runOnce(); return sync.status(); };
    const head = (tab) => sheet.data[tab].values[0];
    const row = (tab, match) => sheet.rows(tab).find((r) => Object.entries(match).every(([h, v]) => String(r[h]) === String(v)));

    // ===== Sinkron pertama =====
    let st = await run();
    check('sinkron pertama berhasil', !st.error, st.error || '');
    check('data tracker tetap (tidak dihapus)', !!stmt.getChar.get('X9'));
    check('baris Sheet lama TIDAK masuk ke tracker', !stmt.getChar.get('K1') && !stmt.getAccess.get('DKODE1') && !stmt.invGet.get('K1', 'Healing Herb'));
    check('tab Karakter = salinan tracker', sheet.rows('Karakter').length === 1 && sheet.rows('Karakter')[0].ID === 'X9');
    check('baris lama Inventori & Akses dikosongkan', !sheet.rows('Inventori').length && !sheet.rows('Akses').length);
    check('tab Musuh dibuat otomatis', head('Musuh').join() === 'ID,Nama,HP,HP Max,MP,MP Max,AC,Catatan,Encounter,Bestiary');
    check('tab Bestiary dibuat otomatis', head('Bestiary')[0] === 'Nama' && head('Bestiary').includes('STR') && head('Bestiary').includes('Skill'));
    check('tab Wiki & Lore = salinan (dibuat otomatis)', head('Wiki').join() === 'Judul,Link,Urutan,Folder,Campaign,Visibilitas' && head('Lore').join() === 'Nama,Visibilitas,Isi');
    check('judul StatusAktif ditulis ulang', head('StatusAktif').join() === 'ID,Target,ID Target,Status,Stack,Sisa Turn,Catatan');
    check('kolom Log ditambahkan', head('Log').includes('Pelaku'));
    check('tidak ada peringatan "salinan" saat pertama kali', !st.warnings.some((w) => w.includes('salinan dari tracker')));
    check('Karakter: kolom stat, Dompet, Skill Point, Deskripsi, Catatan DM',
      ['STR', 'DEX', 'CHA', 'Dompet', 'Skill Point', 'Deskripsi', 'Catatan DM'].every((h) => head('Karakter').includes(h)) &&
      head('Karakter').indexOf('STR') > head('Karakter').indexOf('Dimainkan DM') && head('Karakter').at(-1) === 'Catatan DM');
    check('angka ditulis sebagai angka', sheet.rows('Karakter')[0].HP === 1 && sheet.rows('Karakter')[0].STR === 10 && sheet.rows('Karakter')[0].Dompet === 0);

    // Tab Item & Status = salinan data master dunia.
    const defs = require('../src/defs');
    const W1 = defs.worldOfCampaign(C1);
    check('tab Item & Status ditulis ulang dari tracker', head('Item').join() === defs.ITEM_HEADERS.join() && head('Status').join() === defs.STATUS_HEADERS.join());
    check('salinan Status: Tenet → Paladin, maks 3', row('Status', { Nama: 'Tenet' }).Class === 'Paladin' && String(row('Status', { Nama: 'Tenet' })['Maks Stack']) === '3');
    check('salinan Item: Gold tidak bisa dipakai', row('Item', { Nama: 'Gold' })['Bisa Dipakai'] === 'Tidak');
    check('isi tab Item lama di Sheet tidak dibaca lagi', !sheet.rows('Item').some((r) => r.Deskripsi === 'Uang'));

    // Aturan tetap Sheet → tracker.
    const sk = (name) => rules.dmRules().skills.find((s) => s.cls === 'Warrior' && s.name === name);
    check('aturan dari Sheet dipakai', sk('Shield Slam')?.mp === 20 && !sk('Battlecry'));
    check('skill dari Sheet tersimpan di database', db.prepare("SELECT mp FROM skill_defs WHERE name = 'Shield Slam' AND source = 'classlist'").get()?.mp === 20);
    check('Extra Skill hanya di aturan DM', rules.dmRules().extraSkills.some((e) => e.name === 'Jurus Spoiler') &&
      !JSON.stringify(rules.playerRulesFor('Warrior')).includes('Jurus Spoiler'));
    check('onChange dipanggil saat aturan berubah', changes === 1);
    await run();
    check('onChange tidak dipanggil kalau aturan sama', changes === 1);

    // ===== Tracker → Sheet =====
    actions.charAdd(DM, { charName: 'Aldo', playerName: 'Budi', cls: 'Warrior' });
    const k1 = stmt.allChars.all(C1).find((c) => c.char_name === 'Aldo');
    const code = db.prepare('SELECT code FROM access WHERE char_id = ?').get(k1.id).code;
    actions.adjust(DM, { charId: k1.id, stat: 'hp', value: -10 });
    actions.walletAdjust(DM, { charId: k1.id, value: -25, mode: 'set' });
    const str = charSheet.stats(W1).find((s) => s.short === 'STR');
    actions.statSet(DM, { charId: k1.id, statId: str.id, value: 14, mode: 'set' });
    actions.charText(DM, { charId: k1.id, field: 'descr', text: 'Ksatria\nbermata satu' });
    actions.charText(DM, { charId: k1.id, field: 'dmNotes', text: '+5 rahasia' });
    actions.setItemQty(DM, { charId: k1.id, item: 'Healing Herb', qty: 3 });
    await run();
    const r1 = row('Karakter', { ID: k1.id });
    check('karakter baru → Sheet (HP, dompet minus, stat)', r1 && r1.HP === 40 && r1['HP Max'] === 50 && r1.Dompet === -25 && r1.STR === 14);
    check('deskripsi & catatan DM → Sheet (teks apa adanya)', r1.Deskripsi === 'Ksatria\nbermata satu' && r1['Catatan DM'] === '+5 rahasia');
    check('kode login → tab Akses', sheet.rows('Akses').some((r) => r.Kode === code && r.Peran === 'Pemain' && r['ID Karakter'] === k1.id));
    check('kode Admin tidak pernah di Sheet', !sheet.rows('Akses').some((r) => /^A/.test(r.Kode) || r.Peran === 'Admin'));
    check('inventori → Sheet', row('Inventori', { 'ID Karakter': k1.id, Item: 'Healing Herb' })?.Jumlah === 3);
    const logRows = sheet.rows('Log');
    check('Log ditambahkan ke Sheet (dengan Pelaku)', logRows.some((r) => r.Pelaku === 'DM' && r.Aksi === 'Ubah HP' && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(r.Waktu)));
    const logCount = logRows.length;
    await run();
    check('Log tidak ditulis dua kali', sheet.rows('Log').length === logCount);

    // Hanya baris yang berubah yang ditulis.
    const realWrite = sheet.write;
    let written = [];
    sheet.write = async (u) => { written = written.concat(u); return realWrite(u); };
    actions.adjust(DM, { charId: k1.id, stat: 'mp', value: -5 });
    await run();
    check('hanya baris yang berubah ditulis ulang', written.length === 1 && written[0].tab === 'Karakter' && written[0].values[0] === k1.id);
    written = [];
    await run();
    check('tidak ada perubahan → tidak menulis', written.length === 0);
    sheet.write = realWrite;

    // ===== Editan di Sheet ditimpa =====
    sheet.set('Karakter', { ID: k1.id }, 'MP', 1);
    sheet.set('Karakter', { ID: k1.id }, 'Dompet', 999);
    st = await run();
    check('editan di Sheet tidak masuk ke tracker', stmt.getChar.get(k1.id).mp === 40 && stmt.getChar.get(k1.id).wallet === -25);
    check('editan di Sheet ditimpa', row('Karakter', { ID: k1.id }).MP === 40 && row('Karakter', { ID: k1.id }).Dompet === -25);
    check('peringatan: tab salinan', st.warnings.some((w) => w.startsWith('Karakter') && w.includes('salinan dari tracker')));
    sheet.data.Karakter.values.push(['K77', '', 'Baru dari Sheet', 'Warrior']);
    sheet.data.Inventori.values.splice(1, 1);
    await run();
    check('baris baru di Sheet tidak membuat karakter & dihapus dari salinan', !stmt.getChar.get('K77') && !row('Karakter', { ID: 'K77' }));
    check('baris dihapus di Sheet ditulis ulang', !!row('Inventori', { 'ID Karakter': k1.id, Item: 'Healing Herb' }));
    sheet.set('Item', { Nama: 'Gold' }, 'Deskripsi', 'diubah di Sheet');
    st = await run();
    check('editan tab Item di Sheet ditimpa + peringatan', row('Item', { Nama: 'Gold' }).Deskripsi !== 'diubah di Sheet' &&
      st.warnings.some((w) => w.startsWith('Item') && w.includes('salinan dari tracker')));
    defs.save('item', W1, { name: 'Ramuan Uji', healHp: 5 });
    await run();
    check('item baru di tracker → muncul di tab Item', sheet.rows('Item').some((r) => r.Nama === 'Ramuan Uji'));

    // ===== Item habis, musuh & status =====
    actions.setItemQty(DM, { charId: k1.id, item: 'Healing Herb', qty: 0 });
    actions.enemyAdd(DM, { name: 'Goblin', hpMax: 12 });
    await run();
    check('item habis → baris Inventori hilang', !sheet.rows('Inventori').length);
    const gob = sheet.rows('Musuh')[0];
    check('musuh → Sheet (ID angka, MP kosong, encounter = Penjelajahan)', gob && gob.Nama === 'Goblin' && Number.isInteger(gob.ID) && gob.MP === '' &&
      gob.Encounter === stmt.encDefault.get(C1).id);
    actions.statusAdd(DM, { target: 'enemy', id: gob.ID, status: 'Stun', turns: 2 });
    await run();
    const sRow = row('StatusAktif', { Target: 'Musuh', 'ID Target': gob.ID });
    check('status musuh → Sheet', sRow && sRow.Status === 'Stun' && sRow['Sisa Turn'] === 2 && Number.isInteger(sRow.ID));
    actions.enemyRemove(DM, { id: gob.ID });
    await run();
    check('musuh dihapus → baris musuh & statusnya hilang', !sheet.rows('Musuh').length && !sheet.rows('StatusAktif').length);

    // ===== Arsip / hapus permanen =====
    actions.charArchive(DM, { id: k1.id, archived: true });
    await run();
    check('diarsipkan → Arsip "Ya"', row('Karakter', { ID: k1.id }).Arsip === 'Ya');
    actions.charDelete(DM, { id: k1.id });
    await run();
    check('hapus permanen → baris Karakter & Akses hilang', !row('Karakter', { ID: k1.id }) && !sheet.rows('Akses').some((r) => r['ID Karakter'] === k1.id));

    // ===== Stat baru di dunia → kolom baru =====
    charSheet.saveStat(W1, { name: 'Luck', short: 'LCK', group: 'Substat', base: 3 });
    await run();
    check('stat baru → kolom baru di tab Karakter', head('Karakter').includes('LCK') && row('Karakter', { ID: 'X9' }).LCK === 3);

    // ===== Google tidak bisa dihubungi =====
    const realRead = sheet.read;
    sheet.read = async () => { throw new Error('jaringan putus'); };
    st = await run();
    check('gagal sinkron: error dilaporkan, tracker tetap jalan', st.error === 'jaringan putus' && !!stmt.getChar.get('X9'));
    sheet.read = realRead;
    st = await run();
    check('pulih setelah jaringan kembali', !st.error);
  } finally {
    // Ditutup saat proses uji selesai: uji sesudahnya (mis. 103) memuat modul src/ yang memakai koneksi db yang sama di proses ini.
    process.once('exit', () => {
      try { require('../src/db').db.close(); } catch { /* sudah tertutup */ }
      fs.rmSync(dir, { recursive: true, force: true });
    });
  }
};
