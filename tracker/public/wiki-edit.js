// wiki-edit.js — halaman editor wiki (/wiki-edit#<id halaman>), hanya DM. Editor = CodeMirror 6 (public/vendor/editor.js,
// dibundel dari editor/editor-src.js). Pratinjau dibuat server (/api/wiki-preview) → sama persis dengan halaman wiki.
const $ = (id) => document.getElementById(id);
// Alamat: /wiki-edit#<id halaman>, /wiki-edit#class:<Nama class> (satu dokumen per class), /wiki-edit#class:aturan (aturan umum class).
// Alamat lama #classlist/<Nama> diteruskan ke class itu; #classlist = hanya untuk memindahkan dari HackMD.
const dec = (x) => { try { return decodeURIComponent(x); } catch { return x; } };
let [pageId, jumpTo] = (() => {
  const h = location.hash.slice(1);
  const old = /^classlist\/(.+)$/.exec(h);
  if (old) return [`class:${dec(old[1])}`, ''];
  const i = h.indexOf('/');
  return i < 0 ? [dec(h), ''] : [dec(h.slice(0, i)), dec(h.slice(i + 1))];
})();
const isClass = () => !!doc && (doc.kind === 'class' || doc.kind === 'classrules');
let doc = null; // { id, title, body, version, stored, ... } dari server
let saved = { title: '', body: '' }; // isi terakhir yang tersimpan (untuk tanda "belum disimpan")
let ed = null;
let viewing = null; // versi riwayat / versi orang lain yang sedang tampil di pratinjau

