// data-tab.js — tab "Data" di dashboard DM: daftar item, status, skill, stat, bestiary, wiki & lore MILIK DUNIA (dipakai semua campaign di dunia itu).
// Skill dari Class Lists / Extra Skill: isinya hanya dibaca (ubah di HackMD / Sheet); kolom milik tracker bisa diubah.
// Cari, saring, tambah, ubah, hapus, impor/ekspor CSV. Semua pemeriksaan isian tetap di server (defs.js).
/* global el, toast */

// Kolom CSV (sama dengan tab salinan di Google Sheet).
const DATA_KINDS = {
  item: {
    label: 'Item',
    headers: ['Nama', 'Kategori', 'Deskripsi', 'Efek Pakai', 'Bisa Dipakai', 'Habis Dipakai', 'Harga', 'Lore', 'Visibilitas Lore', 'Kontributor', 'Berevolusi Jadi', 'Syarat Evolusi', 'Tag', 'Tipe Slot', 'Isi per Slot'],
    toCsv: (i) => [i.name, i.category, i.effect, i.useEffect, i.usable ? 'Ya' : 'Tidak', i.consumable ? 'Ya' : 'Tidak', i.price ?? '',
      i.lore, { semua: 'Semua', dm: 'DM', terkunci: 'Terkunci' }[i.loreVisibility], i.contributor, i.evolvesTo, i.evolveNote, (i.tags || []).join(', '),
      i.stackType ? STACK_LABEL[i.stackType] : 'Otomatis', i.stackMax ?? ''],
    search: (i) => [i.name, i.category, i.effect, i.useEffect, i.lore, i.contributor, i.evolvesTo, ...(i.tags || [])].join(' '),
    columns: ['Nama', 'Kategori', 'Deskripsi', 'Efek pakai', 'Pakai', 'Slot', 'Harga', 'Lore'],
    cells: (i) => [
      el('strong', {}, i.name, i.contributor ? el('span', { class: 'muted small', title: 'Kontributor (hanya terlihat DM)' }, ` · ${i.contributor}`) : ''),
      i.category || '—',
      i.effect || '—',
      i.useEffect ? el('code', { class: 'use-eff' }, i.useEffect) : '',
      !i.usable ? 'Tidak' : i.consumable ? 'Habis' : 'Tetap',
      el('span', { class: i.stackType ? '' : 'muted', title: `${STACK_LABEL[i.stackKind]}${i.stackType ? '' : ' (otomatis)'}` }, i.stack ? `${i.stack}/slot` : STACK_LABEL[i.stackKind].split(' ')[0]),
      i.price ?? '',
      i.lore ? el('span', { class: `chip vis-${i.loreVisibility}`, title: i.lore }, { semua: 'Lore', dm: 'Lore · DM', terkunci: ['Lore · ', icon('lock')] }[i.loreVisibility]) : '',
    ],
    // Field form: [kunci, label, jenis, opsi]
    fields: [
      ['name', 'Nama', 'text', { required: true, maxlength: 60 }],
      ['category', 'Kategori', 'text', { maxlength: 40, placeholder: 'mis. Makanan, Alat, Titipan' }],
      ['effect', 'Deskripsi', 'textarea', { maxlength: 300, rows: 2 }],
      ['useEffect', 'Efek pakai (otomatis saat Pakai)', 'text', { maxlength: 300, placeholder: '+15 HP; +2 Saturation; +5 Temp HP; +1 Charge T1; +Regen 2t; -Racun' }],
      ['price', 'Harga', 'number', { min: 0, max: 9999999, placeholder: 'tidak dijual' }],
      ['usable', 'Bisa dipakai (tombol Pakai)', 'check'],
      ['consumable', 'Habis dipakai (jumlah −1)', 'check'],
      ['stackType', 'Tipe slot di inventory', 'select', { options: [['', 'Otomatis (dari "Habis dipakai")'], ['resource', 'Resource (20 per slot)'], ['consumable', 'Consumable (5 per slot)'],
        ['unstackable', 'Unstackable (1 per slot)'], ['unique', 'Unique (isi per slot sendiri)'], ['quest', 'Quest item (di luar slot)'], ['collectible', 'Collectible (di luar slot)']] }],
      ['stackMax', 'Isi per slot (khusus Unique)', 'number', { min: 1, max: 999, placeholder: '1' }],
      ['lore', 'Lore / keterangan tambahan', 'textarea', { maxlength: 2000, rows: 3, placeholder: 'Kutipan kecil; tampil terlipat di inventori' }],
      ['loreVisibility', 'Lore terlihat oleh', 'select', { options: [['semua', 'Semua pemain'], ['terkunci', 'Terkunci (pemain lihat "???")'], ['dm', 'DM saja']] }],
      ['contributor', 'Kontributor (hanya DM)', 'text', { maxlength: 60, placeholder: 'developer / viewer (opsional)' }],
      ['evolvesTo', 'Berevolusi jadi (DM)', 'text', { maxlength: 60, placeholder: 'nama item bentuk berikutnya' }],
      ['evolveNote', 'Syarat evolusi (DM saja)', 'text', { maxlength: 300, placeholder: 'mis. setelah boss gua kalah' }],
      ['tags', 'Tag (pisah koma)', 'text', { maxlength: 200 }],
    ],
    blank: { usable: true, consumable: true, loreVisibility: 'semua' },
  },
  status: {
    label: 'Status',
    headers: ['Nama', 'Kategori', 'Deskripsi', 'Maks Stack', 'Class', 'Efek per Turn', 'Waktu Efek'],
    toCsv: (s) => [s.name, s.category, s.desc, s.ownMax ?? '', (s.classes || []).join(', '), s.turnEffect || '', s.turnEffect ? (s.turnTiming === 'akhir' ? 'Akhir' : 'Awal') : ''],
    search: (s) => [s.name, s.category, s.desc, s.turnEffect, ...(s.classes || [])].join(' '),
    columns: ['Nama', 'Kelompok', 'Deskripsi', 'Efek per turn', 'Maks stack', 'Class'],
    cells: (s) => {
      const g = statusGroupOf(s); // dari common.js
      return [el('strong', {}, s.name), el('span', { class: `st-tag ${g.cls}` }, s.category || g.label), s.desc || '—',
        s.turnEffect ? el('span', { class: 'chip', title: `${s.turnTiming === 'akhir' ? 'Akhir' : 'Awal'} giliran pemilik status` }, `${s.turnEffect} · ${s.turnTiming}`) : '',
        s.maxStack >= 999 ? 'Tanpa batas' : s.maxStack ?? 1, (s.classes || []).join(', ')];
    },
    prep: (s) => ({ ...s, maxStack: s.ownMax }), // form menampilkan isian DM, bukan batas yang berlaku
    fields: [
      ['name', 'Nama', 'text', { required: true, maxlength: 40 }],
      ['category', 'Kategori', 'text', { maxlength: 40, placeholder: 'Buff / Kondisi / Debuff / DoT / Mekanik Class', list: ['Buff', 'Kondisi', 'Debuff', 'DoT', 'Mekanik Class'] }],
      ['desc', 'Deskripsi', 'textarea', { maxlength: 500, rows: 2 }],
      ['maxStack', 'Maks stack (Buff kosong = tanpa batas; Kondisi, Debuff, DoT selalu 1)', 'number', { min: 1, max: 999, placeholder: 'otomatis' }],
      ['classes', 'Khusus class (pisah koma)', 'text', { maxlength: 200, placeholder: 'kosong = semua; mis. Paladin' }],
      ['turnEffect', 'Efek per turn (DM menekan Terapkan)', 'text', { maxlength: 120, placeholder: 'mis. +5 HP; -3 HP; +2 MP; +1d4 HP' }],
      ['turnTiming', 'Waktu efek', 'select', { options: [['awal', 'Awal giliran pemilik status'], ['akhir', 'Akhir giliran pemilik status']] }],
    ],
    blank: { turnTiming: 'awal' },
  },
  skill: {
    label: 'Skill',
    of: (st) => st.skillDefs,
    headers: ['Class', 'Slot', 'Nama', 'Biaya MP', 'Biaya HP', 'Deskripsi', 'Boost', 'Feat', 'Syarat Level', 'Bisa Dipelajari', 'Class Pelajar', 'Harga Poin', 'Tag', 'Sumber'],
    toCsv: (s) => [s.cls, s.slot, s.name, s.mp, s.hp, s.desc, s.boosts, s.feats, s.levelReq ?? '', s.learnable ? 'Ya' : 'Tidak',
      (s.learnClasses || []).join(', '), s.learnCost, (s.tags || []).join(', '), s.sourceLabel],
    // Dicocokkan dengan Class + Nama (nama skill boleh sama di class berbeda).
    keyOf: (s) => `${String(s.cls ?? s.Class ?? '').toLowerCase()}/${String(s.name ?? s.Nama ?? '').toLowerCase()}`,
    search: (s) => [s.name, s.cls, s.slot, s.desc, s.boosts, s.feats, s.sourceLabel, ...(s.tags || []), s.missing ? 'hilang' : ''].join(' '),
    cat: (s) => s.cls || 'Umum',
    catAll: 'Semua class',
    columns: ['Nama', 'Class', 'Slot', 'Biaya', 'Syarat', 'Pelajari', 'Sumber'],
    cells: (s) => [
      el('strong', {}, s.name, s.ex ? [' ', exStar(s)] : '', s.missing ? el('span', { class: 'chip warn', title: 'Tidak ada lagi di sumbernya. Sambungkan ke skill baru atau hapus.' }, ic('alert-triangle', 'hilang')) : ''),
      s.cls || 'Umum',
      slotName(s.slot) || '—',
      s.slot === 'Passive' ? '—' : costLabel(s),
      s.levelReq ?? s.level ? `Lv ${s.levelReq ?? s.level}` : '',
      s.learnable ? `${s.learnCost} poin` : '',
      el('span', {}, el('span', { class: `chip src-${s.source}` }, s.sourceLabel)),
    ],
    // content: true = isi skill (hanya bisa diubah untuk skill buatan DM)
    fields: [
      ['name', 'Nama', 'text', { required: true, maxlength: 60, content: true }],
      ['cls', 'Class', 'select', { content: true, options: (st) => [['', 'Umum (tanpa class)'], ...Object.keys(st.rules.classes).map((c) => [c, c])] }],
      ['slot', 'Slot', 'select', { content: true, options: ['Passive', 'Cantrip 1', 'Cantrip 2', 'Spell Tier 1', 'Spell Tier 2', 'Spell Tier 3', 'Lainnya'].map((x) => [x, x]) }],
      ['mp', 'Biaya MP', 'number', { min: 0, max: 999, content: true }],
      ['hp', 'Biaya HP', 'number', { min: 0, max: 999, content: true }],
      ['levelReq', 'Syarat level', 'number', { min: 1, max: 99, placeholder: 'langsung terbuka' }],
      ['learnCost', 'Harga skill point', 'number', { min: 0, max: 99 }],
      ['tags', 'Tag (pisah koma)', 'text', { maxlength: 200 }],
      ['learnClasses', 'Class pelajar (pisah koma)', 'text', { maxlength: 300, placeholder: 'kosong = semua class' }],
      ['learnable', 'Bisa dipelajari (muncul di "Pelajari skill")', 'check', {}],
      ['desc', 'Deskripsi', 'textarea', { maxlength: 2000, rows: 3, content: true }],
      ['boosts', 'Uptier / Boost (satu per baris)', 'textarea', { rows: 2, content: true, placeholder: '(Tier 2) Target terkena Stun' }],
      ['feats', 'Feat (satu per baris)', 'textarea', { rows: 2, content: true, placeholder: 'Level 3: efek feat' }],
    ],
    blank: { source: 'manual', slot: 'Cantrip 1', mp: 0, hp: 0, learnCost: 1 },
    canDelete: (s) => s.source === 'manual' || s.missing,
  },
  // Stat karakter (atribut/substat): tampil di kanan atas kartu; nilainya diubah DM di kartu.
  stat: {
    label: 'Stat',
    of: (st) => st.statDefs,
    headers: ['Nama', 'Singkatan', 'Kelompok', 'Nilai Awal', 'Min', 'Maks', 'Urutan', 'Deskripsi'],
    toCsv: (s) => [s.name, s.short, s.group, s.base, s.min ?? '', s.max ?? '', s.sort, s.desc],
    search: (s) => [s.name, s.short, s.group, s.desc].join(' '),
    cat: (s) => s.group,
    catAll: 'Semua kelompok',
    columns: ['Nama', 'Singkatan', 'Kelompok', 'Nilai awal', 'Batas', 'Urutan', 'Deskripsi'],
    cells: (s) => [el('strong', {}, s.name), s.short || '—', s.group, String(s.base),
      s.min == null && s.max == null ? '—' : `${s.min ?? '…'}–${s.max ?? '…'}`, String(s.sort), s.desc || '—'],
    fields: [
      ['name', 'Nama', 'text', { required: true, maxlength: 40, placeholder: 'mis. Strength, Perception' }],
      ['short', 'Singkatan (di kartu)', 'text', { maxlength: 6, placeholder: 'mis. STR' }],
      ['group', 'Kelompok', 'text', { maxlength: 30, placeholder: 'Atribut / Substat', list: ['Atribut', 'Substat'] }],
      ['base', 'Nilai awal', 'number', { min: -999, max: 9999 }],
      ['min', 'Min', 'number', { min: -999, max: 9999, placeholder: 'tanpa batas' }],
      ['max', 'Maks', 'number', { min: -999, max: 9999, placeholder: 'tanpa batas' }],
      ['sort', 'Urutan (kecil dulu)', 'number', { min: 0, max: 99999, placeholder: 'paling akhir' }],
      ['desc', 'Deskripsi', 'textarea', { maxlength: 500, rows: 2 }],
    ],
    blank: { group: 'Substat', base: 0 },
  },
  // Bestiary (TODO 5): musuh milik dunia. DM-ONLY kecuali deskripsi (semua / terkunci → dibuka DM / DM saja).
  bestiary: {
    label: 'Bestiary',
    of: (st) => st.bestiary,
    headers: (st) => [...BEST_BASE, ...bestStatCols(st).map((c) => c.h), ...BEST_TAIL],
    toCsv: (b, st) => {
      const vals = new Map(b.stats.map((x) => [x.id, x.value]));
      return [b.name, b.category, b.hpMax, b.mpMax ?? '', b.ac ?? '', ...bestStatCols(st).map((c) => (vals.has(c.id) ? vals.get(c.id) : '')),
        b.desc, { semua: 'Semua', terkunci: 'Terkunci', dm: 'DM' }[b.descVisibility], b.skillsText, b.dmNotes, b.wiki, (b.tags || []).join(', ')];
    },
    search: (b) => [b.name, b.category, b.desc, b.dmNotes, b.skillsText, ...(b.tags || [])].join(' '),
    columns: ['Nama', 'Kategori', 'HP', 'MP', 'AC', 'Stat', 'Skill', 'Deskripsi'],
    cells: (b) => [
      el('strong', {}, b.name, b.wiki ? el('a', { href: b.wiki, target: '_blank', rel: 'noopener', class: 'small', title: 'Buka link wiki', onclick: (e) => e.stopPropagation() }, ' ', icon('book')) : ''),
      b.category || '—',
      String(b.hpMax), b.mpMax ?? '—', b.ac ?? '—',
      b.stats.length ? el('span', { class: 'small stat-list' }, b.stats.map((x) => el('span', { class: 'nowrap-item' }, `${x.short || x.name} ${x.value}`))) : '—',
      b.skills.length ? el('span', { class: 'small', title: b.skillsText }, b.skills.map((x) => x.name).join(', ')) : '—',
      b.desc ? el('span', { class: `chip vis-${b.descVisibility}`, title: b.desc }, { semua: 'Deskripsi', dm: 'Deskripsi · DM', terkunci: ['Deskripsi · ', icon('lock')] }[b.descVisibility]) : '',
    ],
    // Satu kotak angka per stat dunia (kosong = musuh ini tidak memakai stat itu).
    prep: (b) => ({ ...b, ...Object.fromEntries((b.stats || []).map((x) => [`stat:${x.id}`, x.value])) }),
    fields: (st) => [
      ['name', 'Nama', 'text', { required: true, maxlength: 40, placeholder: 'mis. Goblin' }],
      ['category', 'Kategori', 'text', { maxlength: 40, placeholder: 'mis. Goblinoid, Undead, Boss', list: (s2) => [...new Set((s2.bestiary || []).map((b) => b.category).filter(Boolean))] }],
      ['descVisibility', 'Deskripsi terlihat oleh', 'select', { options: [['terkunci', 'Terkunci (pemain lihat "???")'], ['semua', 'Semua pemain'], ['dm', 'DM saja']] }],
      ['tags', 'Tag (pisah koma)', 'text', { maxlength: 200 }],
      // Baris angka ringkas (small): HP, MP, AC, lalu satu kotak per stat dunia (kosong = musuh ini tidak memakai stat itu).
      ['hpMax', 'HP', 'number', { min: 1, max: 99999, required: true, small: true }],
      ['mpMax', 'MP', 'number', { min: 0, max: 99999, placeholder: '—', small: true, title: 'Kosong = musuh tanpa MP' }],
      ['ac', 'AC', 'number', { min: 0, max: 99, placeholder: '—', small: true }],
      ...bestStatCols(st).map((c) => [`stat:${c.id}`, c.short || c.name, 'number', { min: c.min ?? -999, max: c.max ?? 9999, placeholder: '—', small: true, title: c.name }]),
      ['wiki', 'Link wiki (DM saja)', 'text', { maxlength: 300, placeholder: 'https://hackmd.io/…#Goblin', wideish: true }],
      ['desc', 'Deskripsi (pemain melihatnya di daftar musuh encounter)', 'textarea', { maxlength: 2000, rows: 2 }],
      ['skillsText', 'Skill (satu per baris)', 'textarea', { rows: 4, placeholder: 'Kutukan (5 MP): Target kena Racun.\nLedakan Tulang (8 MP + 2 HP): Damage area.\nKulit Tebal (Passive): -2 damage.' }],
      ['dmNotes', 'Catatan DM (disalin ke catatan musuh)', 'textarea', { maxlength: 2000, rows: 2, placeholder: 'taktik, loot, kelemahan…' }],
    ],
    blank: { descVisibility: 'terkunci' },
  },
  // Wiki (TODO 6): daftar note HackMD milik dunia. Note boleh khusus satu campaign; visibilitas semua / terkunci / DM.
  wiki: {
    label: 'Wiki',
    of: (st) => st.wikiPages,
    importKey: 'Link',
    headers: ['Judul', 'Link', 'Urutan', 'Folder', 'Campaign', 'Visibilitas'],
    toCsv: (p) => [p.title, p.links.join('\n'), p.sort, p.folder, p.campaign, VIS_LABEL[p.visibility]],
    keyOf: (x) => wikiLinkKey(x.link ?? x.Link),
    search: (p) => [p.title, p.folder, p.campaign, ...p.links].join(' '),
    cat: (p) => p.folder,
    catAll: 'Semua folder',
    columns: ['Judul', 'Folder', 'Urutan', 'Campaign', 'Terlihat', 'Link'],
    cells: (p, st) => [
      el('strong', {}, p.title, el('a', { href: `/wiki#${encodeURIComponent(p.noteId)}`, target: '_blank', rel: 'noopener', class: 'small', title: 'Buka di wiki tracker', onclick: (e) => e.stopPropagation() }, ' ', icon('book'))),
      p.folder || '—',
      String(p.sort),
      p.campaign || el('span', { class: 'muted' }, 'Semua'),
      el('span', {}, visChip(p.visibility), p.visibility === 'terkunci' ? el('span', { class: 'muted small' }, ` ${openText(st.wikiUnlocks[`n:${p.noteId}`])}`) : ''),
      el('span', { class: 'small muted wiki-link-cell', title: p.links.join('\n') }, p.link.replace(/^https?:\/\//, '') + (p.links.length > 1 ? ` (+${p.links.length - 1})` : '')),
    ],
    prep: (p) => ({ ...p, linksText: p.links.join('\n'), campaignId: p.campaignId == null ? '' : String(p.campaignId) }),
    fields: [
      ['title', 'Judul', 'text', { required: true, maxlength: 80, placeholder: 'mis. Aturan Dasar' }],
      ['folder', 'Folder (A/B = bertingkat)', 'text', { maxlength: 120, placeholder: 'mis. DnD S0/Aturan', list: (st) => [...new Set((st.wikiPages || []).map((p) => p.folder).filter(Boolean))] }],
      ['sort', 'Urutan (kecil dulu)', 'number', { min: 0, max: 99999, placeholder: 'paling akhir' }],
      ['campaignId', 'Campaign', 'select', { options: (st) => [['', 'Semua campaign di dunia ini'], ...(st.worldCampaigns || []).map((c) => [String(c.id), `Hanya ${c.name}`])] }],
      ['visibility', 'Terlihat oleh', 'select', { options: [['semua', 'Semua pemain'], ['terkunci', 'Terkunci (isi "???" sampai dibuka)'], ['dm', 'DM saja']] }],
      ['linksText', 'Link note HackMD (satu per baris; yang pertama = sumber isi)', 'textarea', { maxlength: 1000, rows: 2, placeholder: 'https://hackmd.io/@tim/NamaNote' }],
    ],
    blank: { visibility: 'semua', campaignId: '' },
  },
  // Lore wiki: teks rahasia yang hanya ada di tracker (tidak di HackMD); disisipkan di note dengan {{lore:Nama}}.
  lore: {
    label: 'Lore',
    of: (st) => st.wikiLore,
    headers: ['Nama', 'Visibilitas', 'Isi'],
    toCsv: (l) => [l.name, VIS_LABEL[l.visibility], l.body],
    search: (l) => [l.name, l.body].join(' '),
    cat: (l) => VIS_LABEL[l.visibility],
    catAll: 'Semua visibilitas',
    columns: ['Nama', 'Terlihat', 'Tulis di note HackMD', 'Isi'],
    cells: (l, st) => [
      el('strong', {}, l.name),
      el('span', {}, visChip(l.visibility), l.visibility === 'terkunci' ? el('span', { class: 'muted small' }, ` ${openText(st.wikiUnlocks[loreKey(l.name)])}`) : ''),
      el('code', { class: 'use-eff' }, `{{lore:${l.name}}}`),
      el('span', { class: 'small', title: l.body }, l.body.length > 120 ? `${l.body.slice(0, 120)}…` : l.body || '—'),
    ],
    fields: [
      ['name', 'Nama', 'text', { required: true, maxlength: 60, placeholder: 'mis. Ramalan Kota Hilang' }],
      ['visibility', 'Terlihat oleh', 'select', { options: [['terkunci', 'Terkunci ("???" sampai dibuka)'], ['semua', 'Semua pemain'], ['dm', 'DM saja']] }],
      ['body', 'Isi (markdown — hanya disimpan di tracker, tidak pernah ditulis ke HackMD)', 'textarea', { maxlength: 20000, rows: 6 }],
    ],
    blank: { visibility: 'terkunci' },
  },
};

const VIS_LABEL = { semua: 'Semua', terkunci: 'Terkunci', dm: 'DM' };
const visChip = (v) => el('span', { class: `chip vis-${v}` }, { semua: 'Semua', terkunci: ic('lock', 'Terkunci'), dm: 'DM saja' }[v]);
/** Kunci buka lore (sama dengan server wiki-db.lockKey). */
const loreKey = (name) => `k:${String(name || '').trim().replace(/\s+/g, ' ').toLowerCase()}`;
/** Link note → bentuk yang bisa dibandingkan (tanpa ?/#, /download, garis miring akhir). */
const wikiLinkKey = (s) => String(s || '').trim().split(/\s+/)[0].replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/\/download$/, '');
/** Ringkasan sudah dibuka untuk siapa: "· terbuka: seluruh dunia" dll. */
function openText(u) {
  if (!u) return '· belum dibuka';
  const parts = [u.world && 'seluruh dunia', u.campaign && 'campaign ini', u.chars && u.chars.length && `${u.chars.length} karakter`].filter(Boolean);
  return parts.length ? `· terbuka: ${parts.join(', ')}` : '· belum dibuka';
}

const BEST_BASE = ['Nama', 'Kategori', 'HP', 'MP', 'AC'];
const BEST_TAIL = ['Deskripsi', 'Visibilitas Deskripsi', 'Skill', 'Catatan DM', 'Link Wiki', 'Tag'];
/** Kolom stat bestiary (sama dengan server bestiary.js: singkatan, atau nama kalau bentrok). */
function bestStatCols(st) {
  const seen = new Set([...BEST_BASE, ...BEST_TAIL]);
  return (st.statDefs || []).map((s) => {
    let h = s.short || s.name;
    if (seen.has(h)) h = s.name;
    seen.add(h);
    return { id: s.id, h, name: s.name, short: s.short, min: s.min, max: s.max };
  });
}

/**
 * Bestiary → markdown untuk note HackMD (format mirip Class Lists): # Kategori → ## Nama → ### Stats (tabel) →
 * ### Deskripsi → ### Skills → #### Nama (biaya). Catatan DM, link wiki & deskripsi "DM saja" TIDAK ikut.
 */
function bestiaryMarkdown(st) {
  const cost = (x) => (x.passive ? 'Passive' : [x.mp && `${x.mp} MP`, x.hp && `${x.hp} HP`].filter(Boolean).join(' + '));
  const groups = new Map();
  for (const b of st.bestiary || []) {
    const k = b.category || 'Lainnya';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(b);
  }
  const cell = (v) => String(v ?? '—').replace(/\|/g, '\\|');
  const out = ['# Bestiary', ''];
  for (const [cat, list] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
    out.push(`# ${cat}`, '');
    for (const b of list) {
      out.push(`## ${b.name}`, '');
      if (b.tags.length) out.push(`Tag: ${b.tags.map((x) => `#${x}`).join(' ')}`, '');
      const head = ['HP', 'MP', 'AC', ...b.stats.map((x) => x.short || x.name)];
      const vals = [b.hpMax, b.mpMax ?? '—', b.ac ?? '—', ...b.stats.map((x) => x.value)];
      out.push('### Stats', '', `| ${head.map(cell).join(' | ')} |`, `|${head.map(() => ':-:').join('|')}|`, `| ${vals.map(cell).join(' | ')} |`, '');
      if (b.desc && b.descVisibility !== 'dm') out.push('### Deskripsi', '', b.desc, '');
      if (b.skills.length) {
        out.push('### Skills', '');
        for (const x of b.skills) out.push(`#### ${x.name}${cost(x) ? ` (${cost(x)})` : ''}`, ...(x.desc ? [x.desc] : []), '');
      }
    }
  }
  return `${out.join('\n').trim()}\n`;
}

const PAGE = 50;

/** Pengurai CSV kecil: tanda kutip, baris baru di dalam kutip, BOM, pemisah koma atau titik koma (Excel). */
function parseCsv(text) {
  const src = String(text).replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] || '';
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const [head = [], ...body] = rows.filter((r) => r.some((v) => v.trim() !== ''));
  const names = head.map((h) => h.trim());
  return { headers: names, rows: body.map((r) => Object.fromEntries(names.map((h, i) => [h, (r[i] ?? '').trim()]).filter(([h]) => h))) };
}

function toCsv(headers, rows) {
  const q = (v) => {
    const s = String(v ?? '');
    return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `﻿${[headers, ...rows].map((r) => r.map(q).join(',')).join('\r\n')}\r\n`;
}

/**
 * Pasang tab Data di dalam `host`.
 * @param {HTMLElement} host
 * @param {(event, payload) => Promise} send
 * @returns {{ render(state) }}
 */
// Kolom yang bisa diubah massal (sama dengan BULK_COLS di src/actions.js); 'tags' = tambah / buang tag.
const BULK_FIELDS = {
  item: ['category', 'usable', 'consumable', 'price', 'loreVisibility', 'stackType', 'tags'],
  status: ['category', 'classes'],
  skill: ['learnable', 'learnCost', 'levelReq', 'learnClasses', 'tags'],
  bestiary: ['category', 'descVisibility', 'tags'],
};
const CAN_DUPLICATE = ['item', 'status', 'bestiary']; // skill punya "Salin jadi skill buatan DM"

function createDataTab(host, send) {
  let kind = 'item';
  let state = null;
  let editing = null; // { id|null }
  let shown = PAGE;
  let pendingImport = null;
  let lastKey = '';
  let sort = null; // { col, dir: 1|-1 } | null = urutan bawaan
  const picked = new Set(); // id yang dicentang (ubah massal)

  const worldNote = el('p', { class: 'muted small' });
  const kindBtns = Object.entries(DATA_KINDS).map(([k, d]) => el('button', {
    type: 'button', 'aria-pressed': String(k === kind), onclick: () => guard(() => { setKind(k); draw(true); }),
  }, d.label));
  const q = el('input', { type: 'search', placeholder: 'Cari nama, deskripsi, lore, tag…', 'aria-label': 'Cari data', class: 'grow' });
  const filter = el('select', { 'aria-label': 'Saring kategori' });
  const count = el('span', { class: 'muted small' });
  const fileIn = el('input', { type: 'file', accept: '.csv,text/csv', hidden: true });
  const toolbar = el('div', { class: 'data-toolbar' },
    el('div', { class: 'data-kinds work-nav' }, kindBtns),
    q, filter,
    el('button', { type: 'button', class: 'primary', onclick: () => guard(() => openForm(null)) }, '+ Tambah'),
    el('button', { type: 'button', onclick: exportCsv }, 'Ekspor CSV'),
    el('button', { type: 'button', onclick: () => fileIn.click() }, 'Impor CSV'),
    fileIn, count);
  const formHost = el('div');
  const importHost = el('div');
  const bulkHost = el('div');
  // Stat: salin daftar dari dunia lain (yang namanya belum ada).
  const worldPick = el('select', { 'aria-label': 'Dunia sumber' });
  const worldBox = el('span', { class: 'data-unlock', hidden: true }, worldPick,
    el('button', { type: 'button', onclick: () => { if (worldPick.value) send('statCopyWorld', { fromWorld: Number(worldPick.value) }); } }, 'Impor dari dunia lain'));
  toolbar.insertBefore(worldBox, count);
  // Bestiary / Skill: ekspor markdown untuk ditempel ke note HackMD "Bestiary" / "Class Lists".
  const mdBtn = el('button', { type: 'button', hidden: true, onclick: toggleMd }, 'Ekspor markdown');
  toolbar.insertBefore(mdBtn, worldBox);
  const mdHost = el('div');
  // Impor Unlockable Skill dari note (tab Skill): Periksa dulu (ringkasan), baru Terapkan.
  const unHost = el('div', { hidden: true });
  const unBtn = el('button', { type: 'button', hidden: true, onclick: () => { unHost.hidden = !unHost.hidden; } }, 'Impor Unlockable Skill');
  toolbar.insertBefore(unBtn, worldBox);
  {
    const link = el('input', { type: 'url', class: 'grow', placeholder: 'https://hackmd.io/…', 'aria-label': 'Link note Class Lists' });
    const out = el('div', { class: 'small', 'aria-live': 'polite' });
    const apply = el('button', { type: 'button', class: 'primary', disabled: true }, 'Terapkan');
    const check = el('button', { type: 'button' }, 'Periksa');
    const run = async (go) => {
      check.disabled = apply.disabled = true;
      const res = await send('unlockableImport', { link: link.value, apply: go });
      check.disabled = false;
      if (!res || !res.data) { out.replaceChildren(); return; }
      const r = res.data;
      const line = (label, arr) => (arr.length ? el('p', {}, el('b', {}, `${label} (${arr.length}): `), arr.join(', ')) : '');
      out.replaceChildren(el('p', {}, go ? `${r.total} Unlockable Skill disimpan dan tampil di wiki (halaman class & Skill).` : `${r.total} Unlockable Skill terbaca.`),
        line('Baru', r.added), line('Tidak ada lagi di note', r.gone), line('Versi upgrade (Ex), penanda Upgradable', r.upgrades), line('Perlu dicek', r.warnings));
      apply.disabled = go;
    };
    link.addEventListener('input', () => { apply.disabled = true; });
    check.addEventListener('click', () => run(false));
    apply.addEventListener('click', () => run(true));
    unHost.append(el('div', { class: 'card data-import' }, el('h3', {}, 'Impor Unlockable Skill'),
      el('p', { class: 'small muted' }, 'Menyalin bagian "Unlockable Skill" dari note HackMD ke Class Lists tracker (bagian lama class itu diganti). Sesudahnya diedit di tempat yang sama dengan skill lain: wiki → Class → Edit. Tab ExtraSkill di Sheet tidak dipakai lagi.'),
      el('div', { class: 'un-row' }, link, check, apply), out));
  }
  let mdOpen = false;
  const table = el('table', { class: 'data-table' });
  const more = el('button', { type: 'button', class: 'ghost', hidden: true, onclick: () => { shown += PAGE; draw(true); } }, 'Tampilkan lebih banyak');
  host.replaceChildren(worldNote, toolbar, mdHost, unHost, importHost, formHost, bulkHost, el('div', { class: 'data-scroll' }, table), more);

  q.addEventListener('input', () => { shown = PAGE; draw(true); });
  filter.addEventListener('change', () => { shown = PAGE; draw(true); });
  fileIn.addEventListener('change', async () => {
    const f = fileIn.files[0];
    fileIn.value = '';
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) { toast('File terlalu besar (maks. 2 MB).', 'error'); return; }
    const parsed = parseCsv(await f.text());
    const need = DATA_KINDS[kind].importKey || 'Nama';
    if (!parsed.headers.includes(need)) { toast(`Kolom "${need}" tidak ada di baris pertama file.`, 'error'); return; }
    const known = headersOf(DATA_KINDS[kind]);
    pendingImport = { name: f.name, kind, rows: parsed.rows, unknown: parsed.headers.filter((h) => !known.includes(h)) };
    drawImport();
  });

  const headersOf = (d) => (typeof d.headers === 'function' ? d.headers(state) : d.headers);
  const fieldsOf = (d) => (typeof d.fields === 'function' ? d.fields(state) : d.fields);
  const list = () => {
    if (!state) return [];
    const d = DATA_KINDS[kind];
    return (d.of ? d.of(state) : kind === 'item' ? state.rules.items : state.rules.statuses) || [];
  };
  const catOf = (x) => (DATA_KINDS[kind].cat ? DATA_KINDS[kind].cat(x) : x.category || '');
  const keyOf = (x) => (DATA_KINDS[kind].keyOf ? DATA_KINDS[kind].keyOf(x) : String(x.name ?? x.Nama ?? '').toLowerCase());

  // Tempat mengubah isi skill yang di sini hanya dibaca
  const inClassList = () => !!(state.classlist && state.classlist.unlockInText); // Unlockable Skill sudah ditulis di Class Lists tracker
  const editAt = (s) => (s.source === 'extra' && !inClassList() ? 'note HackMD, lalu "Impor Unlockable Skill"' : state.classlist && state.classlist.owner === 'tracker' ? 'halaman class-nya di wiki (Edit)' : 'note Class Lists (HackMD)');

  function exportCsv() {
    const d = DATA_KINDS[kind];
    const blob = new Blob([toCsv(headersOf(d), list().map((x) => d.toCsv(x, state)))], { type: 'text/csv;charset=utf-8' });
    const a = el('a', { href: URL.createObjectURL(blob), download: `${d.label.toLowerCase()}-${(state.campaign.world?.name || 'dunia').replace(/[^\w-]+/g, '_')}.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // Ekspor Class Lists (tab Skill): diambil dari server saat dibuka. mode 'note' = note asli tanpa Extra Skill, 'db' = dari database.
  let clExport = null;
  let clMode = 'note';
  async function loadClassList() {
    clExport = { loading: true };
    drawMd();
    const res = await send('classListExport', {});
    clExport = res && res.data ? res.data : null;
    if (clExport && !clExport.note) clMode = 'db';
    if (!clExport) mdOpen = false;
    drawMd();
  }
  function toggleMd() {
    mdOpen = !mdOpen;
    if (mdOpen && kind === 'skill') loadClassList(); else drawMd();
  }

  function mdContent() {
    if (kind === 'bestiary') {
      return { title: 'Markdown Bestiary (untuk note HackMD)', file: 'bestiary.md', text: bestiaryMarkdown(state),
        note: 'Catatan DM, link wiki & deskripsi "DM saja" tidak ikut. Stat, skill & deskripsi terkunci IKUT — jadikan note HackMD privat kalau pemain tidak boleh membacanya.' };
    }
    if (kind !== 'skill' || !clExport || clExport.loading) return null;
    const text = clMode === 'note' ? clExport.note : clExport.db;
    return {
      title: 'Markdown Class Lists (untuk note HackMD)', file: clMode === 'note' ? 'class-lists.md' : 'class-lists-database.md', text: text || '',
      note: clMode === 'note'
        ? 'Teks Class Lists terakhir yang terbaca tracker, persis.'
        : 'Dibangun dari database: class, skill, Boost & Feat (teks polos — sorotan, tebal, link, alias "// …", Senjata/Item & <style> tidak ada). Unlockable Skill ikut, skill buatan DM tidak.',
      modes: [['note', 'Teks asli', !clExport.note], ['db', 'Dari database', false]],
    };
  }

  function drawMd() {
    const show = mdOpen && (kind === 'bestiary' || kind === 'skill');
    if (!show) { mdHost.replaceChildren(); mdHost.dataset.text = ''; return; }
    if (kind === 'skill' && clExport && clExport.loading) { mdHost.replaceChildren(el('p', { class: 'muted small' }, 'Memuat Class Lists…')); mdHost.dataset.text = ''; return; }
    const c = mdContent();
    if (!c) { mdHost.replaceChildren(); mdHost.dataset.text = ''; return; }
    const sig = `${c.file}\n${c.text}`;
    if (mdHost.dataset.text === sig && mdHost.firstChild) return; // tidak berubah: jangan gambar ulang (seleksi tetap)
    mdHost.dataset.text = sig;
    const text = c.text;
    const area = el('textarea', { rows: 12, readonly: true, class: 'md-out', 'aria-label': c.title }, text);
    const modes = c.modes ? el('div', { class: 'work-nav md-modes' }, c.modes.map(([m, label, off]) => el('button', {
      type: 'button', 'aria-pressed': String(m === clMode), disabled: off || null,
      title: off ? 'Belum ada note Class Lists yang terbaca (Class Lists tidak dipakai di dunia ini, atau tekan "Segarkan sekarang").' : '',
      onclick: () => { clMode = m; drawMd(); },
    }, label))) : '';
    mdHost.replaceChildren(el('div', { class: 'card data-import' },
      el('p', {}, el('strong', {}, c.title)),
      modes,
      el('p', { class: 'small muted' }, c.note),
      area,
      el('div', { class: 'admin-actions' },
        el('button', { type: 'button', class: 'primary', onclick: async () => {
          try { await navigator.clipboard.writeText(text); toast('Markdown disalin.'); } catch { area.select(); toast('Tekan Ctrl+C untuk menyalin.', 'error'); }
        } }, 'Salin'),
        el('button', { type: 'button', onclick: () => {
          const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' })), download: c.file });
          document.body.append(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        } }, 'Unduh .md'),
        kind === 'skill' ? el('button', { type: 'button', class: 'ghost', onclick: loadClassList }, 'Muat ulang') : '',
        el('button', { type: 'button', class: 'ghost', onclick: () => { mdOpen = false; drawMd(); } }, 'Tutup'))));
  }

  function drawImport() {
    if (!pendingImport) { importHost.replaceChildren(); return; }
    const p = pendingImport;
    const d = DATA_KINDS[p.kind];
    const names = new Set(list().filter((x) => !x.missing).map(keyOf));
    const upd = p.rows.filter((r) => names.has(keyOf(r))).length;
    importHost.replaceChildren(el('div', { class: 'card data-import' },
      el('p', {}, el('strong', {}, `Impor ${d.label}: ${p.name}`)),
      el('p', { class: 'small' }, `${p.rows.length} baris · ${p.rows.length - upd} baru · ${upd} memperbarui ${d.label.toLowerCase()} yang ${p.kind === 'skill' ? 'class & namanya' : 'namanya'} sama (hanya sel yang terisi; sel kosong = tidak diubah).`),
      p.kind === 'skill' ? el('p', { class: 'small muted' }, 'Skill dari Class Lists / Unlockable Skill: hanya kolom Syarat Level, Bisa Dipelajari, Class Pelajar, Harga Poin & Tag yang dipakai. Yang tidak cocok jadi skill buatan DM.') : '',
      p.unknown.length ? el('p', { class: 'small muted' }, `Kolom tidak dikenal (diabaikan): ${p.unknown.join(', ')}`) : '',
      el('p', { class: 'small muted' }, `Kolom yang dikenal: ${headersOf(d).join(', ')}. Ya/Tidak untuk kolom pilihan.`),
      el('div', { class: 'admin-actions' },
        el('button', { type: 'button', class: 'primary', onclick: async () => {
          const res = await send('defImport', { kind: p.kind, rows: p.rows });
          if (res) { pendingImport = null; drawImport(); }
        } }, 'Impor'),
        el('button', { type: 'button', class: 'ghost', onclick: () => { pendingImport = null; drawImport(); } }, 'Batal'))));
  }

  function setKind(k) {
    kind = k; shown = PAGE; mdOpen = false; filter.value = '*'; sort = null;
    picked.clear();
    closeForm();
  }

  // ===== Isian belum disimpan: jangan hilang diam-diam =====
  const formSig = (inputs) => JSON.stringify(Object.values(inputs).map((i) => (i.type === 'checkbox' ? i.checked : i.value)));
  const dirty = () => !!(editing && editing.inputs && formSig(editing.inputs) !== editing.sig);
  /** Jalankan next(); kalau form punya isian yang belum disimpan, tanya dulu di form (tanpa dialog browser). */
  function guard(next) {
    if (!dirty()) { next(); return; }
    const bar = editing.bar;
    bar.replaceChildren(el('span', {}, ic('alert-triangle', 'Perubahan di form ini belum disimpan.')),
      el('button', { type: 'button', class: 'primary small', onclick: async () => { if (!editing.form.reportValidity() || !await editing.save()) return; await new Promise((r) => setTimeout(r, 200)); next(); /* tunggu data terbaru dari server */ } }, 'Simpan & lanjut'),
      el('button', { type: 'button', class: 'danger small', onclick: () => { closeForm(); next(); } }, 'Buang'),
      el('button', { type: 'button', class: 'ghost small', onclick: () => { bar.hidden = true; } }, 'Kembali mengedit'));
    bar.hidden = false;
    bar.scrollIntoView({ behavior: 'smooth', block: 'center' });
    bar.querySelector('button').focus({ preventScroll: true });
  }
  window.addEventListener('beforeunload', (e) => { if (dirty()) e.preventDefault(); });

  /** Klik baris tabel. Baris yang formnya sedang terbuka dan sudah diubah: tetap di form itu. */
  function openRow(x) {
    if (editing && editing.id === x.id && dirty()) { editing.form.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); return; }
    guard(() => openForm(list().find((y) => y.id === x.id) || x));
  }

  /** row = entri yang diubah; null = baru (seed = isi awal, mis. dari Duplikat). */
  function openForm(row, seed = null) {
    editing = { id: row ? row.id : null };
    const d = DATA_KINDS[kind];
    const cur = row ? (d.prep ? d.prep(row) : row) : seed || d.blank;
    const readOnly = kind === 'skill' && cur.source !== 'manual'; // isi skill Class Lists / Extra Skill hanya dibaca
    const inputs = {};
    const fields = fieldsOf(d).filter(([key, , , o = {}]) => !(key === 'mp' && kind === 'skill' && state.rules.charge) && !(readOnly && ['boosts', 'feats'].includes(key))
      && !(o.notExtra && cur.source === 'extra')).map(([key, label, type, opt = {}]) => {
      let input;
      const v = cur[key];
      if (type === 'textarea') input = el('textarea', { rows: opt.rows || 2, maxlength: opt.maxlength, placeholder: opt.placeholder || '' }, v ?? '');
      else if (type === 'check') input = el('input', { type: 'checkbox', checked: v ? true : null });
      else if (type === 'select') {
        const base = typeof opt.options === 'function' ? opt.options(state) : opt.options;
        const opts = v && !base.some(([val]) => val === v) ? [...base, [v, slotName(v)]] : base; // mis. slot "Extra Skill" (hanya dibaca)
        input = el('select', {}, opts.map(([val, txt]) => el('option', { value: val }, txt)));
        input.value = v ?? opts[0][0];
      } else {
        input = el('input', { type, maxlength: opt.maxlength, min: opt.min, max: opt.max, placeholder: opt.placeholder || '', required: opt.required || null,
          value: Array.isArray(v) ? v.join(', ') : v ?? '' });
      }
      inputs[key] = input;
      if (readOnly && opt.content) { input.disabled = true; input.title = `Ubah di ${editAt(cur)}`; }
      if (opt.list && !input.disabled) {
        const wrapBox = el('span', { class: 'st-name grow' }, input);
        attachPicker(input, () => (typeof opt.list === 'function' ? opt.list(state) : opt.list).map((n) => ({ name: n }))); // dari common.js
        return el('label', { class: 'data-field' }, label, wrapBox);
      }
      if (type === 'check') return el('label', { class: 'check data-field' }, input, label);
      return el('label', { class: `data-field${type === 'textarea' || opt.wideish ? ' wide' : ''}${opt.small ? ' small-field' : ''}`, title: opt.title || null }, label, input);
    });
    const del = row && (!d.canDelete || d.canDelete(row)) ? el('button', { type: 'button', class: 'ghost danger' }, 'Hapus') : '';
    // Skill: Salin jadi skill buatan DM; skill yang hilang → Sambungkan ke skill lain (ganti nama di sumbernya).
    let skillTools = '';
    if (row && kind === 'skill') {
      const copyBtn = el('button', { type: 'button', onclick: async () => {
        const res = await send('skillCopy', { id: row.id });
        if (res && res.data) { const made = list().find((x) => x.id === res.data.id); if (made) guard(() => openForm(made)); }
      } }, '⧉ Salin jadi skill buatan DM');
      let linkBox = '';
      if (row.missing) {
        const targets = list().filter((x) => !x.missing && x.source === row.source && x.id !== row.id);
        const pick = el('select', { 'aria-label': 'Skill tujuan' }, el('option', { value: '' }, 'Sambungkan ke…'),
          ...targets.map((x) => el('option', { value: x.id }, `${x.cls || 'Umum'} / ${x.name}`)));
        linkBox = el('span', { class: 'data-unlock' }, pick, el('button', { type: 'button', onclick: async () => {
          if (!pick.value) { toast('Pilih skill tujuan dulu.', 'error'); return; }
          if (await send('skillLink', { fromId: row.id, toId: Number(pick.value) })) closeForm();
        } }, 'Sambungkan'));
      }
      skillTools = el('span', { class: 'data-unlock' }, copyBtn, linkBox);
    }
    // Lore terkunci: buka untuk SEMUA pemain campaign ini (per karakter: tombol di inventori kartu pemain).
    let unlockAll = '';
    if (row && kind === 'item' && row.lore && row.loreVisibility === 'terkunci') {
      const isOpen = (state.unlocks || []).some((u) => u.itemId === row.id && u.charId == null);
      const nChars = new Set((state.unlocks || []).filter((u) => u.itemId === row.id && u.charId).map((u) => u.charId)).size;
      unlockAll = el('span', { class: 'data-unlock' },
        el('button', { type: 'button', onclick: () => send('loreUnlock', { itemId: row.id, unlock: !isOpen }) },
          isOpen ? ic('lock', 'Kunci lagi untuk semua') : ic('lock-open', 'Buka lore untuk semua pemain campaign ini')),
        nChars ? el('span', { class: 'muted small' }, ` · sudah dibuka untuk ${nChars} karakter`) : '');
    }
    // Bestiary: deskripsi terkunci → buka untuk semua pemain campaign ini (per karakter: di kartu musuh).
    if (row && kind === 'bestiary' && row.desc && row.descVisibility === 'terkunci') {
      const isOpen = (state.bestiaryUnlocks || []).some((u) => u.defId === row.id && u.charId == null);
      const nChars = new Set((state.bestiaryUnlocks || []).filter((u) => u.defId === row.id && u.charId).map((u) => u.charId)).size;
      unlockAll = el('span', { class: 'data-unlock' },
        el('button', { type: 'button', onclick: () => send('enemyDescUnlock', { defId: row.id, unlock: !isOpen }) },
          isOpen ? ic('lock', 'Kunci lagi untuk semua') : ic('lock-open', 'Buka deskripsi untuk semua pemain campaign ini')),
        nChars ? el('span', { class: 'muted small' }, ` · sudah dibuka untuk ${nChars} karakter`) : '');
    }
    // Wiki: note terkunci / lore terkunci → buka untuk campaign ini atau seluruh dunia (per karakter: di halaman wiki).
    const wikiLock = row && kind === 'wiki' && row.visibility === 'terkunci' ? { key: `n:${row.noteId}`, payload: { page: row.noteId } }
      : row && kind === 'lore' && row.visibility === 'terkunci' ? { key: loreKey(row.name), payload: { lock: row.name } } : null;
    if (wikiLock) {
      const u = (state.wikiUnlocks || {})[wikiLock.key] || {};
      const btn = (scope, on, label) => el('button', { type: 'button', onclick: () => send('wikiUnlock', { ...wikiLock.payload, scope, unlock: !on }) }, label);
      unlockAll = el('span', { class: 'data-unlock' },
        btn('campaign', u.campaign, u.campaign ? ic('lock', 'Kunci lagi (campaign ini)') : ic('lock-open', 'Buka untuk campaign ini')),
        btn('world', u.world, u.world ? ic('lock', 'Kunci lagi (seluruh dunia)') : ic('world', 'Buka untuk seluruh dunia')),
        u.chars && u.chars.length ? el('span', { class: 'muted small' }, ` · sudah dibuka untuk ${u.chars.length} karakter`) : '');
    }
    if (del) {
      let armed = null;
      del.addEventListener('click', async () => {
        if (!armed) { del.textContent = 'Yakin? Klik lagi'; armed = setTimeout(() => { armed = null; del.textContent = 'Hapus'; }, 3000); return; }
        clearTimeout(armed);
        if (await send('defDelete', { kind, id: row.id })) closeForm();
      });
    }
    const saveForm = async () => {
      const values = {};
      for (const [key, , type] of fieldsOf(d)) if (inputs[key] && !inputs[key].disabled) values[key] = type === 'check' ? inputs[key].checked : inputs[key].value;
      const res = await send('defSave', { kind, id: row ? row.id : null, values });
      if (res) closeForm();
      return !!res;
    };
    const bar = el('div', { class: 'data-unsaved', role: 'alert', hidden: true });
    const dup = row && CAN_DUPLICATE.includes(kind) ? el('button', { type: 'button', title: 'Buka form baru dengan isi yang sama', onclick: () => guard(() => {
      const now = list().find((x) => x.id === row.id) || row;
      const src = d.prep ? d.prep(now) : now;
      const max = (fieldsOf(d).find(([k]) => k === 'name')[3] || {}).maxlength || 60;
      openForm(null, { ...src, id: null, name: `${src.name.slice(0, max - 10)} (salinan)` });
      toast('Salinan dibuka. Ganti namanya, lalu Simpan.');
    }) }, 'Duplikat') : '';
    const form = el('form', { class: 'card data-form', onsubmit: (e) => { e.preventDefault(); saveForm(); } },
    el('div', { class: 'data-form-head' }, el('strong', {}, row ? `Ubah ${d.label}: ${row.name ?? row.title}` : `${d.label} baru${kind === 'skill' ? ' (buatan DM)' : ''}`),
      kind === 'wiki' ? el('span', { class: 'muted small' }, 'Di dalam note: :::dm … ::: = DM saja; :::terkunci Nama … ::: = "???" sampai dibuka. Note HackMD tetap bisa dibaca siapa pun yang tahu link-nya — rahasia sungguhan tulis di Lore.') : '',
      kind === 'lore' ? el('span', { class: 'muted small' }, `Tulis {{lore:${row ? row.name : 'Nama'}}} di baris sendiri di note HackMD. Buka per karakter dari halaman wiki.`) : '',
      row && kind === 'item' ? el('span', { class: 'muted small' }, 'Ganti nama → inventori semua campaign di dunia ini ikut berganti.') : '',
      kind === 'skill' ? el('span', { class: 'muted small' }, readOnly
        ? `Dari ${cur.sourceLabel}: isi skill diubah di ${editAt(cur)}. Di sini hanya syarat level, harga poin, bisa dipelajari, tag.${cur.missing ? ' Perhatian: skill ini sudah tidak ada di sumbernya.' : ''}`
        : 'Class diisi = otomatis dimiliki semua karakter class itu. Kosong = skill umum (diberikan DM / dipelajari).') : ''),
    readOnly && (cur.boosts || cur.feats) ? el('div', { class: 'small muted data-ro' },
      cur.boosts ? el('p', {}, el('strong', {}, 'Boost: '), cur.boosts.split('\n').join(' · ')) : '',
      cur.feats ? el('p', {}, el('strong', {}, 'Feat: '), cur.feats.split('\n').join(' · ')) : '') : '',
    readOnly && cur.source === 'extra' ? el('p', { class: 'small data-ro' }, cur.ex
      ? [exStar(cur), ` Upgradable: ${cur.ex.name}${cur.ex.level ? ` (Level ${cur.ex.level})` : ''}. Hanya bisa diambil kalau ${cur.name} sudah dimiliki dan level karakter cukup; kalau ${cur.name} dilepas, versi upgrade ikut lepas.`]
      : 'Skill ini tidak punya versi upgrade.') : '',
    readOnly && cur.cls && (cur.source === 'classlist' || inClassList()) && state.classlist && state.classlist.owner === 'tracker'
      ? el('p', { class: 'small data-ro' }, el('a', { href: `/wiki-edit#class:${encodeURIComponent(cur.cls)}`, target: '_blank', rel: 'noopener' }, `Edit isinya di halaman ${cur.cls}`)) : '',
    el('div', { class: 'data-fields' }, groupSmall(fields)),
    bar,
    el('div', { class: 'admin-actions' },
      el('button', { type: 'submit', class: 'primary' }, 'Simpan'),
      el('button', { type: 'button', class: 'ghost', onclick: closeForm }, 'Batal'),
      dup, del, unlockAll, skillTools));
    Object.assign(editing, { inputs, form, bar, save: saveForm, sig: seed ? '' : formSig(inputs) }); // salinan = belum disimpan
    formHost.replaceChildren(form);
    form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    form.classList.remove('flash-form'); void form.offsetWidth; form.classList.add('flash-form');
    (inputs.name || Object.values(inputs)[0]).focus({ preventScroll: true });
  }

  /** Kotak angka kecil (stat bestiary) dikumpulkan jadi satu baris selebar form. */
  function groupSmall(nodes) {
    const small = nodes.filter((n) => n.classList && n.classList.contains('small-field'));
    if (!small.length) return nodes;
    const row = el('div', { class: 'data-field wide' }, el('span', {}, 'Angka (stat kosong = tidak dipakai musuh ini)'), el('div', { class: 'stat-fields' }, small));
    const at = nodes.indexOf(small[0]);
    const rest = nodes.filter((n) => !small.includes(n));
    rest.splice(at, 0, row);
    return rest;
  }

  function closeForm() {
    editing = null;
    formHost.replaceChildren();
  }

  function draw(force) {
    if (!state) return;
    const d = DATA_KINDS[kind];
    const w = state.campaign && state.campaign.world;
    worldNote.textContent = kind === 'skill'
      ? `Skill dunia "${w ? w.name : '?'}". Skill Class Lists ${state.classlist && state.classlist.owner === 'tracker' ? 'diedit di halaman class masing-masing (wiki)' : 'dibaca dari HackMD (tiap 30 menit)'}${inClassList() ? ' (termasuk Unlockable Skill)' : '; Unlockable Skill lewat "Impor Unlockable Skill"'}. Versi upgrade (Ex) hanya bisa diambil kalau skill dasarnya sudah dimiliki dan level cukup.`
      : kind === 'wiki'
        ? `Wiki dunia "${w ? w.name : '?'}" — note HackMD yang tampil di menu Wiki semua campaign dunia ini (atau satu campaign saja). Isi note dibaca dari HackMD; note harus bisa dibaca lewat link.`
        : kind === 'lore'
        ? `Lore dunia "${w ? w.name : '?'}" — teks rahasia yang hanya tersimpan di tracker. Sisipkan di note dengan {{lore:Nama}}; terkunci = pemain lihat "???" sampai DM membuka (per karakter / campaign / seluruh dunia).`
        : kind === 'bestiary'
        ? `Bestiary dunia "${w ? w.name : '?'}" — hanya DM. Tambah musuh dari bestiary di tab Musuh (salinan: HP/MP/AC/stat/catatan disalin; skill, deskripsi & link wiki mengikuti bestiary). Pemain hanya melihat deskripsi (kalau terlihat / sudah dibuka).`
        : kind === 'stat'
        ? `Stat dunia "${w ? w.name : '?'}" — tampil di kanan atas kartu karakter semua campaign di dunia ini. Nilainya diubah DM di kartu (klik stat). Hapus stat = nilai semua karakter untuk stat itu ikut hilang.`
        : `Data dunia "${w ? w.name : '?'}" — dipakai semua campaign di dunia ini. Google Sheet hanya salinan (diubah di tracker).`;
    q.placeholder = kind === 'wiki' ? 'Cari judul, folder, link…' : kind === 'lore' ? 'Cari nama, isi lore…' : kind === 'bestiary' ? 'Cari musuh, kategori, skill, tag…' : kind === 'skill' ? 'Cari skill, class, deskripsi, tag…' : kind === 'stat' ? 'Cari stat…' : 'Cari nama, deskripsi, lore, tag…';
    const worlds = state.otherWorlds || [];
    worldBox.hidden = kind !== 'stat' || !worlds.length;
    mdBtn.hidden = kind !== 'bestiary' && kind !== 'skill';
    unBtn.hidden = kind !== 'skill';
    if (kind !== 'skill') unHost.hidden = true;
    mdBtn.textContent = kind === 'skill' ? 'Ekspor Class Lists' : 'Ekspor markdown';
    if (mdOpen) drawMd();
    const wsig = JSON.stringify(worlds);
    if (worldPick.dataset.sig !== wsig) {
      worldPick.dataset.sig = wsig;
      worldPick.replaceChildren(...worlds.map((x) => el('option', { value: x.id }, x.name)));
    }
    kindBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(Object.keys(DATA_KINDS)[i] === kind)));
    const all = list();
    // Pilihan saring: kategori yang ada.
    const cats = [...new Set(all.map(catOf))];
    if (!d.cat) cats.sort((a, b) => a.localeCompare(b)); // skill: urutan class seperti di Class Lists
    const fsig = JSON.stringify([kind, cats]);
    if (filter.dataset.sig !== fsig) {
      const keep = filter.dataset.sig ? filter.value : '*'; // pertama kali: selalu "Semua kategori"
      filter.replaceChildren(el('option', { value: '*' }, d.catAll || 'Semua kategori'), ...cats.map((c) => el('option', { value: c }, c || '(tanpa kategori)')));
      filter.value = cats.includes(keep) ? keep : '*';
      filter.dataset.sig = fsig;
    }
    const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const rows = all.filter((x) => (filter.value === '*' || catOf(x) === filter.value)
      && words.every((w) => d.search(x).toLowerCase().includes(w)));
    if (sort) {
      const text = new Map(rows.map((x) => { const t = el('td', {}, d.cells(x, state)[sort.col]).textContent.trim(); return [x, t === '—' ? '' : t]; }));
      rows.sort((a, b) => { // yang kosong selalu paling bawah
        const [p1, p2] = [text.get(a), text.get(b)];
        if (!p1 || !p2) return (p1 ? 0 : 1) - (p2 ? 0 : 1);
        return sort.dir * p1.localeCompare(p2, 'id', { numeric: true, sensitivity: 'base' });
      });
    }
    const canBulk = !!BULK_FIELDS[kind];
    for (const id of [...picked]) if (!all.some((x) => x.id === id)) picked.delete(id);
    visible = rows;
    drawBulk();
    const key = JSON.stringify([kind, rows, shown, sort]);
    if (!force && key === lastKey) return;
    lastKey = key;
    count.textContent = rows.length === all.length ? `${all.length} ${d.label.toLowerCase()}` : `${rows.length} dari ${all.length}`;
    table.replaceChildren(
      el('thead', {}, el('tr', {}, canBulk ? el('th', { class: 'pick-col' }, pickAll) : '', d.columns.map((c, i) => {
        const on = sort && sort.col === i;
        return el('th', { 'aria-sort': on ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none' },
          el('button', { type: 'button', class: `th-sort${on ? ' on' : ''}`, title: 'Klik untuk mengurutkan (A–Z, Z–A, lalu urutan bawaan)',
            onclick: () => { sort = !on ? { col: i, dir: 1 } : sort.dir > 0 ? { col: i, dir: -1 } : null; draw(true); } }, c, on ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''));
      }))),
      el('tbody', {}, rows.slice(0, shown).map((x) => el('tr', {
        tabindex: 0, class: editing && editing.id === x.id ? 'on' : '', title: 'Klik untuk mengubah',
        onclick: () => openRow(x), onkeydown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) openRow(x); },
      }, canBulk ? el('td', { class: 'pick-col', onclick: (e) => e.stopPropagation() }, el('label', { class: 'pick-hit' }, el('input', { type: 'checkbox', 'aria-label': `Pilih ${x.name}`, checked: picked.has(x.id) || null,
        onchange: (e) => { if (e.target.checked) picked.add(x.id); else picked.delete(x.id); drawBulk(); } }))) : '', d.cells(x, state).map((c) => el('td', {}, c))))),
    );
    if (!rows.length) table.append(el('tbody', {}, el('tr', {}, el('td', { colspan: d.columns.length + (canBulk ? 1 : 0), class: 'muted' }, all.length ? 'Tidak ada yang cocok.' : `Belum ada ${d.label.toLowerCase()}. Tambah satu per satu atau impor CSV.`))));
    more.hidden = rows.length <= shown;
  }

  // ===== Ubah massal: centang baris → pilih kolom → nilai → Terapkan (klik dua kali) =====
  let visible = []; // baris yang lolos saringan sekarang
  let bulkSig = '';
  const pickAll = el('input', { type: 'checkbox', 'aria-label': 'Pilih semua yang tampil di saringan ini', title: 'Pilih semua hasil saringan', onchange: () => {
    for (const x of visible) if (pickAll.checked) picked.add(x.id); else picked.delete(x.id);
    draw(true);
  } });
  const bulkCount = el('strong', {});
  function drawBulk() {
    const inView = visible.filter((x) => picked.has(x.id)).length;
    pickAll.checked = visible.length > 0 && inView === visible.length;
    pickAll.indeterminate = inView > 0 && inView < visible.length;
    if (!picked.size) { bulkHost.replaceChildren(); bulkSig = ''; return; }
    bulkCount.textContent = `${picked.size} dipilih${picked.size > inView ? ` (${picked.size - inView} di luar saringan)` : ''}`;
    if (bulkSig === kind) return; // bilah sudah ada: isian yang sedang diketik tidak digambar ulang
    bulkSig = kind;
    const defs = fieldsOf(DATA_KINDS[kind]).filter(([k]) => BULK_FIELDS[kind].includes(k))
      .sort((a, b) => BULK_FIELDS[kind].indexOf(a[0]) - BULK_FIELDS[kind].indexOf(b[0]));
    const col = el('select', { 'aria-label': 'Kolom yang diubah' }, defs.flatMap(([k, label]) => (k === 'tags'
      ? [el('option', { value: 'tags:add' }, 'Tambah tag'), el('option', { value: 'tags:remove' }, 'Buang tag')] : [el('option', { value: k }, label)])));
    const slot = el('span', { class: 'bulk-value' });
    let input;
    const build = () => {
      const k = col.value.split(':')[0];
      const [, , type, opt = {}] = defs.find(([x]) => x === k);
      if (type === 'check') input = el('select', {}, el('option', { value: 'ya' }, 'Ya'), el('option', { value: 'tidak' }, 'Tidak'));
      else if (type === 'select') input = el('select', {}, (typeof opt.options === 'function' ? opt.options(state) : opt.options).map(([v, t]) => el('option', { value: v }, t)));
      else input = el('input', { type, maxlength: opt.maxlength, min: opt.min, max: opt.max, placeholder: k === 'tags' ? 'tag, pisah koma' : 'kosong = dikosongkan' });
      input.setAttribute('aria-label', 'Nilai baru');
      input.addEventListener('input', disarm);
      slot.replaceChildren(input);
      disarm();
    };
    let armed = null;
    const go = el('button', { type: 'button', class: 'primary' }, 'Terapkan');
    function disarm() { clearTimeout(armed); armed = null; go.textContent = 'Terapkan'; }
    go.addEventListener('click', () => guard(async () => {
      if (input.reportValidity && !input.reportValidity()) return;
      if (!armed) { go.textContent = `${input.value.trim() === '' && !col.value.startsWith('tags') ? 'KOSONGKAN' : 'Ubah'} ${picked.size} data? Klik lagi`; armed = setTimeout(disarm, 4000); return; }
      disarm();
      const [k, tagMode] = col.value.split(':');
      const type = defs.find(([x]) => x === k)[2];
      const ids = [...picked];
      const res = await send('defBulk', tagMode ? { kind, ids, tagMode, tags: input.value } : { kind, ids, values: { [k]: type === 'check' ? input.value === 'ya' : input.value } });
      if (res) { picked.clear(); closeForm(); draw(true); }
    }));
    col.addEventListener('change', build);
    build();
    bulkHost.replaceChildren(el('div', { class: 'data-bulk' }, bulkCount, el('span', { class: 'muted' }, 'Ubah'), col, slot, go,
      el('button', { type: 'button', class: 'ghost', onclick: () => { picked.clear(); draw(true); } }, 'Batal pilih')));
  }

  // Buka jenis data + form satu entri (dari tombol Edit di wiki: /dm#data/<jenis>/<nama>). Tunggu state kalau belum ada.
  let pendingOpen = null;
  function openEntry(k, name) {
    if (!DATA_KINDS[k]) return false;
    if (!state) { pendingOpen = [k, name]; return true; }
    if (dirty()) { guard(() => openEntry(k, name)); return true; }
    setKind(k); q.value = '';
    draw(true);
    if (name) {
      const want = String(name).trim().toLowerCase();
      const row = list().find((x) => String(x.name ?? x.title ?? '').trim().toLowerCase() === want);
      if (row) openForm(row);
      else { toast(`${DATA_KINDS[k].label} "${name}" tidak ditemukan.`, 'error'); host.scrollIntoView({ block: 'start' }); }
    } else host.scrollIntoView({ block: 'start' });
    return true;
  }

  return {
    render(next) {
      state = next;
      // Data yang sedang diubah dihapus orang lain → tutup form.
      if (editing && editing.id != null && !list().some((x) => x.id === editing.id)) closeForm();
      draw(false);
      if (pendingOpen) { const [k, n] = pendingOpen; pendingOpen = null; openEntry(k, n); }
    },
    open: openEntry,
  };
}
