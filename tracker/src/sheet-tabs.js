// sheet-tabs.js — bentuk tiap tab Google Sheets dan cara menyimpannya ke database.
//
// Tab data sesi (dua arah): Karakter, Musuh, Akses, Inventori, StatusAktif.
// Tab aturan (Sheet → tracker): Class, Skill, Boost, Feat, ExtraSkill, Item, Status.
// Tab Log: tracker → Sheet (ditambah di bawah).
//
// Kolom dikenali dari JUDUL di baris 1, jadi urutan kolom di Sheet boleh diubah DM.
// Nilai yang tidak valid dari Sheet tidak dipakai; nilai lama dari tracker ditulis ulang ke Sheet.
const rules = require('./rules');
const { db, stmt, newUniqueCode, nextCharId, ensureDefaultEncounter } = require('./db');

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

const text = (max, required) => (s) => {
  if (s === '') return required ? undefined : '';
  return s.length <= max ? s : undefined;
};

const isTrue = (s) => /^(true|ya|y|1|iya)$/i.test(s);
const isFalse = (s) => /^(false|tidak|no|n|0)$/i.test(s);

/**
 * Ambil satu kolom dari Sheet. Kalau kolom ini tidak berubah → nilai lama.
 * Kalau berubah tapi tidak valid → peringatan + nilai lama (fallback).
 */
function field(ctx, header, parse, fallback) {
  if (!ctx.changed.has(header)) return fallback;
  const raw = ctx.vals[header] ?? '';
  const v = parse(raw);
  if (v === undefined) {
    ctx.warn(`${header} "${raw}" tidak valid${fallback !== undefined && fallback !== null ? ', dipakai nilai lama' : ''}`);
    return fallback;
  }
  return v;
}

const rejected = (msg) => ({ rejected: msg });
const toRow = (headers, values) => Object.fromEntries(headers.map((h, i) => [h, norm(values[i])]));

// Log perubahan dari Sheet (supaya pemain & DM tahu HP/item berubah).
const SHEET_ACTOR = 'DM (Sheet)';
const logSheet = (charId, action, change) => stmt.insertLog.run(charId, SHEET_ACTOR, action, change);

// ===== Pernyataan SQL khusus sinkron =====
const q = {
  charUpsert: db.prepare(`
    INSERT INTO characters (id, player_name, char_name, class, level, hp, hp_max, mp, mp_max)
    VALUES (@id, @player_name, @char_name, @class, @level, @hp, @hp_max, @mp, @mp_max)
    ON CONFLICT (id) DO UPDATE SET player_name = excluded.player_name, char_name = excluded.char_name,
      class = excluded.class, level = excluded.level, hp = excluded.hp, hp_max = excluded.hp_max,
      mp = excluded.mp, mp_max = excluded.mp_max, updated_at = datetime('now')`),
  enemyUpsert: db.prepare(`
    INSERT INTO enemies (id, name, hp, hp_max, mp, mp_max, ac, notes, encounter_id)
    VALUES (@id, @name, @hp, @hp_max, @mp, @mp_max, @ac, @notes, @encounter_id)
    ON CONFLICT (id) DO UPDATE SET name = excluded.name, hp = excluded.hp, hp_max = excluded.hp_max,
      mp = excluded.mp, mp_max = excluded.mp_max, ac = excluded.ac, notes = excluded.notes,
      encounter_id = excluded.encounter_id`),
  enemyParts: db.prepare("SELECT * FROM encounter_participants WHERE kind = 'enemy' AND ref_id = ?"),
  accessAll: db.prepare('SELECT * FROM access ORDER BY id'),
  accessById: db.prepare('SELECT * FROM access WHERE id = ?'),
  accessUpsert: db.prepare(`
    INSERT INTO access (id, code, role, char_id, name) VALUES (@id, @code, @role, @char_id, @name)
    ON CONFLICT (id) DO UPDATE SET code = excluded.code, role = excluded.role,
      char_id = excluded.char_id, name = excluded.name`),
  statusAll: db.prepare('SELECT * FROM status_active ORDER BY id'),
  statusUpsert: db.prepare(`
    INSERT INTO status_active (id, target_type, target_id, status, stack, turns, note)
    VALUES (@id, @target_type, @target_id, @status, @stack, @turns, @note)
    ON CONFLICT (id) DO UPDATE SET target_type = excluded.target_type, target_id = excluded.target_id,
      status = excluded.status, stack = excluded.stack, turns = excluded.turns, note = excluded.note`),
};