const api = async (url, body) => {
  const r = await fetch(url, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (r.status === 401) { location.replace('/'); throw new Error('Belum login.'); }
  const data = await r.json().catch(() => ({ error: 'Jawaban server tidak terbaca.' }));
  return { status: r.status, ok: r.ok, data };
};

const when = (iso) => {
  if (!iso) return '';
  const d = new Date(`${iso.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
// ===== Kolaborasi realtime (Yjs, src/collab.js): isi tersimpan & terbit otomatis; versi = "Simpan versi" seluruh wiki =====
let collab = null;          // sambungan ke dokumen bersama
let netState = 'connecting'; // 'connecting' | 'online' | 'offline' | { error }
let lastSaved = null;        // { at, by, error, drastic, warnings } dari server
let pending = false;         // ada ketikan yang belum dikonfirmasi tersimpan
let peerList = [];

function setInfo() {
  const info = $('saveInfo');
  info.className = 'small we-status';
  if (!doc || !doc.stored) { info.textContent = ''; return; }
  if (netState && netState.error) { info.classList.add('bad'); setLabel(info, ic('alert-triangle', netState.error)); return; }
  if (netState === 'offline') { info.classList.add('bad'); setLabel(info, ic('alert-triangle', 'Terputus — ketikanmu disimpan saat tersambung lagi')); return; }
  if (netState === 'connecting') { info.textContent = 'Menyambung…'; return; }
  if (lastSaved && lastSaved.error) { info.classList.add('bad'); setLabel(info, ic('alert-triangle', `Belum diterapkan: ${lastSaved.error}`)); return; }
  if (pending) { info.textContent = '● Menyimpan…'; return; }
  if (doc.draft) { info.textContent = 'Draf tersimpan otomatis'; return; }
  info.textContent = lastSaved ? `Tersimpan otomatis · ${when(String(lastSaved.at).replace('T', ' ').slice(0, 19))}` : 'Tersimpan otomatis';
}
function renderPeers() {
  $('peers').replaceChildren(...peerList.map((p) => el('span', { class: 'we-peer', style: `--peer:${p.color}`, title: `${p.name} sedang mengedit` }, p.name)));
  $('peers').hidden = !peerList.length;
}
let pendingTimer = null;
function markPending() {
  pending = true;
  clearTimeout(pendingTimer);
  pendingTimer = setTimeout(() => { pending = false; setInfo(); }, 5000); // cadangan kalau konfirmasi tidak datang
  setInfo();
}

/** Sambung ke dokumen bersama lalu buat editor dengan isinya. */
let gone = false; // halaman ini sudah dihapus
function startCollab() {
  return new Promise((resolve) => {
    collab = window.WikiEditor.connectCollab({
      id: pageId,
      name: (doc && doc.me) || 'DM',
      onStatus: (s) => { if (gone) return; netState = s; setInfo(); if (s && s.error && !ed) resolve(null); },
      onSaved: (info) => {
        lastSaved = info; pending = false; clearTimeout(pendingTimer);
        $('forceBox').hidden = !info.drastic;
        setInfo();
      },
      onClosed: (info) => { // halaman dihapus orang lain selagi dibuka, atau draf dibuat / diterbitkan / dibuang
        if (removing) return;
        if (info.reload) { pending = false; reloadWith(info.message); return; }
        gone = true; pending = false;
        $('split').hidden = $('toolbar').hidden = $('pageBar').hidden = $('historyBtn').hidden = $('historyBox').hidden = $('styleBox').hidden = true;
        document.querySelector('.we-modebar').hidden = $('title').disabled = true;
        netState = { error: `${info.message} Bisa dipulihkan dari Perawatan wiki.` };
        setInfo();
      },
      onPeers: (list) => { peerList = list; renderPeers(); },
      onReady: (shared) => resolve(shared),
    });
  });
}

// Judul: tersimpan saat kolom judul ditinggalkan / Enter.
let titleSaved = '';
async function saveTitle() {
  const t = $('title').value.trim();
  if (!doc || !doc.stored || $('title').disabled || t === titleSaved) return;
  if (!t) { $('title').value = titleSaved; return; }
  const { ok, data } = await api('/api/wiki-title', { id: pageId, title: t });
  if (!ok) { toast(data.error || 'Judul gagal disimpan.', 'error'); $('title').value = titleSaved; return; }
  titleSaved = data.title;
  document.title = `Edit: ${data.title}`;
  toast('Judul disimpan.');
}
$('title').addEventListener('blur', saveTitle);
$('title').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('title').blur(); } });

// Class Lists: skill turun drastis = ditahan; "Saya yakin" menerapkan isi editor sekarang.
$('force').addEventListener('change', async (e) => {
  if (!e.target.checked) return;
  const { ok, data } = await api('/api/collab-apply', { id: pageId });
  e.target.checked = false;
  if (!ok) { toast(data.error || 'Gagal.', 'error'); return; }
  $('forceBox').hidden = true;
  toast('Diterapkan.');
});

// ===== Simpan versi (seluruh wiki) =====
async function saveVersion() {
  const name = window.prompt('Nama versi wiki (mis. "Sebelum sesi 3") — menyimpan SEMUA halaman wiki dunia ini:', '');
  if (name === null) return;
  $('save').disabled = true;
  const { ok, data } = await api('/api/wiki-snapshot', { name });
  $('save').disabled = false;
  if (!ok) { toast(data.error || 'Gagal menyimpan versi.', 'error'); return; }
  toast(data.message);
  if (!$('historyBox').hidden) loadHistory();
}
$('save').addEventListener('click', saveVersion);

// ===== Pratinjau (server) =====
let previewTimer = null;
let previewSeq = 0;
async function preview(body = ed ? ed.getText() : '', label = 'Pratinjau') {
  const seq = ++previewSeq;
  const { ok, data } = await api('/api/wiki-preview', { id: pageId, body, ...(styleState.open ? { style: { page: $('stylePage').value, world: $('styleWorld').value } } : {}) });
  if (seq !== previewSeq) return; // sudah ada pratinjau yang lebih baru
  $('previewLabel').textContent = label;
  if (!ok) { $('previewInfo').textContent = data.error || 'Pratinjau gagal.'; return; }
  // Lipatan yang sedang dibuka tetap terbuka setelah pratinjau digambar ulang.
  const folds = () => [...$('preview').querySelectorAll('details')].map((d, i, all) => { const t = d.querySelector('summary')?.textContent || ''; return [d, `${t}#${all.slice(0, i).filter((x) => (x.querySelector('summary')?.textContent || '') === t).length}`]; });
  const opened = new Set(folds().filter(([d]) => d.open).map(([, k]) => k));
  $('preview').innerHTML = data.html; // HTML sudah dibersihkan server (markdown-it tanpa HTML mentah)
  for (const [d, k] of folds()) if (opened.has(k)) d.open = true;
  applyUserCss(data.css, 'previewCss');
  if (styleState.open) setStyleInfo(data.cssError);
  // [TOC] → daftar judul (di halaman wiki diisi wiki-page.js).
  $('preview').querySelectorAll('.wiki-toc-inline').forEach((slot) => slot.replaceChildren(el('div', { class: 'section-title' }, 'Daftar isi'),
    el('ul', { class: 'wiki-toc' }, ...data.toc.map((h) => el('li', { class: `toc-l${h.level}` }, h.text)))));
  const info = [];
  if (data.parse) { // Class Lists: hasil baca class/skill
    if (data.parse.error) info.push(`Perhatian: ${data.parse.error}`);
    else {
      const c = data.parse.counts;
      if (c) info.push(`Terbaca: ${isClass() ? '' : `${c.classes} class, `}${c.skills} skill, ${c.boosts} boost, ${c.feats} feat${c.unlockables ? `, ${c.unlockables} Unlockable Skill` : ''}.`);
      if (data.parse.warnings.length) info.push(`${data.parse.warnings.length} peringatan: ${data.parse.warnings.slice(0, 5).join(' · ')}${data.parse.warnings.length > 5 ? ' …' : ''}`);
    }
  }
  if (data.unresolved.length) info.push(`Belum dikenal: ${data.unresolved.join(', ')}`);
  const warn = (data.parse && (data.parse.error || data.parse.warnings.length)) || data.unresolved.length;
  setLabel($('previewInfo'), warn ? ic('alert-triangle', info.join(' ')) : info.join(' '));
  if (!viewing && scrollLead !== 'preview') syncScroll('editor'); // isi pratinjau berubah → posisinya ikut editor lagi
}

// ===== Nomor baris (gutter) + posisi kursor "Baris 12, kolom 5 · 140 baris" =====
function showCursor() {
  if (!ed) return;
  const c = ed.cursor();
  $('cursorPos').textContent = `Baris ${c.line}, kolom ${c.col} · ${c.lines} baris`;
}
function initLineNumbers() {
  $('lineNums').checked = localStorage.getItem('wikiEdit.lines') !== '0';
  $('lineNums').addEventListener('change', (e) => {
    try { localStorage.setItem('wikiEdit.lines', e.target.checked ? '1' : '0'); } catch { /* abaikan */ }
    ed.setLineNumbers(e.target.checked);
  });
  showCursor();
}

// ===== Gulir bersama: editor ↔ pratinjau =====
// Patokan = judul bagian (# … ######) yang dipasangkan berurutan dengan judul di pratinjau; di antara dua patokan
// posisinya diinterpolasi (tinggi kotak/tabel/lore berbeda tetap pas). Pilihan di localStorage 'wikiEdit.sync' (bawaan: nyala).
let scrollLead = 'editor'; // pane yang terakhir digulir pengguna
const syncExpect = new Map(); // elemen → posisi gulir yang KITA pasang (event gulir di posisi itu = buatan, diabaikan)
const syncOn = () => localStorage.getItem('wikiEdit.sync') !== '0';
/** Teks judul untuk dicocokkan: tanpa format markdown, huruf kecil, spasi rapat. */
const headKey = (t) => String(t)
  .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2').replace(/\[\[([^\]]*)\]\]/g, (a, x) => x.replace(/^[a-z]+\s*:\s*/i, '').replace(/#.*$/, ''))
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/:(?:ic-[a-z0-9-]+|upgradable):/gi, '').replace(/\{\{[^}]*\}\}/g, '')
  .replace(/[*_~=+`#]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
/** Halaman class: "Cantrip 1: Battlecry (Gratis)" tampil sebagai "Battlecry". */
const skillKey = (k) => (isClass() ? k.replace(/^(?:passive|cantrip(?: \d+)?|spell(?: tier \d+)?)\s*:\s*/, '').replace(/\s*\([^()]*\)$/, '') : k);
/** Judul di sumber: { line, key } — di luar blok kode, komentar <!-- -->, <style>, dan :::spoiler (isinya terlipat di pratinjau). */
function sourceHeadings(text) {
  const out = [];
  let fence = null;
  let spoiler = 0;
  let comment = false;
  let style = false;
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    let l = lines[i];
    const f = /^\s*(`{3,}|~{3,})/.exec(l);
    if (!comment && !style && f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; continue; }
    if (fence) continue;
    if (comment) { const e = l.indexOf('-->'); if (e < 0) continue; comment = false; l = l.slice(e + 3); }
    l = l.replace(/<!--[\s\S]*?-->/g, '');
    if (l.includes('<!--')) { comment = true; l = l.slice(0, l.indexOf('<!--')); }
    if (/^\s*<style[\s>]/i.test(l)) style = true;
    if (style) { if (/<\/style>/i.test(l)) style = false; continue; }
    if (/^\s*:::\s*spoiler\b/i.test(l)) { spoiler++; continue; }
    if (spoiler && /^\s*:::\s*$/.test(l)) { spoiler--; continue; }
    const m = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(l);
    if (!spoiler && m) out.push({ line: i + 1, key: skillKey(headKey(m[1])) });
  }
  return out;
}
/**
 * Pasangan posisi [y editor, y pratinjau] dari atas sampai bawah. Judul dipasangkan menurut TEKSNYA (berurutan, mencari ke depan),
 * jadi judul yang hanya ada di satu sisi (komentar, :::dm yang disembunyikan, setext, dll.) tidak menggeser pasangan lain.
 */
