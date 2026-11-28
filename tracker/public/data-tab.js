// data-tab.js — tab "Data" di dashboard DM: daftar item, status, skill & stat MILIK DUNIA (dipakai semua campaign di dunia itu).
// Skill dari Class Lists / Extra Skill: isinya hanya dibaca (ubah di HackMD / Sheet); kolom milik tracker bisa diubah.
// Cari, saring, tambah, ubah, hapus, impor/ekspor CSV. Semua pemeriksaan isian tetap di server (defs.js).
/* global el, toast */

// Kolom CSV (sama dengan tab salinan di Google Sheet).
const DATA_KINDS = {
  item: {
    label: 'Item',
    headers: ['Nama', 'Kategori', 'Deskripsi', 'Efek Pakai', 'Bisa Dipakai', 'Habis Dipakai', 'Harga', 'Lore', 'Visibilitas Lore', 'Kontributor', 'Berevolusi Jadi', 'Syarat Evolusi', 'Tag'],
    toCsv: (i) => [i.name, i.category, i.effect, i.useEffect, i.usable ? 'Ya' : 'Tidak', i.consumable ? 'Ya' : 'Tidak', i.price ?? '',
      i.lore, { semua: 'Semua', dm: 'DM', terkunci: 'Terkunci' }[i.loreVisibility], i.contributor, i.evolvesTo, i.evolveNote, (i.tags || []).join(', ')],
    search: (i) => [i.name, i.category, i.effect, i.useEffect, i.lore, i.contributor, i.evolvesTo, ...(i.tags || [])].join(' '),
    columns: ['Nama', 'Kategori', 'Deskripsi', 'Efek pakai', 'Pakai', 'Harga', 'Lore'],
    cells: (i) => [
      el('strong', {}, i.name, i.contributor ? el('span', { class: 'muted small', title: 'Kontributor (hanya terlihat DM)' }, ` · ${i.contributor}`) : ''),
      i.category || '—',
      i.effect || '—',
      i.useEffect ? el('code', { class: 'use-eff' }, i.useEffect) : '',
      !i.usable ? 'Tidak' : i.consumable ? 'Habis' : 'Tetap',
      i.price ?? '',
      i.lore ? el('span', { class: `chip vis-${i.loreVisibility}`, title: i.lore }, { semua: 'Lore', dm: 'Lore · DM', terkunci: 'Lore · 🔒' }[i.loreVisibility]) : '',
    ],
    // Field form: [kunci, label, jenis, opsi]
    fields: [
      ['name', 'Nama', 'text', { required: true, maxlength: 60 }],
      ['category', 'Kategori', 'text', { maxlength: 40, placeholder: 'mis. Makanan, Alat, Titipan' }],
      ['effect', 'Deskripsi', 'textarea', { maxlength: 300, rows: 2 }],
      ['useEffect', 'Efek pakai (otomatis saat Pakai)', 'text', { maxlength: 300, placeholder: '+15 HP; +10 MP; +Regen 2t; -Racun' }],
      ['price', 'Harga', 'number', { min: 0, max: 9999999, placeholder: 'tidak dijual' }],
      ['usable', 'Bisa dipakai (tombol Pakai)', 'check'],
      ['consumable', 'Habis dipakai (jumlah −1)', 'check'],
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
    headers: ['Nama', 'Kategori', 'Deskripsi', 'Maks Stack', 'Class'],
    toCsv: (s) => [s.name, s.category, s.desc, s.maxStack ?? '', (s.classes || []).join(', ')],
    search: (s) => [s.name, s.category, s.desc, ...(s.classes || [])].join(' '),
    columns: ['Nama', 'Kelompok', 'Deskripsi', 'Maks stack', 'Class'],
    cells: (s) => {
      const g = statusGroupOf(s); // dari common.js
      return [el('strong', {}, s.name), el('span', { class: `st ${g.cls}` }, s.category || g.label), s.desc || '—', s.maxStack ?? '', (s.classes || []).join(', ')];
    },
    fields: [
      ['name', 'Nama', 'text', { required: true, maxlength: 40 }],
      ['category', 'Kategori', 'text', { maxlength: 40, placeholder: 'Buff / Debuff / DoT / Mekanik Class', list: ['Buff', 'Debuff', 'DoT', 'Mekanik Class'] }],
      ['desc', 'Deskripsi', 'textarea', { maxlength: 500, rows: 2 }],
      ['maxStack', 'Maks stack', 'number', { min: 1, max: 999, placeholder: 'tidak bertumpuk' }],
      ['classes', 'Khusus class (pisah koma)', 'text', { maxlength: 200, placeholder: 'kosong = semua; mis. Paladin' }],
    ],
    blank: {},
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
      el('strong', {}, s.name, s.missing ? el('span', { class: 'chip warn', title: 'Tidak ada lagi di sumbernya. Sambungkan ke skill baru atau hapus.' }, '⚠ hilang') : ''),
      s.cls || 'Umum',
      s.slot || '—',
      [s.mp && `${s.mp} MP`, s.hp && `${s.hp} HP`].filter(Boolean).join(' + ') || (s.slot === 'Passive' ? '—' : '0 MP'),
      s.levelReq ?? s.level ? `Lv ${s.levelReq ?? s.level}` : '',
      s.learnable ? `${s.learnCost} poin` : '',
      el('span', {}, el('span', { class: `chip src-${s.source}` }, s.sourceLabel), s.wikiPublic ? el('span', { class: 'chip', title: 'Tampil di wiki untuk semua pemain' }, ' 📖 Wiki') : ''),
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
      ['learnable', 'Bisa dipelajari (muncul di "Pelajari skill")', 'check', { notExtra: true }],
      ['wikiPublic', 'Tampilkan di wiki untuk semua pemain', 'check', { onlyExtra: true }],
      ['desc', 'Deskripsi', 'textarea', { maxlength: 2000, rows: 3, content: true }],
      ['boosts', 'Boost (satu per baris)', 'textarea', { rows: 2, content: true, placeholder: '(+10 MP) Target terkena Stun\n(Per 10 MP) +1 pukulan' }],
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
};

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
function createDataTab(host, send) {
  let kind = 'item';
  let state = null;
  let editing = null; // { id|null }
  let shown = PAGE;
  let pendingImport = null;
  let lastKey = '';

  const worldNote = el('p', { class: 'muted small' });
  const kindBtns = Object.entries(DATA_KINDS).map(([k, d]) => el('button', {
    type: 'button', 'aria-pressed': String(k === kind), onclick: () => { kind = k; editing = null; shown = PAGE; filter.value = ''; draw(true); },
  }, d.label));
  const q = el('input', { type: 'search', placeholder: 'Cari nama, deskripsi, lore, tag…', 'aria-label': 'Cari data', class: 'grow' });
  const filter = el('select', { 'aria-label': 'Saring kategori' });
  const count = el('span', { class: 'muted small' });
  const fileIn = el('input', { type: 'file', accept: '.csv,text/csv', hidden: true });
  const toolbar = el('div', { class: 'data-toolbar' },
    el('div', { class: 'data-kinds work-nav' }, kindBtns),
    q, filter,
    el('button', { type: 'button', class: 'primary', onclick: () => openForm(null) }, '+ Tambah'),
    el('button', { type: 'button', onclick: exportCsv }, 'Ekspor CSV'),
    el('button', { type: 'button', onclick: () => fileIn.click() }, 'Impor CSV'),
    fileIn, count);
  const formHost = el('div');
  const importHost = el('div');
  // Stat: salin daftar dari dunia lain (yang namanya belum ada).
  const worldPick = el('select', { 'aria-label': 'Dunia sumber' });
  const worldBox = el('span', { class: 'data-unlock', hidden: true }, worldPick,
    el('button', { type: 'button', onclick: () => { if (worldPick.value) send('statCopyWorld', { fromWorld: Number(worldPick.value) }); } }, 'Impor dari dunia lain'));
  toolbar.insertBefore(worldBox, count);
  const table = el('table', { class: 'data-table' });
  const more = el('button', { type: 'button', class: 'ghost', hidden: true, onclick: () => { shown += PAGE; draw(true); } }, 'Tampilkan lebih banyak');
  host.replaceChildren(worldNote, toolbar, importHost, formHost, el('div', { class: 'data-scroll' }, table), more);

  q.addEventListener('input', () => { shown = PAGE; draw(true); });
  filter.addEventListener('change', () => { shown = PAGE; draw(true); });
  fileIn.addEventListener('change', async () => {
    const f = fileIn.files[0];
    fileIn.value = '';
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) { toast('File terlalu besar (maks. 2 MB).', 'error'); return; }
    const parsed = parseCsv(await f.text());
    if (!parsed.headers.includes('Nama')) { toast('Kolom "Nama" tidak ada di baris pertama file.', 'error'); return; }
    const known = DATA_KINDS[kind].headers;
    pendingImport = { name: f.name, kind, rows: parsed.rows, unknown: parsed.headers.filter((h) => !known.includes(h)) };
    drawImport();
  });

  const list = () => {
    if (!state) return [];
    const d = DATA_KINDS[kind];
    return (d.of ? d.of(state) : kind === 'item' ? state.rules.items : state.rules.statuses) || [];
  };
  const catOf = (x) => (DATA_KINDS[kind].cat ? DATA_KINDS[kind].cat(x) : x.category || '');
  const keyOf = (x) => (DATA_KINDS[kind].keyOf ? DATA_KINDS[kind].keyOf(x) : String(x.name ?? x.Nama ?? '').toLowerCase());

  function exportCsv() {
    const d = DATA_KINDS[kind];
    const blob = new Blob([toCsv(d.headers, list().map(d.toCsv))], { type: 'text/csv;charset=utf-8' });
    const a = el('a', { href: URL.createObjectURL(blob), download: `${d.label.toLowerCase()}-${(state.campaign.world?.name || 'dunia').replace(/[^\w-]+/g, '_')}.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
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
      p.kind === 'skill' ? el('p', { class: 'small muted' }, 'Skill dari Class Lists / Extra Skill: hanya kolom Syarat Level, Bisa Dipelajari, Class Pelajar, Harga Poin & Tag yang dipakai. Yang tidak cocok jadi skill buatan DM.') : '',
      p.unknown.length ? el('p', { class: 'small muted' }, `Kolom tidak dikenal (diabaikan): ${p.unknown.join(', ')}`) : '',
      el('p', { class: 'small muted' }, `Kolom yang dikenal: ${d.headers.join(', ')}. Ya/Tidak untuk kolom pilihan.`),
      el('div', { class: 'admin-actions' },
        el('button', { type: 'button', class: 'primary', onclick: async () => {
          const res = await send('defImport', { kind: p.kind, rows: p.rows });
          if (res) { pendingImport = null; drawImport(); }
        } }, 'Impor'),
        el('button', { type: 'button', class: 'ghost', onclick: () => { pendingImport = null; drawImport(); } }, 'Batal'))));
  }

  function openForm(row) {
    editing = { id: row ? row.id : null };
    const d = DATA_KINDS[kind];
    const cur = row || d.blank;
    const readOnly = kind === 'skill' && cur.source !== 'manual'; // isi skill Class Lists / Extra Skill hanya dibaca
    const inputs = {};
    const fields = d.fields.filter(([key, , , o = {}]) => !(readOnly && ['boosts', 'feats'].includes(key))
      && !(o.onlyExtra && cur.source !== 'extra') && !(o.notExtra && cur.source === 'extra')).map(([key, label, type, opt = {}]) => {
      let input;
      const v = cur[key];
      if (type === 'textarea') input = el('textarea', { rows: opt.rows || 2, maxlength: opt.maxlength, placeholder: opt.placeholder || '' }, v ?? '');
      else if (type === 'check') input = el('input', { type: 'checkbox', checked: v ? true : null });
      else if (type === 'select') {
        const base = typeof opt.options === 'function' ? opt.options(state) : opt.options;
        const opts = v && !base.some(([val]) => val === v) ? [...base, [v, v]] : base; // mis. slot "Extra Skill" (hanya dibaca)
        input = el('select', {}, opts.map(([val, txt]) => el('option', { value: val }, txt)));
        input.value = v ?? opts[0][0];
      } else {
        input = el('input', { type, maxlength: opt.maxlength, min: opt.min, max: opt.max, placeholder: opt.placeholder || '', required: opt.required || null,
          value: Array.isArray(v) ? v.join(', ') : v ?? '' });
      }
      inputs[key] = input;
      if (readOnly && opt.content) { input.disabled = true; input.title = `Ubah di ${cur.source === 'extra' ? 'tab ExtraSkill Sheet' : 'note Class Lists (HackMD)'}`; }
      if (opt.list && !input.disabled) {
        const wrapBox = el('span', { class: 'st-name grow' }, input);
        attachPicker(input, () => (typeof opt.list === 'function' ? opt.list(state) : opt.list).map((n) => ({ name: n }))); // dari common.js
        return el('label', { class: 'data-field' }, label, wrapBox);
      }
      if (type === 'check') return el('label', { class: 'check data-field' }, input, label);
      return el('label', { class: `data-field${type === 'textarea' ? ' wide' : ''}` }, label, input);
    });
    const del = row && (!d.canDelete || d.canDelete(row)) ? el('button', { type: 'button', class: 'ghost danger' }, 'Hapus') : '';
    // Skill: Salin jadi skill buatan DM; skill yang hilang → Sambungkan ke skill lain (ganti nama di sumbernya).
    let skillTools = '';
    if (row && kind === 'skill') {
      const copyBtn = el('button', { type: 'button', onclick: async () => {
        const res = await send('skillCopy', { id: row.id });
        if (res && res.data) { const made = list().find((x) => x.id === res.data.id); if (made) openForm(made); }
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
          isOpen ? '🔒 Kunci lagi untuk semua' : '🔓 Buka lore untuk semua pemain campaign ini'),
        nChars ? el('span', { class: 'muted small' }, ` · sudah dibuka untuk ${nChars} karakter`) : '');
    }
    if (del) {
      let armed = null;
      del.addEventListener('click', async () => {
        if (!armed) { del.textContent = 'Yakin? Klik lagi'; armed = setTimeout(() => { armed = null; del.textContent = 'Hapus'; }, 3000); return; }
        clearTimeout(armed);
        if (await send('defDelete', { kind, id: row.id })) closeForm();
      });
    }
    const form = el('form', { class: 'card data-form', onsubmit: async (e) => {
      e.preventDefault();
      const values = {};
      for (const [key, , type] of d.fields) if (inputs[key] && !inputs[key].disabled) values[key] = type === 'check' ? inputs[key].checked : inputs[key].value;
      const res = await send('defSave', { kind, id: row ? row.id : null, values });
      if (res) closeForm();
    } },
    el('div', { class: 'data-form-head' }, el('strong', {}, row ? `Ubah ${d.label}: ${row.name}` : `${d.label} baru${kind === 'skill' ? ' (buatan DM)' : ''}`),
      row && kind === 'item' ? el('span', { class: 'muted small' }, 'Ganti nama → inventori semua campaign di dunia ini ikut berganti.') : '',
      kind === 'skill' ? el('span', { class: 'muted small' }, readOnly
        ? `Dari ${cur.sourceLabel}: isi skill diubah di ${cur.source === 'extra' ? 'tab ExtraSkill Sheet' : 'note Class Lists (HackMD)'}. Di sini hanya ${cur.source === 'extra' ? 'syarat level, tag & tampil di wiki' : 'syarat level, harga poin, bisa dipelajari & tag'}.${cur.missing ? ' ⚠ Skill ini sudah tidak ada di sumbernya.' : ''}`
        : 'Class diisi = otomatis dimiliki semua karakter class itu. Kosong = skill umum (diberikan DM / dipelajari).') : ''),
    readOnly && (cur.boosts || cur.feats) ? el('div', { class: 'small muted data-ro' },
      cur.boosts ? el('p', {}, el('strong', {}, 'Boost: '), cur.boosts.split('\n').join(' · ')) : '',
      cur.feats ? el('p', {}, el('strong', {}, 'Feat: '), cur.feats.split('\n').join(' · ')) : '') : '',
    el('div', { class: 'data-fields' }, fields),
    el('div', { class: 'admin-actions' },
      el('button', { type: 'submit', class: 'primary' }, 'Simpan'),
      el('button', { type: 'button', class: 'ghost', onclick: closeForm }, 'Batal'),
      del, unlockAll, skillTools));
    formHost.replaceChildren(form);
    form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    inputs.name.focus({ preventScroll: true });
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
      ? `Skill dunia "${w ? w.name : '?'}". Skill Class Lists dibaca dari HackMD (tiap 30 menit); Extra Skill dari tab ExtraSkill Sheet (hanya DM).`
      : kind === 'stat'
        ? `Stat dunia "${w ? w.name : '?'}" — tampil di kanan atas kartu karakter semua campaign di dunia ini. Nilainya diubah DM di kartu (klik stat). Hapus stat = nilai semua karakter untuk stat itu ikut hilang.`
        : `Data dunia "${w ? w.name : '?'}" — dipakai semua campaign di dunia ini. Tab Item & Status di Google Sheet hanya salinan.`;
    q.placeholder = kind === 'skill' ? 'Cari skill, class, deskripsi, tag…' : kind === 'stat' ? 'Cari stat…' : 'Cari nama, deskripsi, lore, tag…';
    const worlds = state.otherWorlds || [];
    worldBox.hidden = kind !== 'stat' || !worlds.length;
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
    const key = JSON.stringify([kind, rows, shown]);
    if (!force && key === lastKey) return;
    lastKey = key;
    count.textContent = rows.length === all.length ? `${all.length} ${d.label.toLowerCase()}` : `${rows.length} dari ${all.length}`;
    table.replaceChildren(
      el('thead', {}, el('tr', {}, d.columns.map((c) => el('th', {}, c)))),
      el('tbody', {}, rows.slice(0, shown).map((x) => el('tr', {
        tabindex: 0, class: editing && editing.id === x.id ? 'on' : '', title: 'Klik untuk mengubah',
        onclick: () => openForm(x), onkeydown: (e) => { if (e.key === 'Enter') openForm(x); },
      }, d.cells(x).map((c) => el('td', {}, c))))),
    );
    if (!rows.length) table.append(el('tbody', {}, el('tr', {}, el('td', { colspan: d.columns.length, class: 'muted' }, all.length ? 'Tidak ada yang cocok.' : `Belum ada ${d.label.toLowerCase()}. Tambah satu per satu atau impor CSV.`))));
    more.hidden = rows.length <= shown;
  }

  return {
    render(next) {
      state = next;
      // Data yang sedang diubah dihapus orang lain → tutup form.
      if (editing && editing.id != null && !list().some((x) => x.id === editing.id)) closeForm();
      draw(false);
    },
  };
}