// ===== Tab data sesi (dua arah) =====
//
// Setiap tab punya:
//   headers      : judul kolom
//   numeric      : kolom yang ditulis ke Sheet sebagai angka
//   keyOf(row)   : kunci baris ('' = baris baru tanpa ID → tracker yang membuat ID; null = baris tidak valid)
//   autoKey      : boleh baris tanpa ID (ID dibuat tracker lalu ditulis ke Sheet)
//   appCanDelete : tracker bisa menghapus data ini (mis. musuh dihapus DM) → barisnya ikut dihapus di Sheet
//   all() / one(key) : data tracker dalam bentuk baris Sheet
//   save(ctx)    : simpan dari Sheet → { key } | { deleted: true } | { rejected: 'alasan' }

// Arsip / Dimainkan DM: "Ya" atau kosong.
const KARAKTER_H = ['ID', 'Nama Pemain', 'Nama Karakter', 'Class', 'Level', 'HP', 'HP Max', 'MP', 'MP Max', 'Arsip', 'Dimainkan DM'];
const yaKosong = (v) => (v ? 'Ya' : '');
const charRow = (c) => toRow(KARAKTER_H, [c.id, c.player_name, c.char_name, c.class, c.level, c.hp, c.hp_max, c.mp, c.mp_max, yaKosong(c.archived), yaKosong(c.dm_played)]);
const yesNo = (s) => (s === '' || isFalse(s) ? false : isTrue(s) ? true : undefined);

const karakter = {
  tab: 'Karakter',
  headers: KARAKTER_H,
  numeric: new Set(['Level', 'HP', 'HP Max', 'MP', 'MP Max']),
  keyOf: (o) => o.ID,
  autoKey: true,
  appCanDelete: true, // karakter dihapus permanen di dashboard DM → barisnya ikut dihapus
  all: () => new Map(stmt.allChars.all().map((c) => [c.id, charRow(c)])),
  one: (key) => { const c = stmt.getChar.get(key); return c ? charRow(c) : null; },
  save(ctx) {
    const cur = ctx.exists ? stmt.getChar.get(ctx.key) : null;
    let id = ctx.key;
    if (!cur) {
      if (!id) id = nextCharId();
      else if (!/^[A-Za-z0-9_-]{1,20}$/.test(id)) return rejected(`ID "${id}" tidak valid (huruf/angka saja)`);
    }
    const clsName = field(ctx, 'Class', (s) => (rules.getClass(s) ? s : undefined), cur?.class);
    if (!clsName) return rejected('Class kosong atau tidak ada di tab Class');
    const cls = rules.getClass(clsName);

    const level = field(ctx, 'Level', intIn(1, 99, 1), cur?.level ?? 1);
    const hpMax = field(ctx, 'HP Max', intIn(1, 99999, cls?.hpMax), cur?.hp_max ?? cls?.hpMax);
    const mpMax = field(ctx, 'MP Max', intIn(0, 99999, cls?.mpMax), cur?.mp_max ?? cls?.mpMax);
    if (hpMax == null || mpMax == null) return rejected('HP Max / MP Max tidak valid');
    const hp = Math.min(field(ctx, 'HP', intIn(0, 99999, hpMax), cur?.hp ?? hpMax), hpMax);
    const mp = Math.min(field(ctx, 'MP', intIn(0, 99999, mpMax), cur?.mp ?? mpMax), mpMax);

    q.charUpsert.run({
      id,
      player_name: field(ctx, 'Nama Pemain', text(60, false), cur?.player_name ?? ''),
      char_name: field(ctx, 'Nama Karakter', text(60, false), cur?.char_name ?? ''),
      class: clsName, level, hp, hp_max: hpMax, mp, mp_max: mpMax,
    });
    const archived = field(ctx, 'Arsip', yesNo, !!cur?.archived);
    const dmPlayed = field(ctx, 'Dimainkan DM', yesNo, !!cur?.dm_played);
    stmt.setDmPlayed.run(dmPlayed ? 1 : 0, id);
    if (!cur && !archived) stmt.partAdd.run(ensureDefaultEncounter(), 'char', id, null); // ikut giliran "Penjelajahan"
    if (!cur && archived) stmt.setArchived.run(1, id);
    if (cur && archived !== !!cur.archived) {
      require('./actions').applyArchive(stmt.getChar.get(id), archived, SHEET_ACTOR); // keluar/masuk giliran dll.
    }
    if (cur) {
      const change = [cur.hp !== hp && `HP ${cur.hp} → ${hp}`, cur.mp !== mp && `MP ${cur.mp} → ${mp}`].filter(Boolean).join(', ');
      if (change) logSheet(id, 'Ubah dari Sheet', change);
    }
    return { key: id };
  },
};