function scrollAnchors() {
  const view = ed.view;
  const pane = $('previewPane');
  const paneTop = pane.getBoundingClientRect().top - pane.scrollTop;
  const heads = [...$('preview').querySelectorAll('h1, h2, h3, h4, h5, h6')].filter((h) => h.offsetParent && !h.closest('details:not([open]), .wiki-toc-inline'))
    .map((h) => ({ el: h, key: headKey(h.textContent) }));
  const src = sourceHeadings(view.state.doc.toString());
  const headH = (pane.querySelector('.we-preview-head')?.offsetHeight || 0) - 4;
  const pad = (view.documentPadding && view.documentPadding.top) || 0;
  const pairs = [[0, 0]];
  let j = 0;
  for (const s of src) {
    let k = j;
    while (k < heads.length && heads[k].key !== s.key) k++;
    if (k >= heads.length) continue; // judul ini tidak ada di pratinjau
    j = k + 1;
    const ey = view.lineBlockAt(view.state.doc.line(s.line).from).top + pad;
    const py = heads[k].el.getBoundingClientRect().top - paneTop - headH; // judul tepat di bawah kepala pratinjau yang menempel
    if (ey >= pairs[pairs.length - 1][0] && py >= pairs[pairs.length - 1][1]) pairs.push([ey, py]);
  }
  pairs.push([Math.max(view.contentHeight, pairs[pairs.length - 1][0] + 1), Math.max(pane.scrollHeight, pairs[pairs.length - 1][1] + 1)]);
  return pairs;
}
/** Petakan y dari satu sisi ke sisi lain (from = 0 editor / 1 pratinjau). */
function mapY(pairs, y, from) {
  const to = 1 - from;
  for (let i = 1; i < pairs.length; i++) {
    const a = pairs[i - 1]; const b = pairs[i];
    if (y <= b[from] || i === pairs.length - 1) {
      const span = b[from] - a[from];
      const frac = span > 0 ? Math.min(1, Math.max(0, (y - a[from]) / span)) : 0;
      return a[to] + frac * (b[to] - a[to]);
    }
  }
  return 0;
}
function syncScroll(lead, again) {
  if (!ed || !syncOn() || viewing) return;
  const sc = ed.view.scrollDOM;
  const pane = $('previewPane');
  if (!pane.offsetParent || !sc.offsetParent) return; // HP: salah satu pane tersembunyi
  const pairs = scrollAnchors();
  const setTop = (node, y) => {
    const before = node.scrollTop;
    node.scrollTop = y;
    if (Math.abs(node.scrollTop - before) >= 1) syncExpect.set(node, node.scrollTop); // akan memicu event gulir
  };
  // Ujung atas/bawah persis ikut (judul terakhir sering tidak sampai bawah).
  if (lead === 'editor') {
    const atEnd = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2;
    setTop(pane, atEnd ? pane.scrollHeight : mapY(pairs, sc.scrollTop, 0));
  } else {
    const atEnd = pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 2;
    setTop(sc, atEnd ? sc.scrollHeight : mapY(pairs, pane.scrollTop, 1));
    // Baris editor di luar layar tingginya baru perkiraan → setelah digambar, hitung sekali lagi dengan ukuran sebenarnya.
    if (!atEnd && !again) requestAnimationFrame(() => requestAnimationFrame(() => { if (scrollLead === 'preview') syncScroll('preview', true); }));
  }
}
let syncFrame = 0;
function onPaneScroll(lead, node) {
  if (syncExpect.has(node)) { // gulir buatan dari sisi lain → abaikan (sekali)
    const y = syncExpect.get(node);
    syncExpect.delete(node);
    if (Math.abs(node.scrollTop - y) <= 2) return;
  }
  scrollLead = lead;
  cancelAnimationFrame(syncFrame);
  syncFrame = requestAnimationFrame(() => syncScroll(lead));
}
function initScrollSync() {
  $('syncScroll').checked = syncOn();
  $('syncScroll').addEventListener('change', (e) => {
    try { localStorage.setItem('wikiEdit.sync', e.target.checked ? '1' : '0'); } catch { /* abaikan */ }
    if (e.target.checked) syncScroll('editor');
  });
  ed.view.scrollDOM.addEventListener('scroll', () => onPaneScroll('editor', ed.view.scrollDOM), { passive: true });
  $('previewPane').addEventListener('scroll', () => onPaneScroll('preview', $('previewPane')), { passive: true });
}
function schedulePreview() {
  if (viewing) return; // sedang melihat versi lain
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => preview(), 500);
}
function showOther(label, body) {
  viewing = label;
  $('previewBack').hidden = false;
  preview(body, label);
  if (window.matchMedia('(max-width: 900px)').matches) setTab('preview');
}
function backToMine() {
  viewing = null;
  $('previewBack').hidden = true;
  preview();
}

// ===== Toolbar =====
// [ikon Tabler, teks (kosong = ikon saja), keterangan, aksi]
const TOOLS = [
  ['bold', '', 'Tebal (Ctrl+B)', () => ed.wrap('**', '**', 'teks tebal')],
  ['italic', '', 'Miring (Ctrl+I)', () => ed.wrap('*', '*', 'teks miring')],
  ['underline', '', 'Garis bawah ++teks++ (Ctrl+U)', () => ed.wrap('++', '++', 'teks bergaris bawah')],
  ['strikethrough', '', 'Coret ~~teks~~ (Ctrl+Shift+X)', () => ed.wrap('~~', '~~', 'teks dicoret')],
  ['highlight', 'Sorot', 'Highlight ==teks==', () => ed.wrap('==', '==', 'teks penting')],
  ['h-2', '', 'Judul bagian', () => ed.prefixLines('## ')],
  ['h-3', '', 'Sub-judul', () => ed.prefixLines('### ')],
  ['list', '', 'Daftar berpoin', () => ed.prefixLines('* ')],
  ['list-numbers', '', 'Daftar bernomor (1. 2. 3.)', () => ed.prefixLines((n) => `${n}. `)],
  ['link', 'Link', 'Link ke halaman / status / skill / item ([[)', () => ed.insertLink()],
  null,
  ['caret-down', 'Spoiler', 'Bagian yang bisa dibuka-tutup', () => ed.block(':::spoiler Judul', ':::', 'isi yang disembunyikan')],
  ['bolt', 'Uptier', 'Kotak Uptier skill', () => ed.block(':::spoiler Uptier (pilih satu)', ':::', '* (Tier 2) efek uptier\n* (Tier 2) efek lain')],
  ['flare-fill', 'Upgradable', 'Penanda "Upgradable" di kanan nama skill; diklik = ke versi upgrade-nya', (e) => upgradePicker(e.currentTarget)],
  ['info-circle', 'Info', 'Kotak info berwarna', () => ed.block(':::info', ':::', 'catatan penting')],
  ['eye-off', 'Rahasia DM', 'Hanya DM yang melihat bagian ini', () => ed.block(':::dm', ':::', 'rahasia DM')],
  ['lock', 'Terkunci', 'Pemain melihat "???" sampai DM membuka', () => {
    const name = (window.prompt('Nama bagian terkunci (dipakai DM untuk membukanya), mis. "Kota Hilang":') || '').trim();
    if (name) ed.block(`:::terkunci ${name.replace(/\s+/g, ' ').slice(0, 60)}`, ':::', 'isi yang terkunci');
    else ed.focus();
  }],
  ['table', 'Tabel', 'Sisipkan tabel (pilih ukuran)', (e) => tablePicker(e.currentTarget)],
  null,
  ['search', 'Cari', 'Cari & ganti (Ctrl+F)', () => ed.openSearch()],
];

// ===== Tabel: pilih ukuran di kotak kecil (seperti Word), lalu sisipkan markdown tabel =====
const TP_MAX = { cols: 8, rows: 8 };
function insertTable(cols, rows) {
  const head = `| ${Array.from({ length: cols }, (_, i) => `Kolom ${i + 1}`).join(' | ')} |`;
  const sep = `| ${Array(cols).fill('---').join(' | ')} |`;
  const body = Array.from({ length: rows }, () => `| ${Array(cols).fill('isi').join(' | ')} |`).join('\n');
  ed.block(`${head}\n${sep}`, '', body);
}
let tpBox = null;
function closeTablePicker() { if (tpBox) { tpBox.remove(); tpBox = null; } }
function tablePicker(btn) {
  if (tpBox) { closeTablePicker(); return; }
  const label = el('div', { class: 'we-tp-label' }, 'Pilih ukuran');
  const grid = el('div', { class: 'we-tp-grid', role: 'grid', 'aria-label': 'Ukuran tabel' });
  const cells = [];
  const mark = (c, r) => {
    for (const x of cells) x.node.classList.toggle('on', x.c <= c && x.r <= r);
    label.textContent = `${c} kolom × ${r} baris isi`;
  };
  for (let r = 1; r <= TP_MAX.rows; r++) {
    for (let c = 1; c <= TP_MAX.cols; c++) {
      const node = el('button', { type: 'button', class: 'we-tp-cell', 'aria-label': `${c} kolom, ${r} baris`,
        onmouseenter: () => mark(c, r), onfocus: () => mark(c, r), onmousedown: (e) => e.preventDefault(),
        onclick: () => { closeTablePicker(); insertTable(c, r); } });
      cells.push({ node, c, r });
      grid.append(node);
    }
  }
  tpBox = el('div', { class: 'we-tp' }, label, grid);
  btn.parentNode.append(tpBox);
  tpBox.style.left = `${btn.offsetLeft}px`;
  tpBox.style.top = `${btn.offsetTop + btn.offsetHeight + 4}px`;
  mark(2, 2);
}
document.addEventListener('mousedown', (e) => { if (tpBox && !tpBox.contains(e.target) && !e.target.closest('[aria-label^="Sisipkan tabel"]')) closeTablePicker(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && tpBox) { closeTablePicker(); ed.focus(); } });