// Encounter = ID encounter tempat musuh ini (kosong = tanpa encounter).
const MUSUH_H = ['ID', 'Nama', 'HP', 'HP Max', 'MP', 'MP Max', 'AC', 'Catatan', 'Encounter'];
const enemyRow = (e) => toRow(MUSUH_H, [e.id, e.name, e.hp, e.hp_max, e.mp, e.mp_max, e.ac, e.notes, e.encounter_id]);

// DM-ONLY: data musuh tidak pernah dikirim ke pemain (Sheet sendiri privat).
const musuh = {
  tab: 'Musuh',
  headers: MUSUH_H,
  numeric: new Set(['ID', 'HP', 'HP Max', 'MP', 'MP Max', 'AC', 'Encounter']),
  keyOf: (o) => o.ID,
  autoKey: true,
  appCanDelete: true,
  all: () => new Map(stmt.enemyAll.all().map((e) => [String(e.id), enemyRow(e)])),
  one: (key) => { const e = stmt.enemyGet.get(Number(key)); return e ? enemyRow(e) : null; },
  save(ctx) {
    const cur = ctx.exists ? stmt.enemyGet.get(Number(ctx.key)) : null;
    if (!cur && ctx.key && !/^\d{1,9}$/.test(ctx.key)) return rejected('ID musuh harus angka (atau kosongkan)');
    const name = field(ctx, 'Nama', text(40, true), cur?.name);
    if (!name) return rejected('Nama musuh kosong');
    const hpMax = field(ctx, 'HP Max', intIn(1, 99999), cur?.hp_max);
    if (hpMax == null) return rejected('HP Max musuh kosong/tidak valid');
    const hp = Math.min(field(ctx, 'HP', intIn(0, 99999, hpMax), cur?.hp ?? hpMax), hpMax);
    // MP Max kosong = musuh tidak punya MP.
    const mpMax = field(ctx, 'MP Max', intIn(0, 99999, null), cur ? cur.mp_max : null);
    const mp = mpMax == null ? null : Math.min(field(ctx, 'MP', intIn(0, 99999, mpMax), cur?.mp ?? mpMax) ?? mpMax, mpMax);
    let encId = field(ctx, 'Encounter', intIn(1, 1e9, null), cur ? cur.encounter_id : null);
    if (encId != null && !stmt.encGet.get(encId)) {
      ctx.warn(`Encounter ${encId} tidak ada, dipakai nilai lama`);
      encId = cur ? cur.encounter_id : null;
    }
    if (encId == null) encId = ensureDefaultEncounter(); // kosong = "Penjelajahan"
    const info = q.enemyUpsert.run({
      id: cur ? cur.id : ctx.key ? Number(ctx.key) : null,
      name, hp, hp_max: hpMax, mp, mp_max: mpMax,
      ac: field(ctx, 'AC', intIn(0, 99, null), cur ? cur.ac : null),
      notes: field(ctx, 'Catatan', text(2000, false), cur?.notes ?? ''),
      encounter_id: encId,
    });
    const id = String(cur ? cur.id : ctx.key || info.lastInsertRowid);
    // Pindah/masuk encounter lewat Sheet → ikut urutan giliran encounter itu.
    if (!cur || cur.encounter_id !== encId) {
      for (const pt of q.enemyParts.all(id)) if (pt.encounter_id !== encId) stmt.partDelete.run(pt.id);
      if (encId != null) stmt.partAdd.run(encId, 'enemy', id, null);
    }
    return { key: id };
  },
};