// ===== Upgradable: pilih skill versi upgrade dari daftar (bukan mengetik nama) =====
let upBox = null;
function closeUpgradePicker() { if (upBox) { upBox.remove(); upBox = null; } }
async function upgradePicker(btn) {
  if (upBox) { closeUpgradePicker(); return; }
  const chosen = ed.selected().replace(/[*_~=+#[\]|]/g, '').trim();
  const skills = (await links()).filter((l) => /^skill/.test(l.kind));
  if (upBox) return; // diklik lagi selagi daftar dimuat
  const isEx = (l) => / ex( \(|$)/i.test(l.label);
  skills.sort((a, b) => Number(isEx(b)) - Number(isEx(a))); // versi upgrade dulu
  const guess = chosen && skills.find((l) => l.label.toLowerCase().startsWith(`${chosen.toLowerCase()} ex`));
  const put = (mark) => { closeUpgradePicker(); ed.insertMark(mark); };
  const input = el('input', { value: guess ? guess.label : '', placeholder: 'Cari skill versi upgrade…', maxlength: 80, 'aria-label': 'Skill versi upgrade' });
  const apply = () => {
    const want = input.value.trim().toLowerCase();
    const hit = skills.find((l) => l.label.toLowerCase() === want);
    if (!hit) { toast(want ? 'Skill itu tidak ada di daftar.' : 'Pilih skill dulu, atau tekan "Penanda saja".', 'error'); input.focus(); return; }
    put(`[[${hit.ref}|:upgradable:]]`);
  };
  upBox = el('form', { class: 'we-tp we-up', onsubmit: (e) => { e.preventDefault(); apply(); } },
    el('div', { class: 'we-tp-label' }, 'Diklik = buka skill ini'), input,
    el('div', { class: 'we-up-row' }, el('button', { type: 'submit', class: 'primary small' }, 'Sisipkan'),
      el('button', { type: 'button', class: 'ghost small', title: 'Tanpa tujuan klik', onclick: () => put(':upgradable:') }, 'Penanda saja')));
  attachPicker(input, () => skills.map((l) => ({ name: l.label, desc: l.kind.replace(/^skill · /, '') })), { emptyText: 'Tidak ada skill yang cocok.' });
  btn.parentNode.append(upBox);
  upBox.style.left = `${Math.max(0, Math.min(btn.offsetLeft, btn.parentNode.clientWidth - upBox.offsetWidth))}px`;
  upBox.style.top = `${btn.offsetTop + btn.offsetHeight + 4}px`;
  if (guess) upBox.querySelector('button.primary').focus(); else input.focus();
}
document.addEventListener('mousedown', (e) => { if (upBox && !upBox.contains(e.target) && !e.target.closest('#toolbar button')) closeUpgradePicker(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && upBox) { closeUpgradePicker(); ed.focus(); } });

function buildToolbar() {
  $('toolbar').replaceChildren(...TOOLS.map((t) => (t
    ? el('button', { type: 'button', class: `ghost small${t[1] ? '' : ' tb-icon'}`, title: t[2], 'aria-label': t[2], onmousedown: (e) => e.preventDefault(), onclick: t[3] }, ic(t[0], t[1]))
    : el('span', { class: 'we-sep', 'aria-hidden': 'true' }))));
}

// ===== Ctrl+klik link di editor → buka tujuannya (tab baru); belum ada → tawarkan membuat halaman =====
async function openLink(ref) {
  const r = await fetch(`/api/wiki-resolve?ref=${encodeURIComponent(ref)}`);
  if (r.ok) { const { href } = await r.json(); window.open(`/wiki#${href}`, '_blank', 'noopener'); return; }
  const m = /^([a-z]+)\s*:\s*(.+)$/i.exec(ref);
  if (m && m[1].toLowerCase() !== 'halaman') { toast(`Tujuan link [[${ref}]] tidak ditemukan.`, 'error'); return; }
  await createPage((m ? m[2] : ref).replace(/#.*$/, '').trim());
}
async function createPage(title) {
  if (!title || !window.confirm(`Halaman "${title}" belum ada. Buat sekarang (dibuka di tab baru)?`)) return;
  const { ok, data } = await api('/api/wiki-new', { title });
  if (!ok) { toast(data.error || 'Gagal.', 'error'); return; }
  linksCache = null; // saran [[ ikut halaman baru
  toast(`Halaman "${title}" dibuat.`);
  window.open(`/wiki-edit#${encodeURIComponent(data.id)}`, '_blank', 'noopener');
  schedulePreview();
}
// Pratinjau: link wiki dibuka di tab baru (tulisan di editor tidak hilang); link merah = buat halaman itu.
initStatusTips($('preview'));
$('preview').addEventListener('click', (e) => {
  const neu = e.target.closest('.wl-new[data-new]');
  if (neu) { e.preventDefault(); createPage(neu.dataset.new); return; }
  const a = e.target.closest('a[href]');
  if (a && /^(\/wiki)?#/.test(a.getAttribute('href')) && !a.closest('.wiki-toc-inline')) {
    e.preventDefault();
    const h = a.getAttribute('href');
    window.open(h.startsWith('#') ? `/wiki${h}` : h, '_blank', 'noopener');
  }
});

// ===== "Edit dari sini": sorot teks di pratinjau → editor melompat ke teks itu (md-locate.js) =====
const selPop = el('div', { class: 'sel-pop', role: 'toolbar', 'aria-label': 'Teks yang disorot', hidden: true },
  el('button', { type: 'button', class: 'ghost small', onclick: () => editFromHere() }, ic('pencil', 'Edit dari sini')));
document.body.append(selPop);
/** Sorotan di pratinjau yang isinya = isi editor (bukan versi lama yang sedang dilihat, bukan note yang belum dipindah), atau null. */
function previewRange() {
  const s = window.getSelection();
  if (!ed || viewing || $('split').classList.contains('not-stored') || !s || s.isCollapsed || !s.rangeCount || !s.toString().trim()) return null;
  const range = s.getRangeAt(0);
  return $('preview').contains(range.commonAncestorContainer) ? range : null;
}
function showSelPop() {
  const range = previewRange();
  selPop.hidden = !range;
  if (range) placeSelPop(selPop, range);
}
function editFromHere() {
  const range = previewRange();
  selPop.hidden = true;
  if (!range) return;
  // Judul terdekat di atas sorotan & teks sesudahnya: pembeda kalau teks yang sama ada di beberapa tempat (mis. "Suplex").
  let head = null;
  for (const h of $('preview').querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    if (h.contains(range.startContainer)) break;
    if (h.compareDocumentPosition(range.startContainer) & Node.DOCUMENT_POSITION_FOLLOWING) head = h; else break;
  }
  const rest = document.createRange();
  rest.selectNodeContents($('preview'));
  rest.setStart(range.endContainer, range.endOffset);
  const card = (range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentElement).closest('.ent-skill');
  const body = card && card.querySelector('.ent-skill-h')?.contains(range.endContainer) ? card.querySelector('.ent-skill-body')?.textContent : '';
  const hit = window.MdLocate.locate(ed.getText(), { text: window.getSelection().toString(), before: head ? head.textContent : '', after: body || rest.toString().slice(0, 200) });
  if (!hit) { toast('Teks ini tidak ditulis di halaman ini; isinya diambil dari data (mis. tab Data).', 'error'); return; }
  if (mode === 'view') setMode('raw', false); // editornya sedang tersembunyi
  const { view } = ed;
  window.getSelection().removeAllRanges();
  view.dispatch({ selection: { anchor: hit.from, head: hit.to } });
  view.focus();
  const go = () => { view.scrollDOM.scrollTop = Math.max(0, view.lineBlockAt(hit.from).top - view.scrollDOM.clientHeight / 3); };
  go();
  requestAnimationFrame(() => { go(); requestAnimationFrame(go); }); // baris di luar layar tingginya baru perkiraan sampai digambar
}
let selTimer = null;
let selDragging = false;
document.addEventListener('selectionchange', () => { clearTimeout(selTimer); selTimer = setTimeout(() => { if (!selDragging) showSelPop(); }, 250); });
$('preview').addEventListener('mousedown', () => { selDragging = true; selPop.hidden = true; });
document.addEventListener('mouseup', () => { if (selDragging) { selDragging = false; setTimeout(showSelPop, 0); } });
selPop.addEventListener('mousedown', (e) => e.preventDefault()); // klik tombol tidak menghapus sorotan
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') selPop.hidden = true; });
$('previewPane').addEventListener('scroll', () => { if (!selPop.hidden) showSelPop(); }, { passive: true });

// ===== Saran [[ =====
let linksCache = null;
async function links() {
  if (!linksCache) {
    const { ok, data } = await api('/api/wiki-links');
    linksCache = ok ? data.links : [];
  }
  return linksCache;
}

/** Saran "{{" (lore, daftar, keterangan). */
let tokensCache = null;
let tokensAt = 0;
async function tokens() {
  if (!tokensCache || Date.now() - tokensAt > 30000) { // lore baru dari tab Data ikut muncul
    tokensAt = Date.now();
    const { ok, data } = await api('/api/wiki-tokens');
    tokensCache = ok ? data.tokens : [];
  }
  return tokensCache;
}

// ===== Simpan / bentrok =====
// ===== Riwayat: versi wiki (Simpan versi) yang memuat halaman ini + versi lama per halaman (sebelum kolaborasi) =====
function twiceBtn(label, run) {
  const b = el('button', { type: 'button', class: 'ghost small' }, label);
  let armed = null;
  b.addEventListener('click', async () => {
    if (!armed) { b.textContent = 'Yakin? Klik lagi'; armed = setTimeout(() => { armed = null; b.textContent = label; }, 3000); return; }
    clearTimeout(armed); armed = null; b.textContent = label;
    await run();
  });
  return b;
}
async function loadHistory() {
  const [snap, old] = await Promise.all([api(`/api/wiki-snapshots?id=${encodeURIComponent(pageId)}`), api(`/api/wiki-history/${encodeURIComponent(pageId)}`)]);
  const items = [];
  if (!snap.ok) items.push(el('li', { class: 'muted' }, snap.data.error || 'Gagal memuat versi.'));
  else if (!snap.data.versions.length) items.push(el('li', { class: 'muted small' }, 'Belum ada versi wiki. Tekan "Simpan versi" untuk mencatat seluruh wiki saat ini.'));
  for (const v of snap.ok ? snap.data.versions : []) {
    const view = el('button', { type: 'button', class: 'ghost small we-ver-view' },
      el('strong', {}, v.name), ' ', el('span', { class: 'muted' }, [v.author, when(v.at)].filter(Boolean).join(' · ')));
    view.addEventListener('click', async () => {
      const r = await api(`/api/wiki-snapshot/${v.id}/${encodeURIComponent(pageId)}`);
      if (r.ok) showOther(`Versi wiki "${v.name}" (${when(v.at)})`, r.data.body); else toast(r.data.error || 'Gagal.', 'error');
    });
    const one = twiceBtn('Kembalikan halaman ini', async () => {
      const r = await api('/api/wiki-snapshot-restore', { sid: v.id, id: pageId });
      if (!r.ok) { toast(r.data.error || 'Gagal.', 'error'); return; }
      backToMine(); toast(r.data.message);
    });
    const all = twiceBtn('Kembalikan seluruh wiki', async () => {
      const r = await api('/api/wiki-snapshot-restore', { sid: v.id });
      if (!r.ok) { toast(r.data.error || 'Gagal.', 'error'); return; }
      backToMine(); toast(r.data.message);
    });
    items.push(el('li', {}, view, el('span', { class: 'we-ver-acts' }, one, all)));
  }
  const olds = old.ok ? old.data.versions : [];
  if (olds.length) {
    items.push(el('li', { class: 'we-ver-sep muted small' }, 'Versi lama halaman ini (sebelum simpan otomatis)'));
    for (const v of olds) {
      const view = el('button', { type: 'button', class: 'ghost small we-ver-view' },
        el('strong', {}, `Versi ${v.version}`), ' ', el('span', { class: 'muted' }, [v.author, when(v.at)].filter(Boolean).join(' · ')),
        v.note ? el('span', { class: 'chip' }, v.note) : '');
      view.addEventListener('click', async () => {
        const r = await api(`/api/wiki-history/${encodeURIComponent(pageId)}/${v.version}`);
        if (r.ok) showOther(`Versi ${v.version} (${when(v.at)})`, r.data.body);
      });
      items.push(el('li', {}, view));
    }
  }
  $('versions').replaceChildren(...items);
}
$('historyBtn').addEventListener('click', () => {
  const box = $('historyBox');
  box.hidden = !box.hidden;
  $('historyBtn').setAttribute('aria-expanded', String(!box.hidden));
  if (!box.hidden) loadHistory();
});
$('historyClose').addEventListener('click', () => { $('historyBox').hidden = true; $('historyBtn').setAttribute('aria-expanded', 'false'); });
$('previewBack').addEventListener('click', backToMine);

// ===== Pindahkan dari HackMD =====
$('moveBtn').addEventListener('click', async () => {
  $('moveBtn').disabled = true;
  $('moveBtn').textContent = 'Memindahkan…';
  const r = await api('/api/wiki-move', { id: pageId });
  $('moveBtn').disabled = false;
  $('moveBtn').textContent = 'Pindahkan ke tracker';
  if (!r.ok) { toast(r.data.error || 'Gagal.', 'error'); return; }
  toast('Dipindah ke tracker. Sekarang bisa diedit di sini.');
  await load();
});

// ===== Mode editor (seperti HackMD): Mentah (markdown + pratinjau di samping) · Live (berformat, bisa diedit) · Lihat (pratinjau saja)
// Pilihan terakhir di localStorage 'wikiEdit.mode'. Di HP "Mentah" = markdown saja.
let mode = ['raw', 'live', 'view'].includes(localStorage.getItem('wikiEdit.mode')) ? localStorage.getItem('wikiEdit.mode') : 'raw';
function setMode(next, remember = true) {
  mode = next;
  const split = $('split');
  for (const m of ['raw', 'live', 'view']) split.classList.toggle(`mode-${m}`, m === mode);
  for (const b of document.querySelectorAll('.we-tabs [data-mode]')) {
    b.classList.toggle('on', b.dataset.mode === mode);
    b.setAttribute('aria-selected', String(b.dataset.mode === mode));
  }
  if (ed) {
    ed.setLive(mode === 'live');
    $('toolbar').hidden = mode === 'view' || $('split').classList.contains('not-stored');
    $('toolbar').classList.toggle('mode-live', mode === 'live');
    if (mode !== 'view') requestAnimationFrame(() => ed.view.requestMeasure());
  }
  if (remember) { try { localStorage.setItem('wikiEdit.mode', mode); } catch { /* abaikan */ } }
  if (mode !== 'live' && !viewing) preview();
}
/** Dipakai riwayat (HP): tampilkan pratinjau tanpa mengubah pilihan mode yang diingat. */
function setTab(which) { setMode(which === 'preview' ? 'view' : (localStorage.getItem('wikiEdit.mode') || 'raw'), false); }
for (const b of document.querySelectorAll('.we-tabs [data-mode]')) b.addEventListener('click', () => setMode(b.dataset.mode));
// "Cara menulis": panel lipat; menutup saat klik di luar / Esc.
document.addEventListener('click', (e) => { if ($('helpBox').open && !$('helpBox').contains(e.target)) $('helpBox').open = false; });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('helpBox').open) { $('helpBox').open = false; if (ed) ed.focus(); } });

// ===== Muat =====
// ===== Gaya (CSS) di luar markdown: halaman ini + semua halaman dunia (wiki-style.js di server) =====
const styleState = { open: false, saved: { page: '', world: '' }, loaded: false };
const styleDirty = () => $('stylePage').value !== styleState.saved.page || $('styleWorld').value !== styleState.saved.world;
function setStyleInfo(err) {
  $('styleSave').disabled = !styleDirty() || !!err;
  const info = $('styleInfo');
  info.className = `small${err ? ' bad' : ''}`;
  setLabel(info, err ? ic('alert-triangle', err) : styleDirty() ? '● Gaya belum disimpan (pratinjau sudah memakai gaya ini)' : 'Tersimpan.');
}
async function loadStyle() {
  const { ok, data } = await api(`/api/wiki-style/${encodeURIComponent(pageId)}`);
  if (!ok) { toast(data.error || 'Gaya tidak terbaca.', 'error'); return false; }
  styleState.saved = { page: data.page || '', world: data.world || '' };
  $('stylePage').value = styleState.saved.page;
  $('styleWorld').value = styleState.saved.world;
  styleState.loaded = true;
  return true;
}
async function openStyle(on) {
  if (on && !styleState.loaded && !(await loadStyle())) return;
  styleState.open = on;
  $('styleBox').hidden = !on;
  $('styleBtn').setAttribute('aria-expanded', String(on));
  $('styleBtn').classList.toggle('on', on);
  if (on) setStyleInfo();
  if (!on && styleDirty()) { $('stylePage').value = styleState.saved.page; $('styleWorld').value = styleState.saved.world; }
  preview();
}
$('styleBtn').addEventListener('click', () => openStyle(!styleState.open));
$('styleClose').addEventListener('click', () => openStyle(false));
let styleTimer = null;
for (const id of ['stylePage', 'styleWorld']) {
  $(id).addEventListener('input', () => { setStyleInfo(); clearTimeout(styleTimer); styleTimer = setTimeout(() => preview(), 400); });
  // Tab = 2 spasi (bukan pindah fokus) supaya nyaman menulis CSS.
  $(id).addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.shiftKey) return;
    e.preventDefault();
    const t = e.target; const a = t.selectionStart;
    t.setRangeText('  ', a, t.selectionEnd, 'end');
    t.dispatchEvent(new Event('input'));
  });
}
$('styleSave').addEventListener('click', async () => {
  $('styleSave').disabled = true;
  const { ok, data } = await api('/api/wiki-style', { id: pageId, page: $('stylePage').value, world: $('styleWorld').value });
  if (!ok) { setStyleInfo(data.error || 'Gagal menyimpan.'); return; }
  styleState.saved = { page: $('stylePage').value.trim(), world: $('styleWorld').value.trim() };
  $('stylePage').value = styleState.saved.page; $('styleWorld').value = styleState.saved.world;
  setStyleInfo();
  toast('Gaya disimpan.');
});
// Blok <style> yang masih ada di isi markdown → pindahkan ke kolom Gaya halaman.
const STYLE_BLOCK = /^[ \t]*<style[^>]*>([\s\S]*?)<\/style>[ \t]*\n?/gim;
function checkStyleBlocks() { $('styleMoveBox').hidden = !(doc && doc.stored && ed && /^[ \t]*<style[\s>]/im.test(ed.getText())); }
$('styleMoveBtn').addEventListener('click', async () => {
  if (!styleState.loaded && !(await loadStyle())) return;
  const css = [];
  const text = ed.getText().replace(STYLE_BLOCK, (all, inner) => { css.push(inner.replace(/^\n+|\s+$/g, '')); return ''; });
  const lines = css.join('\n\n').split('\n');
  const ind = Math.min(...lines.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)[0].length));
  const cssText = lines.map((l) => l.slice(Number.isFinite(ind) ? ind : 0)).join('\n');
  ed.setText(text.replace(/^\s*\n/, ''));
  $('stylePage').value = [$('stylePage').value.trim(), cssText].filter(Boolean).join('\n\n');
  await openStyle(true);
  checkStyleBlocks();
  toast('Gaya dipindah. Tekan "Simpan gaya" (isi halaman tersimpan otomatis).');
});

// ===== Halaman class: pindah ke class lain, grup, hapus =====
function initClassBar() {
  const rules = doc.kind === 'classrules';
  const opt = (d) => el('option', { value: d.id }, d.name);
  $('classSel').replaceChildren(...doc.docs.filter((d) => !d.group).map(opt),
    ...doc.groups.map((g) => el('optgroup', { label: g }, ...doc.docs.filter((d) => d.group === g).map(opt))));
  $('classSel').value = doc.id;
  $('groupSel').replaceChildren(...doc.groups.map((g) => el('option', { value: g }, g)));
  $('groupSel').value = doc.group;
  $('classVisSel').value = doc.visibility;
  $('groupField').hidden = $('classVis').hidden = $('classDel').hidden = $('roleField').hidden = rules;
  if (!rules) drawRoles();
  $('classNote').hidden = !rules;
  $('classBar').hidden = false;
  if (!rules) $('title').title = 'Nama class // julukan (klik untuk mengubah)';
}
// ===== Draf halaman class =====
/** Muat ulang editor (draf ↔ terbit) lalu tampilkan pesannya. */
function reloadWith(message) {
  if (gone) return; // pesan dari server & jawaban tombol datang hampir bersamaan
  gone = true; pending = false;
  try { sessionStorage.setItem('wikiEdit.toast', message); } catch { /* tanpa pesan */ }
  location.reload();
}
try { const m = sessionStorage.getItem('wikiEdit.toast'); if (m) { sessionStorage.removeItem('wikiEdit.toast'); setTimeout(() => toast(m), 300); } } catch { /* abaikan */ }
function initDraft() {
  const rules = doc.kind === 'classrules';
  const d = doc.draft;
  $('draftBox').hidden = !d;
  $('draftStart').hidden = $('pageDraft').hidden = !!d || !doc.stored;
  if (!d) return;
  $('draftInfo').textContent = `Terakhir diubah ${d.by || 'DM'}, ${when(d.at)}.${rules ? '' : isClass() ? ' Nama, Grup, Tampil untuk, dan Kategori tetap langsung berlaku.' : ' Judul, Folder, dan Tampil untuk tetap langsung berlaku.'}${d.stale ? ' Isi yang terbit sudah berubah sejak draf ini dibuat.' : ''}`;
  $('draftLive').href = rules ? '/wiki#class' : isClass() ? `/wiki#class-${doc.slug}` : `/wiki#${encodeURIComponent(doc.id)}`;
}
async function draftAction(action, extra = {}) {
  const { ok, data } = await api('/api/wiki-draft', { id: pageId, action, ...extra });
  if (ok) { pending = false; reloadWith({ start: 'Draf dibuat. Pemain tetap melihat isi yang terbit.', publish: 'Draf diterbitkan.', drop: 'Draf dibuang.' }[action]); return; }
  if (data.code === 'stale' && window.confirm(`${data.error}\n\nTetap terbitkan?`)) { draftAction(action, { ...extra, okStale: true }); return; }
  if (data.code === 'drop' && window.confirm(`${data.error.replace(/ Kalau memang disengaja.*$/, '')}\n\nMemang disengaja? Tetap terbitkan?`)) { draftAction(action, { ...extra, force: true }); return; }
  if (!data.code) toast(data.error || 'Gagal.', 'error');
}
for (const id of ['draftStart', 'pageDraft']) $(id).addEventListener('click', () => draftAction('start'));
$('draftPublish').addEventListener('click', () => draftAction('publish'));