const AKSES_H = ['ID', 'Kode', 'Peran', 'ID Karakter', 'Nama'];
const ROLES = ['DM', 'Pemain', 'Kontributor'];
const accessRow = (a) => toRow(AKSES_H, [a.id, a.code, a.role, a.char_id, a.name]);

// DM-ONLY (tab merah). Kode kosong = tracker membuatkan kode acak.
const akses = {
  tab: 'Akses',
  headers: AKSES_H,
  numeric: new Set(['ID']),
  keyOf: (o) => o.ID,
  autoKey: true,
  appCanDelete: true,
  all: () => new Map(q.accessAll.all().map((a) => [String(a.id), accessRow(a)])),
  one: (key) => { const a = q.accessById.get(Number(key)); return a ? accessRow(a) : null; },
  save(ctx) {
    const cur = ctx.exists ? q.accessById.get(Number(ctx.key)) : null;
    if (!cur && ctx.key && !/^\d{1,9}$/.test(ctx.key)) return rejected('ID akses harus angka (atau kosongkan)');
    let code = field(ctx, 'Kode', (s) => (s === '' ? newUniqueCode() : /^[A-Za-z0-9]{4,32}$/.test(s) ? s.toUpperCase() : undefined), cur?.code);
    const other = code && stmt.getAccess.get(code);
    if (other && other.id !== cur?.id) {
      if (!cur) return rejected(`Kode ${code} sudah dipakai baris lain`);
      ctx.warn(`Kode ${code} sudah dipakai baris lain; kode lama dipakai`);
      code = cur.code;
    }
    if (!code) return rejected('Kode tidak valid (4–32 huruf/angka, atau kosongkan agar dibuatkan)');
    const role = field(ctx, 'Peran', (s) => ROLES.find((r) => r.toLowerCase() === s.toLowerCase()), cur?.role);
    const charId = field(ctx, 'ID Karakter', (s) => (s === '' ? null : stmt.getChar.get(s) ? s : undefined), cur?.char_id ?? null);
    const name = field(ctx, 'Nama', text(40, false), cur?.name ?? '');
    const problem = !role ? 'Peran harus DM, Pemain, atau Kontributor'
      : role === 'Pemain' && !charId ? 'Pemain wajib punya ID Karakter yang ada di tab Karakter'
      : role === 'Kontributor' && !name ? 'Kontributor wajib punya Nama'
      : null;
    if (problem) {
      if (!cur) return rejected(problem);
      ctx.warn(`${problem}; data lama dipakai`);
      return { key: String(cur.id) };
    }
    const info = q.accessUpsert.run({
      id: cur ? cur.id : ctx.key ? Number(ctx.key) : null,
      code, role, char_id: role === 'Pemain' ? charId : null, name,
    });
    // Kode diganti → sesi login lama dengan kode itu tidak berlaku lagi.
    if (cur && cur.code !== code) stmt.deleteOrphanSessions.run();
    return { key: String(cur ? cur.id : ctx.key || info.lastInsertRowid) };
  },
};

const INVENTORI_H = ['ID Karakter', 'Item', 'Jumlah'];

// Baris dikenali dari pasangan (ID Karakter, Item). Jumlah 0 = item dihapus.
const inventori = {
  tab: 'Inventori',
  headers: INVENTORI_H,
  numeric: new Set(['Jumlah']),
  keyOf: (o) => (o['ID Karakter'] && o.Item ? `${o['ID Karakter']}|${o.Item}` : null),
  autoKey: false,
  appCanDelete: true,
  all: () => new Map(stmt.invAll.all().map((r) => [`${r.char_id}|${r.item}`, toRow(INVENTORI_H, [r.char_id, r.item, r.qty])])),
  one(key) {
    const cut = key.indexOf('|'); // ID karakter tidak mungkin berisi '|', nama item boleh
    const charId = key.slice(0, cut);
    const item = key.slice(cut + 1);
    const r = stmt.invGet.get(charId, item);
    return r ? toRow(INVENTORI_H, [charId, item, r.qty]) : null;
  },
  save(ctx) {
    const charId = ctx.vals['ID Karakter'];
    const item = ctx.vals.Item;
    if (!stmt.getChar.get(charId)) return rejected(`ID Karakter "${charId}" tidak ada di tab Karakter`);
    if (item.length > 60) return rejected('Nama item terlalu panjang');
    const old = stmt.invGet.get(charId, item)?.qty;
    const qty = field(ctx, 'Jumlah', intIn(0, 99999), old);
    if (qty == null) return rejected('Jumlah kosong/tidak valid');
    if (qty !== old) logSheet(charId, `Item ${item} (Sheet)`, `${old ?? 0} → ${qty}`);
    if (qty === 0) {
      stmt.invDelete.run(charId, item);
      return { deleted: true };
    }
    stmt.invSet.run(charId, item, qty);
    return { key: `${charId}|${item}` };
  },
};

const STATUS_H = ['ID', 'Target', 'ID Target', 'Status', 'Stack', 'Sisa Turn', 'Catatan'];
const TARGET_OUT = { char: 'Karakter', enemy: 'Musuh' };
const TARGET_IN = { karakter: 'char', musuh: 'enemy' };
const statusRow = (r) => toRow(STATUS_H, [r.id, TARGET_OUT[r.target_type], r.target_id, r.status, r.stack, r.turns, r.note]);
const targetExists = (type, id) => (type === 'char' ? !!stmt.getChar.get(id) : !!stmt.enemyGet.get(Number(id)));

// Target Musuh = DM-only (tidak dikirim ke pemain). Stack 0 atau Sisa Turn ≤ 0 = status lepas.
const statusAktif = {
  tab: 'StatusAktif',
  headers: STATUS_H,
  numeric: new Set(['ID', 'Stack', 'Sisa Turn']),
  keyOf: (o) => o.ID,
  autoKey: true,
  appCanDelete: true,
  all: () => new Map(q.statusAll.all().map((r) => [String(r.id), statusRow(r)])),
  one: (key) => { const r = stmt.statusGet.get(Number(key)); return r ? statusRow(r) : null; },
  save(ctx) {
    const cur = ctx.exists ? stmt.statusGet.get(Number(ctx.key)) : null;
    if (!cur && ctx.key && !/^\d{1,9}$/.test(ctx.key)) return rejected('ID status harus angka (atau kosongkan)');
    let type = field(ctx, 'Target', (s) => TARGET_IN[s.toLowerCase()], cur?.target_type);
    let targetId = field(ctx, 'ID Target', text(20, true), cur?.target_id);
    if (!type || !targetId || !targetExists(type, targetId)) {
      const msg = 'Target harus "Karakter" atau "Musuh" dengan ID Target yang ada';
      if (!cur) return rejected(msg);
      ctx.warn(`${msg}; target lama dipakai`);
      type = cur.target_type;
      targetId = cur.target_id;
    }
    const name = field(ctx, 'Status', text(40, true), cur?.status);
    if (!name) return rejected('Nama status kosong');
    const classProblem = require('./actions').statusClassProblem(name, type, targetId);
    if (classProblem) {
      if (!cur) return rejected(classProblem);
      ctx.warn(`${classProblem} Data lama dipakai.`);
      return { key: String(cur.id) };
    }
    const max = rules.getStatus(name)?.maxStack || 1;
    let stack = field(ctx, 'Stack', intIn(0, 999, 1), cur?.stack ?? 1);
    const turns = field(ctx, 'Sisa Turn', intIn(-999, 999, null), cur ? cur.turns : null);

    if (stack === 0 || (turns !== null && turns <= 0)) {
      if (cur) stmt.statusDelete.run(cur.id);
      return { deleted: true };
    }
    if (stack > max) {
      ctx.warn(`${name} maksimal ${max} stack`);
      stack = max;
    }
    const dup = stmt.statusFind.get(type, targetId, name);
    if (dup && dup.id !== cur?.id) {
      if (!cur) return rejected(`${name} sudah aktif di target ini (baris lain)`);
      ctx.warn(`${name} sudah aktif di target ini (baris lain); data lama dipakai`);
      return { key: String(cur.id) };
    }
    const info = q.statusUpsert.run({
      id: cur ? cur.id : ctx.key ? Number(ctx.key) : null,
      target_type: type, target_id: targetId, status: name, stack, turns,
      note: field(ctx, 'Catatan', text(200, false), cur?.note ?? ''),
    });
    return { key: String(cur ? cur.id : ctx.key || info.lastInsertRowid) };
  },
};