/** Kategori class: tombol nyala/mati, langsung tersimpan (boleh lebih dari satu). */
function drawRoles() {
  $('roleField').replaceChildren('Kategori', ...doc.allRoles.map((r) => {
    const on = doc.roles.includes(r);
    return el('button', { type: 'button', class: `role role-${r.toLowerCase()}${on ? ' on' : ''}`, 'aria-pressed': String(on), onclick: async () => {
      const { ok, data } = await api('/api/class-roles', { id: pageId, roles: on ? doc.roles.filter((x) => x !== r) : [...doc.roles, r] });
      if (!ok) { toast(data.error || 'Gagal.', 'error'); return; }
      doc.roles = data.roles;
      drawRoles();
    } }, r);
  }));
}
$('classSel').addEventListener('change', (e) => {
  const d = doc.docs.find((x) => x.id === e.target.value);
  location.hash = `#class:${encodeURIComponent(d.group ? d.name : 'aturan')}`;
});
$('groupSel').addEventListener('change', async (e) => {
  const { ok, data } = await api('/api/class-group', { id: pageId, group: e.target.value });
  if (!ok) { toast(data.error || 'Gagal.', 'error'); e.target.value = doc.group; return; }
  doc.group = data.group;
  toast(`Dipindah ke ${data.group}.`);
});
/** Tombol hapus: klik dua kali. */
function armDelete(btn, label, action) {
  let armed = null;
  const calm = () => { clearTimeout(armed); armed = null; btn.classList.remove('sure'); setLabel(btn, ic('trash', label)); };
  btn.addEventListener('click', () => {
    if (!armed) { btn.classList.add('sure'); setLabel(btn, ic('trash', 'Yakin? Klik lagi')); armed = setTimeout(calm, 3000); return; }
    calm();
    action();
  });
}
armDelete($('draftDrop'), 'Buang draf', () => draftAction('drop'));
armDelete($('classDel'), 'Hapus class', async () => {
  const { ok, data } = await api('/api/class-remove', { id: pageId });
  if (!ok) { toast(data.error || 'Gagal.', 'error'); return; }
  pending = false;
  location.href = '/wiki#class';
});