// Urutan penting: Karakter & Musuh dulu (dirujuk tab lain).
const SESSION_TABS = [karakter, musuh, akses, inventori, statusAktif];

// ===== Tab aturan (Sheet → tracker) =====

const RULE_HEADERS = {
  Class: ['Nama', 'Grup', 'HP Max', 'MP Max', 'AC', 'INIT', 'ATK Melee', 'ATK Ranged', 'DEF', 'Gerakan (feet)', 'Jangkauan'],
  Skill: ['Class', 'Slot', 'Nama', 'Biaya MP', 'Biaya HP', 'Deskripsi'],
  Boost: ['Class', 'Skill', 'Biaya MP', 'Bisa Diulang', 'Efek'],
  Feat: ['Class', 'Skill', 'Level Buka', 'Efek'],
  // DM-ONLY: Extra Skill = spoiler. Hanya masuk dmRules(), tidak pernah ke pemain.
  ExtraSkill: ['Class', 'Level Buka', 'Nama', 'Biaya MP', 'Deskripsi'],
  Item: ['Nama', 'Efek', 'Pulih HP', 'Bisa Dipakai'],
  // Class = status khusus class itu saja (mis. Tenet → Paladin); kosong = semua. Boleh beberapa, pisah koma.
  Status: ['Nama', 'Kategori', 'Deskripsi', 'Maks Stack', 'Class'],
  // Catatan wiki yang tampil di tracker. Link = alamat note (HackMD/HedgeDoc); boleh beberapa alamat
  // (dipisah spasi/baris baru) untuk note yang sama. Folder = menu bertingkat, mis. "DnD S0/Aturan".
  Wiki: ['Judul', 'Link', 'Urutan', 'Folder'],
};

const LOG_HEADERS = ['Waktu', 'ID Karakter', 'Pelaku', 'Aksi', 'Perubahan'];

/**
 * Isi kolom BARU untuk baris yang sudah ada (saat kolom ditambahkan otomatis),
 * diambil dari aturan yang sedang dipakai tracker.
 */
const NEW_COLUMN_DEFAULTS = {
  Status: {
    'Maks Stack': (o) => rules.getStatus(o.Nama)?.maxStack ?? '',
    // Isi awal: dari aturan yang dipakai, atau nama class yang tertulis di Deskripsi status "Mekanik Class".
    Class: (o) => {
      const known = rules.getStatus(o.Nama)?.classes;
      if (known && known.length) return known.join(', ');
      if (!/mekanik/i.test(o.Kategori || '')) return '';
      const names = Object.keys(rules.dmRules().classes);
      return names.filter((n) => new RegExp(`\\b${n}\\b`, 'i').test(o.Deskripsi || '')).join(', ');
    },
  },
  Item: { 'Bisa Dipakai': (o) => (rules.getItem(o.Nama)?.notUsable ? 'FALSE' : 'TRUE') },
};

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

  let items = old.items;
  const itemRows = rowsOf('Item');
  if (itemRows) {
    items = [];
    for (const { row, o } of itemRows) {
      const healHp = intIn(0, 99999, 0)(o['Pulih HP']);
      if (!o.Nama || healHp === undefined) { warn('Item', row, 'Nama/Pulih HP tidak valid, baris dilewati'); continue; }
      if (items.some((i) => i.name === o.Nama)) { warn('Item', row, `${o.Nama} dobel, baris dilewati`); continue; }
      const it = { name: o.Nama, effect: o.Efek, healHp };
      if (isFalse(o['Bisa Dipakai'])) it.notUsable = true;
      items.push(it);
    }
  }

  let statuses = old.statuses;
  const statusRows = rowsOf('Status');
  if (statusRows) {
    statuses = [];
    for (const { row, o } of statusRows) {
      const maxStack = intIn(1, 999, null)(o['Maks Stack']);
      if (!o.Nama || maxStack === undefined) { warn('Status', row, 'Nama/Maks Stack tidak valid, baris dilewati'); continue; }
      if (statuses.some((s) => s.name === o.Nama)) { warn('Status', row, `${o.Nama} dobel, baris dilewati`); continue; }
      const classes = String(o.Class || '').split(/[,;/]/).map((x) => x.trim()).filter(Boolean);
      statuses.push({ name: o.Nama, category: o.Kategori, desc: o.Deskripsi, maxStack: maxStack > 1 ? maxStack : null, classes });
    }
  }

  let wiki = old.wiki || [];
  const wikiRows = rowsOf('Wiki');
  if (wikiRows) {
    wiki = [];
    for (const { row, o } of wikiRows) {
      const refs = String(o.Link).split(/\s+/).filter(Boolean).map(noteRef);
      const order = num(o.Urutan);
      if (!refs.length || refs.some((r) => !r)) { warn('Wiki', row, `Link "${o.Link}" bukan alamat note wiki, baris dilewati`); continue; }
      const [main] = refs;
      if (wiki.some((w) => w.id === main.id)) { warn('Wiki', row, 'catatan dobel, baris dilewati'); continue; }
      const folder = String(o.Folder || '').split('/').map((x) => x.trim()).filter(Boolean).join('/');
      wiki.push({ id: main.id, title: o.Judul || main.id, order: order ?? 9999, folder, src: main.src, edit: main.edit, aliases: refs.map((r) => r.url).filter(Boolean) });
    }
    wiki.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
  }

  return { classes, skills, boosts, feats, items, statuses, extraSkills, wiki };
}

/**
 * Baca link note wiki.
 *   HackMD: https://hackmd.io/@tim/ClassLists atau https://hackmd.io/Gk3X... (#bagian & ?view diabaikan)
 *     → { id: 'tim~ClassLists', src: '.../download', edit: link note, url: link tanpa #/? }
 *   HedgeDoc / ID saja (lama) → { id, src: null, edit: null, url }
 */
function noteRef(link) {
  let u = null;
  try { u = /^https?:\/\//i.test(link) ? new URL(link) : null; } catch { return null; }
  const hackmd = new URL(process.env.HACKMD_ORIGIN || 'https://hackmd.io'); // bisa diganti untuk uji
  if (u && (u.host === hackmd.host || u.hostname === 'www.hackmd.io')) {
    const path = u.pathname.replace(/^\/+|\/+$/g, '').replace(/\/download$/, '');
    if (!/^(@[A-Za-z0-9_-]+\/)?[A-Za-z0-9_-]{1,100}$/.test(path)) return null;
    const base = `${hackmd.origin}/${path}`;
    return { id: path.replace(/^@/, '').replace('/', '~'), src: `${base}/download`, edit: base, url: base };
  }
  const id = noteIdFrom(link);
  return id ? { id, src: null, edit: null, url: u ? `${u.origin}/${id}` : null } : null;
}

/**
 * Ambil ID catatan dari link HedgeDoc. Contoh:
 *   https://wiki.madlest.my.id/AbC123xyz?both#judul → AbC123xyz
 *   AbC123xyz → AbC123xyz
 * Link publikasi (/s/...) tidak didukung: pakai link biasa catatannya.
 */
function noteIdFrom(link) {
  let path = String(link || '').trim();
  try { if (/^https?:\/\//i.test(path)) path = new URL(path).pathname; } catch { return null; }
  path = path.split(/[?#]/)[0].replace(/^\/+|\/+$/g, '');
  return /^[A-Za-z0-9_-]{1,100}$/.test(path) ? path : null;
}

module.exports = { SESSION_TABS, RULE_HEADERS, LOG_HEADERS, NEW_COLUMN_DEFAULTS, norm, readRows, parseRules, noteIdFrom, noteRef };