// ===== Halaman wiki biasa: pindah folder, hapus =====
const NEW_FOLDER = '\n'; // tidak mungkin jadi nama folder
function drawFolders() {
  $('folderSel').replaceChildren(el('option', { value: '' }, 'Tanpa folder'), ...doc.folders.map((f) => el('option', { value: f }, f)), el('option', { value: NEW_FOLDER }, 'Folder baru…'));
  $('folderSel').value = doc.folder;
  $('folderNew').hidden = true;
}
async function moveFolder(folder) {
  const { ok, data } = await api('/api/wiki-folder', { id: pageId, folder });
  if (!ok) toast(data.error || 'Gagal.', 'error');
  else {
    Object.assign(doc, { folder: data.folder, folders: data.folders });
    toast(data.folder ? `Dipindah ke folder ${data.folder}.` : 'Dikeluarkan dari folder.');
  }
  drawFolders();
}
$('folderSel').addEventListener('change', (e) => {
  if (e.target.value !== NEW_FOLDER) { moveFolder(e.target.value); return; }
  $('folderName').value = doc.folder ? `${doc.folder}/` : '';
  $('folderNew').hidden = false;
  $('folderName').focus();
});
$('folderNew').addEventListener('submit', (e) => { e.preventDefault(); if ($('folderName').value.trim()) moveFolder($('folderName').value); });
$('folderCancel').addEventListener('click', drawFolders);
for (const vis of ['visSel', 'classVisSel']) $(vis).addEventListener('change', async (e) => {
  const { ok, data } = await api('/api/wiki-visibility', { id: pageId, visibility: e.target.value });
  if (!ok) { toast(data.error || 'Gagal.', 'error'); e.target.value = doc.visibility; return; }
  doc.visibility = data.visibility;
  toast({ semua: 'Halaman ini sekarang terlihat semua pemain.', terkunci: 'Terkunci: pemain hanya melihat judulnya.', dm: 'Sekarang hanya DM yang bisa melihat halaman ini.' }[data.visibility]);
});
let removing = false;
armDelete($('pageDel'), 'Hapus halaman', async () => {
  removing = true;
  const { ok, data } = await api('/api/wiki-remove', { id: pageId });
  if (!ok) { removing = false; toast(data.error || 'Gagal.', 'error'); return; }
  pending = false;
  location.href = '/wiki#perawatan';
});

async function load() {
  const { status, ok, data } = await api(`/api/wiki-src/${encodeURIComponent(pageId)}`);
  if (!ok) {
    $('pageTitle').textContent = 'Edit wiki';
    $('previewInfo').textContent = status === 403 ? 'Hanya DM yang bisa mengedit wiki.' : data.error || 'Halaman tidak bisa dibuka.';
    $('split').hidden = true;
    return;
  }
  doc = data;
  if (isClass()) pageId = data.id; // id tetap: tidak putus walau class diganti nama
  titleSaved = data.title;
  $('title').value = data.title;
  $('title').disabled = !data.stored || data.kind === 'classlist' || data.kind === 'classrules';
  if (isClass()) initClassBar();
  $('pageBar').hidden = !!data.kind; // class & Class Lists punya barisnya sendiri
  if (!data.kind) { drawFolders(); $('visSel').value = data.visibility; }
  initDraft();
  if (data.kind === 'classlist' && data.stored) { location.replace('/wiki#class'); return; } // sudah dipecah: edit di halaman class masing-masing
  if (data.kind === 'classlist') {
    $('moveText').textContent = 'Class Lists masih dibaca dari HackMD (tiap 30 menit). Pindahkan sekali ke tracker supaya class & skill diedit di sini: '
      + 'isinya diambil versi terbaru, dan HackMD tidak dibaca lagi. '
      + 'Setiap Simpan langsung mengganti class & skill di tracker (format salah atau skill turun drastis ditolak).';
  }
  document.title = `Edit: ${data.title}`;
  $('pageTitle').textContent = 'Edit wiki';
  $('moveBox').hidden = data.stored;
  if (data.hackmd) $('hackmdLink').href = data.hackmd; else $('hackmdLink').hidden = true;
  $('historyBtn').hidden = !data.stored || !!data.draft;
  $('save').hidden = !!data.draft; // Riwayat & Simpan versi = isi yang terbit
  $('styleBtn').hidden = !data.stored || data.kind === 'class'; // gaya Class Lists hanya berlaku di Aturan umum
  styleState.loaded = false;
  checkStyleBlocks();
  if (!ed && data.stored) {
    const shared = await startCollab();
    if (!shared) { setInfo(); return; }
    ed = window.WikiEditor.create($('editor'), {
      collab: shared,
      placeholder: 'Tulis isi halaman di sini… (ketik [[ untuk link, {{ untuk lore & data)',
      links,
      tokens,
      onChange: () => { markPending(); schedulePreview(); checkStyleBlocks(); },
      onSave: () => toast('Isi tersimpan otomatis. "Simpan versi" mencatat seluruh wiki.'),
      onLinkOpen: (ref) => openLink(ref),
      onCursor: () => showCursor(),
      lineNumbers: localStorage.getItem('wikiEdit.lines') !== '0',
      live: mode === 'live',
    });
    setMode(mode, false);
    initScrollSync();
    initLineNumbers();
  }
  checkStyleBlocks(); // setelah isi editor terpasang
  $('split').classList.toggle('not-stored', !data.stored); // belum dipindah: hanya pratinjau
  document.querySelector('.we-modebar').hidden = !data.stored;
  $('toolbar').hidden = !data.stored || mode === 'view';
  viewing = null;
  $('previewBack').hidden = true;
  if (data.stored) preview().then(() => { // pratinjau ikut ke bagian yang sama
    if (!jumpTo) return;
    const h = [...$('preview').querySelectorAll('h1, h2, h3')].find((x) => x.textContent.trim().toLowerCase().split(' // ')[0] === jumpTo.toLowerCase());
    if (h) $('previewPane').scrollTop = h.offsetTop - $('previewPane').offsetTop - 8;
  }); else {
    // Belum dipindah: pratinjau = isi wiki sekarang (dari HackMD).
    const r = await api(`/api/wiki/${encodeURIComponent(pageId)}`);
    $('preview').innerHTML = r.ok ? r.data.html : '';
    $('previewLabel').textContent = 'Isi sekarang (dari HackMD)';
  }
  setInfo();
  if (jumpTo && data.stored && ed) { // langsung ke "## Nama class"
    const want = jumpTo.toLowerCase();
    ed.goToLine((line) => { const m = /^#{1,4}\s+(.+?)(\s+\/\/.*)?$/.exec(line); return !!m && m[1].trim().toLowerCase() === want; });
  }
}

$('back').href = pageId === 'classlist' || pageId === 'class:aturan' ? '/wiki#class'
  : pageId.startsWith('class:') ? `/wiki#class-${pageId.slice(6).toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : `/wiki#${encodeURIComponent(pageId)}`;
// Peringatan menutup halaman hanya kalau ketikan belum sampai ke server (terputus / belum dikonfirmasi).
window.addEventListener('beforeunload', (e) => { if (ed && (pending || netState === 'offline')) { e.preventDefault(); e.returnValue = ''; } });
window.addEventListener('hashchange', () => location.reload());
buildToolbar();
load();
